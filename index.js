// Requiring ./src/config first loads .env before any module reads process.env.
const { PORT, TRUST_PROXY, isProd, PUBLIC_DIR, VIEWS_DIR } = require("./src/config");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const compression = require("compression");

const log = require("./utils/logger")("server");
const genius = require("./utils/genius");
const db = require("./utils/db");
const { startSessionCleanup } = require("./src/rankedSessions");
const { runWarmup } = require("./src/warmup");
const { createWarmupServer } = require("./src/warmupServer");

const pagesRouter       = require("./src/routes/pages");
const adminRouter       = require("./src/routes/admin");
const gameRouter        = require("./src/routes/game");
const contentRouter     = require("./src/routes/content");
const statsRouter       = require("./src/routes/stats");
const rankedRouter      = require("./src/routes/ranked");
const leaderboardRouter = require("./src/routes/leaderboard");
const authRouter        = require("./src/routes/auth");
const dailyRouter       = require("./src/routes/daily");
const challengesRouter  = require("./src/routes/challenges");
const leaguesRouter     = require("./src/routes/leagues");
const usersRouter       = require("./src/routes/users");
const duelsRouter       = require("./src/routes/duels");
const { attachUser }    = require("./src/auth");
const { allowsWrite } = require("./src/middleware/csrf");

function createApp() {
  const app = express();
  // Only non-executable JSON-LD and the standalone maintenance template remain inline.
  const inlineHashes = ["index.html", "scheduled-maintenance.html"].flatMap(file => {
    const source = fs.readFileSync(path.join(VIEWS_DIR, file), "utf8");
    return [...source.matchAll(/<script(?: type="application\/ld\+json")?>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + crypto.createHash("sha256").update(m[1]).digest("base64") + "'");
  });
  app.set('trust proxy', TRUST_PROXY);

  // ── Request ID ────────────────────────────────────────────
  app.use((req, res, next) => {
    req.receivedAt=Date.now();
    req.id = req.headers['x-request-id'] || crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });

  app.use(compression());
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc:    ["'self'"],
        scriptSrc:     ["'self'", ...inlineHashes],
        scriptSrcAttr: ["'none'"],
        styleSrc:      ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc:       ["'self'", "https://fonts.gstatic.com"],
        imgSrc:        ["'self'", "data:", "https:"],
        mediaSrc:      ["'self'", "https://*.dzcdn.net"],  // Deezer preview MP3s for audio-guess mode
        connectSrc:    ["'self'"],
        frameSrc:      ["'none'"],
        objectSrc:     ["'none'"],
        baseUri:       ["'self'"],
        formAction:    ["'self'"],
        frameAncestors:["'none'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
  }));
  app.use(express.json({ limit: "200kb" })); // sign-up may carry local daily history

  // ── CSRF: validate Origin/Referer on state-changing requests ──
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (!allowsWrite({ origin: req.headers.origin, referer: req.headers.referer,
      fetchSite: req.headers['sec-fetch-site'], protocol: req.protocol, host: req.headers.host,
      publicOrigin: process.env.PUBLIC_ORIGIN })) {
      return res.status(403).json({ error: 'CSRF rejected' });
    }
    next();
  });

  app.use("/images", express.static(path.join(PUBLIC_DIR, "images"), { maxAge: "7d", etag: true, lastModified: true }));
  app.use(express.static(PUBLIC_DIR, { etag: true, lastModified: true }));

  // ── Health check ────────────────────────────────────────────
  app.get("/health", (_req, res) => {
    try {
      db.ping();
      res.json({ status: "ok", db: "ok", uptime: process.uptime() | 0 });
    } catch {
      res.status(503).json({ status: "error", db: "error" });
    }
  });

  // Player identity (cookie session + anonymous browser id) for every route below.
  app.use(attachUser);
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/auth/") || req.path.startsWith("/api/duels/") || req.path.startsWith("/api/admin/") || req.path.startsWith("/api/ranked/") || req.path.startsWith("/api/daily/")) res.setHeader("Cache-Control", "private, no-store");
    next();
  });

  app.use("/", pagesRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/game", gameRouter);
  app.use("/api/daily-stats", statsRouter);
  app.use("/api/ranked", rankedRouter);
  app.use("/api/leaderboard", leaderboardRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/daily", dailyRouter);
  app.use("/api/challenges", challengesRouter);
  app.use("/api/leagues", leaguesRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/duels", duelsRouter);
  app.use("/api", contentRouter);

  app.use((req, res) => { res.status(404).sendFile("404.html", { root: VIEWS_DIR }); });

  // ── Global error handler ────────────────────────────────────
  app.use((err, req, res, _next) => {
    log.error("unhandled route error", { path: req.path, err: err.message });
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

async function boot() {
  require("./src/audioClip").checkEncoder();
  // ── Phase 1: start warmup server ──────────────────────────────
  const { server: warmupSrv, broadcast } = createWarmupServer();
  warmupSrv.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      log.error(`Port ${PORT} in use — old process still running? Killing...`);
      process.exit(1);
    }
  });
  await new Promise((resolve, reject) => {
    warmupSrv.listen(PORT, () => {
      log.info(`Warmup server on port ${PORT}`);
      resolve();
    });
    warmupSrv.once('error', reject);
  });

  // ── Phase 2: run warmup ───────────────────────────────────────
  const ok = await runWarmup(broadcast);

  // ── Phase 3: let clients receive the "ready" event ────────────
  // broadcast() writes to SSE buffers, but closeAllConnections() would
  // destroy the sockets before the data reaches the client.  Wait a
  // moment so the browser gets the "ready" event and starts polling,
  // THEN tear down the warmup server (the client detects the teardown
  // via a failed fetch and reloads into the real server).
  await new Promise(r => setTimeout(r, 500));

  // ── Phase 4: force-kill warmup server ─────────────────────────
  await new Promise((resolve) => {
    warmupSrv.closeAllConnections?.();
    warmupSrv.close(() => resolve());
    setTimeout(resolve, 2000).unref();
  });
  log.info("Warmup server closed");

  if (!ok) {
    log.error("Warmup failed, exiting");
    process.exit(1);
  }

  // ── Phase 4: start real server on same port ───────────────────
  startSessionCleanup();
  const app = createApp();
  require("./src/duels").restoreRooms();
  const server = app.listen(PORT, () => {
    log.info(`Server is running on port ${PORT}`);
  });

  function shutdown(signal) {
    log.info(`${signal} received — shutting down gracefully`);
    require("./src/duels").suspendAll();
    genius.flushSongCache();
    server.close(() => { log.info("HTTP server closed"); process.exit(signal === "SIGTERM" || signal === "SIGINT" ? 0 : 1); });
    setTimeout(() => { log.error("Forced exit"); process.exit(1); }, 10_000).unref();
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT",  () => shutdown("SIGINT"));
  process.on("uncaughtException", (err) => { log.error("uncaughtException:", err); shutdown("uncaughtException"); });
  process.on("unhandledRejection", (r) => { log.error("unhandledRejection:", r); shutdown("unhandledRejection"); });
}

if (require.main === module) {
  boot().catch((err) => {
    log.error("boot failed:", err);
    process.exit(1);
  });
}

module.exports = { createApp };
