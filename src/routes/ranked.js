const express = require("express");
const crypto = require("crypto");
const { ownsSession, consumePending } = require("../rankedLifecycle");
const db = require("../../utils/db");
const state = require("../state");
const { issueRankedSong } = require("../rankedIssue");
const { s: social } = require("../../utils/social");
const { getCountry } = require("../geo");
const {
    RANKED_MODES,
    DEFAULT_RANKED_MODE,
    rankedSessions,
    rankedModeConfig,
    rankedTimeExpired,
    isAtCapacity,
    saveSession, songResponse, rankedAudioUrl,
} = require("../rankedSessions");
const { rankedSongLimiter, rankedStartLimiter, rankedCorrectLimiter } = require("../rateLimiters");

const router = express.Router();
const genius=require("../../utils/genius");
const {STEPS,sendClip,prewarm}=require("../audioClip");
function audioSession(req,res,params){
    const session=rankedSessions.get(String(params.sessionId||""));
    if(!session||!ownsSession(session,req)) {res.status(403).json({error:"Not your session"});return null;}
    if(session.gameType!=="audio"||!session.pendingId||session.roundId!==params.roundId||session.finished||rankedTimeExpired(session)){
        res.status(409).json({error:"Stale audio round"});return null;
    }
    return session;
}
router.get("/audio", rankedSongLimiter, async(req,res)=>{
    const session=audioSession(req,res,req.query);if(!session)return;
    const step=Number(req.query.step);
    if(!Number.isInteger(step)||step<0||step>=(STEPS.length)||step>(session.audioStep||0))return res.status(403).json({error:"Audio fragment locked"});
    try{
        const info=await genius.getSongById(session.pendingId);
        const source=await genius.resolveDeezerPreview(info?.deezerId);
        if(session.roundId!==req.query.roundId||session.finished||!session.pendingId||rankedTimeExpired(session))return res.status(409).json({error:"Stale audio round"});
        if(step===0)prewarm(source,STEPS.slice(1));
        return await sendClip(req,res,source,STEPS[step]);
    }catch(e){return res.status(503).json({error:"Audio unavailable"})}
});
router.post("/audio/reveal",rankedCorrectLimiter,(req,res)=>{
    const session=audioSession(req,res,req.body||{});if(!session)return;
    const target=req.body.target,step=session.audioStep||0;
    if(!Number.isInteger(target)||target<1||target>=STEPS.length)return res.status(400).json({error:"Invalid audio reveal"});
    if(target>step+1)return res.status(409).json({error:"Audio reveal out of sync",revealed:step});
    if(target>step){session.audioStep=target;saveSession(session);}
    res.json({revealed:session.audioStep||0,deezer:rankedAudioUrl(session)});
});

// ── Ranked: get next song ───────────────────────────────────
// Self-contained replacement for /api/game/endless in ranked mode.
// Picks a song, registers it as pendingId on the session, and returns the
// same payload shape so the frontend needs no other endpoint for ranked play.
router.get("/song", rankedSongLimiter, async (req, res) => {
    if (!state.otsochodziId) return res.status(503).json({ error: "Server is initializing, try again shortly" });

    const { sessionId } = req.query;
    if (!sessionId) return res.status(400).json({ error: "Missing sessionId" });

    const session = rankedSessions.get(String(sessionId));
    if (!session)          return res.status(404).json({ error: "Session not found" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    if (session.finished)  return res.status(400).json({ error: "Session already finished" });

    if (rankedTimeExpired(session)) {
        session.finished = true;
        return res.status(400).json({ error: "Session expired" });
    }

    try {
        const payload = await issueRankedSong(session);
        if (!payload) return res.status(session.finished ? 400 : 503).json({ error: session.finished ? "Session expired" : "Song unavailable" });
        res.setHeader("Cache-Control", "no-store");
        res.json(songResponse(session, payload, req.receivedAt));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch ranked song" });
    }
});

// ── Ranked: start a session ──────────────────────────────────
router.post("/start", rankedStartLimiter, (req, res) => {
    if (isAtCapacity()) return res.status(503).json({ error: "Server is at session capacity, try again shortly" });
    if (!req.user && !req.uid) return res.status(400).json({ error: "Missing player id" });
    let mode = Object.hasOwn(RANKED_MODES, req.body?.mode) ? req.body.mode : DEFAULT_RANKED_MODE;
    let gameType = db.normalizeGameType(req.body?.gameType);
    // Challenge run: mode / game type come from the challenge itself.
    let challenge = null;
    if (req.body?.challenge) {
        const ch = social.challenge.get(String(req.body.challenge).slice(0, 16));
        if (!ch) return res.status(404).json({ error: "Wyzwanie nie istnieje" });
        mode = ch.mode; gameType = ch.game_type;
        challenge = { code: ch.code, idx: 0 };
    }
    const cfg  = rankedModeConfig(mode);
    // Repeated start requests from one player resume the same matching run.
    for (const existing of rankedSessions.values()) {
        if (!ownsSession(existing, req) || existing.finished || rankedTimeExpired(existing)) continue;
        if (existing.mode === mode && existing.gameType === gameType && (existing.challenge?.code || null) === (challenge?.code || null)) {
            return res.json({sessionId:existing.id,mode,gameType,challenge:challenge?.code || null,durationMs:cfg.durationMs || null,perSongMs:cfg.perSongMs || null,maxScore:cfg.maxScore,resumed:true});
        }
        existing.finished = true;
        existing.abandoned = true;
        saveSession(existing);
    }
    const sessionId = crypto.randomBytes(32).toString("hex");
    const now = Date.now();
    const session = {
        id: sessionId,
        mode,
        gameType,
        createdAt: now,
        startedAt: null,
        lastActivity: now,
        issuedAt:   null,
        score:      0,
        usedSongs:  new Set(),
        pendingId:  null,
        finished:   false,
        submitted:  false,
        issued:     [],           // song ids in issue order (→ challenges)
        challenge,                // { code, idx } for challenge runs
        accountId:  req.user ? req.user.id : null,
        guestUid: req.uid,
    };
    saveSession(session);
    rankedSessions.set(sessionId, session);
    // Log ranked game play (all sub-modes log as "ranked" — keeps analytics stable).
    const rankedUid = req.uid;
    db.logGamePlay("ranked", rankedUid, null, getCountry(req));
    res.json({ sessionId, mode, gameType, challenge: challenge ? challenge.code : null, durationMs: cfg.durationMs || null, perSongMs: cfg.perSongMs || null, maxScore: cfg.maxScore });
});

// ── Ranked: submit a guess ───────────────────────────────────
// The client sends the id of the song it THINKS is playing (picked from the
// autocomplete). The server compares it with the song it issued to this
// session — the client never learns the answer up front, so it can't simply
// echo it back. Wrong guesses per song are capped to stop brute-forcing the
// catalogue by submitting every id.
const MAX_WRONG_GUESSES = 8;
function actionResponse(session, req, res, response) {
    session.actions ||= [];
    session.actions.push({ id: req.body.actionId, roundId: req.body.roundId, response });
    if (session.actions.length > 32) session.actions.shift();
    saveSession(session);
    return res.json(response);
}

router.post("/correct", rankedCorrectLimiter, (req, res) => {
    const { sessionId } = req.body || {};
    const guess = req.body?.guessId ?? req.body?.songId;
    if (!sessionId || guess == null) return res.status(400).json({ error: "Missing fields" });

    const session = rankedSessions.get(String(sessionId));
    if (!session)          return res.status(404).json({ error: "Session not found" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    const previous = session.actions?.find(a => a.id === req.body?.actionId && a.roundId === req.body?.roundId);
    if (previous) return res.json(previous.response);
    if (session.finished) return res.status(400).json({ error: "Session already finished", expired: true, score: session.score });
    if (req.body?.roundId !== session.roundId || typeof req.body?.actionId !== "string" || req.body.actionId.length > 100) return res.status(409).json({ error: "Stale round — reload the current song" });
    const cfg = rankedModeConfig(session.mode);
    if (rankedTimeExpired(session)) {
        // Survival: a late guess ends the run outright.
        session.finished = true;
        return res.status(400).json({ error: "Session expired", expired: true, score: session.score });
    }

    const guessInt = Number(guess);
    if (!Number.isInteger(guessInt) || guessInt <= 0)
        return res.status(400).json({ error: "Invalid songId" });

    if (session.pendingId === null)
        return res.status(400).json({ error: "No pending song for this session" });

    session.lastActivity = Date.now();

    if (guessInt !== session.pendingId) {
        session.wrongGuesses = (session.wrongGuesses || 0) + 1;
        const attemptsLeft = Math.max(0, MAX_WRONG_GUESSES - session.wrongGuesses);
        if (cfg.kind === "survival") {
            session.finished = true;
            consumePending(session);
            return actionResponse(session, req, res, { correct: false, attemptsLeft: 0, score: session.score });
        }
        if (attemptsLeft === 0) consumePending(session);
        return actionResponse(session, req, res, { correct: false, attemptsLeft, score: session.score });
    }

    if (session.score >= cfg.maxScore) {
        session.finished = true;
        return actionResponse(session, req, res, { expired: true, score: session.score });
    }

    consumePending(session);
    session.score++;
    if (session.score >= cfg.maxScore) session.finished = true;
    actionResponse(session, req, res, { correct: true, score: session.score });
});

// Explicit sprint skip; retrying the song GET never advances the run.
router.post("/skip", rankedCorrectLimiter, (req, res) => {
    const session = rankedSessions.get(String(req.body?.sessionId || ""));
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    const previous = session.actions?.find(a => a.id === req.body?.actionId && a.roundId === req.body?.roundId);
    if (previous) return res.json(previous.response);
    if (req.body?.roundId !== session.roundId || typeof req.body?.actionId !== "string" || req.body.actionId.length > 100) return res.status(409).json({ error: "Stale round — reload the current song" });
    if (session.finished || rankedTimeExpired(session)) {
        session.finished = true;
        return res.status(400).json({ error: "Session expired", expired: true, score: session.score });
    }
    if (session.issuePromise) return res.status(409).json({ error: "Song still loading" });
    if (session.pendingId == null) return res.json({ ok: true, score: session.score });
    if (rankedModeConfig(session.mode).kind === "survival") session.finished = true;
    consumePending(session);
    actionResponse(session, req, res, { ok: true, score: session.score, finished: session.finished });
});

module.exports = router;
