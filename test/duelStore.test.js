const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {DatabaseSync}=require("node:sqlite");
const {makeDuelStore}=require("../src/duelStore");
test("duel checkpoints survive SQLite close/reopen without runtime handles",()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"czs-duel-"));
    const file=path.join(dir,"fixture.sqlite");
    try{
        let db=new DatabaseSync(file),store=makeDuelStore(db);
        store.save({code:"abc",status:"round",matchId:"m",used:new Set([101]),round:{songId:101,step:2,startedAt:100},timer:{runtime:true},next:Promise.resolve(),players:[{token:"t",score:2,streams:new Set([{}]),dcTimer:{runtime:true}}]},123);
        db.close();db=new DatabaseSync(file);store=makeDuelStore(db);
        const [room]=store.restore(0);
        assert.equal(room.matchId,"m");assert.equal(room.round.step,2);assert.equal(room.recoveryAt,123);assert.equal(room.players[0].score,2);assert.ok(room.used.has(101));
        assert.equal(room.timer,null);assert.equal(room.next,null);assert.equal(room.players[0].streams.size,0);
        room.pendingCompletion={winner:0};store.save(room,123);
        assert.equal(store.restore(9999).length,1,"unfinished result intent must survive TTL cleanup");
        store.remove("abc");assert.equal(store.restore(0).length,0);db.close();
    }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
