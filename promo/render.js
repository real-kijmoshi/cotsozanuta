// Renders promo/reklama.html to a silent 1080×1920 MP4, frame by frame.
//   node promo/render.js [bpm=90] [fps=30]
//   node promo/render.js 90 30 --stills   → only one still per scene (promo/out/still-*.png)
// Needs Playwright (Chromium) and ffmpeg.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const stills = args.includes("--stills");
const [bpm = 90, fps = 30] = args.filter(a => !a.startsWith("--")).map(Number);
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
        const at = { "1-znasz": 3.6, "2-udowodnij": 7.2, "3-gra": 12.6, "3b-trafione": 14.9, "4-1vs1": 19.5, "5-ficzery": 23.6, "6-nuta": 27.6, "7-cta": 33 };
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
    console.log(`\n${spot.duration.toFixed(1)} s @ ${bpm} BPM → ${mp4}`);
})();
