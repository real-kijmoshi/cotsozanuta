// Renders promo/reklama.html to a silent 1080×1920 MP4, frame by frame.
//   node promo/render.js [bpm=71.777] [fps=30] [--audio=plik.mp4 --from=20.132]
//   (71.777 = „Nic nie mija” 143,55 BPM liczone co drugi bit; --audio dokleja dźwięk od podanej sekundy)
//   node promo/render.js 90 30 --stills   → only one still per scene (promo/out/still-*.png)
// Needs Playwright (Chromium) and ffmpeg.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const stills = args.includes("--stills");
const [bpm = 71.777, fps = 30] = args.filter(a => !a.startsWith("--")).map(Number);
const opt = (k) => (args.find(a => a.startsWith("--" + k + "=")) || "").split("=").slice(1).join("=");
const OUT = path.join(__dirname, "out");
const FRAMES = path.join(OUT, "frames");

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    await page.goto("file://" + path.join(__dirname, "reklama.html") + "?bpm=" + bpm);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.renderMode());
    const spot = await page.evaluate(() => window.SPOT);
    const beat = 60 / spot.bpm;
    const stage = await page.$("#stage");

    if (stills) {
        const at = { "01-hook": 3.6, "02-tekst": 8.6, "03-tekst-typing": 11.2, "04-trafione": 13.2, "05-nasluch": 15.6, "06-audio": 16.5, "07-audio2": 20.5, "08-audio-typing": 23.2, "09-audio-ok": 25.2, "10-duel": 27.7, "11-duel-win": 29.6, "12-cta": 37 };
        for (const [name, b] of Object.entries(at)) {
            await page.evaluate(t => window.seek(t), b * beat);
            await stage.screenshot({ path: path.join(OUT, `still-${name}.png`) });
        }
        console.log("stills →", OUT);
        return browser.close();
    }

    fs.rmSync(FRAMES, { recursive: true, force: true });
    fs.mkdirSync(FRAMES, { recursive: true });
    const total = Math.ceil(spot.duration * fps);
    for (let f = 0; f < total; f++) {
        await page.evaluate(t => window.seek(t), f / fps);
        await stage.screenshot({ path: path.join(FRAMES, String(f).padStart(5, "0") + ".jpg"), type: "jpeg", quality: 92 });
        if (f % 60 === 0) process.stdout.write(`\r${f}/${total}`);
    }
    await browser.close();
    const mp4 = path.join(OUT, `cotsozanuta-spot-${bpm}bpm.mp4`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", path.join(FRAMES, "%05d.jpg"),
        "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4]);
    fs.rmSync(FRAMES, { recursive: true, force: true });
    if (opt("audio")) {
        const withAudio = mp4.replace(/\.mp4$/, "-dzwiek.mp4");
        const from = parseFloat(opt("from")) || 0;
        execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-ss", String(from), "-i", opt("audio"),
            "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-af", "apad", "-t", spot.duration.toFixed(3), withAudio]);
        console.log("z dźwiękiem →", withAudio);
    }
    console.log(`\n${spot.duration.toFixed(1)} s @ ${bpm} BPM → ${mp4}`);
})();
