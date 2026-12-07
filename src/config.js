// Central config & shared constants. Requiring this module also loads .env,
// so it must be the first require in the app entry point (index.js).
require("dotenv").config();
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const VIEWS_DIR = path.join(PUBLIC_DIR, "views");

// Song titles matching these are never eligible for gameplay (skits, remixes…).
const SKIP_PATTERNS = /\b(skit|interlude|acapella|remix|intro|outro|bonus|relacja|remaster)\b/i;

// ── Validate critical secrets at boot ─────────────────────────
const _REQUIRED = ["GENIUS_ACCESS_TOKEN"];
for (const key of _REQUIRED) {
    if (!process.env[key]) {
        console.error(`[CONFIG] ❌  ${key} is not set — the app cannot start without it. Add it to .env`);
        process.exit(1);
    }
}
const _INSECURE_PASSWORDS = new Set([
    "change_this_to_a_strong_random_password",
    "password",
    "admin",
    "changeme",
]);
if (process.env.ADMIN_PASSWORD && _INSECURE_PASSWORDS.has(process.env.ADMIN_PASSWORD)) {
    console.error("[CONFIG] ADMIN_PASSWORD is insecure or unchanged — set a strong random value in .env");
    if (process.env.NODE_ENV === "production") process.exit(1);
}
if (process.env.GUEST_IDENTITY_SECRET && process.env.GUEST_IDENTITY_SECRET.length < 32) {
    console.error("[CONFIG] GUEST_IDENTITY_SECRET must have at least 32 characters");
    process.exit(1);
}
if (!process.env.ADMIN_JWT_SECRET || process.env.ADMIN_JWT_SECRET.length < 32) {
    console.error("[CONFIG] ❌  ADMIN_JWT_SECRET is missing or too short (≥32 chars) — generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
    process.exit(1);
}

if (process.env.NODE_ENV === "production" && !process.env.GUEST_IDENTITY_SECRET) {
    // Not fatal: existing guest identities and Discord state are signed with the
    // ADMIN_JWT_SECRET fallback, so exiting here would log every player out.
    console.error("[CONFIG] GUEST_IDENTITY_SECRET is not set — guest identities fall back to ADMIN_JWT_SECRET, so rotating the admin secret would invalidate every player. Set GUEST_IDENTITY_SECRET to the current ADMIN_JWT_SECRET value first, then rotate ADMIN_JWT_SECRET separately.");
}

// Express "trust proxy": how many reverse-proxy hops sit in front of the app.
// Client IPs (and so every rate limiter) depend on this matching the real
// deployment: 1 = one proxy (nginx), 2 = Cloudflare + nginx, false = none.
// Also accepts a comma-separated list of trusted subnets, e.g. "loopback,10.0.0.0/8".
function parseTrustProxy(value) {
    if (value === undefined || value === "") return 1;
    const v = String(value).trim().toLowerCase();
    if (v === "true") return true;
    if (v === "false") return false;
    if (/^\d+$/.test(v)) return parseInt(v, 10);
    return String(value).split(",").map(s => s.trim()).filter(Boolean);
}

module.exports = {
    PORT: process.env.PORT || 3000,
    TRUST_PROXY: parseTrustProxy(process.env.TRUST_PROXY),
    parseTrustProxy,
    isProd: process.env.NODE_ENV === "production",
    ROOT,
    PUBLIC_DIR,
    VIEWS_DIR,
    SKIP_PATTERNS,
};
