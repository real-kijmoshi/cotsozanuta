// ── /api/daily — server-authoritative daily game ──────────────────
// The client never receives the answer up front. Words are handed out one
// reveal at a time, guesses are checked here, and the play (reveals, timing,
// outcome) is stored per player — that's what makes the daily ranking fair.
//
//   POST /start   { date, type }            → current state (resumes)
//   POST /reveal  { date, type, count }     → next word(s) / fragment
//   POST /guess   { date, type, guessId }   → verdict (+ song & rank when solved)
//   POST /giveup  { date, type }            → song
//   GET  /leaderboard?date=&type=&limit=    → daily ranking (accounts only)
//   GET  /history                           → own plays (calendar), login required
const express = require("express");
const { validDay } = require("../../public/calendar");
const { makeDailyFinisher } = require("../dailyPersistence");
const genius = require("../../utils/genius");
const base = require("../../utils/db");
const { s, today } = require("../../utils/social");
const state = require("../state");
const auth = require("../auth");
const achievements = require("../achievements");
const { autoPickDaily } = require("../songPicker");
const { dailyActionLimiter, publicGetLimiter } = require("../rateLimiters");

const router = express.Router();
const { STEPS, sendClip, prewarm } = require("../audioClip");
const audioUrl=(date,step)=>"/api/daily/audio?date="+encodeURIComponent(date)+"&step="+step;

const AUDIO_STEPS = STEPS.length; // server-owned fragment policy
const MAX_WRONG = 25;       // brute-force guard: then the play is closed as a give-up
const MAX_REVEAL_BATCH = 3; // "słowa naraz" setting

const isHeader = (w) => /^\[/.test(w);
const normType = (t) => (t === "audio" ? "audio" : "tekst");

async function resolveDaily(date) {
    if (!validDay(date)) return { status: 400, error: "Invalid date format" };
    const t = today();
    if (date > t) return { status: 400, error: "Date cannot be in the future" };
    let entry = base.getDailyByDate(date);
    if (!entry && date === t && state.otsochodziId) entry = await autoPickDaily(state.otsochodziId, date, base);
    if (!entry) return { status: 404, error: "No game found for this date" };
    const info = await genius.getSongById(entry.songID);
    if (!info) return { status: 500, error: "Song unavailable" };
    const words = info.lyrics ? info.lyrics.split(/\s+/).filter(Boolean) : [];
    return { entry, info, words };
}

// The first `count` non-header words from the daily's start index.
function visibleWords(words, start, count) {
    const out = [];
    for (let i = start; i < words.length && out.length < count; i++) if (!isHeader(words[i])) out.push(words[i]);
    return out;
}
function songPayload(entry, info) {
    return {
        songId: entry.songID,
        title: info.title,
        cover: info.cover || null,
        artists: info.artists || [],
        featured: info.featured || [],
    };
}

function resultPayload(play, userId) {
    if (!play.outcome) return null;
    const words = play.revealed + 1;
    const durationMs = play.finished_at && play.started_at ? play.finished_at - play.started_at : null;
    const ranked = !!(userId && play.on_time);
    let rank = null, total = null;
    if (ranked && play.outcome === "correct") {
        rank = s.dailyRankOf.get(play.date, play.game_type, play.revealed, play.revealed, durationMs).rank;
        total = s.dailyCount.get(play.date, play.game_type).n;
    }
    return {
        outcome: play.outcome, words, durationMs, ranked, rank, total,
        points: play.outcome === "correct" ? Math.max(1, 10 - play.revealed) : 0,
    };
}

// Loads (or creates) this player's play for date × type.
async function loadPlay(req, res, { create }) {
    const key = auth.playerKey(req);
    if (!key) { res.status(400).json({ error: "Missing player id" }); return null; }
    const date = String(req.body?.date || "");
    const type = normType(req.body?.type);
    const d = await resolveDaily(date);
    if (d.error) { res.status(d.status).json({ error: d.error }); return null; }
    let deezer = null;
    if (type === "audio") {
        deezer = await genius.resolveDeezerPreview(d.info.deezerId);
        if (!deezer) { res.status(404).json({ error: "Piosenka dzienna nie ma dostępnego audio", noAudio: true }); return null; }
    } else if (!d.words.length) {
        res.status(404).json({ error: "Brak tekstu dla tej piosenki" }); return null;
    }
    const currentEntry = base.getDailyByDate(date);
    if (!currentEntry || currentEntry.songID !== d.entry.songID || currentEntry.wordIndex !== d.entry.wordIndex) {
        res.status(409).json({ error: "Daily changed — reload" }); return null;
    }
    let play = s.getPlay.get(key, date, type);
    if (play?.imported) {
        // Preserve the historical row, but remove it from the playable namespace.
        if (create) s.archiveImportedPlay.run("i:" + play.user_id + ":" + play.id, play.id);
        play = null;
    }
    if (play && play.song_id && play.song_id !== d.entry.songID) {
        res.status(409).json({ error: "Daily changed — previous result preserved" }); return null;
    }
    if (!play && create) {
        try {
            s.insertPlay.run(key, req.user ? req.user.id : null, date, type, d.entry.songID, Date.now(), date === today() ? 1 : 0);
        } catch { /* concurrent insert — re-read below */ }
        play = s.getPlay.get(key, date, type);
    }
    if (!play) { res.status(409).json({ error: "Najpierw rozpocznij grę" }); return null; }
    return { ...d, play, type, date, deezer };
}

function statePayload(ctx, userId) {
    const { play, entry, info, words, type, deezer } = ctx;
    const out = {
        date: ctx.date, type,
        state: play.outcome || "playing",
        revealed: play.revealed,
        hints: { album: info.album?.name, releaseDate: info.releaseDate },
    };
    if (type === "audio") out.deezer = audioUrl(ctx.date,play.outcome?7:play.revealed);
    else {
        out.words = visibleWords(words, entry.wordIndex, play.revealed + 1);
        out.wordCount = words.length;
    }
    if (play.outcome) {
        out.song = songPayload(entry, info);
        out.result = resultPayload(play, userId);
    }
    return out;
}

const persistFinish = makeDailyFinisher(base.raw, s, base.addStat);
const finish = (ctx, outcome) => {
    const result = persistFinish(ctx.play.id, outcome);
    ctx.play = result.play;
    return result.changed;
};

router.post("/start", dailyActionLimiter, async (req, res) => {
    try {
        const ctx = await loadPlay(req, res, { create: true });
        if (!ctx) return;
        res.json(statePayload(ctx, req.user?.id));
    } catch (e) {
        console.error("[daily] start:", e.message);
        res.status(500).json({ error: "Failed to start daily" });
    }
});

router.get("/audio", dailyActionLimiter, async (req,res)=>{
    try{
        const key=auth.playerKey(req),date=String(req.query.date||""),step=Number(req.query.step);
        if(!key||!validDay(date)||!Number.isInteger(step)||step<0||step>7)return res.status(400).json({error:"Invalid audio request"});
        const play=s.getPlay.get(key,date,"audio");
        if(!play||play.imported||step>(play.outcome?7:play.revealed))return res.status(403).json({error:"Audio fragment locked"});
        const daily=await resolveDaily(date);
        if(daily.error||play.song_id!==daily.entry.songID)return res.status(404).json({error:"Audio unavailable"});
        const source=await genius.resolveDeezerPreview(daily.info.deezerId);
        if(step===0)prewarm(source,STEPS.slice(1));
        return await sendClip(req,res,source,step===7?30000:STEPS[step]);
    }catch(e){return res.status(503).json({error:"Audio unavailable"})}
});

router.post("/reveal", dailyActionLimiter, async (req, res) => {
    try {
        const ctx = await loadPlay(req, res, { create: false });
        if (!ctx) return;
        ctx.play = s.getPlayById.get(ctx.play.id);
        if (!ctx.play) return res.status(409).json({ error: "Daily play no longer exists" });
        const { play, type, words, entry } = ctx;
        if (play.outcome) return res.status(400).json({ error: "Gra zakończona" });
        if (type === "audio") {
            // Set a requested absolute target, not a relative increment. Retries after
            // lost responses must never consume a second hint.
            const target = req.body?.target;
            if (!Number.isInteger(target) || target < 1 || target >= AUDIO_STEPS)
                return res.status(400).json({ error: "Invalid audio reveal target" });
            if (target <= play.revealed) return res.json({ revealed: play.revealed, done: play.revealed >= AUDIO_STEPS - 1 });
            if (target !== play.revealed + 1) return res.status(409).json({ error: "Audio reveal out of sync", revealed: play.revealed });
            s.setRevealed.run(play.revealed + 1, play.id);
            return res.json({ revealed: play.revealed + 1 });
        }
        const expected=req.body?.expectedRevealed;
        // New clients retry with their original cursor. Legacy text clients keep
        // their existing count-based contract.
        if(expected!==undefined){
            if(!Number.isInteger(expected)||expected<0)return res.status(400).json({error:"Invalid reveal cursor"});
            if(expected!==play.revealed)return res.status(409).json({error:"Reveal out of sync",revealed:play.revealed,allWords:visibleWords(words,entry.wordIndex,play.revealed+1)});
        }
        const n = Math.max(1, Math.min(MAX_REVEAL_BATCH, parseInt(req.body?.count, 10) || 1));
        const shown = visibleWords(words, entry.wordIndex, play.revealed + 1 + n);
        const added = shown.length - (play.revealed + 1);
        if (added <= 0) return res.json({ revealed: play.revealed, words: [], done: true });
        s.setRevealed.run(play.revealed + added, play.id);
        res.json({ revealed: play.revealed + added, words: shown.slice(-added) });
    } catch (e) {
        console.error("[daily] reveal:", e.message);
        res.status(500).json({ error: "Failed to reveal" });
    }
});

router.post("/guess", dailyActionLimiter, async (req, res) => {
    try {
        const ctx = await loadPlay(req, res, { create: false });
        if (!ctx) return;
        ctx.play = s.getPlayById.get(ctx.play.id);
        if (!ctx.play) return res.status(409).json({ error: "Daily play no longer exists" });
        const { play, type, entry, info } = ctx;
        if (play.outcome) return res.json({ correct: play.outcome === "correct", closed: true, revealed: play.revealed, song: songPayload(entry, info), result: resultPayload(play, req.user?.id) });
        const guess = Number(req.body?.guessId);
        if (!Number.isInteger(guess) || guess <= 0) return res.status(400).json({ error: "Invalid guess" });

        if (guess !== entry.songID) {
            const wrong = play.wrong + 1;
            // Audio: a miss unlocks the next fragment (mirrors the client UX).
            const revealed = type === "audio" ? Math.min(AUDIO_STEPS - 1, play.revealed + 1) : play.revealed;
            s.setWrong.run(wrong, revealed, play.id);
            ctx.play = { ...play, wrong, revealed };
            if (wrong >= MAX_WRONG) {
                finish(ctx, "giveup");
                return res.json({ correct: false, closed: true, revealed, song: songPayload(entry, info), result: resultPayload(ctx.play, req.user?.id) });
            }
            return res.json({ correct: false, revealed, attemptsLeft: MAX_WRONG - wrong });
        }

        finish(ctx, "correct");
        const result = resultPayload(ctx.play, req.user?.id);
        const unlocked = req.user ? achievements.check(req.user.id, { daily: { rank: result.rank } }) : [];
        res.json({ correct: true, revealed: ctx.play.revealed, song: songPayload(entry, info), result, achievements: unlocked });
    } catch (e) {
        console.error("[daily] guess:", e.message);
        res.status(500).json({ error: "Failed to check guess" });
    }
});

router.post("/giveup", dailyActionLimiter, async (req, res) => {
    try {
        const ctx = await loadPlay(req, res, { create: false });
        if (!ctx) return;
        finish(ctx, "giveup");
        res.json({ song: songPayload(ctx.entry, ctx.info), result: resultPayload(ctx.play, req.user?.id) });
    } catch (e) {
        console.error("[daily] giveup:", e.message);
        res.status(500).json({ error: "Failed to give up" });
    }
});

router.get("/leaderboard", publicGetLimiter, (req, res) => {
    const date = validDay(req.query.date) ? req.query.date : today();
    if (date > today()) return res.status(400).json({ error: "Date cannot be in the future" });
    const type = normType(req.query.type);
    const lim = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20));
    try {
        const top = s.dailyTop.all(date, type, lim).map((r, i) => ({ rank: i + 1, ...r }));
        const total = s.dailyCount.get(date, type).n;
        let me = null;
        if (req.user) {
            const p = s.getPlay.get("u:" + req.user.id, date, type);
            if (p && p.outcome) me = { ...resultPayload(p, req.user.id), username: req.user.username };
        }
        // Response depends on the session cookie ("me") — never let a guest copy be reused after login.
        res.setHeader("Cache-Control", "private, no-cache");
        res.json({ date, type, total, top, me });
    } catch (e) {
        console.error("[daily] leaderboard:", e.message);
        res.status(500).json({ error: "Failed to read daily leaderboard" });
    }
});

router.get("/history", auth.requireUser, (req, res) => {
    res.setHeader("Cache-Control", "private, no-cache");
    res.json(s.userPlays.all(req.user.id).map(p => ({
        date: p.date, type: p.game_type, outcome: p.outcome, words: p.revealed + 1, ranked: !!p.on_time, imported: !!p.imported,
    })));
});

module.exports = router;
