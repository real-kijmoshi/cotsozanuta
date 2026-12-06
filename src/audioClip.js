// Deliver actual bounded media, never a redirect or the original CDN URL.
// ffmpeg must be installed on the deployment host (or FFMPEG_PATH configured).
const axios=require("axios");
const {spawn,spawnSync}=require("node:child_process");
const STEPS=Object.freeze([1000,2000,3500,6000,10000,16000,24000]);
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
async function encode(input,ms) {
    return new Promise((resolve,reject)=>{
        const child=spawn(process.env.FFMPEG_PATH||"ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","pipe","-i","pipe:0","-t",String(ms/1000),"-vn","-map_metadata","-1","-c:a","libmp3lame","-b:a","96k","-f","mp3","pipe:1"],{stdio:["pipe","pipe","ignore"],windowsHide:true});
        const chunks=[];let size=0;
        const timer=setTimeout(()=>{child.kill("SIGKILL");reject(new Error("Audio encode timeout"));},8000);
        child.on("error",e=>{clearTimeout(timer);reject(e)});
        child.stdout.on("data",chunk=>{size+=chunk.length;if(size>MAX_OUTPUT){child.kill("SIGKILL");return}chunks.push(chunk)});
        child.stdin.on("error",()=>{});
        child.on("close",code=>{clearTimeout(timer);if(code!==0||!size||size>MAX_OUTPUT)reject(new Error("Audio encode failed"));else resolve(Buffer.concat(chunks))});
        child.stdin.end(input);
    });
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
        const response=await axios.get(url,{responseType:"arraybuffer",timeout:7000,maxRedirects:0,maxContentLength:MAX_INPUT,maxBodyLength:MAX_INPUT,proxy:false});
        const input=Buffer.from(response.data);
        if(input.length>MAX_INPUT)throw new Error("Audio too large");
        const output=await encode(input,ms);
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
function checkEncoder(){
    const check=spawnSync(process.env.FFMPEG_PATH||"ffmpeg",["-hide_banner","-encoders"],{encoding:"utf8",timeout:5000,maxBuffer:2*1024*1024});
    if(check.status!==0||!String(check.stdout).includes("libmp3lame"))throw new Error("Competitive audio requires FFmpeg with libmp3lame. Install ffmpeg or configure FFMPEG_PATH.");
}
module.exports={STEPS,sendClip,sourceUrl,encode,checkEncoder};
