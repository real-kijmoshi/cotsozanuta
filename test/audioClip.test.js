const test = require("node:test");
const assert = require("node:assert");
const { spawnSync } = require("node:child_process");
const { filters, measureGain, encode } = require("../src/audioClip");

const pcm = (mp3) => {
    const r = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", "44100", "pipe:1"], { input: mp3, maxBuffer: 1e8 });
    const b = r.stdout; const out = new Int16Array(b.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(i * 2);
    return out;
};
const peak = (x, a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i])); return m; };
const noise = (amp) => spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "anoisesrc=d=6:c=pink:a=" + amp, "-f", "mp3", "pipe:1"], { maxBuffer: 1e8 }).stdout;

test("clip filters fade both edges and cap the level", () => {
    const f = filters(2000, -3);
    assert.match(f, /volume=-3\.0dB/);
    assert.match(f, /alimiter/);
    assert.match(f, /afade=t=in/);
    assert.match(f, /afade=t=out:st=1\.940/);
    assert.doesNotMatch(filters(30000, 0), /afade=t=out/);
});

test("songs at different levels come out at a similar loudness, without clicks", async () => {
    const levels = [];
    for (const amp of [0.9, 0.45]) {
        const src = noise(amp);
        const clip = await encode(src, 3500, await measureGain(src));
        const x = pcm(clip);
        assert.ok(peak(x, 0, 200) < 1500, "starts from (near) silence");
        assert.ok(peak(x, x.length - 300, x.length) < 2500, "ends near silence");
        const mid = Math.floor(x.length / 2);
        levels.push(peak(x, mid, mid + 4410));
    }
    const ratio = Math.max(...levels) / Math.min(...levels);
    assert.ok(ratio < 1.6, "levels close: " + levels.join(" vs "));
});
