// ── /api/auth — register, login, logout, me, account management ──
const express = require("express");
const { validDay } = require("../../public/calendar");
const auth = require("../auth");
const discord = require("../discord");
const achievements = require("../achievements");
const { db, s, today } = require("../../utils/social");
const { loginLimiter, registerLimiter, socialLimiter } = require("../rateLimiters");

const router = express.Router();

// Carry a browser's anonymous history over to the account: its game results,
// its guest leaderboard bests, server-side guest daily plays and the daily
// history the browser kept in localStorage (imported as unranked plays).
const linkDevice = db.transaction((user, uid, history) => {
    const owner = uid ? s.deviceOwner.get(uid) : null;
    if (uid && (!owner || owner.user_id === user.id)) {
        s.linkDevice.run(user.id, uid);
        s.attachResults.run(user.id, uid);
        s.adoptGuestPlays.run("u:" + user.id, user.id, "g:" + uid);
        s.adoptRankedRuns.run(user.id, user.username, uid);
        s.adoptChallengeResults.run("u:" + user.id, user.id, user.username, "g:" + uid);
        for (const row of s.lbGuestRows.all(uid)) {
            const mine = s.lbByAccount.get(row.mode, row.game_type, user.id);
            if (!mine) s.lbAttach.run(user.id, user.username, row.id);
            else {
                if (row.score > mine.score) s.lbUpdate.run(row.score, today(), user.username, mine.id);
                s.lbDelete.run(row.id);
            }
        }
    }
    if ((!owner || owner.user_id === user.id) && Array.isArray(history)) {
        const t = today();
        for (const h of history.slice(0, 3000)) {
            if (!h || !validDay(h.date) || h.date > t) continue;
            if (h.outcome !== "correct" && h.outcome !== "giveup") continue;
            const gt = h.type === "audio" ? "audio" : "tekst";
            const rev = Math.max(0, Math.min(500, parseInt(h.revealCount, 10) || 0));
            const ts = Date.parse(h.date + "T12:00:00Z");
            // Imported records are display-only and must never impersonate a playable server row.
            if (h.date === t) continue;
            s.insertImported.run("i:" + user.id, user.id, h.date, gt, ts, ts, rev, h.outcome);
        }
    }
});

function publicUser(u) {
    return { id: u.id, username: u.username, createdAt: u.createdAt ?? u.created_at };
}
const hasPassword = (row) => !!row && String(row.pass_hash || "").startsWith("scrypt$");

router.get("/me", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let account = null;
    if (req.user) {
        const info = s.userAuthInfo.get(req.user.id);
        account = { hasPassword: hasPassword(info), discord: info && info.discord_id ? { name: info.discord_name || "" } : null };
    }
    res.json({ user: req.user ? publicUser(req.user) : null, account, providers: { discord: discord.enabled() } });
});

// ── Discord ──────────────────────────────────────────────────────
// GET /discord?next=/path&mode=login|link → Discord consent → /discord/callback
// → back to `next` with #auth=discord-login | discord-new | discord-linked | discord-error…
router.get("/discord", loginLimiter, (req, res) => {
    if (!discord.enabled()) return res.status(404).send("Discord login is not configured");
    res.redirect(302, discord.begin(req, res, { next: req.query.next, mode: req.query.mode }));
});

router.get("/discord/callback", loginLimiter, async (req, res) => {
    if (!discord.enabled()) return res.status(404).send("Discord login is not configured");
    const st = discord.consumeState(req, res, req.query.state);
    const back = (code) => res.redirect(302, (st ? st.next : "/") + "#auth=" + code);
    if (!st) return back("discord-error");
    if (req.query.error) return back("discord-cancel"); // user pressed "cancel" on Discord
    if (!req.query.code) return back("discord-error");
    try {
        const d = await discord.fetchUser(req, req.query.code);
        const owner = s.userByDiscord.get(d.id);
        if (req.user) {
            if (st.mode !== "link" || st.account !== req.user.id) return back("discord-error");
            // Logged in already → connect this Discord account to it.
            if (owner && owner.id !== req.user.id) return back("discord-taken");
            s.setDiscord.run(d.id, d.name, req.user.id);
            return back("discord-linked");
        }
        if (st.mode === "link") return back("discord-error"); // session expired mid-link
        if (owner) {
            s.setDiscord.run(d.id, d.name, owner.id); // keep the display name fresh
            auth.createSession(res, owner.id);
            return back("discord-login");
        }
        const now = Date.now();
        let id = null;
        for (let i = 0; i < 3 && !id; i++) {
            const name = discord.pickUsername(d.name, d.username);
            try { id = Number(s.insertUser.run(name, name.toLowerCase(), "", now, now).lastInsertRowid); }
            catch (e) { if (!String(e.message).includes("UNIQUE")) throw e; }
        }
        if (!id) return back("discord-error");
        s.setDiscord.run(d.id, d.name, id);
        auth.createSession(res, id);
        back("discord-new");
    } catch (e) {
        console.error("[auth] discord callback:", e.message);
        back("discord-error");
    }
});

router.post("/discord/unlink", loginLimiter, auth.requireUser, (req, res) => {
    const info = s.userAuthInfo.get(req.user.id);
    if (!hasPassword(info)) return res.status(400).json({ error: "Najpierw ustaw hasło — inaczej nie będzie jak się zalogować" });
    s.setDiscord.run(null, null, req.user.id);
    res.json({ ok: true });
});

// After a redirect login (Discord) the page posts the browser's guest history here.
router.post("/import", socialLimiter, auth.requireUser, (req, res) => {
    try {
        linkDevice(req.user, req.uid, req.body?.history);
        const unlocked = [
            ...achievements.check(req.user.id, { welcome: true }),
            ...achievements.check(req.user.id, { daily: {} }),
        ];
        res.json({ ok: true, achievements: unlocked });
    } catch (e) {
        console.error("[auth] import:", e.message);
        res.status(500).json({ error: "Nie udało się przenieść historii" });
    }
});

router.post("/register", registerLimiter, async (req, res) => {
    const name = auth.validateUsername(req.body?.username);
    if (name.error) return res.status(400).json({ error: name.error, field: "username" });
    const pw = auth.validatePassword(req.body?.password);
    if (pw.error) return res.status(400).json({ error: pw.error, field: "password" });
    if (s.userByNameLc.get(name.value.toLowerCase()))
        return res.status(409).json({ error: "Ten nick jest już zajęty", field: "username" });

    try {
        const hash = await auth.hashPassword(pw.value);
        const now = Date.now();
        let id;
        try {
            id = db.transaction(() => {
                const id = s.insertUser.run(name.value, name.value.toLowerCase(), hash, now, now).lastInsertRowid;
                linkDevice({ id: Number(id), username: name.value }, req.uid, req.body?.history);
                return id;
            })();
        } catch (e) {
            if (String(e.message).includes("UNIQUE")) return res.status(409).json({ error: "Ten nick jest już zajęty", field: "username" });
            throw e;
        }
        const user = { id: Number(id), username: name.value, createdAt: now };
        auth.createSession(res, user.id);
        const unlocked = [
            ...achievements.check(user.id, { welcome: true }),
            ...achievements.check(user.id, { daily: {} }),
        ];
        res.json({ user: publicUser(user), achievements: unlocked });
    } catch (e) {
        console.error("[auth] register failed:", e.message);
        res.status(500).json({ error: "Nie udało się założyć konta" });
    }
});

router.post("/login", loginLimiter, async (req, res) => {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!username || !password || password.length > 128) return res.status(400).json({ error: "Podaj nick i hasło" });
    try {
        const row = s.userByNameLc.get(username);
        const ok = await auth.verifyPassword(password, row ? row.pass_hash : auth.DUMMY_HASH);
        if (!row || !ok) return res.status(401).json({ error: "Nieprawidłowy nick lub hasło" });
        const user = { id: row.id, username: row.username, createdAt: row.created_at };
        const deviceOwner = s.deviceOwner.get(req.uid);
        if (deviceOwner && deviceOwner.user_id !== user.id) auth.rotateGuest(req, res);
        else linkDevice(user, req.uid, req.body?.history);
        auth.createSession(res, user.id);
        const unlocked = achievements.check(user.id, { daily: {} });
        res.json({ user: publicUser(user), achievements: unlocked });
    } catch (e) {
        console.error("[auth] login failed:", e.message);
        res.status(500).json({ error: "Nie udało się zalogować" });
    }
});

router.post("/logout", (req, res) => {
    auth.destroySession(req, res);
    auth.rotateGuest(req, res);
    res.json({ ok: true });
});

router.post("/password", loginLimiter, auth.requireUser, async (req, res) => {
    const pw = auth.validatePassword(req.body?.newPassword);
    if (pw.error) return res.status(400).json({ error: pw.error });
    const row = s.userByNameLc.get(req.user.username.toLowerCase());
    // Discord-only accounts set their first password without an old one.
    if (!row || (hasPassword(row) && !(await auth.verifyPassword(String(req.body?.oldPassword || "").slice(0, 128), row.pass_hash))))
        return res.status(401).json({ error: "Obecne hasło jest nieprawidłowe" });
    s.setPass.run(await auth.hashPassword(pw.value), req.user.id);
    auth.revokeOtherSessions(req, req.user.id);
    res.json({ ok: true });
});

// GDPR: delete the account. Ranked bests stay on the board as guest entries
// (anonymised to the nick only); everything personal cascades away.
router.post("/delete", loginLimiter, auth.requireUser, async (req, res) => {
    const row = s.userByNameLc.get(req.user.username.toLowerCase());
    if (!row) return res.status(401).json({ error: "Nieprawidłowe hasło" });
    if (hasPassword(row)) {
        if (!(await auth.verifyPassword(String(req.body?.password || "").slice(0, 128), row.pass_hash)))
            return res.status(401).json({ error: "Nieprawidłowe hasło" });
    } else if (String(req.body?.confirm || "").trim().toLowerCase() !== row.username.toLowerCase()) {
        // No password (Discord account): confirm by typing the nick.
        return res.status(401).json({ error: "Wpisz swój nick, żeby potwierdzić" });
    }
    db.transaction(() => {
        db.prepare("UPDATE leaderboard SET account_id = NULL, user_id = NULL WHERE account_id = ?").run(req.user.id);
        db.prepare("UPDATE game_results SET account_id = NULL WHERE account_id = ?").run(req.user.id);
        for (const l of s.leaguesOwned.all(req.user.id)) {
            const successor = s.leagueSuccessor.get(l.id, req.user.id);
            if (successor) s.leagueTransfer.run(successor.user_id, l.id, req.user.id);
        }
        s.deleteUser.run(req.user.id);
    })();
    auth.destroySession(req, res);
    auth.rotateGuest(req, res);
    res.json({ ok: true });
});

// Lightweight availability check for the sign-up form.
router.get("/available", socialLimiter, (req, res) => {
    const v = auth.validateUsername(req.query.username);
    if (v.error) return res.json({ available: false, error: v.error });
    res.json({ available: !s.userByNameLc.get(v.value.toLowerCase()) });
});

module.exports = router;
