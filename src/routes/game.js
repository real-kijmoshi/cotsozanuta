const express = require("express");
const { dayKey, validDay } = require("../../public/calendar");
const genius = require("../../utils/genius");
const db = require("../../utils/db");
const state = require("../state");
const { pickSong, autoPickDaily, parseRecentParam } = require("../songPicker");
const { getCountry } = require("../geo");
const { rankedSessions, rankedTimeExpired, songResponse } = require("../rankedSessions");
const { issueRankedSong } = require("../rankedIssue");
const { ownsSession } = require("../rankedLifecycle");
const { rankedSongLimiter } = require("../rateLimiters");
const { gameResultLimiter } = require("../rateLimiters");
const { publicGetLimiter } = require("../rateLimiters");

const router = express.Router();

router.get("/endless", rankedSongLimiter, async (req, res) => {
    if (!state.otsochodziId) return res.status(503).json({ error: "Server is initializing, try again shortly" });

    const { sessionId } = req.query;
    const rankedSession = sessionId ? rankedSessions.get(String(sessionId)) : null;
    if (sessionId && !rankedSession) return res.status(404).json({ error: "Session not found" });
    if (rankedSession && !ownsSession(rankedSession, req)) return res.status(403).json({ error: "Not your session" });
    if (rankedSession && (rankedSession.finished || rankedTimeExpired(rankedSession))) {
        rankedSession.finished = true;
        return res.status(400).json({ error: "Session expired" });
    }
    // audio=1 drives the round with a Deezer preview snippet instead of lyrics; the
    // pool is restricted to songs that carry a Deezer preview. Works for plain rounds
    // and ranked sessions alike (Endless / Daily audio use their own dedicated routes).
    // Ranked sessions carry their own game type (challenges force it).
    const wantAudio = rankedSession ? rankedSession.gameType === 'audio' : req.query.audio === '1';

    try {
        if (rankedSession) {
            const payload = await issueRankedSong(rankedSession);
            if (!payload) return res.status(rankedSession.finished ? 400 : 503).json({ error: rankedSession.finished ? "Session expired" : "Song unavailable" });
            res.setHeader("Cache-Control", "no-store");
            return res.json(songResponse(rankedSession, payload, req.receivedAt));
        }
        const albumsParam = String(req.query.albums || '').trim();
        const picked = await pickSong(state.otsochodziId, {
            albumsParam,
            recentSongs: parseRecentParam(req.query.recent),
            requireAudio: wantAudio,
        });
        if (!picked) return res.status(wantAudio ? 404 : 500).json({ error: wantAudio ? "Brak piosenek z audio" : "Could not find a song with lyrics" });
        const { song, moreSongInfo } = picked;

        // Ranked: never send the answer (id / title / cover / artists) to the
        // client — the guess is verified server-side in /api/ranked/correct.
        const response = rankedSession ? {} : {
            songId:    song.id,
            title:     song.title,
            cover:     moreSongInfo.cover || song.cover || null,
            artists:   moreSongInfo.artists || song.artists || [],
            featured:  moreSongInfo.featured || [],
        };
        if (wantAudio) {
            response.deezer = await genius.resolveDeezerPreview(moreSongInfo.deezerId);
        } else {
            const words = await genius.getWordArray(song.id);
            response.wordCount = words.length;
            response.words = words;
        }
        // Hints are not sent in ranked mode — enforced server-side.
        if (!rankedSession) {
            response.hints = { album: moreSongInfo.album?.name, releaseDate: moreSongInfo.releaseDate };
            const playUid = req.uid;
            db.logGamePlay(wantAudio ? "audio" : "endless", playUid, null, getCountry(req));
        }
        res.json(response);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch song" });
    }
});

// ── Audio mode: endless ──────────────────────────────────────
// Same idea as /api/game/endless but the guess is driven by a Deezer preview
// snippet instead of lyrics: no words are sent, only the Deezer preview URL.
// The pool is restricted to songs with a matched Deezer preview.
router.get("/audio/endless", rankedSongLimiter, async (req, res) => {
    if (!state.otsochodziId) return res.status(503).json({ error: "Server is initializing, try again shortly" });
    try {
        const albumsParam = String(req.query.albums || '').trim();
        const recentSongs = parseRecentParam(req.query.recent);
        const picked = await pickSong(state.otsochodziId, { albumsParam, recentSongs, requireAudio: true });
        if (!picked) return res.status(404).json({ error: "Brak piosenek z audio" });
        const { song, moreSongInfo } = picked;

        const audioUid = req.uid;
        db.logGamePlay("audio", audioUid, null, getCountry(req));

        res.json({
            songId:   song.id,
            title:    song.title,
            cover:    moreSongInfo.cover || song.cover || null,
            artists:  moreSongInfo.artists || song.artists || [],
            featured: moreSongInfo.featured || [],
            deezer:   await genius.resolveDeezerPreview(moreSongInfo.deezerId),
            hints:    { album: moreSongInfo.album?.name, releaseDate: moreSongInfo.releaseDate },
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch audio song" });
    }
});

// ── Record game result ──────────────────────────────────────
router.post("/result", gameResultLimiter, (req, res) => {
    const { mode, rankedMode, outcome, wordsRevealed, durationMs } = req.body;
    if (!mode || !outcome) return res.status(400).json({ error: "Missing mode or outcome" });
    if (!["endless", "audio", "ranked", "daily"].includes(mode)) return res.status(400).json({ error: "Invalid mode" });
    if (!["correct", "giveup"].includes(outcome)) return res.status(400).json({ error: "Invalid outcome" });
    // Competitive results are committed by their authoritative routes, not this client telemetry endpoint.
    if (mode === "ranked" || mode === "daily") return res.json({ ok: true, ignored: true });
    const uid = req.uid;
    db.logGameResult({
        mode,
        rankedMode: rankedMode || null,
        outcome,
        wordsRevealed: Math.max(0, Math.min(500, parseInt(wordsRevealed) || 0)),
        durationMs: Math.max(0, Math.min(600000, parseInt(durationMs) || 0)),
        userId: uid,
        accountId: req.user ? req.user.id : null,
        country: getCountry(req),
    });
    res.json({ ok: true });
});

// Daily metadata only — the answer is never sent here. The game itself runs
// through the server-authoritative /api/daily endpoints (src/routes/daily.js).
router.get("/daily/:date", publicGetLimiter, async (req, res) => {
    const { date } = req.params;
    try {
        if (!validDay(date)) return res.status(400).json({ error: "Invalid date format" });
        const today = dayKey();
        if (date > today) return res.status(400).json({ error: "Date cannot be in the future" });
        let dailyData = db.getDailyByDate(date);
        if (!dailyData && date === today && state.otsochodziId) dailyData = await autoPickDaily(state.otsochodziId, date, db);
        if (!dailyData) return res.status(404).json({ error: "No game found for this date" });
        const info = await genius.getSongById(dailyData.songID);
        res.setHeader("Cache-Control", "public, max-age=300");
        res.json({ date, hasAudio: !!info?.deezerId, hasLyrics: !!info?.lyrics });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch daily game data" });
    }
});

module.exports = router;
