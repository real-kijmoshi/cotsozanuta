// ── /api/duels — live 1 vs 1 ─────────────────────────────────────
//   POST /                { type, name? }          → { code, token }   private room (share the link)
//   POST /quick           { type, name? }          → { code, token }   join a waiting stranger or open a public room
//   POST /bot             { type, level, name? }   → { code, token }   practice match against a bot, starts at once
//   GET  /stats?watch=1                            → { online, waiting: {tekst, audio}, playing }
//   GET  /:code                                    → room preview (for the join screen)
//   POST /:code/join      { name? }                → { token }
//   GET  /:code/events                             → SSE: "state" snapshots, "miss", "achievements"
//   POST /:code/bot       { token, level }         fill the empty seat with a bot (nobody came)
//   POST /:code/ready     { token, ready }
//   POST /:code/guess     { token, guessId }
//   POST /:code/rematch   { token }
//   POST /:code/leave     { token }
const express = require("express");
const auth = require("../auth");
const genius = require("../../utils/genius");
const state = require("../state");
const duels = require("../duels");
const { socialLimiter, socialWriteLimiter, dailyActionLimiter } = require("../rateLimiters");

const router = express.Router();
const {STEPS,sendClip}=require("../audioClip");

const normType = (t) => (t === "tekst" ? "tekst" : "audio"); // audio is the default duel
const codeOf = (req) => String(req.params.code || "").toLowerCase().slice(0, 12);

// Who is joining: account nick, or a guest nick that isn't a registered one.
function identity(req, res) {
    const key = auth.playerKey(req);
    if (!key) { res.status(400).json({ error: "Missing player id" }); return null; }
    const raw = req.user ? null : (String(req.body?.name || "").trim() || "gość" + Math.floor(100 + Math.random() * 900));
    const who = auth.resolveDisplayName(req, raw);
    if (who.error) { res.status(who.taken ? 409 : 400).json({ error: who.error, taken: !!who.taken }); return null; }
    return { key, userId: who.userId, name: who.name };
}

function withPlayer(req, res) {
    const room = duels.rooms.get(codeOf(req));
    if (!room) { res.status(404).json({ error: "Pokój nie istnieje albo wygasł" }); return null; }
    const token = String(req.body?.token || "");
    const key = auth.playerKey(req);
    const idx = token ? duels.findPlayer(room, token)
        : req.method === "GET" ? room.players.findIndex(p => p.key === key && !p.gone) : -1;
    if (idx < 0 || !key || room.players[idx].key !== key || room.players[idx].gone) {
        res.status(403).json({ error: "Nie jesteś graczem w tym pokoju" }); return null;
    }
    return { room, idx };
}

function open(req, res, isPublic) {
    if (!state.otsochodziId) return res.status(503).json({ error: "Serwer się uruchamia, spróbuj za chwilę" });
    const who = identity(req, res);
    if (!who) return;
    const type = normType(req.body?.type);
    if (isPublic) {
        const waiting = duels.quickMatch(type, who.key);
        if (waiting) {
            const p = duels.addPlayer(waiting, who);
            if (p) return res.json({ code: waiting.code, token: p.token, matched: true });
        }
    }
    const room = duels.createRoom({ type, isPublic });
    if (!room) return res.status(503).json({ error: "Za dużo trwających pojedynków — spróbuj za chwilę" });
    const p = duels.addPlayer(room, who);
    res.json({ code: room.code, token: p.token, matched: false });
}

// Live counter. ?watch=1 marks the caller as present on the 1v1 screen (polled ~every 10 s).
router.get("/stats", socialLimiter, (req, res) => {
    const key = auth.playerKey(req);
    if (req.query.watch === "1") duels.touchViewer(key);
    else if (req.query.watch === "0") duels.dropViewer(key);
    res.setHeader("Cache-Control", "no-store");
    const st = duels.stats();
    res.json({ ...st, you: req.query.watch === "1" && !!key });
});

router.post("/", socialWriteLimiter, (req, res) => open(req, res, false));
router.post("/quick", socialWriteLimiter, (req, res) => open(req, res, true));
router.post("/bot", socialWriteLimiter, (req, res) => {
    if (!state.otsochodziId) return res.status(503).json({ error: "Serwer się uruchamia, spróbuj za chwilę" });
    const who = identity(req, res);
    if (!who) return;
    const room = duels.createRoom({ type: normType(req.body?.type), isPublic: false });
    if (!room) return res.status(503).json({ error: "Za dużo trwających pojedynków — spróbuj za chwilę" });
    const p = duels.addPlayer(room, who);
    const out = duels.addBot(room, String(req.body?.level || ""));
    if (out.error) { duels.destroy(room); return res.status(400).json(out); }
    res.json({ code: room.code, token: p.token, bot: true });
});

router.get("/:code", socialLimiter, (req, res) => {
    const room = duels.rooms.get(codeOf(req));
    if (!room) return res.status(404).json({ error: "Pokój nie istnieje albo wygasł" });
    const key = auth.playerKey(req);
    const mine = key ? room.players.find(p => p.key === key && !p.gone) : null;
    res.setHeader("Cache-Control", "no-store");
    res.json({
        code: room.code, type: room.type, status: room.status,
        players: room.players.map(p => ({ name: p.name, verified: !!p.userId })),
        full: room.players.length >= 2 && !mine,
        // Same device/account coming back (new tab, reload without storage).
        token: mine ? mine.token : null,
    });
});

router.post("/:code/join", socialWriteLimiter, (req, res) => {
    const room = duels.rooms.get(codeOf(req));
    if (!room) return res.status(404).json({ error: "Pokój nie istnieje albo wygasł" });
    const who = identity(req, res);
    if (!who) return;
    const p = duels.addPlayer(room, who);
    if (!p) return res.status(409).json({ error: room.status === "lobby" ? "Pokój jest pełny" : "Ten pojedynek już trwa" });
    res.json({ code: room.code, token: p.token });
});

router.get("/:code/audio",dailyActionLimiter,async(req,res)=>{
    const ctx=withPlayer(req,res);if(!ctx)return;
    const {room}=ctx,step=Number(req.query.step),roundNo=Number(req.query.roundNo);
    if(room.recovering||room.type!=="audio"||room.status!=="round"||!room.round||roundNo!==room.roundNo||req.query.matchId!==room.matchId)return res.status(409).json({error:"Stale audio round"});
    if(!Number.isInteger(step)||step<0||step>=STEPS.length||step>room.round.step)return res.status(403).json({error:"Audio fragment locked"});
    try{
        const source=await genius.resolveDeezerPreview(room.round.info.deezerId);
        if(room.status!=="round"||room.roundNo!==roundNo||room.matchId!==req.query.matchId)return res.status(409).json({error:"Stale audio round"});
        return await sendClip(req,res,source,STEPS[step]);
    }catch(e){return res.status(503).json({error:"Audio unavailable"})}
});
router.get("/:code/events", socialLimiter, (req, res) => {
    const ctx = withPlayer(req, res);
    if (!ctx) return;
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store, no-transform"); // no-transform: keeps compression out of the stream
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    res.write("retry: 2000\n\n");
    const detach = duels.attachStream(ctx.room, ctx.idx, res);
    req.on("close", detach);
});

const action = (fn) => (req, res) => {
    const ctx = withPlayer(req, res);
    if (!ctx) return;
    const out = fn(ctx.room, ctx.idx, req) || {};
    if (out.error) return res.status(400).json(out);
    res.json(out);
};

router.post("/:code/bot", dailyActionLimiter, action((room, idx, req) => duels.addBot(room, String(req.body?.level || ""))));
router.post("/:code/ready", dailyActionLimiter, action((room, idx, req) => duels.setReady(room, idx, req.body?.ready !== false)));
router.post("/:code/guess", dailyActionLimiter, action((room, idx, req) => {
    const id = Number(req.body?.guessId);
    if (!Number.isInteger(id) || id <= 0) return { error: "Invalid guess" };
    if (req.body?.roundNo !== room.roundNo) return { error: "Stale round" };
    // The opponent sees the missed title — take it from our catalogue, never from the client.
    const title = genius.getSongCacheEntry(id)?.title || "";
    return duels.guess(room, idx, id, title);
}));
router.post("/:code/rematch", dailyActionLimiter, action((room, idx) => duels.rematch(room, idx)));
router.post("/:code/leave", dailyActionLimiter, action((room, idx) => { duels.leave(room, idx); return {}; }));

module.exports = router;
