// Explicitly isolated fixture: no real Genius/Deezer/Discord requests or production DB.
const assert = require("node:assert/strict");
const http = require("node:http");
function fixture() {
    process.env.NODE_ENV = "test";
    const candidate=process.env.FIXTURE_DB_PATH;
    if(candidate){
        const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
        const dir=fs.realpathSync(path.dirname(candidate));
        if(path.dirname(dir)!==fs.realpathSync(os.tmpdir())||!path.basename(dir).startsWith("czs-restart-")||path.basename(candidate)!=="fixture.sqlite")
            throw new Error("Restart fixture DB must be inside a disposable czs-restart temp directory");
        process.env.CZS_DB_PATH=path.join(dir,"fixture.sqlite");
    }else process.env.CZS_DB_PATH=":memory:";
    process.env.GENIUS_ACCESS_TOKEN = "fixture-only";
    process.env.ADMIN_JWT_SECRET = "fixture-admin-secret-not-for-production-12345";
    process.env.GUEST_IDENTITY_SECRET = "fixture-guest-secret-not-for-production-12345";
    process.env.ADMIN_PASSWORD = "fixture-admin-password";
    process.env.DISCORD_CLIENT_ID = "fixture";
    process.env.DISCORD_CLIENT_SECRET = "fixture";
    delete process.env.PUBLIC_ORIGIN;
    const songs = Array.from({length: 12}, (_,i) => ({
        id: 101+i, title: "Test Track "+(i+1), artists: [{id:1,name:"Fixture Artist"}],
        album: {id:1,name:"Fixture Album"}, lyrics: Array.from({length:50},(_,j)=>"word"+(i+1)+"_"+j).join(" "),
        deezerId:101+i, releaseDate:"2020-01-01"
    }));
    const byId = id => songs.find(s=>s.id===Number(id));
    const fakeGenius = {
        getAllSongs: async()=>songs, getAllCachedSongs:()=>songs,
        getSongCacheEntry:byId, getSongById:async id=>byId(id),
        getWordArray:async id=>byId(id)?.lyrics.split(" "),
        searchCachedSongsByName:async q=>require('../utils/songSearch').searchSongs(songs,q,10),
        resolveDeezerPreview:async id=>"/fixture-audio.wav?id="+id,
        isArtistSong:(_a,id)=>!!byId(id), flushSongCache:()=>{}
    };
    const mock = (path,exports) => {
        const id=require.resolve(path);
        assert(!require.cache[id], "fixture must run before app modules load");
        require.cache[id]={id,filename:id,loaded:true,exports};
    };
    mock("../utils/genius", fakeGenius);
    mock("../src/songPicker", {
        pickSong: async (_id,options={})=>{
            const song=songs.find(s=>!options.usedSongs?.has(s.id));
            return song ? {song,moreSongInfo:song}:null;
        },
        autoPickDaily:async (_id,date,db)=>db.insertDailyIfAbsent({date,songID:101,wordIndex:0}),
        parseRecentParam:v=>String(v||'').split(',').map(x=>x.trim()).filter(x=>/^\d{1,12}$/.test(x))
    });
    const {createApp}=require("../index");
    const db=require("../utils/db");
    const state=require("../src/state"); state.otsochodziId=1;
    const {dayKey}=require("../public/calendar");
    db.upsertDaily({date:dayKey(),songID:101,wordIndex:0});
    const discord=require("../src/discord");
    discord.fetchUser=async (_req,code)=>({id: code==="other"?"12345678902":"12345678901",name:"FixtureDiscord",username:"FixtureDiscord"});
    const app=createApp();
    const failNextReveal=new Set();
    const server=http.createServer((req,res)=>{
        const guest=String(req.headers.cookie||"").match(/(?:^|;\s*)czs_guest_v2=([^;]+)/)?.[1];
        if(req.method==="POST"&&req.url==="/fixture-fail-next-daily-reveal"){
            if(!guest){res.writeHead(400);return res.end()}
            failNextReveal.add(guest);res.writeHead(204);return res.end();
        }
        if(req.method==="POST"&&req.url==="/api/daily/reveal"&&failNextReveal.delete(guest)){
            res.writeHead(503,{"Content-Type":"application/json","Cache-Control":"no-store"});return res.end(JSON.stringify({error:"fixture network failure"}));
        }
        if(req.url?.startsWith("/fixture-audio.wav")){
            const samples=8000*30, buf=Buffer.alloc(44+samples*2);
            buf.write("RIFF",0);buf.writeUInt32LE(buf.length-8,4);buf.write("WAVEfmt ",8);
            buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);
            buf.writeUInt32LE(8000,24);buf.writeUInt32LE(16000,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);
            buf.write("data",36);buf.writeUInt32LE(samples*2,40);
            res.writeHead(200,{"Content-Type":"audio/wav","Content-Length":buf.length});res.end(buf);return;
        }
        app(req,res);
    });
    const duels=require("../src/duels");
    duels.restoreRooms();
    return {server,db,duels,day:dayKey(),songs};
}
module.exports={fixture};
if(require.main===module){
    const f=fixture();
    f.server.listen(Number(process.env.FIXTURE_PORT||4173),"127.0.0.1",()=>console.log("fixture listening "+f.server.address().port));
    process.on("SIGTERM",()=>{f.duels.suspendAll();f.server.close(()=>{f.db.raw.close();process.exit(0)});});
}
