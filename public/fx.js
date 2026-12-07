// Game feedback kit: short synth sounds, haptics, a hit stamp and "+1" pops.
// No audio files, nothing to load. One switch (czs_sfx) mutes every sound,
// the same one the 1 vs 1 page uses. Motion follows prefers-reduced-motion.
(function () {
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ctx = null, master = null;
  const on = () => localStorage.getItem('czs_sfx') !== '0';
  function audio() {
    if (!on()) return null;
    try {
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C(); master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { return null; }
    return ctx;
  }
  // Sounds can only start after a tap; open the context on the first one.
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { if (on()) audio(); }, { passive: true }));

  function tone(freq, at, dur, vol, kind, slide) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + (at || 0), o = c.createOscillator(), g = c.createGain();
    o.type = kind || 'triangle';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.07, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  // Pentatonic ladder: each step of a streak sounds one note higher.
  const LADDER = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];
  const note = (n) => LADDER[Math.max(0, Math.min(LADDER.length - 1, n))];
  const sfx = {
    hit(level) { const n = note(level || 0); tone(n, 0, 0.09, 0.07); tone(n * 1.5, 0.07, 0.18, 0.06); },
    miss() { tone(170, 0, 0.14, 0.06, 'triangle', 120); },
    tick(hi) { tone(hi ? 1320 : 990, 0, 0.04, 0.035, 'square'); },
    reveal() { tone(740, 0, 0.05, 0.03); },
    milestone() { [0, 2, 4, 7].forEach((k, i) => tone(note(k), i * 0.075, i === 3 ? 0.34 : 0.1, 0.065)); },
    lose() { tone(330, 0, 0.16, 0.055); tone(247, 0.12, 0.3, 0.055); },
  };
  const buzz = (p) => { try { if (navigator.vibrate && !calm()) navigator.vibrate(p); } catch (e) { /* ignore */ } };

  let stampEl = null, stampTimer = 0;
  // Big tilted sticker in the middle of the screen. kind: win | lose | gold
  function stamp(main, sub, kind, ms) {
    if (!stampEl) {
      stampEl = document.createElement('div');
      stampEl.className = 'fx-stamp'; stampEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(stampEl);
    }
    if (calm()) return;
    const esc = window.CZS ? CZS.esc : (s) => String(s);
    stampEl.innerHTML = '<b>' + esc(main) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '');
    stampEl.className = 'fx-stamp'; void stampEl.offsetWidth;
    stampEl.className = 'fx-stamp go ' + (kind || 'win');
    stampEl.style.setProperty('--fx-ms', (ms || 1100) + 'ms');
    clearTimeout(stampTimer); stampTimer = setTimeout(() => { stampEl.className = 'fx-stamp'; }, ms || 1100);
  }
  // Small "+1" that rises off an element (a score, a button).
  function pop(el, text, kind) {
    if (!el || calm()) return;
    const r = el.getBoundingClientRect(), p = document.createElement('div');
    p.className = 'fx-pop ' + (kind || ''); p.textContent = text; p.setAttribute('aria-hidden', 'true');
    p.style.left = (r.left + r.width / 2) + 'px'; p.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 900);
  }
  // Re-trigger a one-shot CSS animation class on an element.
  function kick(el, cls) {
    if (!el || calm()) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  }
  window.CZSFX = {
    sfx, buzz, stamp, pop, kick,
    soundOn: on,
    setSound(v) { localStorage.setItem('czs_sfx', v ? '1' : '0'); if (v) { audio(); sfx.reveal(); } },
  };
})();
