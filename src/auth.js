// ── Player accounts: passwords, cookie sessions, request identity ──
// No external deps: scrypt from node:crypto, a tiny cookie parser, opaque
// random session tokens (only their SHA-256 is stored server-side).
const crypto = require("crypto");
const { isProd } = require("./config");
const { s } = require("../utils/social");
const { createGuest, readGuest } = require("./identityProof");
const guestSecret = () => process.env.GUEST_IDENTITY_SECRET || process.env.ADMIN_JWT_SECRET;
const GUEST_COOKIE = "czs_guest_v2";

const COOKIE = "czs_sess";
const SESSION_MS = 90 * 24 * 3600 * 1000;
const TOUCH_EVERY_MS = 3600 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

const USERNAME_RE = /^[\p{L}\p{N}_.-]{3,20}$/u;
const RESERVED = new Set(["admin", "administrator", "moderator", "mod", "root", "system", "cotsozanuta", "otsochodzi", "gosc", "gość", "anonim", "null", "undefined"]);

function validateUsername(name) {
    const u = String(name || "").trim();
    if (!USERNAME_RE.test(u)) return { error: "Nick: 3–20 znaków (litery, cyfry, _ . -)" };
    if (RESERVED.has(u.toLowerCase())) return { error: "Ten nick jest zarezerwowany" };
    return { value: u };
}
function validatePassword(pw) {
    const p = String(pw || "");
    if (p.length < 6) return { error: "Hasło musi mieć co najmniej 6 znaków" };
    if (p.length > 128) return { error: "Hasło jest za długie" };
    return { value: p };
}

function scryptAsync(pw, salt, keylen, opts) {
    return new Promise((resolve, reject) =>
        crypto.scrypt(pw, salt, keylen, opts, (err, key) => err ? reject(err) : resolve(key)));
}
async function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    const key = await scryptAsync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
    return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}
async function verifyPassword(pw, stored) {
    const parts = String(stored || "").split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const [, N, r, p, saltB64, keyB64] = parts;
    const expected = Buffer.from(keyB64, "base64");
    const key = await scryptAsync(pw, Buffer.from(saltB64, "base64"), expected.length, { N: +N, r: +r, p: +p });
    return crypto.timingSafeEqual(key, expected);
}
// Burn comparable CPU on unknown usernames so timing doesn't reveal which exist.
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");

const sha256 = (t) => crypto.createHash("sha256").update(t).digest("hex");

function parseCookies(header) {
    const out = {};
    if (!header) return out;
    for (const part of header.split(";")) {
        const i = part.indexOf("=");
        if (i < 0) continue;
        const k = part.slice(0, i).trim();
        if (!k || k in out) continue;
        try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* malformed */ }
    }
    return out;
}

function setSessionCookie(res, token, maxAgeMs) {
    const attrs = [`${COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
    if (isProd) attrs.push("Secure");
    res.append("Set-Cookie", attrs.join("; "));
}

function createSession(res, userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    const now = Date.now();
    s.insertSession.run(sha256(token), userId, now, now + SESSION_MS);
    setSessionCookie(res, token, SESSION_MS);
    return token;
}
function destroySession(req, res) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) s.deleteSession.run(sha256(token));
    setSessionCookie(res, "", 0);
}
// Revoke every other session of a user (password change).
function revokeOtherSessions(req, userId) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    s.deleteUserSess.run(userId, token ? sha256(token) : "");
}

// Global middleware: sets req.user = { id, username, createdAt } or null, and
// req.uid = the anonymous browser id from X-User-Id (analytics / guest key).
function rotateGuest(req, res) {
    const guest = createGuest(guestSecret());
    req.uid = guest.id;
    res.append("Set-Cookie", [GUEST_COOKIE + "=" + guest.token, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=31536000", ...(isProd ? ["Secure"] : [])].join("; "));
    res.setHeader("Cache-Control", "private, no-store");
    // Route-specific cache headers must not make a newly issued cookie cacheable.
    if (!res.guestCacheGuard) {
        res.guestCacheGuard = true;
        const writeHead = res.writeHead;
        res.writeHead = function (...args) {
            this.setHeader("Cache-Control", "private, no-store");
            return writeHead.apply(this, args);
        };
    }
}
function attachUser(req, res, next) {
    req.user = null;
    const cookies = parseCookies(req.headers.cookie);
    // Never use a caller-supplied analytics header as proof of identity.
    req.uid = readGuest(cookies[GUEST_COOKIE], guestSecret());
    if (!req.uid) rotateGuest(req, res);
    const token = cookies[COOKIE];
    if (!token || token.length > 100) return next();
    try {
        const row = s.sessionUser.get(sha256(token));
        if (row && row.expires_at > Date.now()) {
            req.user = { id: row.id, username: row.username, createdAt: row.created_at };
            if (!row.last_seen || Date.now() - row.last_seen > TOUCH_EVERY_MS) s.touchUser.run(Date.now(), row.id);
        }
    } catch { /* treat as logged out */ }
    next();
}

function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Musisz być zalogowany", needLogin: true });
    next();
}

// Stable key for "one result per player" tables: account, else browser id.
function playerKey(req) {
    if (req.user) return "u:" + req.user.id;
    if (req.uid) return "g:" + req.uid;
    return null;
}

// Name shown on boards: the account's nick, or a guest name that must not
// impersonate a registered player.
function resolveDisplayName(req, rawName) {
    if (req.user) return { name: req.user.username, userId: req.user.id };
    const name = String(rawName || "").replace(/[<>&"'`]/g, "").trim().slice(0, 32);
    if (!name) return { error: "Podaj nick" };
    if (s.userByNameLc.get(name.toLowerCase())) return { error: "Ten nick należy do zarejestrowanego gracza — zaloguj się", taken: true };
    return { name, userId: null };
}

module.exports = {
    resolveDisplayName,
    validateUsername, validatePassword, hashPassword, verifyPassword, DUMMY_HASH,
    createSession, destroySession, revokeOtherSessions,
    attachUser, requireUser, playerKey, parseCookies, rotateGuest,
};
