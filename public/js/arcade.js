// Arcade: short, replayable runs on top of the endless rounds.
//   3 życia     — three hearts; a miss or a give-up costs one, every 5 hits gives one back
//   Jeden strzał — three words (or 2 s of audio), no hints; the first miss ends the run
//   Gorączka    — a 90 s clock that only runs while you are guessing; a hit adds 5 s,
//                 a miss takes 3 s; fewer hints score more and a combo multiplies it
// "Mix" deals every song as lyrics or audio at random. Runs are local only: the
// best score per mode is kept in localStorage, nothing goes to the leaderboards.
// Loaded after js/index.js and uses its globals; index.js calls in through the
// small hooks on window.Arcade.
(function () {
  const MODES = {
    lives:   { name: '3 życia',      icon: '♥♥♥', desc: 'pudło lub poddanie = minus serce · co 5 trafień serce wraca' },
    oneshot: { name: 'Jeden strzał', icon: '1×',  desc: 'trzy słowa albo 2 s audio, bez podpowiedzi · jedno pudło i koniec' },
    fever:   { name: 'Gorączka',     icon: '90s', desc: 'trafienie +5 s, pudło −3 s · mniej podpowiedzi = więcej punktów, combo mnoży' },
  };
  const ORDER = ['lives', 'oneshot', 'fever'];
  const FEVER_MS = 90000, MAX_LIVES = 5;
  const $ = (id) => document.getElementById(id);
  const fx = () => window.CZSFX || null;
  let run = null, clock = 0, lastSec = -1;

  const bestKey = (mode, mix, type) => 'czs_arc_best_' + mode + '_' + (mix ? 'mix' : type);
  const best = (mode, mix, type) => Number(localStorage.getItem(bestKey(mode, mix, type))) || 0;

  // ── HUD (top of the game screen) ────────────────────────────
  const hud = document.createElement('div');
  hud.id = 'arc-hud'; hud.setAttribute('aria-live', 'polite');
  game.prepend(hud);
  function fmtClock(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function mult() { return run && run.mode === 'fever' ? Math.min(4, 1 + Math.floor(run.combo / 3)) : 1; }
  function renderHud() {
    if (!run) { hud.classList.remove('show'); return; }
    let left = '';
    if (run.mode === 'lives') {
      for (let i = 0; i < Math.max(3, run.lives); i++) left += '<i class="ah-heart' + (i < run.lives ? '' : ' gone') + '">♥</i>';
      left = '<span class="ah-hearts" aria-label="' + run.lives + ' życia">' + left + '</span>';
    } else if (run.mode === 'fever') {
      left = '<span class="ah-clock' + (run.left <= 10000 ? ' warn' : '') + '">' + fmtClock(run.left) + '</span>';
    } else left = '<span class="ah-shot">jeden strzał</span>';
    const m = mult();
    hud.innerHTML = '<span class="ah-mode">arcade · ' + MODES[run.mode].name + (run.mix ? ' · mix' : '') + '</span>'
      + left
      + '<span class="ah-score"><span class="ah-lbl">wynik</span><b id="ah-score-val">' + run.score + '</b>'
      + (m > 1 ? '<em class="ah-mult">×' + m + '</em>' : '') + '</span>';
    hud.classList.add('show');
  }

  // ── Picker ──────────────────────────────────────────────────
  const picker = $('arcade-select'), mixBox = $('arc-mix');
  mixBox.checked = localStorage.getItem('czs_arc_mix') === '1';
  mixBox.addEventListener('change', () => { localStorage.setItem('czs_arc_mix', mixBox.checked ? '1' : '0'); renderPicker(); });
  function renderPicker() {
    const type = gameType === 'audio' ? 'audio' : 'lyrics';
    $('arc-type').textContent = mixBox.checked ? 'tekst + audio na zmianę' : (type === 'audio' ? 'audio' : 'tekst');
    $('arc-modes').innerHTML = ORDER.map(m => {
      const b = best(m, mixBox.checked, type);
      return '<button class="rs-mode arc-mode" data-mode="' + m + '">'
        + '<span class="rs-mode-clock">' + MODES[m].icon + '</span>'
        + '<span class="rs-mode-body"><span class="rs-mode-name">' + MODES[m].name + '</span>'
        + '<span class="rs-mode-desc">' + MODES[m].desc + '</span>'
        + (b ? '<span class="arc-best">rekord: ' + b + '</span>' : '') + '</span>'
        + '<span class="rs-mode-arrow">&#8594;</span></button>';
    }).join('');
    $('arc-modes').querySelectorAll('.arc-mode').forEach(btn => btn.addEventListener('click', () => { picker.classList.remove('show'); start(btn.dataset.mode, mixBox.checked); }));
  }
  function openPicker() { renderPicker(); picker.classList.add('show'); }
  $('arcade-card').addEventListener('click', openPicker);
  $('arc-cancel').addEventListener('click', () => picker.classList.remove('show'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && picker.classList.contains('show')) picker.classList.remove('show'); });

  // ── Run lifecycle ───────────────────────────────────────────
  function start(mode, mix) {
    quit();
    stopAudio(); cancelAutoNext(); stopRankedTimer(); dateBar.classList.remove('show');
    endlessStreak = 0; rankedCombo = 0;
    run = { mode, mix, base: gameType, lives: 3, score: 0, combo: 0, bestCombo: 0, hits: 0, left: FEVER_MS, ending: false, over: false };
    setActiveMode('endless');
    renderHud();
    if (mode === 'fever') startClock();
    next();
  }
  function next() {
    if (!run || run.over) return;
    cancelAutoNext(); currentEl.classList.remove('multi');
    if (run.mix) gameType = Math.random() < 0.5 ? 'audio' : 'lyrics';
    gameType === 'audio' ? loadAudioEndless() : loadEndless();
  }
  function startClock() {
    clearInterval(clock); lastSec = -1;
    let last = performance.now();
    clock = setInterval(() => {
      const now = performance.now(), dt = now - last; last = now;
      if (!run || run.over || run.mode !== 'fever') return;
      // The clock only runs while there is something to guess.
      if (!game.classList.contains('show') || solved || document.hidden) return;
      run.left -= dt;
      const sec = Math.ceil(run.left / 1000);
      if (sec !== lastSec) {
        lastSec = sec; renderHud();
        const F = fx();
        if (F && sec > 0 && sec <= 10) { F.sfx.tick(sec <= 3); F.danger(sec); } else if (F) F.danger(0);
      }
      if (run.left <= 0) { run.left = 0; renderHud(); run.ending = true; endGame('giveup'); finish('czas minął', 1500); }
    }, 100);
  }
  function finish(reason, delay) {
    if (!run || run.over) return;
    run.over = true; run.ending = true;
    clearInterval(clock); cancelAutoNext();
    const F = fx(); if (F) { F.danger(0); F.sfx.lose(); }
    document.getElementById('next-btn').classList.remove('show');
    const r = run;
    setTimeout(() => { if (run === r) showEnd(reason); }, delay || 0);
  }
  function showEnd(reason) {
    const r = run, F = fx(), type = r.base === 'audio' ? 'audio' : 'lyrics';
    const key = bestKey(r.mode, r.mix, type), prev = Number(localStorage.getItem(key)) || 0, record = r.score > prev && r.score > 0;
    if (record) localStorage.setItem(key, String(r.score));
    $('arc-eyebrow').textContent = 'arcade · ' + MODES[r.mode].name + (r.mix ? ' · mix' : '') + ' · ' + reason;
    $('arc-stats').innerHTML = '<span><b>' + r.hits + '</b> trafionych</span><span><b>' + r.bestCombo + '</b> najlepsze combo</span>';
    const scoreEl = $('arc-final'), pb = $('arc-pb');
    scoreEl.classList.remove('record'); pb.className = 're-pb'; pb.textContent = '';
    $('arc-end').classList.add('show');
    const fmt = v => v + '<span>pkt</span>';
    const done = () => {
      if (run !== r) return;
      scoreEl.innerHTML = fmt(r.score);
      if (record) {
        scoreEl.classList.add('record'); pb.className = 're-pb new'; pb.textContent = prev ? 'nowy rekord · było ' + prev : 'pierwszy rekord';
        if (F) { F.sfx.record(); F.buzz([12, 40, 12, 40, 30]); F.impact(scoreEl, 'gold'); }
      } else if (prev) pb.textContent = 'twój rekord: ' + prev;
    };
    if (F) F.count(scoreEl, r.score, null, fmt).then(done); else done();
    $('arc-again').focus();
  }
  function quit() {
    clearInterval(clock);
    if (!run) return;
    const F = fx(); if (F) F.danger(0);
    gameType = run.base; currentEl.classList.remove('multi');
    run = null;
    $('arc-end').classList.remove('show');
    renderHud();
  }
  $('arc-again').addEventListener('click', () => { const r = run; if (!r) return; $('arc-end').classList.remove('show'); start(r.mode, r.mix); });
  $('arc-menu').addEventListener('click', () => { quit(); document.getElementById('home-link').click(); });

  // ── Hooks called from index.js ──────────────────────────────
  window.Arcade = {
    active: () => !!run,
    label: () => run ? 'arcade · ' + MODES[run.mode].name + (run.mix ? ' · mix' : '') : '',
    quit,
    next,
    // After a round is on screen: Jeden strzał shows three words / 2 s and locks hints.
    async roundStarted() {
      if (!run || run.mode !== 'oneshot') return;
      revealBtn.disabled = true; $('hint-lock').textContent = ''; // no hints in this mode
      if (currentIsAudio) {
        audioSnippetIdx = 1; audioLimitMs = AUDIO_SNIPPETS[1];
        refreshAudioSegments(); updateAudioLabel();
        return;
      }
      for (let i = 0; i < 2; i++) {
        const w = await fetchWord();
        if (w === null || !run || solved) break;
        revealedWords.push(w); wordIndex++;
      }
      if (run && !solved) { currentEl.classList.add('multi'); renderWords(revealedWords.length); }
    },
    // A correct answer. Returns true when the arcade handled the celebration.
    hit(how, at) {
      if (!run) return false;
      const F = fx();
      run.hits++; run.combo++; run.bestCombo = Math.max(run.bestCombo, run.combo);
      let pts = 1, extra = '';
      if (run.mode === 'fever') {
        const used = currentIsAudio ? audioSnippetIdx : revealCount;
        pts = Math.max(1, 5 - used) * mult();
        run.left += 5000;
        extra = ' · +5 s';
      }
      if (run.mode === 'lives' && run.hits % 5 === 0 && run.lives < MAX_LIVES) { run.lives++; extra = ' · +1 serce'; }
      run.score += pts;
      renderHud();
      if (F) {
        const gold = run.combo >= 3;
        F.impact(at, gold ? 'gold' : 'win');
        F.sfx.hit(Math.min(run.combo - 1, 9)); F.buzz(gold ? [12, 40, 24] : 18);
        F.stamp(gold ? 'combo ×' + run.combo : '+' + pts, how + extra, gold ? 'gold' : 'win', 900);
        F.pop($('ah-score-val'), '+' + pts); F.kick($('ah-score-val'), 'slam');
        if (extra.includes('serce')) F.kick(hud.querySelector('.ah-hearts'), 'slam');
      }
      return true;
    },
    // A wrong guess. Returns { stop } when the run is over, or { msg } to show.
    miss() {
      if (!run || run.ending) return null;
      run.combo = 0;
      const F = fx();
      if (run.mode === 'fever') {
        run.left = Math.max(0, run.left - 3000); renderHud();
        if (F) F.pop(hud.querySelector('.ah-clock'), '−3 s', 'bad');
        return { msg: 'nie to — minus 3 sekundy' };
      }
      if (run.mode === 'lives') {
        run.lives--; renderHud();
        if (F) F.kick(hud.querySelector('.ah-hearts'), 'hurt');
        if (run.lives > 0) return { msg: 'nie to — ' + (run.lives === 1 ? 'zostało ostatnie życie' : 'zostały ' + run.lives + ' życia') };
        run.ending = true; endGame('giveup'); finish('koniec żyć', 1700);
        return { stop: true };
      }
      run.ending = true; endGame('giveup'); finish('pudło', 1700);
      return { stop: true };
    },
    // The round was given up (button, or forced by miss/clock above).
    gaveUp() {
      if (!run || run.ending) return;
      run.combo = 0;
      if (run.mode === 'lives') {
        run.lives--; renderHud();
        const F = fx(); if (F) F.kick(hud.querySelector('.ah-hearts'), 'hurt');
        if (run.lives <= 0) { finish('koniec żyć', 1700); return; }
      } else if (run.mode === 'oneshot') { finish('poddane', 1700); return; }
      renderHud();
      armAutoNext(2600);
    },
    autoNextMs: () => run ? 1500 : 0,
  };
})();
