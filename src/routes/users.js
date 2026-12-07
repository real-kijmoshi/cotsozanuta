// ── /api/users/:username — public player profile ─────────────────
const express = require("express");
const { s, seasonOf } = require("../../utils/social");
const achievements = require("../achievements");
const { socialLimiter } = require("../rateLimiters");

const router = express.Router();

function dailySummary(plays) {
    const out = {};
    for (const gt of ["tekst", "audio"]) {
        const ps = plays.filter(p => p.game_type === gt);
        const wins = ps.filter(p => p.outcome === "correct");
        const dist = {};
        let totalWords = 0;
        for (const p of wins) {
            const w = p.revealed + 1;
            totalWords += w;
            const k = w >= 10 ? "10+" : String(w);
            dist[k] = (dist[k] || 0) + 1;
        }
        const fastest = wins.filter(p => p.on_time && p.finished_at).reduce((m, p) => Math.min(m, p.finished_at - p.started_at), Infinity);
        out[gt] = {
            played: ps.length,
            wins: wins.length,
            winRate: ps.length ? Math.round(wins.length / ps.length * 100) : 0,
            avgWords: wins.length ? Math.round(totalWords / wins.length * 10) / 10 : null,
            fastestMs: Number.isFinite(fastest) ? fastest : null,
            dist,
        };
    }
    return out;
}

function seasonPlacements(userId) {
    const current = seasonOf();
    const out = [];
    for (const r of s.userSeasonBests.all(userId)) {
        const rank = s.seasonRankOf.get(r.season, r.mode, r.game_type, r.best).rank;
        if (rank <= 10) out.push({ season: r.season, mode: r.mode, gameType: r.game_type, best: r.best, rank, live: r.season === current });
    }
    return out.sort((a, b) => b.season.localeCompare(a.season) || a.rank - b.rank);
}

router.get("/:username", socialLimiter, (req, res) => {
    const u = s.userByNameLc.get(String(req.params.username || "").toLowerCase().slice(0, 40));
    if (!u) return res.status(404).json({ error: "Nie ma takiego gracza" });
    try {
        const plays = s.userPlays.all(u.id);
        const { cur, best } = achievements.streaksFromDates(s.verifiedWinDates.all(u.id).map(r => r.date));
        // Calendar: date → best outcome across game types (last ~6 months).
        const since = new Date(Date.now() - 183 * 86400000).toISOString().slice(0, 10);
        const calendar = {};
        for (const p of plays) {
            if (p.date < since) continue;
            if (calendar[p.date] !== "correct") calendar[p.date] = p.outcome;
        }
        const endless = { tekst: { played: 0, wins: 0 }, audio: { played: 0, wins: 0 } };
        for (const r of s.userResultAgg.all(u.id)) endless[r.cat] = { played: r.played, wins: r.wins || 0 };

        res.setHeader("Cache-Control", "private, no-cache"); // isMe depends on the session
        res.json({
            username: u.username,
            createdAt: u.created_at,
            isMe: !!req.user && req.user.id === u.id,
            streak: { current: cur, best },
            daily: dailySummary(plays.filter(p => !p.imported)),
            importedDailyCount: plays.filter(p => p.imported).length,
            casualStatsVerified: false,
            calendar,
            endless,
            ranked: s.userBests.all(u.id).map(r => ({ mode: r.mode, gameType: r.game_type, best: r.best, runs: r.runs })),
            seasons: seasonPlacements(u.id),
            achievements: achievements.forUser(u.id),
            achievementCategories: achievements.CATEGORIES,
            duels: (() => {
                const a = s.userDuelAgg.get({ u: u.id });
                return {
                    played: a.played || 0, wins: a.wins || 0, draws: a.draws || 0,
                    losses: (a.played || 0) - (a.wins || 0) - (a.draws || 0),
                    recent: s.userDuelsRecent.all({ u: u.id }).map(r => ({
                        type: r.game_type, at: r.finished_at, forfeit: !!r.forfeit, result: r.result,
                        score: [r.my_score, r.opp_score], opponent: r.opp_name, opponentVerified: r.opp_user != null,
                    })),
                };
            })(),
        });
    } catch (e) {
        console.error("[users] profile:", e.message);
        res.status(500).json({ error: "Failed to load profile" });
    }
});

module.exports = router;
