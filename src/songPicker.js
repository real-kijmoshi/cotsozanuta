const genius = require("../utils/genius");
const { SKIP_PATTERNS } = require("./config");

// ── Auto-daily fallback ──────────────────────────────────────
// When the admin forgets to set a daily for a date, we deterministically pick
// one from the artist's *major albums* (full primary-artist LPs — no EPs, no
// singles, no guest appearances) so the "song of the day" always exists.
//
// Selection is seeded purely from the date string, so a given date always maps
// to the same song and word — preserving the immutability daily games rely on —
// and the result is persisted so it stays fixed even as the catalogue grows.

// Deterministic 32-bit hash of a string (FNV-1a) → seed for the PRNG below.
function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

// Small seedable PRNG (mulberry32): same seed → same sequence, no deps.
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Returns the pool of songs that belong to the artist's major albums.
// Reuses the same classification as /api/albums: an album is "major" when it
// has primary-artist tracks and is not an EP (name contains "EP", or ≤4 tracks).
function getMajorAlbumSongs(artistId, allSongs) {
    const isPrimary = (s) => (s.artists || []).some(a => String(a.id) === String(artistId));
    const albumStats = new Map();
    const songAlbumKey = new Map();

    for (const s of allSongs) {
        if (SKIP_PATTERNS.test(s.title)) continue;
        const cached = genius.getSongCacheEntry(s.id);
        const album = cached?.album ? cached.album : s.album;
        if (!album?.name) continue;
        const key = String(album.id ?? album.name);
        songAlbumKey.set(s.id, key);
        if (!albumStats.has(key)) albumStats.set(key, { name: album.name, total: 0, primaryCount: 0 });
        const st = albumStats.get(key);
        st.total++;
        if (isPrimary(s)) st.primaryCount++;
    }

    const majorKeys = new Set();
    for (const [key, st] of albumStats) {
        const isAppearanceOnly = st.primaryCount === 0;
        const isEP = /\bEP\b/i.test(st.name) || st.total <= 4;
        if (!isAppearanceOnly && !isEP) majorKeys.add(key);
    }

    return allSongs.filter(s =>
        !SKIP_PATTERNS.test(s.title) &&
        isPrimary(s) &&
        majorKeys.has(songAlbumKey.get(s.id))
    );
}

// Deterministically pick (and persist) a daily song for a date with no entry.
// Returns { songID, wordIndex } or null if no suitable song could be found.
async function autoPickDaily(artistId, date, db) {
    const allSongs = await genius.getAllSongs(artistId);
    if (!allSongs.length) return null;

    let pool = getMajorAlbumSongs(artistId, allSongs);
    if (!pool.length) return null;

    // Stable ordering so the seeded shuffle is reproducible regardless of the
    // order Genius returned songs in.
    pool = pool.slice().sort((a, b) => a.id - b.id);

    const rand = mulberry32(hashString(date));
    // Fisher-Yates shuffle driven by the seeded PRNG → deterministic walk order.
    const order = pool.slice();
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }

    for (const candidate of order) {
        const info = await genius.getSongById(candidate.id);
        const words = info?.lyrics ? info.lyrics.split(/\s+/).filter(Boolean) : null;
        if (!words || !words.length) continue;
        const wordIndex = Math.floor(rand() * words.length);
        db.upsertDaily({ date, songID: candidate.id, wordIndex });
        console.log(`[AUTO-DAILY] No daily set for ${date} — auto-picked "${info.title}" (song ${candidate.id}, word ${wordIndex})`);
        return { songID: candidate.id, wordIndex };
    }
    return null;
}

// ── Song picker (shared by endless and ranked) ───────────────
// Returns { song, moreSongInfo } or null if no suitable song found.
// albumsParam:  comma-separated album IDs/names for pool filtering (endless only)
// usedSongs:    Set of already-played songIds — hard exclusion (ranked)
// recentSongs:  array of recently played songIds, newest last — soft exclusion
//               (endless): avoided while the pool is big enough, never starves it
// requireAudio: only pick songs that have a Deezer preview (audio mode)

// Weights of the song categories when no custom album pool is selected.
const BUCKET_WEIGHTS = { album: 0.93, feature: 0.04, single: 0.03 };
// Upper bound on Genius lookups per pick (each may hit the network).
const MAX_FETCH_ATTEMPTS = 40;

// Unbiased in-place Fisher-Yates shuffle.
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// Drops recently played songs from the pool, keeping at least half of it
// available: the most recent plays are avoided first, older ones are released
// as the pool shrinks, so a small album selection still rotates fairly.
function withoutRecent(pool, recentSongs) {
    if (!recentSongs || !recentSongs.length || pool.length < 2) return pool;
    const inPool = new Set(pool.map(s => String(s.id)));
    const maxExcluded = Math.floor(pool.length / 2);
    const avoid = new Set();
    for (let i = recentSongs.length - 1; i >= 0 && avoid.size < maxExcluded; i--) {
        const id = String(recentSongs[i]);
        if (inPool.has(id)) avoid.add(id);
    }
    return avoid.size ? pool.filter(s => !avoid.has(String(s.id))) : pool;
}

// Builds the full candidate order: buckets are drawn by weight without
// replacement (an exhausted or empty bucket hands its share to the others),
// songs inside a bucket are shuffled. Every song appears exactly once, so the
// pick loop never wastes attempts on duplicates and falls back naturally.
function candidateOrder(buckets) {
    const queues = buckets.filter(b => b.songs.length).map(b => ({ w: b.weight, q: shuffle(b.songs.slice()) }));
    const order = [];
    while (queues.length) {
        const total = queues.reduce((sum, b) => sum + b.w, 0);
        let roll = Math.random() * total, idx = 0;
        while (idx < queues.length - 1 && roll >= queues[idx].w) roll -= queues[idx++].w;
        order.push(queues[idx].q.pop());
        if (!queues[idx].q.length) queues.splice(idx, 1);
    }
    return order;
}

async function pickSong(artistId, { albumsParam = '', usedSongs = null, recentSongs = null, requireAudio = false } = {}) {
    const allSongs = await genius.getAllSongs(artistId);
    if (!allSongs.length) return null;
    let filtered = allSongs.filter(s => !SKIP_PATTERNS.test(s.title));

    // Audio mode: restrict the pool to songs known to have a Deezer preview.
    // Uncached songs (deezer unknown) are kept as candidates and verified
    // after fetch in the pick loop below.
    if (requireAudio) {
        filtered = filtered.filter(s => {
            const cached = genius.getSongCacheEntry(s.id);
            return !cached || cached.deezerId === undefined || cached.deezerId;
        });
    }

    // Ranked: songs already played in this session are never repeated.
    if (usedSongs) filtered = filtered.filter(s => !usedSongs.has(s.id));
    if (!filtered.length) return null;

    const albumOf = (s) => {
        const cached = genius.getSongCacheEntry(s.id);
        return cached?.album ? cached.album : s.album;
    };

    let buckets;
    let customPool = null;
    if (albumsParam) {
        const albumIds = new Set(albumsParam.split(',').slice(0, 50).map(a => a.trim()).filter(Boolean));
        const albumFiltered = filtered.filter(s => {
            const album = albumOf(s);
            return album && albumIds.has(String(album.id ?? album.name));
        });
        if (albumFiltered.length > 0) customPool = albumFiltered;
    }

    if (customPool) {
        buckets = [{ weight: 1, songs: withoutRecent(customPool, recentSongs) }];
    } else {
        const isPrimary = (s) => (s.artists || []).some(a => String(a.id) === String(artistId));
        const albumTracks = [], features = [], singles = [];
        for (const s of filtered) {
            if (!isPrimary(s))  features.push(s);
            else if (albumOf(s)) albumTracks.push(s);
            else                 singles.push(s);
        }
        buckets = [
            { weight: BUCKET_WEIGHTS.album,   songs: withoutRecent(albumTracks, recentSongs) },
            { weight: BUCKET_WEIGHTS.feature, songs: withoutRecent(features, recentSongs) },
            { weight: BUCKET_WEIGHTS.single,  songs: withoutRecent(singles, recentSongs) },
        ];
    }

    const order = candidateOrder(buckets);
    let attempts = 0;
    for (const candidate of order) {
        if (attempts++ >= MAX_FETCH_ATTEMPTS) break;
        const info = await genius.getSongById(candidate.id);
        if (!info?.lyrics) continue;
        if (requireAudio && !info.deezerId) continue;
        return { song: candidate, moreSongInfo: info };
    }
    return null;
}

// Parses a "recent" query parameter (comma-separated song IDs, oldest first).
function parseRecentParam(value, limit = 100) {
    return String(value || '')
        .split(',')
        .map(v => v.trim())
        .filter(v => /^\d{1,12}$/.test(v))
        .slice(-limit);
}

module.exports = { pickSong, autoPickDaily, parseRecentParam };
