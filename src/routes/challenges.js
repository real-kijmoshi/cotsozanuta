// ── /api/challenges — "wyzwij znajomego" ──────────────────────────
// After a ranked run the player turns it into a link. Everyone opening it
// plays the same songs in the same order and lands on a shared mini-board.
const express = require("express");
const crypto = require("crypto");
const { s } = require("../../utils/social");
const { rankedSessions, runIsOver } = require("../rankedSessions");
const { resolveDisplayName, playerKey } = require("../auth");
const { ownsSession } = require("../rankedLifecycle");
const achievements = require("../achievements");
const { socialLimiter, socialWriteLimiter } = require("../rateLimiters");

const router = express.Router();
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o/1/l/i

function newCode() {
    for (let attempt = 0; attempt < 5; attempt++) {
        const bytes = crypto.randomBytes(7);
        const code = Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join("");
        if (!s.challenge.get(code)) return code;
    }
    throw new Error("could not allocate challenge code");
}

function standings(code, req) {
    const ch = s.challenge.get(code);
    const me = playerKey(req);
    return {
        code: ch.code,
        mode: ch.mode,
        gameType: ch.game_type,
        creator: ch.creator_name,
        creatorScore: ch.creator_score,
        createdAt: ch.created_at,
        players: s.chResultCount.get(code).n,
        results: s.chResults.all(code).map(r => ({ name: r.name, score: r.score, verified: !!r.verified, me: !!me && r.player_key === me })),
    };
}

router.post("/", socialWriteLimiter, (req, res) => {
    const session = rankedSessions.get(String(req.body?.sessionId || ""));
    if (!session) return res.status(404).json({ error: "Sesja wygasła — zagraj ponownie" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    if (!runIsOver(session)) return res.status(400).json({ error: "Gra jeszcze trwa" });
    if (!session.issued.length) return res.status(400).json({ error: "Brak piosenek w tej rundzie" });
    if (session.createdChallenge) return res.json({ code: session.createdChallenge });

    const who = resolveDisplayName(req, req.body?.name);
    if (who.error) return res.status(who.taken ? 409 : 400).json({ error: who.error });

    try {
        session.finished = true;
        const code = newCode();
        const now = Date.now();
        s.insertChallenge.run(code, session.mode, session.gameType || "tekst", JSON.stringify(session.issued), who.userId, who.name, session.score, now);
        const key = playerKey(req) || "s:" + code;
        s.insertChResult.run(code, key, who.userId, who.name, session.score, now);
        session.createdChallenge = code;
        res.json({ code });
    } catch (e) {
        console.error("[challenges] create:", e.message);
        res.status(500).json({ error: "Nie udało się utworzyć wyzwania" });
    }
});

router.get("/:code", socialLimiter, (req, res) => {
    const code = String(req.params.code).slice(0, 16);
    if (!s.challenge.get(code)) return res.status(404).json({ error: "Wyzwanie nie istnieje" });
    res.setHeader("Cache-Control", "private, no-cache");
    res.json(standings(code, req));
});

router.post("/:code/result", socialWriteLimiter, (req, res) => {
    const code = String(req.params.code).slice(0, 16);
    const ch = s.challenge.get(code);
    if (!ch) return res.status(404).json({ error: "Wyzwanie nie istnieje" });
    const session = rankedSessions.get(String(req.body?.sessionId || ""));
    if (!session || !session.challenge || session.challenge.code !== code) return res.status(400).json({ error: "Nieprawidłowa sesja" });
    if (!ownsSession(session, req)) return res.status(403).json({ error: "Not your session" });
    if (!runIsOver(session)) return res.status(400).json({ error: "Gra jeszcze trwa" });
    if (session.submitted) return res.json({ ...standings(code, req), alreadySubmitted: true });

    const who = resolveDisplayName(req, req.body?.name);
    if (who.error) return res.status(who.taken ? 409 : 400).json({ error: who.error });

    session.submitted = true;
    session.finished = true;
    const key = playerKey(req) || "s:" + req.body.sessionId.slice(0, 24);
    // First attempt counts — replays can't farm a better score off a known list.
    const inserted = s.insertChResult.run(code, key, who.userId, who.name, session.score, Date.now()).changes > 0;
    const unlocked = who.userId && inserted ? achievements.check(who.userId, { challenge: true }) : [];
    res.json({
        ...standings(code, req),
        score: session.score,
        counted: inserted,
        beatCreator: session.score > ch.creator_score,
        achievements: unlocked,
    });
});

module.exports = router;
