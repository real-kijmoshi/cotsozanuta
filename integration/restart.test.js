const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
test("actual SIGKILL and new process restore duel identity and round", {timeout:30000}, async t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"czs-restart-"));
    const dbPath=path.join(dir,"fixture.sqlite");
    let child,base,readers=[];
    async function stop(){
        if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,"exit");child.kill("SIGKILL");await exited}
        for(const reader of readers)await reader.cancel().catch(()=>{});
        readers=[];
    }
    t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true})});
    async function boot(){
        child=spawn(process.execPath,[path.join(__dirname,"../scripts/fixture-app.js")],{env:{...process.env,FIXTURE_PORT:"0",FIXTURE_DB_PATH:dbPath},stdio:["ignore","pipe","pipe"]});
        const port=await new Promise((resolve,reject)=>{
            let out="";const timer=setTimeout(()=>reject(new Error("Fixture boot timeout "+out)),8000);
            child.stdout.on("data",c=>{out+=c.toString();const m=out.match(/fixture listening (\d+)/);if(m){clearTimeout(timer);resolve(m[1])}});
            child.stderr.on("data",c=>{out+=c.toString()});
            child.once("exit",()=>{clearTimeout(timer);reject(new Error("Fixture exited "+out))});
        });
        base="http://127.0.0.1:"+port;
    }
    function browser(){
        const jar=new Map();
        async function req(method,url,body){
            const r=await fetch(base+url,{method,headers:{cookie:[...jar].map(([k,v])=>k+"="+v).join("; "),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
            for(const line of r.headers.getSetCookie()){const [k,v]=line.split(";")[0].split("=");if(v)jar.set(k,v)}
            return r;
        }
        return {req,get:async p=>{const r=await req("GET",p);return {status:r.status,data:await r.json()}},post:async(p,b)=>{const r=await req("POST",p,b);return {status:r.status,data:await r.json()}}};
    }
    async function stream(b,code){
        const r=await b.req("GET","/api/duels/"+code+"/events");assert.equal(r.status,200);
        const reader=r.body.getReader();readers.push(reader);
        let buf="";
        return async predicate=>{
            for(;;){
                const boundary=buf.indexOf("\n\n");
                if(boundary>=0){
                    const frame=buf.slice(0,boundary);buf=buf.slice(boundary+2);
                    if(frame.startsWith("event: state")){const d=JSON.parse(frame.split("\n").find(x=>x.startsWith("data: ")).slice(6));if(predicate(d))return d}
                    continue;
                }
                const next=await reader.read();if(next.done)throw new Error("SSE closed");
                buf+=Buffer.from(next.value).toString();
            }
        };
    }
    await boot();
    const a=browser(),b=browser();
    await a.get("/api/auth/me");await b.get("/api/auth/me");
    const {data:created}=await a.post("/api/duels",{type:"tekst",name:"RestartA"});
    const code=created.code,prefix="/api/duels/"+code;assert.ok(code);
    const {data:joined}=await b.post(prefix+"/join",{name:"RestartB"});
    const sa=await stream(a,code),sb=await stream(b,code);
    await a.post(prefix+"/ready",{token:created.token});await b.post(prefix+"/ready",{token:joined.token});
    const old=await sa(s=>s.status==="round");
    assert.equal(old.roundNo,1);
    assert.ok(old.round.words.length);
    await stop();await boot();
    const preview=await a.get(prefix);assert.equal(preview.status,200);assert.equal(preview.data.token,created.token);
    const ra=await stream(a,code);
    const frozen=await ra(s=>s.recovering);assert.equal(frozen.roundNo,1);assert.equal(frozen.round,undefined);
    const rb=await stream(b,code);
    const [resumed,other]=await Promise.all([ra(s=>s.status==="round"&&!s.recovering),rb(s=>s.status==="round"&&!s.recovering)]);
    assert.equal(resumed.roundNo,1);assert.deepEqual(resumed.round.words,old.round.words);assert.deepEqual(other.round.words,old.round.words);
    const guess=await a.post(prefix+"/guess",{token:created.token,roundNo:1,guessId:101});
    assert.equal(guess.data.correct,true);
});
