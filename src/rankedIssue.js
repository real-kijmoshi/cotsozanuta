// ── Next song for a ranked session ───────────────────────────────
// Normal runs pick randomly (excluding songs already guessed). Challenge runs
// replay the challenge's frozen sequence in order; when a challenger gets past
// the end of it, a fresh song is appended so everyone after them gets the
// same one.
const genius = require("../utils/genius");
const { s } = require("../utils/social");
const state = require("./state");
const { pickSong } = require("./songPicker");

const MAX_CHALLENGE_SONGS = 400;

async function nextChallengeSong(session, requireAudio, attempt = 0) {
    const ch = s.challenge.get(session.challenge.code);
    if (!ch) return null;
    const songs = JSON.parse(ch.songs);
    while (session.challenge.idx < songs.length) {
        const id = songs[session.challenge.idx++];
        const info = await genius.getSongById(id);
        if (!info?.lyrics || (requireAudio && !info.deezerId)) continue;
        return { song: { id }, moreSongInfo: info };
    }
    if (songs.length >= MAX_CHALLENGE_SONGS) return null;
    const picked = await pickSong(state.otsochodziId, { usedSongs: new Set(songs), requireAudio });
    if (!picked) return null;
    // Someone else may have extended the list while we were picking — use theirs.
    const fresh = JSON.parse(s.challenge.get(ch.code).songs);
    if (fresh.length > songs.length && attempt < 3) return nextChallengeSong(session, requireAudio, attempt + 1);
    fresh.push(picked.song.id);
    s.setChSongs.run(JSON.stringify(fresh), ch.code);
    session.challenge.idx = fresh.length;
    return picked;
}

// Picks, registers as pending, and returns { song, moreSongInfo } (or null).
async function issueRankedSong(session) {
    const requireAudio = session.gameType === "audio";
    const picked = session.challenge
        ? await nextChallengeSong(session, requireAudio)
        : await pickSong(state.otsochodziId, { usedSongs: session.usedSongs, requireAudio });
    if (!picked) return null;
    session.pendingId = picked.song.id;
    session.issuedAt = Date.now();
    session.lastActivity = session.issuedAt;
    session.wrongGuesses = 0;
    if (session.issued.length < MAX_CHALLENGE_SONGS) session.issued.push(picked.song.id);
    return picked;
}

module.exports = { issueRankedSong };
