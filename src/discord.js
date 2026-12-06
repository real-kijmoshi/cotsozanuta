// ── Discord login (OAuth2 authorization-code flow, scope "identify") ──
// Configured through env:
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET  — from the Discord developer portal
//   DISCORD_REDIRECT_URI (optional)           — defaults to <this host>/api/auth/discord/callback;
//                                               must match a redirect registered in the portal
// Without the id/secret the feature is simply off (no button, routes answer 404).
const crypto = require("crypto");
const { isProd } = require("./config");
const { parseCookies, validateUsername } = require("./auth");
const { s } = require("../utils/social");
const { seal, open } = require("./identityProof");
const stateSecret = () => process.env.GUEST_IDENTITY_SECRET || process.env.ADMIN_JWT_SECRET;

const STATE_COOKIE = "czs_oauth";
const STATE_TTL_S = 600;

const cfg = () => ({
    id: process.env.DISCORD_CLIENT_ID || "",
    secret: process.env.DISCORD_CLIENT_SECRET || "",
    redirect: process.env.DISCORD_REDIRECT_URI || "",
    api: (process.env.DISCORD_API_BASE || "https://discord.com/api").replace(/\/$/, ""),
});
const enabled = () => { const c = cfg(); return !!(c.id && c.secret); };

const redirectUri = (req) => cfg().redirect || `${req.protocol}://${req.get("host")}/api/auth/discord/callback`;

// Only same-site paths are allowed as the post-login destination.
function safeNext(raw) {
    const n = String(raw || "/").split("#")[0];
    if (/[\\\u0000-\u001f\u007f]/.test(n)) return "/";
    return /^\/(?![\/\\])[^\s]{0,200}$/.test(n) ? n : "/";
}

function setStateCookie(res, value, maxAge) {
    const attrs = [`${STATE_COOKIE}=${value}`, "Path=/api/auth/discord", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
    if (isProd) attrs.push("Secure");
    res.append("Set-Cookie", attrs.join("; "));
}

// → URL to send the browser to; remembers state + destination in a short cookie.
function begin(req, res, { next, mode }) {
    const c = cfg();
    const state = crypto.randomBytes(18).toString("base64url");
    const payload = seal({ state, next: safeNext(next), mode: mode === "link" ? "link" : "login", account: req.user?.id || null, guest: req.uid, expires: Date.now() + STATE_TTL_S * 1000 }, stateSecret(), "oauth");
    s.purgeOAuthStates.run(Date.now());
    s.insertOAuthState.run(state, Date.now() + STATE_TTL_S * 1000);
    setStateCookie(res, payload, STATE_TTL_S);
    const q = new URLSearchParams({
        response_type: "code", client_id: c.id, scope: "identify", state,
        redirect_uri: redirectUri(req), prompt: "none",
    });
    return "https://discord.com/oauth2/authorize?" + q.toString();
}

// Reads and clears the state cookie; returns { next, mode } when `state` matches.
function consumeState(req, res, state) {
    const raw = parseCookies(req.headers.cookie)[STATE_COOKIE];
    setStateCookie(res, "", 0);
    if (!raw) return null;
    try {
        const p = open(raw, stateSecret(), "oauth");
        if (!p || p.expires < Date.now() || p.guest !== req.uid || (p.mode === "link" && (!req.user || p.account !== req.user.id))) return null;
        const a = Buffer.from(String(p.state || "")), b = Buffer.from(String(state || ""));
        if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
        if (!s.consumeOAuthState.run(p.state, Date.now()).changes) return null;
        return { next: safeNext(p.next), mode: p.mode === "link" ? "link" : "login", account: p.account };
    } catch { return null; }
}

// code → Discord user { id, name }
async function fetchUser(req, code) {
    const c = cfg();
    const tokenRes = await fetch(c.api + "/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
            client_id: c.id, client_secret: c.secret, grant_type: "authorization_code",
            code: String(code), redirect_uri: redirectUri(req),
        }),
        signal: AbortSignal.timeout(8000),
    });
    if (!tokenRes.ok) throw new Error("token exchange failed: " + tokenRes.status);
    const token = await tokenRes.json();
    const meRes = await fetch(c.api + "/users/@me", {
        headers: { Authorization: `${token.token_type || "Bearer"} ${token.access_token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
    });
    if (!meRes.ok) throw new Error("user fetch failed: " + meRes.status);
    const me = await meRes.json();
    if (!me || !/^\d{5,25}$/.test(String(me.id || ""))) throw new Error("bad user payload");
    return { id: String(me.id), name: String(me.global_name || me.username || "").slice(0, 64), username: String(me.username || "") };
}

// A free nick for a new account, derived from the Discord name.
function pickUsername(...candidates) {
    const clean = (v) => String(v || "").normalize("NFKC").replace(/[^\p{L}\p{N}_.-]/gu, "").slice(0, 20);
    let base = candidates.map(clean).find(v => v.length >= 3) || "gracz";
    const free = (n) => !validateUsername(n).error && !s.userByNameLc.get(n.toLowerCase());
    if (free(base)) return base;
    base = base.slice(0, 15);
    for (let i = 0; i < 20; i++) {
        const n = base + (i < 10 ? Math.floor(10 + Math.random() * 90) : Math.floor(1000 + Math.random() * 9000));
        if (free(n)) return n;
    }
    return "gracz" + crypto.randomBytes(4).toString("hex");
}

module.exports = { enabled, begin, consumeState, fetchUser, pickUsername, safeNext };
