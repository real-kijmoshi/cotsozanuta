const origin="https://beta.cotsozanuta.pl";
(async()=>{
const paths=["/","/health","/ranking","/discografia","/ligi","/pojedynek","/regulamin","/polityka-prywatnosci","/admin","/admin/stats","/sw.js","/api/auth/me","/api/autocomplete/songs?query=ot","/api/albums","/api/leaderboard","/api/admin/session"];
for(const path of paths){
 const start=Date.now();
 try {
  const r=await fetch(origin+path,{redirect:"manual",signal:AbortSignal.timeout(10000),headers:{"user-agent":"Cotsozanuta release smoke test"}});
  const body=await r.text();
  let payload;try{const d=JSON.parse(body);payload=Array.isArray(d)?{arrayLength:d.length}:{keys:Object.keys(d),...(path==="/health"?{health:d}:{})}}catch{}
  console.log("LIVE "+JSON.stringify({path,status:r.status,ms:Date.now()-start,contentType:r.headers.get("content-type"),cache:r.headers.get("cache-control"),csp:r.headers.has("content-security-policy"),hsts:r.headers.has("strict-transport-security"),cookieFlags:r.headers.getSetCookie().map(s=>s.split(";").slice(1).map(s=>s.trim())),payload,swVersion:path==="/sw.js"?body.match(/cotsozanuta-v\d+/)?.[0]:undefined,title:path==="/"?body.match(/<title>(.*?)<\/title>/i)?.[1]:undefined}));
 }catch(e){console.log("LIVE "+JSON.stringify({path,error:String(e),cause:e.cause?.code}))}
}
})().catch(e=>{console.error(e);process.exitCode=1});
