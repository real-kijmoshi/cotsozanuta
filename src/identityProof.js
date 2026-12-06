const crypto = require("node:crypto");
function sign(value, secret, purpose) {
    if (!secret || secret.length < 32) throw new Error("Identity signing secret must have at least 32 characters");
    return crypto.createHmac("sha256", secret).update(purpose + ":" + value).digest("base64url");
}
function seal(value, secret, purpose) {
    const encoded = Buffer.from(JSON.stringify(value)).toString("base64url");
    return encoded + "." + sign(encoded, secret, purpose);
}
function open(token, secret, purpose) {
    if (typeof token !== "string" || token.length > 2048) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const expected = Buffer.from(sign(parts[0], secret, purpose));
    const actual = Buffer.from(parts[1]);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    try { return JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); }
    catch { return null; }
}
function createGuest(secret) {
    const id = "v2_" + crypto.randomBytes(24).toString("hex");
    return { id, token: seal({ id }, secret, "guest") };
}
function readGuest(token, secret) {
    const p = open(token, secret, "guest");
    return typeof p?.id === "string" && /^v2_[a-f0-9]{48}$/.test(p.id) ? p.id : null;
}
module.exports = { seal, open, createGuest, readGuest };
