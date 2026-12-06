// ── /api/leagues — private leagues with friends ───────────────────
// Points come from on-time daily plays (tekst + audio): 1 word → 10 pts …
// 10+ words → 1 pt. Standings: today's results, rolling 7 days, this month.
const express = require("express");
const { shiftDay } = require("../../public/calendar");
const crypto = require("crypto");
const { db, s, today } = require("../../utils/social");
const { requireUser } = require("../auth");
const achievements = require("../achievements");
const { socialLimiter, socialWriteLimiter } = require("../rateLimiters");

const router = express.Router();
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const MAX_LEAGUES_PER_USER = 20;
const MAX_MEMBERS = 100;

function newCode() {
    for (let i = 0; i < 5; i++) {
        const code = Array.from(crypto.randomBytes(6), b => ALPHABET[b % ALPHABET.length]).join("");
        if (!s.leagueByCode.get(code)) return code;
    }
    throw new Error("could not allocate league code");
}
const normCode = (c) => String(c || "").trim().toUpperCase().slice(0, 12);
const daysAgo = (n) => shiftDay(today(), -n);

router.get("/", requireUser, (req, res) => {
    res.setHeader("Cache-Control", "private, no-cache");
    res.json(s.myLeagues.all(req.user.id, req.user.id).map(l => ({ ...l, owner: !!l.owner })));
});

router.post("/", socialWriteLimiter, requireUser, (req, res) => {
    const name = String(req.body?.name || "").replace(/[<>&"'`]/g, "").trim().slice(0, 40);
    if (name.length < 2) return res.status(400).json({ error: "Nazwa ligi: co najmniej 2 znaki" });
    if (s.countMyLeagues.get(req.user.id).n >= MAX_LEAGUES_PER_USER) return res.status(400).json({ error: "Możesz należeć maksymalnie do " + MAX_LEAGUES_PER_USER + " lig" });
    const code = newCode();
    db.transaction(() => {
        const id = s.insertLeague.run(name, code, req.user.id, Date.now()).lastInsertRowid;
        s.joinLeague.run(id, req.user.id, Date.now());
    })();
    res.json({ code, achievements: achievements.check(req.user.id, { league: true }) });
});

router.post("/join", socialWriteLimiter, requireUser, (req, res) => {
    const l = s.leagueByCode.get(normCode(req.body?.code));
    if (!l) return res.status(404).json({ error: "Nie ma ligi o takim kodzie" });
    if (s.isMember.get(l.id, req.user.id)) return res.json({ code: l.code, already: true });
    if (l.members >= MAX_MEMBERS) return res.status(400).json({ error: "Liga jest pełna" });
    if (s.countMyLeagues.get(req.user.id).n >= MAX_LEAGUES_PER_USER) return res.status(400).json({ error: "Możesz należeć maksymalnie do " + MAX_LEAGUES_PER_USER + " lig" });
    s.joinLeague.run(l.id, req.user.id, Date.now());
    res.json({ code: l.code, achievements: achievements.check(req.user.id, { league: true }) });
});

// Leaving a populated league transfers ownership to the longest-standing other member.
router.post("/:code/leave", socialWriteLimiter, requireUser, (req, res) => {
    const l = s.leagueByCode.get(normCode(req.params.code));
    if (!l) return res.status(404).json({ error: "Nie ma takiej ligi" });
    if (!s.isMember.get(l.id, req.user.id)) return res.status(403).json({ error: "Nie należysz do ligi" });
    const result = db.transaction(() => {
        if (l.owner_id !== req.user.id) { s.leaveLeague.run(l.id, req.user.id); return { deleted: false }; }
        const successor = s.leagueSuccessor.get(l.id, req.user.id);
        if (!successor) { s.leagueDelete.run(l.id); return { deleted: true }; }
        s.leagueTransfer.run(successor.user_id, l.id, req.user.id);
        s.leaveLeague.run(l.id, req.user.id);
        return { deleted: false, transferred: true };
    })();
    res.json({ ok: true, ...result });
});

router.post("/:code/transfer", socialWriteLimiter, requireUser, (req, res) => {
    const l = s.leagueByCode.get(normCode(req.params.code));
    if (!l || l.owner_id !== req.user.id) return res.status(403).json({ error: "Tylko właściciel może przekazać ligę" });
    const target = s.userByNameLc.get(String(req.body?.username || "").trim().toLowerCase());
    if (!target || target.id === req.user.id || !s.isMember.get(l.id, target.id)) return res.status(400).json({ error: "Wybierz innego członka ligi" });
    s.leagueTransfer.run(target.id, l.id, req.user.id);
    res.json({ ok: true });
});

router.get("/:code", socialLimiter, (req, res) => {
    const l = s.leagueByCode.get(normCode(req.params.code));
    if (!l) return res.status(404).json({ error: "Nie ma ligi o takim kodzie" });
    res.setHeader("Cache-Control", "private, no-store");
    if (!req.user || !s.isMember.get(l.id, req.user.id)) {
        return res.json({ name: l.name, code: l.code, memberCount: l.members, isMember: false, isOwner: false, members: [] });
    }
    const t = today();
    const weekStart = daysAgo(6);
    const monthStart = t.slice(0, 8) + "01";
    const from = weekStart < monthStart ? weekStart : monthStart;
    const rows = s.leagueStandings.all(weekStart, monthStart, weekStart, from, l.id);
    const todayMap = new Map();
    for (const r of s.leagueToday.all(l.id, t)) {
        if (!todayMap.has(r.userId)) todayMap.set(r.userId, {});
        todayMap.get(r.userId)[r.game_type] = { outcome: r.outcome, words: r.words };
    }
    const members = rows.map(r => ({
        username: r.username,
        week: r.week, month: r.month, weekWins: r.weekWins,
        today: todayMap.get(r.userId) || {},
        owner: r.userId === l.owner_id,
        me: !!req.user && r.userId === req.user.id,
    })).sort((a, b) => b.week - a.week || b.month - a.month || a.username.localeCompare(b.username));
    res.setHeader("Cache-Control", "private, no-cache");
    res.json({
        name: l.name, code: l.code, createdAt: l.created_at, memberCount: l.members,
        isMember: !!req.user && members.some(m => m.me),
        isOwner: !!req.user && l.owner_id === req.user.id,
        members,
    });
});

module.exports = router;
