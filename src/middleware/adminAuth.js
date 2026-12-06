const crypto=require("node:crypto");
const {raw}=require("../../utils/db");
const {parseCookies}=require("../auth");
const COOKIE="czs_admin_v2",TTL=12*60*60_000;
raw.exec("CREATE TABLE IF NOT EXISTS admin_sessions_v2 (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)");
const insert=raw.prepare("INSERT INTO admin_sessions_v2 VALUES (?,?)");
const lookup=raw.prepare("SELECT expires_at FROM admin_sessions_v2 WHERE token_hash=?");
const remove=raw.prepare("DELETE FROM admin_sessions_v2 WHERE token_hash=?");
const purge=raw.prepare("DELETE FROM admin_sessions_v2 WHERE expires_at<=?");
function timingSafeEqual(a,b){
    const hash=s=>crypto.createHash("sha256").update(String(s)).digest();
    return crypto.timingSafeEqual(hash(a),hash(b));
}
function tokenHash(token){
    return crypto.createHmac("sha256",process.env.ADMIN_JWT_SECRET).update("admin-v2\0"+process.env.ADMIN_PASSWORD+"\0"+token).digest("hex");
}
function cookie(req){const token=parseCookies(req.headers.cookie)[COOKIE];return typeof token==="string"&&/^[a-zA-Z0-9_-]{43}$/.test(token)?token:null}
function opts(){return {path:"/api/admin",httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production"}}
function revokeAdmin(req,res){
    const old=cookie(req);if(old&&process.env.ADMIN_PASSWORD)remove.run(tokenHash(old));
    res.clearCookie(COOKIE,opts());
}
function createAdmin(req,res){
    const old=cookie(req);if(old)remove.run(tokenHash(old));
    purge.run(Date.now());
    const token=crypto.randomBytes(32).toString("base64url");
    insert.run(tokenHash(token),Date.now()+TTL);
    res.cookie(COOKIE,token,{...opts(),maxAge:TTL});
}
function adminAuth(req,res,next){
    res.setHeader("Cache-Control","private, no-store");
    if(!process.env.ADMIN_PASSWORD)return res.status(503).json({error:"Admin unavailable"});
    const token=cookie(req);
    if(!token||!(lookup.get(tokenHash(token))?.expires_at>Date.now()))return res.status(401).json({error:"Unauthorized"});
    next();
}
module.exports={timingSafeEqual,adminAuth,createAdmin,revokeAdmin};
