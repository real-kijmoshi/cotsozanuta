// Deliver actual bounded media, never a redirect or the original CDN URL.
// ffmpeg must be installed on the deployment host (or FFMPEG_PATH configured).
const axios=require("axios");
const {spawn,spawnSync}=require("node:child_process");
const STEPS=Object.freeze([1000,2000,3500,6000,10000,16000,24000]);
// 1 vs 1: when each step unlocks (ms from round start). Each longer clip
// arrives 900 ms before the previous one runs out, so the song never stops.
const STEP_AT=Object.freeze([0,...STEPS.slice(0,-1).map(ms=>Math.max(0,ms-900))]);
const MAX_INPUT=2*1024*1024, MAX_OUTPUT=1024*1024;
let active=0;
const cache=new Map(),pending=new Map();let cacheBytes=0;
const CACHE_LIMIT=24*1024*1024,CACHE_TTL=5*60_000;
const {createHash}=require("node:crypto");
function sourceUrl(source,req) {
    if(process.env.NODE_ENV==="test" && /^\/fixture-audio\.wav\?id=\d+$/.test(source))
        return "http://127.0.0.1:"+req.socket.localPort+source;
    const url=new URL(source);
    if(url.protocol!=="https:" || !url.hostname.endsWith(".dzcdn.net") || url.username || url.password || url.port)
        throw new Error("Untrusted audio origin");
    return url.href;
}
// Every clip of a song gets the same fixed gain (measured once per song), a
// 12 ms fade-in and a 60 ms fade-out, so steps sound equally loud and never
// start or stop with a click. The limiter keeps boosted quiet songs from clipping.
const TARGET_LUFS=-14;
function filters(ms,gainDb){
    const g=Number.isFinite(gainDb)?gainDb:0;
    const f=["volume="+g.toFixed(1)+"dB","alimiter=limit=0.891:level=false","afade=t=in:st=0:d=0.012"];
    if(ms<30000)f.push("afade=t=out:st="+Math.max(0,ms/1000-0.06).toFixed(3)+":d=0.06");
    return f.join(",");
}
async function encode(input,ms,gainDb) {
    return new Promise((resolve,reject)=>{
        const child=spawn(process.env.FFMPEG_PATH||"ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","pipe","-i","pipe:0","-t",String(ms/1000),"-vn","-map_metadata","-1","-af",filters(ms,gainDb),"-c:a","libmp3lame","-b:a","96k","-f","mp3","pipe:1"],{stdio:["pipe","pipe","ignore"],windowsHide:true});
        const chunks=[];let size=0;
        const timer=setTimeout(()=>{child.kill("SIGKILL");reject(new Error("Audio encode timeout"));},8000);
        child.on("error",e=>{clearTimeout(timer);reject(e)});
        child.stdout.on("data",chunk=>{size+=chunk.length;if(size>MAX_OUTPUT){child.kill("SIGKILL");return}chunks.push(chunk)});
        child.stdin.on("error",()=>{});
        child.on("close",code=>{clearTimeout(timer);if(code!==0||!size||size>MAX_OUTPUT)reject(new Error("Audio encode failed"));else resolve(Buffer.concat(chunks))});
        child.stdin.end(input);
    });
}
// Integrated loudness of the whole preview → one gain for all its clips.
function measureGain(input){
    return new Promise((resolve)=>{
        const child=spawn(process.env.FFMPEG_PATH||"ffmpeg",["-nostdin","-hide_banner","-protocol_whitelist","pipe","-i","pipe:0","-vn","-af","loudnorm=I="+TARGET_LUFS+":print_format=json","-f","null","-"],{stdio:["pipe","ignore","pipe"],windowsHide:true});
        let err="";const timer=setTimeout(()=>{child.kill("SIGKILL");resolve(0)},8000);
        child.stderr.on("data",c=>{if(err.length<65536)err+=c});
        child.stdin.on("error",()=>{});
        child.on("error",()=>{clearTimeout(timer);resolve(0)});
        child.on("close",()=>{
            clearTimeout(timer);
            const m=/"input_i"\s*:\s*"(-?[\d.]+|-inf)"/.exec(err);
            const lufs=m&&m[1]!=="-inf"?Number(m[1]):NaN;
            resolve(Number.isFinite(lufs)?Math.max(-15,Math.min(9,TARGET_LUFS-lufs)):0);
        });
        child.stdin.end(input);
    });
}
const sources=new Map(),sourcePending=new Map();const SOURCE_LIMIT=16,SOURCE_TTL=10*60_000;
async function sourceBytes(url){
    const hit=sources.get(url);
    if(hit&&hit.expires>Date.now())return hit;
    if(sourcePending.has(url))return sourcePending.get(url);
    const task=(async()=>{
        const response=await axios.get(url,{responseType:"arraybuffer",timeout:7000,maxRedirects:0,maxContentLength:MAX_INPUT,maxBodyLength:MAX_INPUT,proxy:false});
        const input=Buffer.from(response.data);
        if(input.length>MAX_INPUT)throw new Error("Audio too large");
        const entry={input,gainDb:await measureGain(input),expires:Date.now()+SOURCE_TTL};
        sources.delete(url);sources.set(url,entry);
        while(sources.size>SOURCE_LIMIT)sources.delete(sources.keys().next().value);
        return entry;
    })();
    sourcePending.set(url,task);
    try{return await task}finally{sourcePending.delete(url)}
}
function sendBytes(req,res,output){
    res.setHeader("Content-Type","audio/mpeg");
    res.setHeader("Accept-Ranges","bytes");
    const range=req.headers.range;
    if(!range)return res.send(output);
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    let start,end;
    if(m&&(m[1]||m[2])){
        if(!m[1]){const n=Number(m[2]);start=Math.max(0,output.length-n);end=output.length-1}
        else {start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),output.length-1):output.length-1}
    }
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=output.length||end<start){
        res.setHeader("Content-Range","bytes */"+output.length);return res.status(416).end();
    }
    res.setHeader("Content-Range","bytes "+start+"-"+end+"/"+output.length);
    return res.status(206).send(output.subarray(start,end+1));
}
async function clipBytes(url,ms){
    const key=createHash("sha256").update(url+"|"+ms).digest("hex");
    const previous=cache.get(key);
    if(previous){
        cache.delete(key);
        if(previous.expires>Date.now()){cache.set(key,previous);return previous.bytes}
        cacheBytes-=previous.bytes.length;
    }
    if(pending.has(key))return pending.get(key);
    if(active>=6)throw new Error("Audio capacity");
    active++;
    const task=(async()=>{
        const {input,gainDb}=await sourceBytes(url);
        const output=await encode(input,ms,gainDb);
        while(cacheBytes+output.length>CACHE_LIMIT&&cache.size){const k=cache.keys().next().value;cacheBytes-=cache.get(k).bytes.length;cache.delete(k)}
        cache.set(key,{bytes:output,expires:Date.now()+CACHE_TTL});cacheBytes+=output.length;
        return output;
    })();
    pending.set(key,task);
    try{return await task}finally{active--;pending.delete(key)}
}
async function sendClip(req,res,source,ms) {
    res.setHeader("Cache-Control","private, no-store");
    if(!source || !Number.isInteger(ms) || ms<1000 || ms>30000)return res.status(404).json({error:"Audio unavailable"});
    try{
        const output=await clipBytes(sourceUrl(source,req),ms);
        return sendBytes(req,res,output);
    }catch(e){console.error("[audio clip]",e.code||e.name);res.setHeader("Retry-After","1");return res.status(503).json({error:"Audio unavailable — retry"})}
}
// Encode a round's clips ahead of time so each step is ready the moment it
// unlocks. Fire-and-forget; failures just mean the clip is encoded on request.
async function prewarm(source,list){
    let url;try{url=sourceUrl(source,{socket:{}})}catch(e){return}
    if(!/^https:/.test(url))return;
    for(const ms of list){
        try{await clipBytes(url,ms)}catch(e){return}
    }
}
function checkEncoder(){
    const check=spawnSync(process.env.FFMPEG_PATH||"ffmpeg",["-hide_banner","-encoders"],{encoding:"utf8",timeout:5000,maxBuffer:2*1024*1024});
    if(check.status!==0||!String(check.stdout).includes("libmp3lame"))throw new Error("Competitive audio requires FFmpeg with libmp3lame. Install ffmpeg or configure FFMPEG_PATH.");
}
module.exports={STEPS,STEP_AT,sendClip,sourceUrl,encode,checkEncoder,prewarm,measureGain,filters};
