// Opponent for 1 vs 1 when nobody else is around. The bot never sees the
// answer early in a way a player couldn't: it simply "recognises" the song at
// a planned moment of the round, sometimes guesses wrong first, and sometimes
// doesn't know the song at all. Plans are pure data so they survive restarts.
//
// Times are milliseconds from round start. A wrong guess locks the bot for
// CFG.lockMs exactly like a player, so a plan keeps its hit outside that lock.

const LEVELS = Object.freeze({
    latwy:  { name: "Bot Kaseta", unknown: 0.32, step: [4, 8], react: [1400, 3200], miss: 0.45 },
    sredni: { name: "Bot Winyl",  unknown: 0.16, step: [2, 6], react: [900, 2400],  miss: 0.30 },
    trudny: { name: "Bot Mikser", unknown: 0.06, step: [1, 3], react: [600, 1600],  miss: 0.18 },
});
const DEFAULT_LEVEL = "sredni";

// When step i is revealed, in ms from round start (a fixed beat, or a per-step schedule).
const stepStart = (cfg, i) => (Array.isArray(cfg.stepAt) ? cfg.stepAt[Math.min(i, cfg.stepAt.length - 1)] : i * cfg.stepMs);
const normLevel = (l) => (Object.hasOwn(LEVELS, l) ? l : DEFAULT_LEVEL);
const between = (rng, [a, b]) => a + rng() * (b - a);

// lead = bot score minus player score. A gentle rubber band keeps matches
// close: a bot that is ahead slows down, one that is behind speeds up.
function plan({ level, cfg, lockMs, lead = 0, rng = Math.random }) {
    const L = LEVELS[normLevel(level)];
    const band = Math.max(-2, Math.min(2, lead));
    const out = { hitAt: null, misses: [] };
    if (rng() < L.unknown + band * 0.06) return out; // doesn't know this one

    const lastStep = cfg.steps - 1;
    let step = Math.round(between(rng, L.step) + band * 0.8);
    step = Math.max(0, Math.min(lastStep, step));
    let hitAt = stepStart(cfg, step) + between(rng, L.react);

    if (rng() < L.miss) {
        // A confident wrong answer shortly before getting it right.
        const missAt = Math.max(700, hitAt - lockMs - between(rng, [300, 1500]));
        out.misses.push(Math.round(missAt));
        hitAt = Math.max(hitAt, missAt + lockMs + 250);
    }
    if (hitAt >= cfg.limitMs - 300) return { hitAt: null, misses: out.misses.filter(m => m < cfg.limitMs - 300) };
    out.hitAt = Math.round(hitAt);
    return out;
}

module.exports = { LEVELS, DEFAULT_LEVEL, normLevel, plan, stepStart };
