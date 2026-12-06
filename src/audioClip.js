// Deliver actual bounded media, never a redirect or the original CDN URL.
// ffmpeg must be installed on the deployment host (or FFMPEG_PATH configured).
const axios=require("axios");
const {spawn}=require("node:child_process");
const STEPS=Object.freeze([1000,2000,3500,6000,10000,16000,24000]);
const MAX_INPUT=2*1024*1024, MAX_OUTPUT=1024*1024;
let active=0;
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
async function sendClip(req,res,source,ms) {
    res.setHeader("Cache-Control","private, no-store");
    if(!source || !Number.isInteger(ms) || ms<1000 || ms>30000)return res.status(404).json({error:"Audio unavailable"});
    if(active>=6){res.setHeader("Retry-After","1");return res.status(503).json({error:"Audio busy — retry"})}
    active++;
    try{
        const url=sourceUrl(source,req);
        const response=await axios.get(url,{responseType:"arraybuffer",timeout:7000,maxRedirects:0,maxContentLength:MAX_INPUT,maxBodyLength:MAX_INPUT,proxy:false});
        const input=Buffer.from(response.data);
        if(input.length>MAX_INPUT)throw new Error("Audio too large");
        const output=await encode(input,ms);
        res.setHeader("Content-Type","audio/mpeg");
        res.setHeader("Accept-Ranges","none");
        return res.send(output);
    }catch(e){console.error("[audio clip]",e.code||e.name);return res.status(503).json({error:"Audio unavailable — retry"})}
    finally{active--}
}
module.exports={STEPS,sendClip,sourceUrl,encode};
