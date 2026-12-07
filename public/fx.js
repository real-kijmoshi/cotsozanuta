// Game feedback kit: short synth sounds, haptics, a hit stamp and "+1" pops,
// impact rings and flashes, a decoding word reveal, a score roll-up, the
// last-seconds heartbeat and the audio-round waveform.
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
  // A few more sounds: a soft swoosh when the answer card lands, a counter tick
  // for the score roll-up, a heartbeat for the last seconds and a record fanfare.
  sfx.swoosh = () => { tone(220, 0, 0.18, 0.025, 'sine', 660); };
  sfx.count = (i) => tone(note(Math.min(9, 2 + (i % 8))), 0, 0.035, 0.03, 'square');
  sfx.beat = (hi) => { tone(hi ? 72 : 60, 0, 0.16, 0.16, 'sine', 40); };
  sfx.record = () => { [0, 4, 7, 9].forEach((k, i) => tone(note(k), i * 0.09, 0.12, 0.06)); tone(note(9) * 1.5, 0.4, 0.5, 0.05); };

  // One fixed layer for screen-wide flashes and shockwave rings.
  let layer = null;
  function fxLayer() {
    if (!layer) {
      layer = document.createElement('div'); layer.className = 'fx-layer'; layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    return layer;
  }
  // A hit that lands: a ring bursts out of `el` and the screen edge flashes.
  // kind: win | gold | miss
  function impact(el, kind) {
    if (calm()) return;
    const l = fxLayer(), r = el && el.getBoundingClientRect && el.getBoundingClientRect();
    const x = r && r.width ? r.left + r.width / 2 : innerWidth / 2, y = r && r.height ? r.top + r.height / 2 : innerHeight * 0.4;
    const f = document.createElement('div'); f.className = 'fx-flash ' + (kind || 'win');
    l.appendChild(f); setTimeout(() => f.remove(), 700);
    if (kind === 'miss') return;
    for (let i = 0; i < (kind === 'gold' ? 2 : 1); i++) {
      const ring = document.createElement('div'); ring.className = 'fx-ring ' + (kind || 'win');
      ring.style.left = x + 'px'; ring.style.top = y + 'px'; ring.style.animationDelay = (i * 110) + 'ms';
      l.appendChild(ring); setTimeout(() => ring.remove(), 900 + i * 110);
    }
  }
  // Physical shake of a block; strength in px. Uses WAAPI so it never fights CSS.
  function jolt(el, strength) {
    if (!el || calm() || !el.animate) return;
    const s = strength || 6, k = [];
    for (let i = 0; i <= 6; i++) { const d = s * (1 - i / 6); k.push({ transform: 'translate(' + (i % 2 ? -d : d).toFixed(1) + 'px,' + ((i % 3) - 1) * d * 0.25 + 'px)' }); }
    k.push({ transform: 'none' });
    el.animate(k, { duration: 320, easing: 'ease-out' });
  }
  // The word arrives scrambled and locks in letter by letter, left to right.
  const GLYPHS = 'ABCDEFGHIJKLMNOPRSTUWYZĄĆĘŁŃÓŚŹŻ#%&?!';
  let decodeRaf = 0;
  function decode(el, text) {
    cancelAnimationFrame(decodeRaf);
    if (!el) return;
    if (calm() || !text) { el.textContent = text; return; }
    const chars = [...text], t0 = performance.now(), per = Math.max(14, Math.min(38, 260 / chars.length));
    el.setAttribute('aria-label', text);
    const step = (now) => {
      const done = Math.floor((now - t0 - 40) / per);
      let out = '';
      chars.forEach((c, i) => { out += (i < done || c === ' ') ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]; });
      el.textContent = out;
      if (done < chars.length) decodeRaf = requestAnimationFrame(step);
      else { el.textContent = text; el.removeAttribute('aria-label'); }
    };
    decodeRaf = requestAnimationFrame(step);
  }
  // Rolls a number from 0 up to `to`, ticking as it goes; resolves when done.
  function count(el, to, ms, fmt) {
    return new Promise(res => {
      const show = fmt || (v => String(v));
      if (!el) return res();
      if (calm() || to <= 0) { el.innerHTML = show(to); return res(); }
      const t0 = performance.now(), dur = ms || Math.min(1400, 300 + to * 60);
      let last = -1;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - p, 3)));
        if (v !== last) { last = v; el.innerHTML = show(v); if (v > 0) sfx.count(v); }
        if (p < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }
  // Last seconds of a timed round: the screen edge pulses red with each second.
  function danger(sec) {
    const l = fxLayer();
    if (!sec) { l.classList.remove('danger'); return; }
    if (calm()) return;
    l.classList.add('danger');
    l.style.setProperty('--fx-danger', String(Math.min(1, 0.35 + (10 - sec) * 0.07)));
    kick(l, 'beat');
    sfx.beat(sec <= 3);
  }
  // Waveform for the audio round. There is no real signal to analyse (Deezer
  // previews are cross-origin), so the shape is a stable pseudo-waveform seeded
  // by the song; what moves is real: the playhead, the unlocked part and the
  // bars bouncing while the clip plays. `state()` returns
  // { pos, limit, total, playing, solved, seed }, all times in ms.
  function wave(canvas, state) {
    if (!canvas || !canvas.getContext) return { wake() {} };
    const g = canvas.getContext('2d');
    let raf = 0, seed = null, heights = [], until = 0, shownLimit = 0, sweep = 1;
    const hash = (str) => { let x = 2166136261; for (const c of str) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
    const rnd = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    function shape(n, s) {
      const r = rnd(s || 7), out = [];
      let a = 0.5;
      for (let i = 0; i < n; i++) {
        a += (r() - 0.5) * 0.45; a = Math.max(0.18, Math.min(1, a));
        const phrase = 0.75 + 0.25 * Math.sin(i / n * Math.PI * 6 + (s % 7));
        out.push(Math.max(0.12, Math.min(1, a * phrase * (0.7 + r() * 0.5))));
      }
      const top = Math.max(...out);
      return out.map(v => Math.sqrt(v / top));
    }
    function frame(now) {
      raf = 0;
      if (!canvas.isConnected) return;
      if (!canvas.offsetParent) { if (now < until) raf = requestAnimationFrame(frame); return; }
      const st = state(), dpr = Math.min(2, devicePixelRatio || 1);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const bw = 3, gap = 2, n = Math.max(8, Math.floor((w + gap) / (bw + gap)));
      if (seed !== st.seed || heights.length !== n) { seed = st.seed; heights = shape(n, hash(String(st.seed))); sweep = 0; }
      sweep = Math.min(1, sweep + 0.06);
      const target = st.solved ? st.total : st.limit;
      shownLimit += (target - shownLimit) * (calm() ? 1 : 0.14);
      const t = now / 1000, mid = h / 2, beat = st.playing ? Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 1.5)), 8) : 0;
      for (let i = 0; i < n; i++) {
        const ms = (i + 0.5) / n * st.total, x = i * (bw + gap);
        const open = ms <= shownLimit, played = st.playing && ms <= st.pos;
        let amp = heights[i] * Math.min(1, sweep * 1.4 - i / n * 0.4);
        if (st.playing && open) {
          const prox = Math.max(0, 1 - Math.abs(ms - st.pos) / 1800);
          amp *= 1 + prox * (0.35 * Math.sin(t * 22 + i) + 0.25) + beat * 0.18;
        }
        if (!open) amp *= 0.5; // still hidden: a dim silhouette of what's left
        const bh = Math.max(2, Math.min(h, amp * h * 0.92));
        g.fillStyle = played ? '#ff3b2e' : open ? 'rgba(242,233,228,' + (st.solved ? 0.62 : 0.55) + ')' : 'rgba(242,233,228,0.09)';
        if (played && Math.abs(ms - st.pos) < 260) { g.shadowColor = 'rgba(255,59,46,.9)'; g.shadowBlur = 10; } else g.shadowBlur = 0;
        g.fillRect(x, mid - bh / 2, bw, bh);
      }
      g.shadowBlur = 0;
      if (st.playing || now < until || Math.abs(target - shownLimit) > 20 || sweep < 1) raf = requestAnimationFrame(frame);
    }
    const api = { wake(ms) { until = Math.max(until, performance.now() + (ms || 600)); if (!raf) raf = requestAnimationFrame(frame); } };
    addEventListener('resize', () => api.wake(50), { passive: true });
    return api;
  }

  window.CZSFX = {
    sfx, buzz, stamp, pop, kick, impact, jolt, decode, count, danger, wave,
    soundOn: on,
    setSound(v) { localStorage.setItem('czs_sfx', v ? '1' : '0'); if (v) { audio(); sfx.reveal(); } },
  };
})();
