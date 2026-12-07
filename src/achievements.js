// ── Achievements ────────────────────────────────────────────────
// Achievements come in families: one metric (daily wins, best streak, duel
// wins…) with tiered steps, bronze → diamond. A few are one-off events that
// can only be seen as they happen (top of the daily board, a 3:0 duel).
//
// Metric steps are evaluated from verified, server-side history, so the
// profile can show progress toward the next step, and a newly added step is
// granted retroactively the next time the player's achievements are checked.
// Stored codes never change meaning: existing unlocks keep their dates.
const { db, s, today, seasonOf } = require("../utils/social");

const TIERS = {
    1: { key: "bronze", name: "brąz", points: 10 },
    2: { key: "silver", name: "srebro", points: 25 },
    3: { key: "gold", name: "złoto", points: 50 },
    4: { key: "diamond", name: "diament", points: 100 },
};

const CATEGORIES = [
    { key: "daily", name: "dzienny" },
    { key: "ranked", name: "rankingowy" },
    { key: "duel", name: "1 vs 1" },
    { key: "social", name: "społeczność" },
];

// metric: key in stats(); lower: smaller is better (times). Steps without a
// metric are event-only and unlock through check() context.
const FAMILIES = [
    { key: "wins", cat: "daily", metric: "wins", unit: "trafień", steps: [
        { code: "first_win", tier: 1, target: 1,   icon: "🎯", name: "Pierwsza nuta",    desc: "Zgadnij swoją pierwszą piosenkę dzienną" },
        { code: "wins_10",   tier: 2, target: 10,  icon: "📀", name: "Złota płyta",      desc: "10 zgadniętych dziennych" },
        { code: "wins_50",   tier: 3, target: 50,  icon: "💿", name: "Platynowa płyta",  desc: "50 zgadniętych dziennych" },
        { code: "wins_100",  tier: 4, target: 100, icon: "👑", name: "Diamentowa płyta", desc: "100 zgadniętych dziennych" },
    ] },
    { key: "streak", cat: "daily", metric: "bestStreak", unit: "dni", steps: [
        { code: "streak_3",   tier: 1, target: 3,   icon: "🔥", name: "Rozgrzewka",        desc: "Seria 3 dni z rzędu" },
        { code: "streak_7",   tier: 2, target: 7,   icon: "🔥", name: "Tydzień w trasie",  desc: "Seria 7 dni z rzędu" },
        { code: "streak_30",  tier: 3, target: 30,  icon: "💎", name: "Miesiąc na scenie", desc: "Seria 30 dni z rzędu" },
        { code: "streak_100", tier: 4, target: 100, icon: "☄️", name: "Trasa bez końca",   desc: "Seria 100 dni z rzędu" },
    ] },
    { key: "one_word", cat: "daily", metric: "oneShot", unit: "razy", steps: [
        { code: "one_word",    tier: 2, target: 1,  icon: "⚡", name: "Jedno słowo",      desc: "Zgadnij dzienną po pierwszym słowie / fragmencie" },
        { code: "one_word_10", tier: 4, target: 10, icon: "🧠", name: "Czytasz w myślach", desc: "10 dziennych zgadniętych po pierwszym słowie / fragmencie" },
    ] },
    { key: "audio_ear", cat: "daily", metric: "audioOneShot", unit: "razy", steps: [
        { code: "audio_ear",    tier: 2, target: 1, icon: "🎧", name: "Ucho absolutne", desc: "Zgadnij dzienną audio po pierwszym fragmencie" },
        { code: "audio_ear_10", tier: 4, target: 10, icon: "📡", name: "Radar",         desc: "10 dziennych audio zgadniętych po pierwszym fragmencie" },
    ] },
    { key: "speed", cat: "daily", metric: "fastestMs", lower: true, unit: "ms", steps: [
        { code: "speed",   tier: 2, target: 15000, icon: "⏱️", name: "Szybki strzał", desc: "Zgadnij dzienną w mniej niż 15 sekund" },
        { code: "speed_5", tier: 3, target: 5000,  icon: "🌩️", name: "Błyskawica",    desc: "Zgadnij dzienną w mniej niż 5 sekund" },
    ] },
    { key: "daily_rank", cat: "daily", steps: [
        { code: "daily_top10", tier: 2, icon: "🏅", name: "Top 10 dnia",   desc: "Wskocz do top 10 rankingu dnia" },
        { code: "daily_top1",  tier: 4, icon: "🥇", name: "Najlepszy dnia", desc: "Bądź #1 w rankingu dnia" },
    ] },

    { key: "sprint60", cat: "ranked", metric: "sprint60", unit: "piosenek", steps: [
        { code: "ranked_10", tier: 1, target: 10, icon: "🏃", name: "Sprinter",    desc: "10+ piosenek w trybie 1 min" },
        { code: "ranked_20", tier: 3, target: 20, icon: "🚀", name: "Rakieta",     desc: "20+ piosenek w trybie 1 min" },
        { code: "ranked_30", tier: 4, target: 30, icon: "🛸", name: "Nadświetlna", desc: "30+ piosenek w trybie 1 min" },
    ] },
    { key: "sprint180", cat: "ranked", metric: "sprint180", unit: "piosenek", steps: [
        { code: "marathon_20", tier: 1, target: 20, icon: "👟", name: "Długi dystans", desc: "20+ piosenek w trybie 3 min" },
        { code: "marathon_40", tier: 3, target: 40, icon: "🏁", name: "Maratończyk",   desc: "40+ piosenek w trybie 3 min" },
        { code: "marathon_60", tier: 4, target: 60, icon: "🦾", name: "Ultramaraton",  desc: "60+ piosenek w trybie 3 min" },
    ] },
    { key: "survival", cat: "ranked", metric: "survival", unit: "piosenek", steps: [
        { code: "survival_5",  tier: 1, target: 5,  icon: "🩹", name: "Przetrwanie",    desc: "Seria 5 w trybie survival" },
        { code: "survival_15", tier: 3, target: 15, icon: "🛡️", name: "Nie do zdarcia", desc: "Seria 15 w trybie survival" },
        { code: "survival_30", tier: 4, target: 30, icon: "🗿", name: "Niezniszczalny", desc: "Seria 30 w trybie survival" },
    ] },
    { key: "runs", cat: "ranked", metric: "rankedRuns", unit: "gier", steps: [
        { code: "runs_25",  tier: 2, target: 25,  icon: "🔁", name: "Stały bywalec", desc: "Rozegraj 25 gier rankingowych" },
        { code: "runs_100", tier: 3, target: 100, icon: "⚙️", name: "Grind",         desc: "Rozegraj 100 gier rankingowych" },
    ] },
    { key: "season", cat: "ranked", metric: "seasonPodiums", unit: "podiów", steps: [
        { code: "season_podium", tier: 4, target: 1, icon: "🏆", name: "Podium sezonu", desc: "Zakończ sezon w top 3 dowolnego rankingu" },
    ] },

    { key: "duel_wins", cat: "duel", metric: "duelWins", unit: "wygranych", steps: [
        { code: "duel_win", tier: 1, target: 1,  icon: "🥊", name: "Pierwsza krew", desc: "Wygraj pojedynek 1 vs 1" },
        { code: "duel_10",  tier: 3, target: 10, icon: "🏆", name: "Król ringu",    desc: "Wygraj 10 pojedynków 1 vs 1" },
        { code: "duel_50",  tier: 4, target: 50, icon: "🐐", name: "Legenda ringu", desc: "Wygraj 50 pojedynków 1 vs 1" },
    ] },
    { key: "duel_played", cat: "duel", metric: "duelsPlayed", unit: "pojedynków", steps: [
        { code: "duel_25", tier: 2, target: 25, icon: "🔔", name: "Bywalec ringu", desc: "Rozegraj 25 pojedynków 1 vs 1" },
    ] },
    { key: "duel_clean", cat: "duel", steps: [
        { code: "duel_clean", tier: 2, icon: "🧹", name: "Do zera", desc: "Wygraj pojedynek 3:0" },
    ] },

    { key: "welcome", cat: "social", steps: [
        { code: "welcome", tier: 1, icon: "🎤", name: "Na bit", desc: "Załóż konto" },
    ] },
    { key: "league", cat: "social", metric: "leagues", unit: "lig", steps: [
        { code: "league", tier: 1, target: 1, icon: "🤝", name: "Ekipa", desc: "Dołącz do ligi lub ją załóż" },
    ] },
    { key: "challenger", cat: "social", metric: "challengeWins", unit: "wyzwań", steps: [
        { code: "challenger",    tier: 2, target: 1,  icon: "⚔️", name: "Pojedynek",       desc: "Pokonaj kogoś w wyzwaniu" },
        { code: "challenger_10", tier: 3, target: 10, icon: "🗡️", name: "Łowca rekordów", desc: "Pokonaj 10 wyzwań innych graczy" },
    ] },
];

// Flat list, family order preserved.
const DEFS = [];
for (const f of FAMILIES) {
    f.steps.forEach((st, i) => DEFS.push({
        ...st, cat: f.cat, family: f.key, step: i + 1, steps: f.steps.length,
        metric: f.metric || null, lower: !!f.lower, unit: f.unit || null,
        points: TIERS[st.tier].points,
    }));
}
const BY_CODE = Object.fromEntries(DEFS.map(d => [d.code, d]));

const q = {
    daily: db.prepare(`SELECT COUNT(*) AS wins,
                              COALESCE(SUM(revealed = 0), 0) AS oneShot,
                              COALESCE(SUM(game_type = 'audio' AND revealed = 0), 0) AS audioOneShot,
                              MIN(CASE WHEN on_time = 1 THEN finished_at - started_at END) AS fastestMs
                       FROM daily_plays WHERE user_id = ? AND outcome = 'correct' AND imported = 0`),
    rarity: db.prepare("SELECT code, COUNT(*) AS n FROM user_achievements GROUP BY code"),
};

function streaksFromDates(dates) {
    // dates: sorted unique YYYY-MM-DD with a correct daily
    let best = 0, run = 0, prev = null;
    for (const d of dates) {
        const t = Date.parse(d + "T00:00:00Z");
        run = prev !== null && t - prev === 86400000 ? run + 1 : 1;
        if (run > best) best = run;
        prev = t;
    }
    // current: run that ends today or yesterday
    let cur = 0;
    if (dates.length) {
        const last = Date.parse(dates[dates.length - 1] + "T00:00:00Z");
        const todayT = Date.parse(today() + "T00:00:00Z");
        if (todayT - last <= 86400000) cur = run;
    }
    return { cur, best };
}

// Every metric a family can be measured by, from verified history only.
function stats(userId) {
    const d = q.daily.get(userId);
    const out = {
        wins: d.wins || 0,
        oneShot: d.oneShot || 0,
        audioOneShot: d.audioOneShot || 0,
        fastestMs: d.fastestMs != null && d.fastestMs >= 0 ? d.fastestMs : null,
        bestStreak: streaksFromDates(s.verifiedWinDates.all(userId).map(r => r.date)).best,
        sprint60: 0, sprint180: 0, survival: 0, rankedRuns: 0, seasonPodiums: 0,
    };
    for (const r of s.userBests.all(userId)) {
        if (r.mode in out) out[r.mode] = Math.max(out[r.mode], r.best || 0);
        out.rankedRuns += r.runs || 0;
    }
    const current = seasonOf();
    for (const r of s.userSeasonBests.all(userId)) {
        if (r.season === current) continue; // only finished seasons count
        if (s.seasonRankOf.get(r.season, r.mode, r.game_type, r.best).rank <= 3) out.seasonPodiums++;
    }
    const du = s.userDuelAgg.get({ u: userId });
    out.duelWins = du.wins || 0;
    out.duelsPlayed = du.played || 0;
    out.leagues = s.countMyLeagues.get(userId).n || 0;
    out.challengeWins = s.chWins.get(userId, userId).n || 0;
    return out;
}

function met(def, st) {
    if (!def.metric) return false;
    const v = st[def.metric];
    if (v == null) return false;
    return def.lower ? v < def.target : v >= def.target;
}

function unlock(userId, codes) {
    const now = Date.now();
    const fresh = [];
    for (const c of new Set(codes)) {
        if (!BY_CODE[c]) continue;
        if (s.insertAch.run(userId, c, now).changes) fresh.push(publicDef(BY_CODE[c]));
    }
    return fresh;
}

function publicDef(d) {
    return { code: d.code, icon: d.icon, name: d.name, desc: d.desc, tier: d.tier, cat: d.cat };
}

// ctx: { daily: { rank }, ranked, league, challenge, welcome, duel: { clean } }
// Any event re-checks every metric step, so progress made elsewhere (or
// steps added later) is picked up too. Returns the newly unlocked ones.
function check(userId, ctx = {}) {
    if (!userId) return [];
    const codes = [];
    try {
        const st = stats(userId);
        for (const d of DEFS) if (met(d, st)) codes.push(d.code);
        if (ctx.daily && ctx.daily.rank && ctx.daily.rank <= 10) codes.push("daily_top10");
        if (ctx.daily && ctx.daily.rank === 1) codes.push("daily_top1");
        if (ctx.welcome) codes.push("welcome");
        if (ctx.league) codes.push("league");
        if (ctx.duel && ctx.duel.clean) codes.push("duel_clean");
    } catch (e) {
        console.error("[achievements] check failed:", e.message);
    }
    return unlock(userId, codes);
}

// Share of accounts holding each code, refreshed at most every 5 minutes.
let rarityCache = { at: 0, total: 0, byCode: {} };
function rarity() {
    if (Date.now() - rarityCache.at < 300_000) return rarityCache;
    const total = s.countUsers.get().n || 0;
    const byCode = {};
    for (const r of q.rarity.all()) byCode[r.code] = r.n;
    rarityCache = { at: Date.now(), total, byCode };
    return rarityCache;
}

// Full list for a profile: definition, unlock date, progress and rarity.
// Grants any metric step already earned (retroactive for new steps).
function forUser(userId) {
    let st = null;
    try {
        st = stats(userId);
        const due = DEFS.filter(d => met(d, st)).map(d => d.code);
        if (due.length) unlock(userId, due);
    } catch (e) {
        console.error("[achievements] stats failed:", e.message);
    }
    const got = new Map(s.userAch.all(userId).map(r => [r.code, r.unlocked_at]));
    const rr = rarity();
    return DEFS.map(d => {
        const value = st && d.metric ? st[d.metric] : null;
        return {
            code: d.code, icon: d.icon, name: d.name, desc: d.desc,
            cat: d.cat, family: d.family, step: d.step, steps: d.steps,
            tier: d.tier, tierKey: TIERS[d.tier].key, tierName: TIERS[d.tier].name, points: d.points,
            unlockedAt: got.get(d.code) || null,
            progress: d.metric ? { value, target: d.target, lower: d.lower, unit: d.unit } : null,
            rarity: rr.total ? Math.round((rr.byCode[d.code] || 0) / rr.total * 1000) / 10 : null,
        };
    });
}

module.exports = { DEFS, FAMILIES, TIERS, CATEGORIES, check, forUser, stats, streaksFromDates };
