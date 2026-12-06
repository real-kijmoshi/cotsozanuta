// ── Next song for a ranked session ───────────────────────────────
// Normal runs pick randomly (excluding songs already guessed). Challenge runs
// replay the challenge's frozen sequence in order; when a challenger gets past
// the end of it, a fresh song is appended so everyone after them gets the
// same one.
const genius = require("../utils/genius");
const { s } = require("../utils/social");
const state = require("./state");
const { pickSong } = require("./songPicker");
const { issueOnce } = require("./rankedLifecycle");
const { rankedTimeExpired, saveSession } = require("./rankedSessions");

const MAX_CHALLENGE_SONGS = 400;

async function nextChallengeSong(session, requireAudio, attempt = 0) {
    const ch = s.challenge.get(session.challenge.code);
    if (!ch) return null;
    const songs = JSON.parse(ch.songs);
    if (session.challenge.idx < songs.length) {
        const id = songs[session.challenge.idx];
        const info = await genius.getSongById(id);
        if (!info?.lyrics || (requireAudio && !info.deezerId)) return null;
        return { song: { id }, moreSongInfo: info };
    }
    if (songs.length >= MAX_CHALLENGE_SONGS) return null;
    const picked = await pickSong(state.otsochodziId, { usedSongs: new Set(songs), requireAudio });
    if (!picked) return null;
    // Someone else may have extended the list while we were picking — use theirs.
    const fresh = JSON.parse(s.challenge.get(ch.code).songs);
    if (fresh.length > songs.length) return attempt < 8 ? nextChallengeSong(session, requireAudio, attempt + 1) : null;
    fresh.push(picked.song.id);
    s.setChSongs.run(JSON.stringify(fresh), ch.code);
    return picked;
}

// Prepare the full response before committing the pending song and its clock.
async function issueRankedSong(session) {
    const initialRound = session.roundId;
    const payload = await issueOnce(session, async () => {
        const requireAudio = session.gameType === "audio";
        const picked = session.challenge
            ? await nextChallengeSong(session, requireAudio)
            : await pickSong(state.otsochodziId, { usedSongs: session.usedSongs, requireAudio });
        if (!picked) return null;
        const { song, moreSongInfo } = picked;
        let payload;
        if (requireAudio) {
            const deezer = await genius.resolveDeezerPreview(moreSongInfo.deezerId);
            if (!deezer) return null;
            payload = { audio: true }; // CDN URL is never returned or checkpointed
        } else {
            const words = await genius.getWordArray(song.id);
            if (!words?.length) return null;
            payload = { wordCount: words.length, words };
        }
        return { id: song.id, payload };
    }, rankedTimeExpired);
    if (payload && session.challenge && session.roundId !== initialRound && session.challenge.advancedRound !== session.roundId) {
        session.challenge.idx++;
        session.challenge.advancedRound = session.roundId;
    }
    saveSession(session);
    return payload;
}

module.exports = { issueRankedSong };
