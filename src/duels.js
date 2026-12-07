// ── Live 1 vs 1 duels ────────────────────────────────────────────
// Active matches are checkpointed in SQLite; one Node writer owns timers. Both players get the same song at the same moment, the server
// reveals words (or longer audio fragments) on a fixed clock, and the first
// correct guess takes the round. A miss locks you out for a moment.
//
// Clients follow a room over Server-Sent Events: every change pushes a full,
// per-player snapshot ("state"), plus small "miss" / "achievements" events.
const crypto = require("crypto");
const genius = require("../utils/genius");
const { s } = require("../utils/social");
const { raw } = require("../utils/db");
const { makeDuelStore } = require("./duelStore");
const store = makeDuelStore(raw);
const state = require("./state");
const achievements = require("./achievements");
const { pickSong } = require("./songPicker");
const duelBot = require("./duelBot");
const { prewarm, STEPS: AUDIO_STEPS, STEP_AT: AUDIO_STEP_AT } = require("./audioClip");

const CFG = {
    target: 3,              // first to 3 rounds
    maxRounds: 9,           // hard stop → higher score wins (or draw)
    countdownMs: 3000,
    betweenMs: 4500,
    lockMs: 2500,           // after a wrong guess
    graceMs: 20000,         // disconnect grace before forfeit / leaving the lobby
    tekst: { stepMs: 3000, steps: 10, limitMs: 40000 },
    // Audio plays the song from the start without gaps: each longer fragment
    // unlocks just before the previous one runs out, so the player hears one
    // continuous take while the server still only hands out what has played.
    audio: { stepMs: 6000, steps: 7, limitMs: 30000, stepAt: AUDIO_STEP_AT },
    maxRooms: 500,
    maxStreamsPerPlayer: 3,
    lobbyTtlMs: 15 * 60000,
    idleTtlMs: 30 * 60000,
};

const rooms = new Map();
const viewers = new Map(); // playerKey → last seen on the 1v1 start screen (presence for the counter)
const VIEWER_TTL_MS = 30000;

const newCode = () => {
    const abc = "abcdefghjkmnpqrstuvwxyz23456789";
    for (;;) {
        let c = "";
        for (const b of crypto.randomBytes(6)) c += abc[b % abc.length];
        if (!rooms.has(c)) return c;
    }
};

function lyricWords(lyrics) {
    return String(lyrics || "").replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean);
}

// ── snapshot / push ──────────────────────────────────────────────
function snapshot(room, idx) {
    const r = room.round;
    const now = Date.now();
    const out = {
        code: room.code,
        type: room.type,
        public: room.public,
        status: room.status,
        you: idx,
        target: CFG.target,
        maxRounds: CFG.maxRounds,
        now: room.recovering ? room.recoveryAt : now,
        recovering: !!room.recovering,
        players: room.players.map(p => ({
            name: p.name, verified: !!p.userId, score: p.score, bot: p.bot || null,
            connected: !!p.bot || p.streams.size > 0, ready: p.ready, rematch: p.rematch, gone: !!p.gone,
        })),
        countdownEndsAt: room.status === "countdown" ? room.phaseEndsAt : null,
        nextAt: room.status === "between" ? room.phaseEndsAt : null,
        roundNo: room.roundNo,
        vsBot: !!room.vsBot,
        last: room.last,
        result: room.result,
    };
    if (r && room.status === "round" && !room.recovering) {
        const cfg = CFG[room.type];
        out.round = {
            step: r.step,
            steps: cfg.steps,
            stepMs: cfg.stepMs,
            startedAt: r.startedAt,
            endsAt: r.startedAt + cfg.limitMs,
            lockedUntil: room.players[idx] ? room.players[idx].lockedUntil : 0,
        };
        if (room.type === "audio") { out.round.clipMs = AUDIO_STEPS[r.step]; out.round.fullMs = AUDIO_STEPS[AUDIO_STEPS.length - 1]; }
        if (room.type === "audio") out.round.deezer = "/api/duels/"+room.code+"/audio?roundNo="+room.roundNo+"&matchId="+encodeURIComponent(room.matchId)+"&step="+r.step;
        else out.round.words = r.words.slice(0, r.step + 1);
    }
    return out;
}

function send(res, event, data) {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* closed */ }
}

function push(room) {
    room.lastActivity = Date.now();
    if (!room.recovering) store.save(room);
    room.players.forEach((p, i) => {
        if (!p.streams.size) return;
        const snap = snapshot(room, i);
        for (const res of p.streams) send(res, "state", snap);
    });
}
function pushEvent(room, event, data) {
    for (const p of room.players) for (const res of p.streams) send(res, event, data);
}

// ── room lifecycle ───────────────────────────────────────────────
function clearTimer(room) { if (room.timer) { clearTimeout(room.timer); room.timer = null; } clearBot(room); }
function at(room, ms, fn) { if (room.timer) clearTimeout(room.timer); room.timer = setTimeout(fn, ms); }

function createRoom({ type, isPublic }) {
    if (rooms.size >= CFG.maxRooms) return null;
    const room = {
        code: newCode(), type: type === "audio" ? "audio" : "tekst", public: !!isPublic,
        status: "lobby", players: [], round: null, roundNo: 0, last: null, result: null,
        used: new Set(), timer: null, phaseEndsAt: null, next: null,
        createdAt: Date.now(), lastActivity: Date.now(),
    };
    rooms.set(room.code, room);
    return room;
}

function addPlayer(room, { key, userId, name }) {
    const existing = room.players.find(p => p.key === key && !p.gone);
    if (existing) return existing;
    if (room.players.length >= 2 || room.status !== "lobby") return null;
    const p = {
        token: crypto.randomBytes(18).toString("hex"), key, userId: userId || null, name,
        score: 0, ready: false, rematch: false, lockedUntil: 0, streams: new Set(), dcTimer: null, gone: false,
    };
    room.players.push(p);
    // Second player in → both have to press "gotowy".
    push(room);
    return p;
}

function findPlayer(room, token) {
    if (!room || !token) return -1;
    return room.players.findIndex(p => p.token === token);
}

function destroy(room, {preserve=false} = {}) {
    if (!preserve) store.remove(room.code);
    rooms.delete(room.code); // detach callbacks must not schedule forfeits
    if (room.recoveryTimer) clearTimeout(room.recoveryTimer);
    clearTimer(room);
    for (const p of room.players) {
        if (p.dcTimer) clearTimeout(p.dcTimer);
        for (const res of p.streams) { try { res.end(); } catch { /* ignore */ } }
    }
}

function suspendAll() {
    for (const room of rooms.values()) destroy(room,{preserve:true});
}

function restoreRooms() {
    for (const room of store.restore(Date.now()-CFG.idleTtlMs,CFG.maxRooms)) {
        if (rooms.has(room.code) || !room.players.length) continue;
        rooms.set(room.code,room);
        if(room.pendingCompletion)persistCompletion(room);
        if (!["countdown","round","between"].includes(room.status)) continue;
        room.recovering=true;
        room.recoveryTimer=setTimeout(()=>{
            if (!room.recovering || rooms.get(room.code)!==room) return;
            room.recovering=false;
            finish(room,{error:"Nie udało się wznowić pojedynku po restarcie"});
        },60000);
    }
}

function resumeRecovered(room) {
    if (!room.recovering || !room.players.every(p=>p.bot||p.streams.size>0)) return;
    clearTimeout(room.recoveryTimer);room.recoveryTimer=null;
    const shift=Math.max(0,Date.now()-room.recoveryAt);
    room.recovering=false;
    if (room.phaseEndsAt) room.phaseEndsAt+=shift;
    if (room.round) room.round.startedAt+=shift;
    for(const p of room.players) if(p.lockedUntil>0) p.lockedUntil+=shift;
    if (room.status==="round") { scheduleStep(room); planBot(room); }
    else {prefetch(room);at(room,Math.max(0,room.phaseEndsAt-Date.now()),()=>startRound(room));}
}

function quickMatch(type, key) {
    for (const room of rooms.values()) {
        if (room.public && room.type === type && room.status === "lobby" && room.players.length === 1
            && room.players[0].key !== key && room.players[0].streams.size > 0) return room;
    }
    return null;
}

// ── match flow ───────────────────────────────────────────────────
function prefetch(room) {
    const requireAudio = room.type === "audio";
    room.next = (async () => {
        for (let i = 0; i < 4; i++) {
            const picked = await pickSong(state.otsochodziId, { usedSongs: room.used, requireAudio });
            if (!picked) return null;
            const info = picked.moreSongInfo;
            if (requireAudio) {
                const deezer = await genius.resolveDeezerPreview(info.deezerId);
                if (!deezer) { room.used.add(picked.song.id); continue; }
                prewarm(deezer, AUDIO_STEPS);
                return { songId: picked.song.id, info };
            }
            const words = lyricWords(info.lyrics);
            if (words.length < 12) { room.used.add(picked.song.id); continue; }
            const start = Math.floor(Math.random() * (words.length - 11));
            return { songId: picked.song.id, info, words: words.slice(start, start + CFG.tekst.steps) };
        }
        return null;
    })().catch(e => { console.error("[duels] pick:", e.message); return null; });
}

function startMatch(room) {
    room.players.forEach(p => { p.score = 0; p.ready = false; p.rematch = false; p.lockedUntil = 0; });
    room.roundNo = 0; room.last = null; room.result = null;
    room.matchId = crypto.randomUUID();
    room.status = "countdown";
    room.phaseEndsAt = Date.now() + CFG.countdownMs;
    prefetch(room);
    at(room, CFG.countdownMs, () => startRound(room));
    push(room);
}

async function startRound(room) {
    if (rooms.get(room.code)!==room || room.status === "done") return;
    const pick = room.next ? await room.next : null;
    room.next = null;
    if (rooms.get(room.code)!==room || room.status === "done") return;
    if (!pick) return finish(room, { error: "Nie udało się wylosować piosenki" });
    room.used.add(pick.songId);
    room.roundNo++;
    room.players.forEach(p => { p.lockedUntil = 0; });
    room.round = { ...pick, step: 0, startedAt: Date.now() };
    room.status = "round";
    scheduleStep(room);
    planBot(room);
    push(room);
}

function scheduleStep(room) {
    const cfg = CFG[room.type];
    const r = room.round;
    const nextStepAt = r.startedAt + duelBot.stepStart(cfg, r.step + 1);
    const endAt = r.startedAt + cfg.limitMs;
    if (r.step + 1 < cfg.steps && nextStepAt < endAt) {
        at(room, Math.max(0, nextStepAt - Date.now()), () => { r.step++; scheduleStep(room); push(room); });
    } else {
        at(room, Math.max(0, endAt - Date.now()), () => endRound(room, -1));
    }
}

function songCard(r) {
    return {
        songId: r.songId, title: r.info.title, cover: r.info.cover || null,
        artists: r.info.artists || [], featured: r.info.featured || [],
    };
}

function endRound(room, winnerIdx) {
    const r = room.round;
    if (!r || room.status !== "round") return;
    clearTimer(room);
    if (winnerIdx >= 0) room.players[winnerIdx].score++;
    room.last = {
        n: room.roundNo, winner: winnerIdx, song: songCard(r),
        ms: winnerIdx >= 0 ? Date.now() - r.startedAt : null, step: r.step,
    };
    room.round = null;
    const top = Math.max(...room.players.map(p => p.score));
    if (top >= CFG.target || room.roundNo >= CFG.maxRounds) return finish(room, {});
    room.status = "between";
    room.phaseEndsAt = Date.now() + CFG.betweenMs;
    prefetch(room);
    at(room, CFG.betweenMs, () => startRound(room));
    push(room);
}

function finish(room, { forfeitBy = -1, error = null }) {
    if (room.status === "done") return;
    if (room.recoveryTimer) clearTimeout(room.recoveryTimer);
    room.recovering=false;
    clearTimer(room);
    room.round = null;
    room.next = null;
    room.status = "done";
    const [a, b] = room.players;
    let winner;
    if (forfeitBy >= 0) winner = forfeitBy === 0 ? 1 : 0;
    else winner = !b || a.score === b.score ? -1 : a.score > b.score ? 0 : 1;
    room.result = { winner, forfeit: forfeitBy >= 0, error };
    if (room.vsBot) {
        room.result.practice = true; // bot matches never reach rankings or achievements
        for (const p of room.players) if (p.bot) p.rematch = true;
    } else if (a && b && !error && (room.roundNo > 0 || forfeitBy >= 0)) {
        room.pendingCompletion={winner,forfeitBy,finishedAt:Date.now()};
        room.result.saving=true;
        store.save(room); // persist retryable intent before trying the result insert
        persistCompletion(room);
    }
    push(room);
}

function persistCompletion(room){
    const receipt=room.pendingCompletion;
    if(!receipt)return true;
    const [a,b]=room.players;
    try{
        const inserted=raw.transaction(()=>{
            const inserted=s.insertDuel.run(room.code,room.type,a.userId,a.name,a.score,b.userId,b.name,b.score,
                receipt.winner+1,receipt.forfeitBy>=0?1:0,room.roundNo,receipt.finishedAt,room.matchId);
            room.pendingCompletion=null;room.result.saving=false;
            store.save(room);
            return inserted.changes;
        })();
        if(inserted&&receipt.winner>=0){
            try{
                const w=room.players[receipt.winner],l=room.players[1-receipt.winner];
                if(w.userId){const unlocked=achievements.check(w.userId,{duel:{clean:w.score>=CFG.target&&l.score===0}});if(unlocked.length)for(const res of w.streams)send(res,"achievements",unlocked)}
            }catch(e){console.error("[duels] achievements",e.message)}
        }
        return true;
    }catch(e){room.pendingCompletion=receipt;room.result.saving=true;console.error("[duels] result retry",e.message);return false}
}

// ── bot opponent ─────────────────────────────────────────────────
function clearBot(room) {
    if (room.botTimers) for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = null;
}

// Fill an empty seat with a bot and start right away.
function addBot(room, level) {
    if (room.status !== "lobby" || room.players.length !== 1 || room.players[0].gone) return { error: "Ten pokój nie czeka na rywala" };
    const lv = duelBot.normLevel(level);
    room.players.push({
        token: crypto.randomBytes(18).toString("hex"), key: "bot:" + room.code, userId: null,
        name: duelBot.LEVELS[lv].name, bot: lv,
        score: 0, ready: true, rematch: false, lockedUntil: 0, streams: new Set(), dcTimer: null, gone: false,
    });
    room.vsBot = true;
    room.public = false; // nobody else can join a bot match
    startMatch(room);
    return {};
}

function wrongTitle(room) {
    const ids = [...state.songHealth.keys()].filter(id => id !== room.round.songId && !room.used.has(id));
    for (let i = 0; i < 6 && ids.length; i++) {
        const id = ids[Math.floor(Math.random() * ids.length)];
        const title = genius.getSongCacheEntry(id)?.title || state.songHealth.get(id)?.title;
        if (title) return { id, title };
    }
    return null;
}

function planBot(room) {
    clearBot(room);
    const bi = room.players.findIndex(p => p.bot);
    const r = room.round;
    if (bi < 0 || room.status !== "round" || !r || room.recovering) return;
    const me = room.players[bi], opp = room.players[1 - bi];
    const cfg = CFG[room.type];
    if (!r.botPlan) r.botPlan = duelBot.plan({ level: me.bot, cfg, lockMs: CFG.lockMs, lead: me.score - (opp ? opp.score : 0) });
    const elapsed = Date.now() - r.startedAt;
    const timers = room.botTimers = [];
    const later = (atMs, fn) => { if (atMs > elapsed) timers.push(setTimeout(fn, atMs - elapsed)); };
    const live = () => rooms.get(room.code) === room && room.round === r && room.status === "round" && !room.recovering;
    const typing = (atMs) => later(atMs - 900, () => { if (live()) pushEvent(room, "typing", { p: bi }); });
    for (const m of r.botPlan.misses) {
        typing(m);
        later(m, () => { if (!live()) return; const w = wrongTitle(room); if (w) guess(room, bi, w.id, w.title); });
    }
    if (r.botPlan.hitAt != null) {
        typing(r.botPlan.hitAt);
        later(r.botPlan.hitAt, () => { if (live()) guess(room, bi, r.songId, ""); });
    }
}

// ── player actions ───────────────────────────────────────────────
function setReady(room, idx, ready) {
    if (room.status !== "lobby") return { error: "Mecz już trwa" };
    room.players[idx].ready = !!ready;
    if (room.players.length === 2 && room.players.every(p => p.ready)) startMatch(room);
    else push(room);
    return {};
}

function guess(room, idx, guessId, guessTitle) {
    if (room.recovering) return { error: "Oczekiwanie na wznowienie pojedynku" };
    if (room.status !== "round" || !room.round) return { error: "Runda nie trwa" };
    const p = room.players[idx];
    const now = Date.now();
    if (now >= room.round.startedAt + CFG[room.type].limitMs) return { error: "Runda zakończona" };
    if (p.lockedUntil > now) return { locked: true, lockedUntil: p.lockedUntil };
    if (guessId === room.round.songId) { endRound(room, idx); return { correct: true }; }
    p.lockedUntil = now + CFG.lockMs;
    pushEvent(room, "miss", { p: idx, title: String(guessTitle || "").slice(0, 80) });
    push(room);
    return { correct: false, lockedUntil: p.lockedUntil };
}

function rematch(room, idx) {
    if (room.status !== "done") return { error: "Mecz trwa" };
    if (room.pendingCompletion) return { error: "Trwa zapisywanie wyniku" };
    if (room.players.length < 2 || room.players.some(p => p.gone)) return { error: "Przeciwnik wyszedł" };
    room.players[idx].rematch = true;
    for (const p of room.players) if (p.bot) p.rematch = true;
    if (room.players.every(p => p.rematch)) {
        room.used.clear();
        startMatch(room);
    } else push(room);
    return {};
}

function leave(room, idx) {
    const p = room.players[idx];
    if (!p) return;
    if(room.recovering)finish(room,{error:"Pojedynek przerwany podczas wznawiania"});
    else if (["countdown", "round", "between"].includes(room.status)) finish(room, { forfeitBy: idx });
    markGone(room, idx);
}

function markGone(room, idx) {
    const p = room.players[idx];
    if (!p) return;
    if (p.dcTimer) { clearTimeout(p.dcTimer); p.dcTimer = null; }
    if (room.status === "lobby") {
        room.players.splice(idx, 1);
        room.players.forEach(q => { q.ready = false; });
    } else {
        p.gone = true;
        p.rematch = false;
    }
    if (!room.players.some(q => !q.gone && !q.bot) && !room.pendingCompletion) return destroy(room);
    // Leaving after the match ends the room for good once nobody can rematch.
    push(room);
    for (const res of p.streams) { try { res.end(); } catch { /* ignore */ } }
    p.streams.clear();
}

// ── SSE connection bookkeeping ───────────────────────────────────
function attachStream(room, idx, res) {
    const p = room.players[idx];
    if (p.streams.size >= CFG.maxStreamsPerPlayer) {
        const oldest = p.streams.values().next().value;
        p.streams.delete(oldest);
        try { oldest.end(); } catch { /* ignore */ }
    }
    p.streams.add(res);
    resumeRecovered(room);
    if (p.dcTimer) { clearTimeout(p.dcTimer); p.dcTimer = null; }
    push(room);
    return () => {
        p.streams.delete(res);
        if (p.streams.size || rooms.get(room.code)!==room || p.gone || room.recovering) return;
        push(room); // opponent sees "rozłączony"
        p.dcTimer = setTimeout(() => {
            p.dcTimer = null;
            if (p.streams.size || rooms.get(room.code)!==room) return;
            const i = room.players.indexOf(p);
            if (i < 0) return;
            if (["countdown", "round", "between"].includes(room.status)) finish(room, { forfeitBy: i });
            markGone(room, room.players.indexOf(p));
        }, CFG.graceMs);
    };
}

// ── presence counter ─────────────────────────────────────────────
function touchViewer(key) {
    if (!key) return;
    if (viewers.size > 20000 && !viewers.has(key)) return;
    viewers.set(key, Date.now());
}
function dropViewer(key) { if (key) viewers.delete(key); }

// online = unique people on the 1v1 screen or connected to a room;
// waiting = public lobbies where someone is looking for an opponent right now.
function stats() {
    const now = Date.now();
    const online = new Set();
    for (const [k, t] of viewers) { if (now - t < VIEWER_TTL_MS) online.add(k); else viewers.delete(k); }
    const waiting = { tekst: 0, audio: 0 };
    let playing = 0, botGames = 0;
    for (const room of rooms.values()) {
        for (const p of room.players) if (p.streams.size && !p.gone) online.add(p.key);
        if (room.public && room.status === "lobby" && room.players.length === 1 && room.players[0].streams.size) waiting[room.type]++;
        if (["countdown", "round", "between"].includes(room.status)) { if (room.vsBot) botGames++; else playing++; }
    }
    return { online: online.size, waiting, playing, botGames };
}

// Housekeeping: drop stale lobbies and idle rooms; keep SSE connections alive.
setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
        if(room.pendingCompletion){if(persistCompletion(room))push(room);else continue;}
        const idle = now - room.lastActivity;
        if ((room.status === "lobby" && now - room.createdAt > CFG.lobbyTtlMs && room.players.length < 2)
            || idle > CFG.idleTtlMs) { destroy(room); continue; }
        for (const p of room.players) for (const res of p.streams) { try { res.write(": ping\n\n"); } catch { /* ignore */ } }
    }
}, 25000).unref();

module.exports = {
    CFG, rooms, stats, touchViewer, dropViewer, createRoom, addPlayer, findPlayer, quickMatch, snapshot, send,
    attachStream, setReady, guess, rematch, leave, destroy, suspendAll, restoreRooms, addBot,
};
