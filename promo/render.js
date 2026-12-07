// Renders promo.html frame by frame and pipes it into ffmpeg together with the beat.
// Usage: node promo/render.js [out.mp4] [fps]
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const path = require('path');

(async () => {
  const dir = __dirname;
  const out = path.resolve(process.argv[2] || path.join(dir, 'cotsozanuta-2.0.0-promo.mp4'));
  const fps = Number(process.argv[3] || 30);
  const wav = path.join(dir, 'beat.wav');
  execFileSync('python3', [path.join(dir, 'beat.py'), wav], { stdio: 'inherit' });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto('file://' + path.join(dir, 'promo.html'));
  await page.evaluate(() => document.fonts.ready);
  const duration = await page.evaluate(() => window.DURATION);
  const frames = Math.round(duration * fps);

  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
    '-i', wav,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });

  for (let i = 0; i < frames; i++) {
    await page.evaluate(t => window.render(t), i / fps);
    const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 60 === 0) process.stdout.write(`frame ${i}/${frames}\n`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await browser.close();
  console.log('done:', out);
})();
