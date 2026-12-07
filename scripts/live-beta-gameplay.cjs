const {spawnSync}=require("node:child_process");
const origin="https://beta.cotsozanuta.pl";
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function client(){const jar=new Map();return async(method,path,body,extra={})=>{
 const r=await fetch(origin+path,{method,redirect:"manual",signal:AbortSignal.timeout(20000),headers:{"user-agent":"Cotsozanuta release smoke test",cookie:[...jar].map(([k,v])=>k+"="+v).join("; "),...(body?{"Content-Type":"application/json",Origin:origin}:{}),...extra},body:body?JSON.stringify(body):undefined});
 for(const line of r.headers.getSetCookie()){const [k,v]=line.split(";")[0].split("=");if(v)jar.set(k,v);else jar.delete(k)}
 return r;
}}
const log=(test,result)=>console.log("CHECK "+JSON.stringify({test,...result}));
async function json(c,m,p,b,headers){const r=await c(m,p,b,headers);let d;try{d=await r.json()}catch{d={}}return {status:r.status,d,headers:r.headers}}
async function clip(c,path){const r=await c("GET",path,undefined,{Range:"bytes=0-999999"});const data=Buffer.from(await r.arrayBuffer());let duration=null;if(r.status===200||r.status===206){const decoded=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-i","pipe:0","-f","s16le","-ac","1","-ar","8000","pipe:1"],{input:data,maxBuffer:1024*1024});if(decoded.status===0)duration=decoded.stdout.length/16000;}return {status:r.status,duration,bytes:data.length,type:r.headers.get("content-type")}}
async function sse(c,path){const r=await c("GET",path);if(r.status!==200){await r.body?.cancel();return {status:r.status}}const reader=r.body.getReader();let buf="",frame;try{while(!frame){const n=await reader.read();if(n.done)break;buf+=Buffer.from(n.value).toString();for(const f of buf.split("\n\n"))if(f.startsWith("event: state")&&f.includes("data: ")){frame=JSON.parse(f.split("\n").find(x=>x.startsWith("data: ")).slice(6));break}}return {status:r.status,state:frame?.status,players:frame?.players?.length,you:frame?.you}}finally{await reader.cancel().catch(()=>{})}}
async function section(name,fn){try{await fn()}catch(e){log(name,{error:String(e),cause:e.cause?.code})}}
(async()=>{
 const a=client(),b=client(),c=client();await Promise.all([a("GET","/api/auth/me"),b("GET","/api/auth/me"),c("GET","/api/auth/me")]);
 await section("Daily Audio",async()=>{
 const x=await json(a,"POST","/api/daily/start",{date,type:"audio"});log("daily audio start",{status:x.status,state:x.d.state,revealed:x.d.revealed,error:x.d.error,internalUrl:x.d.deezer?.startsWith("/api/daily/audio?")});
 if(x.status!==200||!x.d.deezer)return;
 log("daily audio initial",await clip(a,x.d.deezer));
 log("other guest audio",{status:(await b("GET",x.d.deezer)).status});
 log("locked audio",{status:(await a("GET",x.d.deezer.replace(/step=\d+/,"step=6"))).status});
 const body={date,type:"audio",target:1};
 const y=await json(a,"POST","/api/daily/reveal",body),z=await json(a,"POST","/api/daily/reveal",body);
 log("daily reveal retry",{first:y.status,step:y.d.revealed,retry:z.status,retryStep:z.d.revealed});
 const again=await json(a,"POST","/api/daily/start",{date,type:"audio"});log("daily resume",{status:again.status,revealed:again.d.revealed});if(again.d.deezer)log("daily audio extended",await clip(a,again.d.deezer));
 });
 await section("Ranked Audio",async()=>{
 const x=await json(b,"POST","/api/ranked/start",{mode:"survival",gameType:"audio"});if(!x.d.sessionId){log("ranked start",{status:x.status,error:x.d.error});return}
 const path="/api/ranked/song?sessionId="+x.d.sessionId;
 const y=await json(b,"GET",path),z=await json(b,"GET",path);log("ranked repeat",{status:y.status,retry:z.status,sameRound:y.d.roundId===z.d.roundId,sameDeadline:y.d.deadline===z.d.deadline,answerExposed:!!(y.d.songId||y.d.title),internalUrl:y.d.deezer?.startsWith("/api/ranked/audio?"),error:y.d.error});
 if(y.d.deezer){log("ranked audio initial",await clip(b,y.d.deezer));log("ranked unauthorized",{status:(await c("GET",y.d.deezer)).status})}
 });
 await section("private duel lobby",async()=>{
 const x=await json(a,"POST","/api/duels",{type:"tekst",name:"QA smoke A"});if(!x.d.code){log("duel create",{status:x.status,error:x.d.error});return}
 const p="/api/duels/"+x.d.code;let y;
 try{
 y=await json(b,"POST",p+"/join",{name:"QA smoke B"});log("duel create/join",{create:x.status,join:y.status});
 log("duel token ownership",{status:(await json(b,"POST",p+"/ready",{token:x.d.token})).status});
 log("duel outsider",{status:(await c("GET",p+"/events")).status});
 log("duel SSE A",await sse(a,p+"/events"));log("duel SSE B",await sse(b,p+"/events"));
 const r=await json(a,"GET",p);log("duel reconnect",{preview:r.status,sameToken:r.d.token===x.d.token,...await sse(a,p+"/events")});
 }finally{if(y?.d.token)await json(b,"POST",p+"/leave",{token:y.d.token});await json(a,"POST",p+"/leave",{token:x.d.token});}
 });
 await section("OAuth entry",async()=>{const r=await a("GET","/api/auth/discord?next=/");const loc=r.headers.get("location");let u;try{u=new URL(loc)}catch{};log("Discord redirect",{status:r.status,host:u?.hostname,hasState:!!u?.searchParams.get("state"),callback:u?.searchParams.get("redirect_uri"),scope:u?.searchParams.get("scope")});await r.body?.cancel()});
})().catch(e=>{console.error(e);process.exitCode=1});
