// ── Ranked session store ─────────────────────────────────────
// Sessions expire after inactivity, cleaned up every 5 minutes.
const { raw } = require("../utils/db");
const { makeRankedStore } = require("./rankedStore");
const store = makeRankedStore(raw);
const TTL_MS = 24 * 60 * 60_000;
const MAX_SESSIONS = 10_000;

// Each ranked sub-mode has its own leaderboard (see utils/db.js RANKED_MODES).
//   sprint60/sprint180 — a fixed total window; score = songs guessed.
//   survival          — no total window; each song has its own time limit and a
//                        late/missed guess ends the run. score = streak length.
// maxScore is a hard anti-cheat ceiling (comfortably above realistic play).
const RANKED_MODES = {
    sprint60:  { kind: "sprint",   durationMs: 60_000,  maxScore: 40  },
    sprint180: { kind: "sprint",   durationMs: 180_000, maxScore: 120 },
    survival:  { kind: "survival", perSongMs:  30_000,  maxScore: 300 },
};
const DEFAULT_RANKED_MODE = "sprint60";

function rankedModeConfig(mode) { return Object.hasOwn(RANKED_MODES, mode) ? RANKED_MODES[mode] : RANKED_MODES[DEFAULT_RANKED_MODE]; }

// sessionId → session object.
const rankedSessions = new Map(store.restore(Date.now() - TTL_MS));
function saveSession(session) { store.save(session); }
function deadlineOf(session) {
    const cfg = rankedModeConfig(session.mode);
    if (cfg.kind === "survival") return session.issuedAt == null ? null : session.issuedAt + cfg.perSongMs;
    return session.startedAt == null ? null : session.startedAt + cfg.durationMs;
}
function rankedAudioUrl(session){return "/api/ranked/audio?sessionId="+encodeURIComponent(session.id)+"&roundId="+encodeURIComponent(session.roundId)+"&step="+(session.audioStep||0)}
function songResponse(session, payload, receivedAt=Date.now()) {
    const out={ ...payload, roundId: session.roundId, deadline: deadlineOf(session), serverReceivedAt:receivedAt, serverNow: Date.now(), score: session.score };
    if(session.gameType==="audio"){out.deezer=rankedAudioUrl(session);out.audioStep=session.audioStep||0;}
    return out;
}

function isAtCapacity() {
    let active = 0;
    for (const session of rankedSessions.values()) {
        if (!session.finished && !rankedTimeExpired(session) && ++active >= MAX_SESSIONS) return true;
    }
    return false;
}

// True when the time available to answer the CURRENT pending song has run out.
//   sprint*  — the whole-run window elapsed.
//   survival — the per-song window elapsed (only once a song is pending).
function rankedTimeExpired(session) {
    const deadline = deadlineOf(session);
    if (deadline != null) return Date.now() >= deadline;
    return Date.now() - (session.lastActivity || session.createdAt) >= 120_000;
}

// A run may be finalized (leaderboard / challenge submit) once it's over:
// sprints when the window has (nearly) elapsed or the server already flagged
// it finished; survival at any time — its score is fully server-authoritative
// and there's no early-submit advantage, so submitting simply ends the run.
function runIsOver(session) {
    const cfg = rankedModeConfig(session.mode);
    if (cfg.kind !== "sprint") return true;
    return session.finished || (deadlineOf(session) != null && Date.now() >= deadlineOf(session));
}

// Periodically evict idle sessions. Sprints finish within their window; survival
// can run long, so expire on inactivity (last song fetch / guess) rather than
// start time. Call once at startup.
function startSessionCleanup() {
    setInterval(() => {
        const cutoff = Date.now() - TTL_MS;
        store.purge(cutoff);
        for (const [id, s] of rankedSessions) {
            if ((s.lastActivity || s.createdAt || s.startedAt) < cutoff) rankedSessions.delete(id);
        }
    }, 5 * 60_000).unref();
}

module.exports = {
    RANKED_MODES,
    DEFAULT_RANKED_MODE,
    rankedSessions,
    rankedModeConfig,
    rankedTimeExpired,
    runIsOver,
    startSessionCleanup,
    isAtCapacity,
    MAX_SESSIONS,
    saveSession, deadlineOf, songResponse, rankedAudioUrl,
};
