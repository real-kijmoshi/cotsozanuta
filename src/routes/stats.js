const express = require("express");
const { dayKey, validDay } = require("../../public/calendar");
const db = require("../../utils/db");
const { statsLimiter, publicGetLimiter } = require("../rateLimiters");

const router = express.Router();

router.get("/:date", publicGetLimiter, (req, res) => {
    const { date } = req.params;
    try {
        // Past days never change — cache for an hour; today keeps moving (home-screen counter).
        const isToday = date === dayKey();
        res.setHeader("Cache-Control", isToday ? "public, max-age=30" : "public, max-age=3600, stale-while-revalidate=86400");
        const day = db.getStatsByDate(date);
        const all = [...day.correct, ...day.giveup];
        if (!all.length) return res.json({ total: 0, correctCount: 0, buckets: [] });

        const max = all.reduce((a, b) => a > b ? a : b, -Infinity);
        // Pre-compute frequency counts in O(n) instead of O(n * buckets)
        const correctFreq = new Map();
        const giveupFreq  = new Map();
        for (const w of day.correct) correctFreq.set(w, (correctFreq.get(w) || 0) + 1);
        for (const w of day.giveup)  giveupFreq.set(w,  (giveupFreq.get(w)  || 0) + 1);
        const buckets = [];
        for (let i = 1; i <= Math.min(max, 30); i++) {
            buckets.push({
                words: i,
                correct: correctFreq.get(i) || 0,
                giveup:  giveupFreq.get(i)  || 0,
            });
        }
        res.json({ total: all.length, correctCount: day.correct.length, buckets });
    } catch (e) {
        console.error("[stats] GET:", e.message);
        res.status(500).json({ error: "Failed to read stats" });
    }
});

// Old clients may call this endpoint; never trust a client-reported public result.
router.post("/:date", statsLimiter, (_req, res) => res.status(410).json({ error: "Daily statistics are recorded by the game server" }));

module.exports = router;
