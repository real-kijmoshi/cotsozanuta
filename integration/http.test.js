const { test }=require("node:test");
const assert=require("node:assert/strict");
const { randomUUID }=require("node:crypto");
const {spawnSync}=require("node:child_process");
const { fixture }=require("../scripts/fixture-app");

test("isolated HTTP production-route regression matrix", async t=>{
    const f=fixture();
    await new Promise(resolve=>f.server.listen(0,"127.0.0.1",resolve));
    const url="http://127.0.0.1:"+f.server.address().port;
    t.after(async()=>{for(const room of f.duels.rooms.values())f.duels.destroy(room);f.server.closeAllConnections();await new Promise(r=>f.server.close(r));f.db.raw.close()});
    const browser=()=>{
        const jar=new Map();
        async function request(method,path,body,headers={}){
            const r=await fetch(url+path,{method,redirect:"manual",headers:{cookie:[...jar].map(([k,v])=>k+"="+v).join("; "),...(body?{"Content-Type":"application/json"}:{}),...headers},body:body?JSON.stringify(body):undefined});
            for(const line of r.headers.getSetCookie()){const [k,v]=line.split(";")[0].split("=");if(v)jar.set(k,v);else jar.delete(k)}
            const data=await r.json().catch(()=>({}));
            return {status:r.status,data,headers:r.headers};
        }
        return {request,jar,get:(p,h)=>request("GET",p,undefined,h),post:(p,b,h)=>request("POST",p,b,h)};
    };
    const a=browser(),b=browser();
    await a.get("/api/auth/me"); await b.get("/api/auth/me");
    assert.notEqual(a.jar.get("czs_guest_v2"),b.jar.get("czs_guest_v2"));
    await t.test("guest identity, ranked repeat/skip/duplicate and Survival finish",async()=>{
        const r=await a.post("/api/ranked/start",{mode:"survival",gameType:"tekst"});assert.equal(r.status,200);
        const sid=r.data.sessionId;
        assert.equal((await a.post("/api/ranked/start",{mode:"survival",gameType:"tekst"})).data.sessionId,sid);
        const [one,two]=await Promise.all([a.get("/api/ranked/song?sessionId="+sid),a.get("/api/game/endless?sessionId="+sid)]);
        assert.equal(one.status,200);assert.equal(two.status,200);assert.equal(one.data.roundId,two.data.roundId);assert.equal(one.data.deadline,two.data.deadline);
        assert.equal((await b.get("/api/ranked/song?sessionId="+sid,{"X-User-Id":"forged"})).status,403);
        const guess={sessionId:sid,roundId:one.data.roundId,actionId:randomUUID(),guessId:101};
        assert.equal((await a.post("/api/ranked/correct",guess)).data.score,1);
        assert.equal((await a.post("/api/ranked/correct",guess)).data.score,1);
        const next=await a.get("/api/ranked/song?sessionId="+sid);assert.notEqual(next.data.roundId,one.data.roundId);
        assert.equal((await a.post("/api/ranked/skip",{sessionId:sid,roundId:one.data.roundId,actionId:randomUUID()})).status,409);
        const wrong=await a.post("/api/ranked/correct",{sessionId:sid,roundId:next.data.roundId,actionId:randomUUID(),guessId:999});assert.equal(wrong.data.attemptsLeft,0);
        const result=await a.post("/api/leaderboard",{sessionId:sid,name:"FixtureGuest"});assert.equal(result.data.score,1);
        assert.deepEqual((await a.post("/api/leaderboard",{sessionId:sid,name:"FixtureGuest"})).data,result.data);
        assert.equal(f.db.raw.prepare("SELECT count(*) n FROM ranked_runs").get().n,1);
        assert.equal((await a.get("/api/leaderboard/personal?mode=survival")).data.me.best,1);
        assert.equal((await b.get("/api/leaderboard/personal?mode=survival")).data.me,null);
        const challenge=await a.post("/api/challenges",{sessionId:sid,name:"FixtureGuest"});assert.equal(challenge.status,200);
        assert.equal((await b.get("/api/challenges/"+challenge.data.code)).status,200);
    });
    await t.test("Daily, untrusted stats, account import, league privacy and ownership",async()=>{
        const body={date:f.day,type:"tekst"};
        const start=await a.post("/api/daily/start",body);assert.equal(start.status,200);assert.equal(start.data.song,undefined);
        const solved=await a.post("/api/daily/guess",{...body,guessId:101});assert.equal(solved.data.correct,true);
        const repeat=await a.post("/api/daily/guess",{...body,guessId:101});assert.equal(repeat.data.result.outcome,"correct");
        assert.equal(f.db.raw.prepare("SELECT count(*) n FROM daily_stats").get().n,1);
        assert.equal((await a.post("/api/daily-stats/"+f.day,{wordsRevealed:1,outcome:"correct"})).status,410);
        const reg=await a.post("/api/auth/register",{username:"FixtureA",password:"Fixture-pass-123",history:[{date:"2020-01-01",type:"audio",outcome:"correct",revealCount:0}]});assert.equal(reg.status,200);
        assert.equal((await b.post("/api/auth/register",{username:"FixtureB",password:"Fixture-pass-123"})).status,200);
        // A crafted local history cannot finish today's server-authoritative game.
        await b.post("/api/auth/import",{history:[{date:f.day,type:"audio",outcome:"correct",revealCount:0}]});
        const profile=await a.get("/api/users/FixtureA");assert.equal(profile.data.importedDailyCount,1);assert.equal(profile.data.daily.audio.wins,0);
        assert.equal(profile.data.ranked[0].best,1);
        const league=await a.post("/api/leagues",{name:"Fixture League"});assert.equal(league.status,200);
        const code=league.data.code;
        const outsider=await b.get("/api/leagues/"+code);assert.deepEqual(outsider.data.members,[]);
        assert.equal((await b.post("/api/leagues/join",{code})).status,200);
        assert.equal((await a.get("/api/leagues/"+code)).data.members.length,2);
        assert.equal((await a.post("/api/leagues/"+code+"/leave",{})).data.transferred,true);
        assert.equal((await b.get("/api/leagues/"+code)).data.isOwner,true);
        assert.equal((await b.post("/api/auth/logout",{},{"Origin":"https://unrelated.example"})).status,403);
        const audio=await b.post("/api/daily/start",{date:f.day,type:"audio"});assert.equal(audio.status,200);assert.ok(audio.data.deezer);assert.equal(audio.data.state,"playing");
        assert.match(audio.data.deezer,/^\/api\/daily\/audio\?/);assert.equal((await a.get(audio.data.deezer)).status,403);
        assert.equal((await b.get(audio.data.deezer.replace("step=0","step=6"))).status,403);
        async function clipDuration(browser,path){
            const r=await fetch(url+path,{headers:{cookie:[...browser.jar].map(([k,v])=>k+"="+v).join("; "),Range:"bytes=0-999999"}});
            assert.equal(r.status,206);assert.match(r.headers.get("content-range"),/^bytes 0-/);assert.equal(r.headers.get("content-type"),"audio/mpeg");assert.match(r.headers.get("cache-control"),/no-store/);
            const bytes=Buffer.from(await r.arrayBuffer());
            const decoded=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-i","pipe:0","-f","s16le","-ac","1","-ar","8000","pipe:1"],{input:bytes,maxBuffer:1024*1024});
            assert.equal(decoded.status,0,decoded.stderr.toString());
            return decoded.stdout.length/16000;
        }
        const duration=await clipDuration(b,audio.data.deezer);assert.ok(duration>=0.95&&duration<1.2,"initial duration "+duration);
        const revealBody={date:f.day,type:"audio",target:1};
        const first=await b.post("/api/daily/reveal",revealBody);assert.equal(first.data.revealed,1);
        const duplicate=await b.post("/api/daily/reveal",revealBody);assert.equal(duplicate.data.revealed,1);
        assert.equal((await b.post("/api/daily/reveal",{...revealBody,target:3})).status,409);
        const resumed=await b.post("/api/daily/start",{date:f.day,type:"audio"});assert.equal(resumed.data.revealed,1);
        const longer=await clipDuration(b,resumed.data.deezer);assert.ok(longer>=1.95&&longer<2.2,"extended duration "+longer);
        assert.equal((await b.get("/api/game/endless")).status,200);
        assert.equal((await b.get("/api/game/audio/endless")).status,200);
        const ranked=await b.post("/api/ranked/start",{mode:"survival",gameType:"audio"});
        const sid=ranked.data.sessionId;
        const round=await b.get("/api/ranked/song?sessionId="+sid);
        assert.equal(round.status,200);assert.match(round.data.deezer,/^\/api\/ranked\/audio\?/);assert.equal(round.data.audioStep,0);
        assert.equal((await a.get(round.data.deezer)).status,403);
        assert.equal((await b.get(round.data.deezer.replace("step=0","step=6"))).status,403);
        assert.ok(await clipDuration(b,round.data.deezer)<1.2);
        const unlock={sessionId:sid,roundId:round.data.roundId,target:1};
        const more=await b.post("/api/ranked/audio/reveal",unlock);assert.equal(more.data.revealed,1);
        assert.equal((await b.post("/api/ranked/audio/reveal",unlock)).data.revealed,1);
        assert.equal((await b.post("/api/ranked/audio/reveal",{...unlock,target:3})).status,409);
        const again=await b.get("/api/game/endless?sessionId="+sid);assert.equal(again.data.audioStep,1);
        assert.ok(await clipDuration(b,again.data.deezer)<2.2);
    });
    await t.test("duel token is not transferable between two authenticated clients",async()=>{
        const created=await a.post("/api/duels",{type:"tekst"});assert.equal(created.status,200);
        const {code,token}=created.data;
        const joined=await b.post("/api/duels/"+code+"/join",{});assert.equal(joined.status,200);
        assert.equal((await b.post("/api/duels/"+code+"/ready",{token})).status,403);
        assert.equal((await b.post("/api/duels/"+code+"/ready",{token:joined.data.token})).status,200);
        assert.equal((await a.post("/api/duels/"+code+"/ready",{token})).status,200);
        assert.equal(f.duels.rooms.get(code).status,"countdown");
        const matchId=f.duels.rooms.get(code).matchId;
        f.duels.suspendAll();
        assert.equal(f.duels.rooms.size,0);
        f.duels.restoreRooms();
        const restored=f.duels.rooms.get(code);
        assert.equal(restored.matchId,matchId);assert.equal(restored.recovering,true);
        assert.equal(restored.players[0].token,token);
        const fake=()=>({write(){},end(){}});
        const detachA=f.duels.attachStream(restored,0,fake());
        assert.equal(restored.recovering,true);
        const detachB=f.duels.attachStream(restored,1,fake());
        assert.equal(restored.recovering,false);
        assert.equal(restored.status,"countdown");
        detachA();detachB();
    });
    await t.test("full audio duel, checkpoint recovery and durable result retry",async()=>{
        f.duels.CFG.countdownMs=20;f.duels.CFG.betweenMs=20;
        const created=await a.post("/api/duels",{type:"audio"});assert.equal(created.status,200);
        const {code,token}=created.data;
        const joined=await b.post("/api/duels/"+code+"/join",{});assert.equal(joined.status,200);
        const prefix="/api/duels/"+code;
        const fake=()=>({write(){},end(){}});
        let room=f.duels.rooms.get(code);
        f.duels.attachStream(room,0,fake());f.duels.attachStream(room,1,fake());
        await a.post(prefix+"/ready",{token});await b.post(prefix+"/ready",{token:joined.data.token});
        async function waitRound(n){for(let i=0;i<100;i++){if(room.status==="round"&&room.roundNo===n)return;await new Promise(r=>setTimeout(r,10))}assert.fail("Round did not start "+n)}
        await waitRound(1);
        const snapshot=f.duels.snapshot(room,0);assert.match(snapshot.round.deezer,/^\/api\/duels\//);
        assert.equal((await a.get(snapshot.round.deezer.replace("step=0","step=6"))).status,403);
        const c=browser();await c.get("/api/auth/me");assert.equal((await c.get(snapshot.round.deezer)).status,403);
        const audio=await fetch(url+snapshot.round.deezer,{headers:{cookie:[...a.jar].map(([k,v])=>k+"="+v).join("; "),Range:"bytes=0-1"}});
        assert.equal(audio.status,206);assert.equal((await audio.arrayBuffer()).byteLength,2);
        const correct=async n=>a.post(prefix+"/guess",{token,roundNo:n,guessId:100+n});
        assert.equal((await correct(1)).data.correct,true);
        await waitRound(2);
        const matchId=room.matchId;
        f.duels.suspendAll();f.duels.restoreRooms();room=f.duels.rooms.get(code);
        assert.equal(room.matchId,matchId);assert.equal(room.players[0].score,1);assert.equal(room.roundNo,2);
        assert.equal((await correct(2)).status,400);
        f.duels.attachStream(room,0,fake());f.duels.attachStream(room,1,fake());
        assert.equal((await correct(2)).data.correct,true);
        await waitRound(3);
        // Force result insert failure after the durable completion intent is saved.
        f.db.raw.exec("CREATE TRIGGER fixture_fail_duel BEFORE INSERT ON duels BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
        try{
            assert.equal((await correct(3)).data.correct,true);
            assert.equal(room.result.saving,true);assert.ok(room.pendingCompletion);
            assert.equal(f.db.raw.prepare("SELECT count(*) n FROM duels WHERE match_id=?").get(matchId).n,0);
        }finally{f.db.raw.exec("DROP TRIGGER fixture_fail_duel")}
        f.duels.suspendAll();f.duels.restoreRooms();room=f.duels.rooms.get(code);
        assert.equal(room.result.saving,false);assert.equal(room.result.winner,0);
        assert.equal(room.players[0].score,3);assert.equal(room.pendingCompletion,null);
        assert.equal(f.db.raw.prepare("SELECT count(*) n FROM duels WHERE match_id=?").get(matchId).n,1);
        f.duels.suspendAll();f.duels.restoreRooms();room=f.duels.rooms.get(code);
        assert.equal(f.db.raw.prepare("SELECT count(*) n FROM duels WHERE match_id=?").get(matchId).n,1);
    });
    await t.test("bot opponent: instant practice match, auto rematch, never recorded",async()=>{
        f.duels.CFG.countdownMs=20;f.duels.CFG.betweenMs=20;
        const before=f.db.raw.prepare("SELECT count(*) n FROM duels").get().n;
        const created=await a.post("/api/duels/bot",{type:"tekst",level:"trudny"});assert.equal(created.status,200);
        const {code,token}=created.data,prefix="/api/duels/"+code;
        const room=f.duels.rooms.get(code);
        assert.equal(room.vsBot,true);assert.equal(room.public,false);assert.equal(room.players[1].bot,"trudny");
        const snap=f.duels.snapshot(room,0);assert.equal(snap.players[1].connected,true);assert.equal(snap.vsBot,true);
        assert.equal((await b.post(prefix+"/join",{})).status,409,"nobody can take the bot's seat");
        async function waitRound(n){for(let i=0;i<200;i++){if(room.status==="round"&&room.roundNo===n)return;await new Promise(r=>setTimeout(r,10))}assert.fail("Round did not start "+n)}
        for(let n=1;n<=3;n++){
            await waitRound(n);
            assert.ok(room.round.botPlan,"bot plans every round");assert.ok(room.botTimers);
            assert.equal((await a.post(prefix+"/guess",{token,roundNo:n,guessId:room.round.songId})).data.correct,true);
        }
        assert.equal(room.status,"done");assert.equal(room.result.winner,0);assert.equal(room.result.practice,true);
        assert.equal(room.botTimers,null,"no bot timers left after the match");
        assert.equal(f.db.raw.prepare("SELECT count(*) n FROM duels").get().n,before,"bot matches are not recorded");
        assert.equal(room.players[1].rematch,true);
        assert.equal((await a.post(prefix+"/rematch",{token})).status,200);
        assert.equal(room.status,"countdown");
        assert.equal((await a.post(prefix+"/leave",{token})).status,200);
        assert.equal(f.duels.rooms.has(code),false,"room closes when the only human leaves");
        // Filling an empty quick-match seat with a bot.
        const quick=await a.post("/api/duels/quick",{type:"tekst"});assert.equal(quick.status,200);
        assert.equal((await b.post("/api/duels/"+quick.data.code+"/bot",{token:quick.data.token,level:"latwy"})).status,403);
        assert.equal((await a.post("/api/duels/"+quick.data.code+"/bot",{token:quick.data.token,level:"latwy"})).status,200);
        const q=f.duels.rooms.get(quick.data.code);assert.equal(q.status,"countdown");assert.equal(q.players[1].name,"Bot Kaseta");
        assert.equal((await a.post("/api/duels/"+quick.data.code+"/bot",{token:quick.data.token})).status,400);
        f.duels.destroy(q);
    });
    await t.test("admin cookie session and durable logout",async()=>{
        const admin=browser();
        assert.equal((await admin.get("/api/admin/session",{"x-admin-password":process.env.ADMIN_PASSWORD})).status,401);
        assert.equal((await admin.post("/api/admin/login",{password:"wrong"})).status,401);
        const login=await admin.post("/api/admin/login",{password:process.env.ADMIN_PASSWORD});
        assert.equal(login.status,200);assert.equal(login.data.token,undefined);
        const cookie=login.headers.getSetCookie().find(s=>s.startsWith("czs_admin_v2="));
        assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Strict/i);
        const token=admin.jar.get("czs_admin_v2");
        assert.equal((await admin.get("/api/admin/session")).status,200);
        assert.equal((await admin.post("/api/admin/logout",{},{"Origin":"https://unrelated.example"})).status,403);
        assert.equal((await admin.post("/api/admin/logout",{})).status,200);
        admin.jar.set("czs_admin_v2",token);
        assert.equal((await admin.get("/api/admin/session")).status,401);
    });
    await t.test("Discord mock callback accepts issued state and rejects forged state",async()=>{
        const c=browser(); await c.get("/api/auth/me");
        const begin=await c.get("/api/auth/discord?next=/");
        assert.equal(begin.status,302);
        const state=new URL(begin.headers.get("location")).searchParams.get("state");
        const oldCookie=c.jar.get("czs_oauth");
        const cb=await c.get("/api/auth/discord/callback?state="+encodeURIComponent(state)+"&code=fixture");
        assert.equal(cb.status,302);assert.match(cb.headers.get("location"),/#auth=discord-new$/);
        assert.ok((await c.get("/api/auth/me")).data.user);
        c.jar.set("czs_oauth",oldCookie);
        const replay=await c.get("/api/auth/discord/callback?state="+encodeURIComponent(state)+"&code=other");assert.match(replay.headers.get("location"),/#auth=discord-error$/);
        const bad=await c.get("/api/auth/discord/callback?state=forged&code=other");
        assert.match(bad.headers.get("location"),/#auth=discord-error$/);
    });
});
