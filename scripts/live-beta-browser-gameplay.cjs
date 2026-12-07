const {chromium}=require("playwright");
const origin="https://beta.cotsozanuta.pl";
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const log=(test,d)=>console.log("CHECK "+JSON.stringify({test,...d}));
(async()=>{
const browser=await chromium.launch();
try{
const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
const [a,b,c]=await Promise.all(contexts.map(x=>x.newPage()));
await Promise.all([a,b,c].map(p=>p.goto(origin,{waitUntil:"domcontentloaded"})));
async function call(page,path,body){
return page.evaluate(async({path,body})=>{
 const r=await fetch(path,{method:body===undefined?"GET":"POST",credentials:"same-origin",headers:body===undefined?{}:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
 const text=await r.text();let data;try{data=JSON.parse(text)}catch{data={}};
 return {status:r.status,type:r.headers.get("content-type"),keys:Object.keys(data),data,html:!Object.keys(data).length?text.match(/<title[^>]*>([^<]*)/i)?.[1]:undefined};
},{path,body})}
async function clip(page,path){
return page.evaluate(async path=>{const r=await fetch(path,{credentials:"same-origin",headers:{Range:"bytes=0-999999"}});const ab=await r.arrayBuffer();let duration=null;
if(r.ok&&r.headers.get("content-type")?.includes("audio")){const ctx=new AudioContext();try{duration=(await ctx.decodeAudioData(ab)).duration}catch{}finally{await ctx.close()}}
return {status:r.status,type:r.headers.get("content-type"),bytes:ab.byteLength,duration};},path)
}
const safe=x=>({status:x.status,type:x.type,keys:x.keys,html:x.html,error:x.data.error});
async function section(name,fn){try{await fn()}catch(e){log(name,{error:String(e).slice(0,300)})}}
await section("Daily Audio",async()=>{
 const x=await call(a,"/api/daily/start",{date,type:"audio"});log("daily audio start",{...safe(x),state:x.data.state,revealed:x.data.revealed});
 if(!x.data.deezer)return;log("daily clip",await clip(a,x.data.deezer));
 log("foreign guest",{status:(await call(c,x.data.deezer)).status});log("locked clip",{status:(await call(a,x.data.deezer.replace(/step=\d+/,"step=6"))).status});
 const body={date,type:"audio",target:1},y=await call(a,"/api/daily/reveal",body),z=await call(a,"/api/daily/reveal",body);log("daily retry",{first:y.status,step:y.data.revealed,second:z.status,retryStep:z.data.revealed});
 const again=await call(a,"/api/daily/start",{date,type:"audio"});if(again.data.deezer)log("extended clip",await clip(a,again.data.deezer));
});
await section("Ranked",async()=>{
 const x=await call(b,"/api/ranked/start",{mode:"survival",gameType:"audio"});log("ranked start",safe(x));if(!x.data.sessionId)return;
 const path="/api/ranked/song?sessionId="+x.data.sessionId,y=await call(b,path),z=await call(b,path);log("ranked round",{...safe(y),retry:z.status,sameRound:!!y.data.roundId&&y.data.roundId===z.data.roundId,sameDeadline:!!y.data.deadline&&y.data.deadline===z.data.deadline,answerExposed:!!(y.data.songId||y.data.title)});
 if(y.data.deezer)log("ranked clip",await clip(b,y.data.deezer))
});
await section("Duel",async()=>{
 const x=await call(a,"/api/duels",{type:"tekst",name:"QA smoke A"});log("duel create",safe(x));if(!x.data.code)return;const path="/api/duels/"+x.data.code;let y;
 try{
 y=await call(b,path+"/join",{name:"QA smoke B"});log("duel join",safe(y));log("duel wrong token",{status:(await call(b,path+"/ready",{token:x.data.token})).status});
 async function sse(page){return page.evaluate(path=>new Promise(resolve=>{const es=new EventSource(path+"/events");const t=setTimeout(()=>{es.close();resolve({timeout:true})},8000);es.addEventListener("state",e=>{clearTimeout(t);const s=JSON.parse(e.data);es.close();resolve({state:s.status,you:s.you,players:s.players.length})});es.onerror=()=>{clearTimeout(t);es.close();resolve({error:"SSE error"})}}),path)}
 log("duel SSE A",await sse(a));log("duel SSE B",await sse(b));const p=await call(a,path);log("duel reconnect",{sameToken:p.data.token===x.data.token,...await sse(a)});
 }finally{if(y?.data.token)await call(b,path+"/leave",{token:y.data.token});await call(a,path+"/leave",{token:x.data.token})}
});
await section("Discord",async()=>{const r=await contexts[0].request.get(origin+"/api/auth/discord?next=/",{maxRedirects:0});let u;try{u=new URL(r.headers().location)}catch{}log("Discord redirect",{status:r.status(),type:r.headers()["content-type"],host:u?.hostname,hasState:!!u?.searchParams.get("state"),callback:u?.searchParams.get("redirect_uri")})});
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
