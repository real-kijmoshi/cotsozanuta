const express = require("express");
const db = require("../../utils/db");
const { db: sdb, s, today, seasonOf } = require("../../utils/social");
const { rankedSessions, runIsOver, saveSession } = require("../rankedSessions");
const { resolveDisplayName } = require("../auth");
const { ownsSession } = require("../rankedLifecycle");
const achievements = require("../achievements");
const { leaderboardLimiter, leaderboardGetLimiter } = require("../rateLimiters");

const router = express.Router();

router.get("/monthly", leaderboardGetLimiter, (req, res) => {
    try {
        res.setHeader("Cache-Control", "public, max-age=300");
        const mode = db.normalizeMode(req.query.mode);
        const gameType = db.normalizeGameType(req.query.gameType);
        const data = db.getRankedByMonth(mode, gameType);
        res.json(data.map(r => ({
            month: r.month,
            submissions: r.submissions,
            avgScore: Math.round((r.avgScore || 0) * 10) / 10,
            topScore: r.topScore || 0,
        })));
    } catch (e) {
        res.status(500).json({ error: "Failed to fetch monthly leaderboard" });
    }
});

// Monthly season board: best run per player within the month.
router.get("/season", leaderboardGetLimiter, (req, res) => {
    try {
        const mode = db.normalizeMode(req.query.mode);
        const gameType = db.normalizeGameType(req.query.gameType);
        const season = /^\d{4}-\d{2}$/.test(String(req.query.season || "")) ? req.query.season : seasonOf();
        const limitParam = parseInt(req.query.limit, 10);
        const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : 20;
        res.setHeader("Cache-Control", "public, max-age=30");
        res.json({
            season,
            current: seasonOf(),
            seasons: s.seasonList.all().map(r => r.season),
            board: s.seasonTop.all(season, mode, gameType, limit).map(r => ({ ...r, verified: !!r.verified })),
        });
    } catch (e) {
        res.status(500).json({ error: "Failed to read season" });
    }
});

// Personal rank is independent of the public top-N response and never cached.
router.get("/personal", leaderboardGetLimiter, (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const mode = db.normalizeMode(req.query.mode), gameType = db.normalizeGameType(req.query.gameType);
    if (req.query.view === "season") {
        const season = /^\d{4}-\d{2}$/.test(String(req.query.season || "")) ? req.query.season : seasonOf();
        const id = req.user?.id || null;
        const row = s.seasonPersonal.get(season, mode, gameType, id, id, req.uid);
        return res.json({ me: row.best == null ? null : { best: row.best, runs: row.runs, rank: s.seasonRankOf.get(season, mode, gameType, row.best).rank } });
    }
    const row = req.user ? s.lbByAccount.get(mode, gameType, req.user.id) : s.lbByGuestDevice.get(mode, gameType, req.uid);
    res.json({ me: row ? { best: row.score, rank: s.lbRank.get(mode, gameType, row.score).rank } : null });
});

router.get("/", leaderboardGetLimiter, (req, res) => {
    try {
        const mode = db.normalizeMode(req.query.mode);
        const gameType = db.normalizeGameType(req.query.gameType);
        const limitParam = parseInt(req.query.limit, 10);
        const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 20;
        res.setHeader("Cache-Control", "public, max-age=30");
        res.json(s.lbTop.all(mode, gameType, limit).map(r => ({ ...r, verified: !!r.verified })));
    } catch (e) {
        res.status(500).json({ error: "Failed to read leaderboard" });
    }
});

// Keeps one best per account (or per guest name) on the all-time board, logs
// the run for the season board, and returns the all-time rank.
const submitScore = sdb.transaction(({ name, userId, uid, score, mode, gameType, session }) => {
    const date = today();
    s.insertRun.run(userId, name, mode, gameType, score, seasonOf(date), Date.now(), userId ? null : uid);
    const row = userId ? s.lbByAccount.get(mode, gameType, userId) : s.lbByGuestDevice.get(mode, gameType, uid);
    let best = score;
    if (!row) s.lbInsert.run(name, score, date, uid, mode, gameType, userId);
    else if (score > row.score) s.lbUpdate.run(score, date, name, row.id);
    else { best = row.score; s.lbRename.run(name, row.id); }
    // Query limits keep responses bounded without deleting historical scores.
    const result = { rank: s.lbRank.get(mode, gameType, best).rank, best, name, mode, gameType, score, achievements: [] };
    saveSession({ ...session, submitted: true, finished: true, accountId: userId || session.accountId, receipt: result });
    return result;
});

// ── Leaderboard submit: requires a valid, finished server-side session ──
router.post("/", leaderboardLimiter, (req, res) => {
    const { sessionId } = req.body || {};
    if (!sessionId) return res.status(400).json({ error: "Missing sessionId" });

    const session = rankedSessions.get(String(sessionId));
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    if (session.abandoned) return res.status(409).json({ error: "Run was abandoned" });
    if (session.challenge) return res.status(400).json({ error: "Wyniki wyzwań nie trafiają do rankingu" });
    if (!runIsOver(session)) return res.status(400).json({ error: "Game not finished yet" });
    // Single-use token: prevent re-submitting the same session
    if (session.submitted) return session.receipt ? res.json(session.receipt) : res.status(409).json({ error: "Score already submitted" });

    const who = resolveDisplayName(req, req.body.name);
    if (who.error) return res.status(who.taken ? 409 : 400).json({ error: who.error });

    session.submitted = true;
    session.finished  = true;
    const gameType = session.gameType || "tekst";
    try {
        const { rank, best } = submitScore({
            name: who.name, userId: who.userId, uid: req.uid, score: session.score, mode: session.mode, gameType, session,
        });
        session.receipt = { rank, best, name: who.name, mode: session.mode, gameType, score: session.score, achievements: [] };
        if (who.userId) session.accountId = who.userId;
        try {
            if (who.userId) session.receipt.achievements = achievements.check(who.userId, { ranked: { mode: session.mode, score: session.score } });
        } catch (e) { console.error("[leaderboard] achievements:", e.message); }
        saveSession(session);
        return res.json(session.receipt);
    } catch (e) {
        if (!session.receipt) session.submitted = false;
        console.error("[leaderboard] submit:", e.message);
        res.status(500).json({ error: "Failed to save score" });
    }
});

module.exports = router;
