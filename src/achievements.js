// ── Achievements ────────────────────────────────────────────────
// Definitions are static; unlocks are stored once per user. check() runs after
// events that can unlock something (daily finished, ranked run, league join,
// challenge result) and returns the newly unlocked definitions so the client
// can celebrate them.
const { s } = require("../utils/social");

const DEFS = [
    { code: "welcome",     icon: "🎤", name: "Na bit",            desc: "Załóż konto" },
    { code: "first_win",   icon: "🎯", name: "Pierwsza nuta",     desc: "Zgadnij swoją pierwszą piosenkę dzienną" },
    { code: "one_word",    icon: "⚡", name: "Jedno słowo",       desc: "Zgadnij dzienną po pierwszym słowie / fragmencie" },
    { code: "audio_ear",   icon: "🎧", name: "Ucho absolutne",    desc: "Zgadnij dzienną audio po pierwszym fragmencie" },
    { code: "speed",       icon: "⏱️", name: "Szybki strzał",     desc: "Zgadnij dzienną w mniej niż 15 sekund" },
    { code: "streak_3",    icon: "🔥", name: "Rozgrzewka",        desc: "Seria 3 dni z rzędu" },
    { code: "streak_7",    icon: "🔥", name: "Tydzień w trasie",  desc: "Seria 7 dni z rzędu" },
    { code: "streak_30",   icon: "💎", name: "Miesiąc na scenie", desc: "Seria 30 dni z rzędu" },
    { code: "wins_10",     icon: "📀", name: "Złota płyta",       desc: "10 zgadniętych dziennych" },
    { code: "wins_50",     icon: "💿", name: "Platynowa płyta",   desc: "50 zgadniętych dziennych" },
    { code: "wins_100",    icon: "👑", name: "Diamentowa płyta",  desc: "100 zgadniętych dziennych" },
    { code: "daily_top10", icon: "🏅", name: "Top 10 dnia",       desc: "Wskocz do top 10 rankingu dnia" },
    { code: "daily_top1",  icon: "🥇", name: "Najlepszy dnia",    desc: "Bądź #1 w rankingu dnia" },
    { code: "ranked_10",   icon: "🏃", name: "Sprinter",          desc: "10+ piosenek w trybie 1 min" },
    { code: "ranked_20",   icon: "🚀", name: "Rakieta",           desc: "20+ piosenek w trybie 1 min" },
    { code: "marathon_40", icon: "🏁", name: "Maratończyk",       desc: "40+ piosenek w trybie 3 min" },
    { code: "survival_15", icon: "🛡️", name: "Nie do zdarcia",    desc: "Seria 15 w trybie survival" },
    { code: "league",      icon: "🤝", name: "Ekipa",             desc: "Dołącz do ligi lub ją załóż" },
    { code: "challenger",  icon: "⚔️", name: "Pojedynek",         desc: "Pokonaj kogoś w wyzwaniu" },
    { code: "duel_win",    icon: "🥊", name: "Pierwsza krew",     desc: "Wygraj pojedynek 1 vs 1" },
    { code: "duel_10",     icon: "🏆", name: "Król ringu",        desc: "Wygraj 10 pojedynków 1 vs 1" },
    { code: "duel_clean",  icon: "🧹", name: "Do zera",           desc: "Wygraj pojedynek 3:0" },
];
const BY_CODE = Object.fromEntries(DEFS.map(d => [d.code, d]));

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
        const todayT = Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
        if (todayT - last <= 86400000) cur = run;
    }
    return { cur, best };
}

function unlock(userId, codes) {
    const now = Date.now();
    const fresh = [];
    for (const c of codes) {
        if (!BY_CODE[c]) continue;
        if (s.insertAch.run(userId, c, now).changes) fresh.push(BY_CODE[c]);
    }
    return fresh;
}

// ctx: { daily: { rank }, ranked: { mode, score }, league: true, challenge: true, duel: { clean } }
function check(userId, ctx = {}) {
    if (!userId) return [];
    const codes = [];
    try {
        if (ctx.daily) {
            const agg = s.userDailyAgg.get(userId);
            if (agg.wins >= 1) codes.push("first_win");
            if (agg.wins >= 10) codes.push("wins_10");
            if (agg.wins >= 50) codes.push("wins_50");
            if (agg.wins >= 100) codes.push("wins_100");
            if (agg.bestRevealed === 0) codes.push("one_word");
            if (agg.audioOneShot > 0) codes.push("audio_ear");
            if (agg.fastestMs != null && agg.fastestMs < 15000) codes.push("speed");
            const { best } = streaksFromDates(s.userWinDates.all(userId).map(r => r.date));
            if (best >= 3) codes.push("streak_3");
            if (best >= 7) codes.push("streak_7");
            if (best >= 30) codes.push("streak_30");
            if (ctx.daily.rank && ctx.daily.rank <= 10) codes.push("daily_top10");
            if (ctx.daily.rank === 1) codes.push("daily_top1");
        }
        if (ctx.ranked) {
            const { mode, score } = ctx.ranked;
            if (mode === "sprint60" && score >= 10) codes.push("ranked_10");
            if (mode === "sprint60" && score >= 20) codes.push("ranked_20");
            if (mode === "sprint180" && score >= 40) codes.push("marathon_40");
            if (mode === "survival" && score >= 15) codes.push("survival_15");
        }
        if (ctx.league) codes.push("league");
        if (ctx.challenge && s.chWins.get(userId, userId).n > 0) codes.push("challenger");
        if (ctx.welcome) codes.push("welcome");
        if (ctx.duel) {
            const wins = s.userDuelAgg.get({ u: userId }).wins || 0;
            if (wins >= 1) codes.push("duel_win");
            if (wins >= 10) codes.push("duel_10");
            if (ctx.duel.clean) codes.push("duel_clean");
        }
    } catch (e) {
        console.error("[achievements] check failed:", e.message);
    }
    return unlock(userId, codes);
}

function forUser(userId) {
    const got = new Map(s.userAch.all(userId).map(r => [r.code, r.unlocked_at]));
    return DEFS.map(d => ({ ...d, unlockedAt: got.get(d.code) || null }));
}

module.exports = { DEFS, check, forUser, streaksFromDates };
