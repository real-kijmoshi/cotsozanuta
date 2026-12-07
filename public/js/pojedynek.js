(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => CZS.esc(String(s == null ? '' : s));
  const SNIPPETS = [1000, 2000, 3500, 6000, 10000, 16000, 24000];
  const urlCode = (location.pathname.match(/^\/d\/([a-z0-9]+)/i) || [])[1];

  let type = localStorage.getItem('czs_duel_type') === 'audio' ? 'audio' : 'tekst';
  let code = null, token = null, es = null, st = null, offset = 0;
  let lastWordCount = 0, lastStep = -1, lastRound = 0, lastStatus = null, rafId = 0, feedTimer = 0;
  let acItems=[],acFocus=-1,acSeq=0,acTimer=0,acBlurTimer=0,guessPending=false;
  const LEVELS = ['latwy', 'sredni', 'trudny'];
  let level = LEVELS.includes(localStorage.getItem('czs_duel_lvl')) ? localStorage.getItem('czs_duel_lvl') : 'sredni';
  const BOT_OFFER_AFTER = 8000, BOT_AUTO_IN = 10000, BOT_REOFFER = 30000;
  let botOfferAt = 0, botAutoAt = 0, botOfferTimer = 0, botRequested = false;
  let lastScores = null, celebrated = false, typingTimer = 0;
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const views = ['v-start', 'v-join', 'v-lobby', 'v-match', 'v-loading'];
  function show(id) { views.forEach(v => $(v).classList.toggle('show', v === id)); if (typeof livePolling === 'function') setTimeout(livePolling, 0); }
  const serverNow = () => Date.now() + offset;
  const tokKey = (c) => 'czs_duel_' + c;

  // ── start screen ───────────────────────────────────────────
  function syncSeg() {
    document.querySelectorAll('#type-seg button').forEach(b => { b.classList.toggle('active', b.dataset.t === type); b.setAttribute('aria-pressed', String(b.dataset.t === type)); });
  }
  // Avatars: bots get a face, people an initial on a colour derived from the nick.
  function ava(p, extra) {
    if (!p) return '<span class="ava ghost' + (extra ? ' ' + extra : '') + '">?</span>';
    if (p.bot) return '<span class="ava bot lv-' + esc(p.bot) + (extra ? ' ' + extra : '') + '"><i></i></span>';
    let h = 0; for (const ch of String(p.name)) h = (h * 31 + ch.codePointAt(0)) % 360;
    const letter = (Array.from(String(p.name).replace(/^gość/i, 'G'))[0] || '?').toUpperCase();
    return '<span class="ava' + (extra ? ' ' + extra : '') + '" style="--h:' + h + '">' + esc(letter) + '</span>';
  }
  (function heroEq() {
    const eq = $('hero-eq'); if (!eq) return;
    const n = window.innerWidth < 520 ? 30 : 46; let h = '';
    for (let k = 0; k < n; k++) {
      const mid = 1 - Math.abs(k - n / 2) / (n / 2), hh = (0.35 + Math.random() * 0.65) * (0.45 + mid * 0.55);
      h += '<i style="--h:' + hh.toFixed(2) + ';--d:' + (0.45 + Math.random() * 0.8).toFixed(2) + 's;--dl:-' + (Math.random() * 1.5).toFixed(2) + 's"></i>';
    }
    eq.innerHTML = h;
  })();
  document.querySelectorAll('#type-seg button').forEach(b => b.addEventListener('click', () => {
    type = b.dataset.t; localStorage.setItem('czs_duel_type', type); syncSeg();
  }));
  $('nick').value = $('join-nick').value = localStorage.getItem('czs_duel_nick') || '';
  function nickVisible() {
    $('nick-box').style.display = CZS.me ? 'none' : '';
    $('join-nick-box').style.display = CZS.me ? 'none' : '';
  }
  CZS.onAuth(nickVisible);

  async function openRoom(path, msgEl, nickEl, extra) {
    const name = nickEl.value.trim();
    if (name) localStorage.setItem('czs_duel_nick', name);
    msgEl.textContent = '';
    const r = await CZS.api('POST', path, { type, name, ...(extra || {}) });
    if (!r.ok) { msgEl.textContent = r.data.error || 'Nie udało się'; return; }
    enter(r.data.code, r.data.token);
  }
  $('quick-btn').addEventListener('click', () => openRoom('/api/duels/quick', $('start-msg'), $('nick')));
  $('invite-btn').addEventListener('click', () => openRoom('/api/duels', $('start-msg'), $('nick')));
  document.querySelectorAll('#bot-pick button').forEach(b => b.addEventListener('click', () => {
    level = b.dataset.l; localStorage.setItem('czs_duel_lvl', level);
    openRoom('/api/duels/bot', $('start-msg'), $('nick'), { level });
  }));
  $('join-btn').addEventListener('click', async () => {
    const name = $('join-nick').value.trim();
    if (name) localStorage.setItem('czs_duel_nick', name);
    $('join-msg').textContent = '';
    const r = await CZS.api('POST', '/api/duels/' + urlCode + '/join', { name });
    if (!r.ok) { $('join-msg').textContent = r.data.error || 'Nie udało się dołączyć'; return; }
    enter(r.data.code, r.data.token);
  });

  // ── room connection ────────────────────────────────────────
  function enter(c, t) {
    code = c; token = t;
    sessionStorage.setItem(tokKey(c), t);
    if (location.pathname !== '/d/' + c) history.replaceState(null, '', '/d/' + c);
    connect();
  }
  function connect() {
    if (es) es.close();
    show('v-loading');
    es = new EventSource('/api/duels/' + code + '/events');
    es.addEventListener('state', (e) => { const s = JSON.parse(e.data); offset = s.now - Date.now(); render(s); });
    es.addEventListener('miss', (e) => onMiss(JSON.parse(e.data)));
    es.addEventListener('achievements', (e) => CZS.celebrate(JSON.parse(e.data)));
    es.addEventListener('typing', (e) => onTyping(JSON.parse(e.data)));
    const stream=es,roomCode=code;
    es.onerror = async () => {
      if(es!==stream||code!==roomCode)return;
      stopAudio();clearAc();lastStatus=null;st=null;show('v-loading');
      // EventSource retries by itself; stop only when the room is gone.
      if (stream.readyState !== EventSource.CLOSED) return;
      const r = await CZS.api('GET', '/api/duels/' + code);
      if(es!==stream||code!==roomCode)return;
      if(r.status===0||r.status>=500){setTimeout(()=>{if(es===stream&&code===roomCode)connect()},2000);return;}
      if (!r.ok || !r.data.token) return roomGone(); // room closed, or we're no longer in it
      token = r.data.token;
      setTimeout(()=>{if(es===stream&&code===roomCode)connect()},1000);
    };
  }
  function roomGone() {
    if (es) es.close();
    es = null; st = null;stopAudio();clearAc();lastStatus=null;
    sessionStorage.removeItem(tokKey(code));
    history.replaceState(null, '', '/pojedynek');
    show('v-start');
    $('start-msg').textContent = 'Pokój wygasł albo został zamknięty.';
  }
  async function post(action, body) {
    return CZS.api('POST', '/api/duels/' + code + '/' + action, { token, ...(body || {}) });
  }

  // ── render ─────────────────────────────────────────────────
  function render(s) {
    const prevStatus = lastStatus;
    st = s; lastStatus = s.status;
    document.body.classList.toggle('in-match', s.status === 'round');
    if (prevStatus === 'round' && s.status !== 'round' && s.last) CZS.buzz(s.last.winner === s.you ? [12, 40, 24] : 60);
    if (s.recovering) { stopAudio();setGuessEnabled(false);lastStatus=null;show('v-loading');return; }
    if (s.status !== 'lobby') stopBotOffer();
    if (s.status === 'countdown' && prevStatus !== 'countdown' && !s.roundNo) { celebrated = false; lastScores = null; playIntro(s); }
    if (prevStatus === 'round' && s.last && (s.status === 'between' || s.status === 'done')) flash(s.last.winner < 0 ? 'none' : s.last.winner === s.you ? 'win' : 'lose');
    if (s.status === 'lobby') return renderLobby(s);
    show('v-match');
    renderScore(s);
    if (s.status === 'countdown') renderCountdown(s);
    else if (s.status === 'round') renderRound(s, prevStatus !== 'round');
    else if (s.status === 'between') renderBetween(s);
    else if (s.status === 'done') renderDone(s);
  }

  function slotHtml(p, isMe, searching) {
    if (!p) return ava(null, searching ? 'spin' : '') + '<b>' + (searching ? '???' : '&#8230;') + '</b><span>' + (searching ? 'szukam&#8230;' : 'czeka') + '</span>';
    const tag = !p.connected ? '<span>rozłączony</span>' : p.ready ? '<span class="ok">gotowy &#10003;</span>' : '<span>' + (isMe ? 'ty' : 'nie gotowy') + '</span>';
    return ava(p) + '<b>' + esc(p.name) + (p.verified ? ' <span class="vbadge" title="konto">&#10003;</span>' : '') + (p.bot ? ' <span class="botbadge">bot</span>' : '') + '</b>' + tag;
  }
  function renderLobby(s) {
    show('v-lobby');
    const me = s.players[s.you], opp = s.players[1 - s.you];
    const searchingNow = s.public && !opp;
    $('arena').classList.toggle('searching', searchingNow);
    $('slot-0').className = 'fighter me'; $('slot-0').innerHTML = slotHtml(me, true);
    $('slot-1').className = 'fighter' + (opp ? ' in' : ' empty'); $('slot-1').innerHTML = slotHtml(opp, false, searchingNow);
    $('lobby-pill').textContent = (s.public ? 'szybka gra' : 'pokój prywatny') + ' · ' + s.type;
    $('lobby-invite').style.display = !s.public && !opp ? '' : 'none';
    const searching = s.public && !opp;
    $('lobby-searching').style.display = searching ? '' : 'none';
    if (searching) {
      if (!searchingSince) searchingSince = Date.now();
      $('share-url').value = location.origin + '/d/' + s.code;
      const reveal = () => { if (st && st.status === 'lobby' && st.public && st.players.length < 2) $('lobby-share').style.display = ''; };
      if (Date.now() - searchingSince > 15000) reveal(); else setTimeout(reveal, 15000 - (Date.now() - searchingSince));
      drawLive();
      botOfferLoop();
    } else { searchingSince = 0; $('lobby-share').style.display = 'none'; stopBotOffer(); }
    $('invite-url').value = location.origin + '/d/' + s.code;
    const rb = $('ready-btn');
    rb.style.display = opp ? '' : 'none';
    rb.textContent = me.ready ? 'czekam na rywala…' : 'gotowy';
    rb.className = 'btn big' + (me.ready ? '' : ' primary');
  }

  function pips(n, target, pop) { let h = ''; for (let i = 0; i < target; i++) h += '<i class="pip' + (i < n ? ' on' : '') + (pop && i === n - 1 ? ' pop' : '') + '"></i>'; return h; }
  function renderScore(s) {
    const me = s.players[s.you], opp = s.players[1 - s.you] || { name: '—', score: 0, connected: true };
    const nm = (p) => esc(p.name) + (p.bot ? ' <span class="botbadge">bot</span>' : '') + (p.gone ? '<span class="off">wyszedł</span>' : !p.connected ? '<span class="off">rozłączony</span>' : '');
    const popMe = lastScores && me.score > lastScores[0], popOpp = lastScores && opp.score > lastScores[1];
    lastScores = [me.score, opp.score];
    $('pl-me').innerHTML = ava(me, 'sm') + '<div class="pl-txt"><div class="pl-name">' + nm(me) + ' <span class="you">(ty)</span></div><div class="pips">' + pips(me.score, s.target, popMe) + '</div></div>';
    $('pl-opp').innerHTML = ava(s.players[1 - s.you], 'sm') + '<div class="pl-txt"><div class="pl-name">' + nm(opp) + '</div><div class="typing">pisze&#8230;</div><div class="pips">' + pips(opp.score, s.target, popOpp) + '</div></div>';
    $('round-no').textContent = s.roundNo ? 'runda ' + s.roundNo : s.type;
  }

  function setGuessEnabled(on) {
    $('guess-box').style.display = on ? '' : 'none';
    if (!on) { clearAc(); $('guess').value = ''; }
  }

  function renderCountdown(s) {
    setGuessEnabled(false);
    $('match-btns').innerHTML = '';
    lastWordCount = 0; lastStep = -1;
    const tick = () => {
      if (st !== s || s.status !== 'countdown') return;
      const left = Math.max(0, Math.ceil((s.countdownEndsAt - serverNow()) / 1000));
      $('stage').innerHTML = '<div class="big-count">' + (left || '!') + '</div><div class="stage-sub">' + (s.roundNo ? '' : 'przygotuj się') + '</div>';
      if (left > 0) setTimeout(tick, 200);
    };
    tick();
    timerLoop(null);
  }

  function renderRound(s, fresh) {
    const r = s.round;
    if (fresh || s.roundNo !== lastRound) {
      lastRound = s.roundNo; lastWordCount = 0; lastStep = -1;
      $('feed').innerHTML = '';
      setGuessEnabled(true);
      $('guess').value = ''; clearAc();
      if (window.matchMedia('(pointer:fine)').matches) $('guess').focus();
      $('match-btns').innerHTML = '';
    }
    if (s.type === 'audio') {
      if (fresh || !$('play-btn')) {
        $('stage').innerHTML = '<button class="play" id="play-btn" aria-label="Odtwórz fragment"><svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button>'
          + '<div class="frags" id="frags"></div><div class="stage-sub" id="frag-sub"></div>';
        $('play-btn').addEventListener('click', () => playSnippet(st.round && st.round.step));
      }
      const a = $('audio');
      if (a.dataset.src !== r.deezer) { stopAudio();a.src=r.deezer;a.dataset.src=r.deezer;a.load(); }
      let h = ''; for (let i = 0; i < r.steps; i++) h += '<i class="' + (i <= r.step ? 'on' : '') + '"></i>';
      $('frags').innerHTML = h;
      $('frag-sub').textContent = 'fragment ' + (SNIPPETS[r.step] / 1000).toString().replace('.', ',') + ' s';
      if (r.step !== lastStep) { lastStep = r.step; playSnippet(r.step); }
    } else if (r.words.length !== lastWordCount) {
      lastWordCount = r.words.length;
      const prev = r.words.slice(0, -1).map(esc).join(' ');
      $('stage').innerHTML = '<div class="prev">' + prev + '</div><div class="word pop">' + esc(r.words[r.words.length - 1]) + '</div>';
    }
    lockState();
    timerLoop(r);
  }

  let snippetTimer = 0;
  function playSnippet(step) {
    if (step == null) return;
    const a = $('audio');
    clearTimeout(snippetTimer);
    try { a.currentTime = 0; } catch (e) { /* not loaded yet */ }
    const p = a.play();
    if (p && p.catch) p.catch(() => { if($('frag-sub'))$('frag-sub').textContent='Dotknij odtwarzania, aby odsłuchać fragment.'; });
    snippetTimer = setTimeout(() => a.pause(), SNIPPETS[step] || 1000);
  }
  function stopAudio() { clearTimeout(snippetTimer); $('audio').pause(); }

  function lockState() {
    const r = st && st.round;
    const until = r ? r.lockedUntil : 0;
    const input = $('guess');
    const locked = until && until > serverNow();
    input.disabled = !!locked;
    input.placeholder = locked ? 'blokada…' : 'wpisz tytuł…';
    if (locked) setTimeout(() => { if (st && st.round && st.round.lockedUntil === until) { lockState(); if (window.matchMedia('(pointer:fine)').matches) input.focus(); } }, until - serverNow() + 30);
  }

  function timerLoop(r) {
    cancelAnimationFrame(rafId);
    const bar = $('timer-bar');
    if (!r) { bar.style.transform = 'scaleX(0)'; return; }
    const total = r.endsAt - r.startedAt;
    const f = () => {
      const left = Math.max(0, r.endsAt - serverNow());
      bar.style.transform = 'scaleX(' + (left / total).toFixed(4) + ')';
      if (left > 0 && st && st.round === r) rafId = requestAnimationFrame(f);
    };
    f();
  }

  function songHtml(song) {
    const who = [...(song.artists || []), ...(song.featured || [])].map(a => a.name).filter(Boolean).slice(0, 3).join(', ');
    return '<div class="song">' + (song.cover ? '<img src="' + esc(song.cover) + '" alt="">' : '<div class="ph"></div>')
      + '<div><b>' + esc(song.title) + '</b><span>' + esc(who || 'Otsochodzi') + '</span></div></div>';
  }
  function lastLine(s) {
    const l = s.last;
    if (!l) return '';
    if (l.winner < 0) return 'nikt nie trafił';
    const p = s.players[l.winner];
    return (l.winner === s.you ? 'twoja runda' : esc(p.name) + ' bierze rundę') + ' · ' + (l.ms / 1000).toFixed(1).replace('.', ',') + ' s';
  }
  function renderBetween(s) {
    stopAudio(); setGuessEnabled(false); timerLoop(null);
    const cls = s.last && s.last.winner === s.you ? 'win' : s.last && s.last.winner >= 0 ? 'lose' : '';
    $('stage').innerHTML = '<div class="stage-sub ' + cls + '" style="margin:0 0 4px;color:' + (cls === 'win' ? 'var(--ok)' : cls === 'lose' ? '#ff6b5e' : 'var(--sub)') + '">' + lastLine(s) + '</div>' + (s.last ? songHtml(s.last.song) : '')
      + '<div class="stage-sub">następna runda za chwilę</div>';
  }

  function renderDone(s) {
    stopAudio(); setGuessEnabled(false); timerLoop(null);
    const me = s.players[s.you], opp = s.players[1 - s.you] || { score: 0 };
    const res = s.result || {};
    let verdict, cls = '';
    if (res.error) verdict = 'przerwany';
    else if (res.winner < 0) verdict = 'remis';
    else if (res.winner === s.you) { verdict = 'wygrana'; cls = 'win'; }
    else { verdict = 'przegrana'; cls = 'lose'; }
    const note = res.error ? esc(res.error) : res.forfeit ? (res.winner === s.you ? 'rywal opuścił mecz — walkower' : 'walkower') : lastLine(s);
    $('stage').innerHTML = '<div class="verdict ' + cls + '">' + verdict + '</div><div class="final-score">' + me.score + ' : ' + opp.score + '</div>'
      + '<div class="stage-sub">' + note + '</div>' + (s.last && !res.forfeit ? songHtml(s.last.song) : '')
      + (res.practice ? '<div class="stage-sub practice">trening z botem &middot; nie liczy się do rankingu</div>' : '');
    if (cls === 'win' && !celebrated) { celebrated = true; confetti(); }
    const oppGone = !s.players[1 - s.you] || s.players[1 - s.you].gone;
    let btns = '';
    if(res.saving)btns+='<button class="btn big" disabled>zapisywanie wyniku…</button>';
    else if (!oppGone) {
      btns += me.rematch
        ? '<button class="btn big" disabled>czekam na rewanż…</button>'
        : '<button class="btn primary big" id="rematch-btn">' + (s.vsBot ? 'jeszcze raz' : opp.rematch ? 'rywal chce rewanżu — graj' : 'rewanż') + '</button>';
    }
    btns += '<button class="btn" id="new-btn">' + (s.vsBot ? 'szukaj człowieka' : 'nowy rywal') + '</button>';
    if (!CZS.me && !s.vsBot) btns += '<button class="btn" id="acct-btn">zapisuj wyniki</button>';
    $('match-btns').innerHTML = btns;
    const rb = $('rematch-btn'); if (rb) rb.addEventListener('click', () => post('rematch'));
    $('new-btn').addEventListener('click', leaveRoom);
    const ab = $('acct-btn'); if (ab) ab.addEventListener('click', () => CZS.openAuth('register', 'Z kontem pojedynki trafiają do twojego profilu i odblokowują osiągnięcia.'));
  }

  function onMiss(m) {
    if (!st) return;
    if (m.p === st.you) CZS.buzz(35);
    const who = m.p === st.you ? 'ty' : esc(st.players[m.p] ? st.players[m.p].name : 'rywal');
    $('feed').innerHTML = who + ': <span class="x">' + esc(m.title || '?') + ' &#10007;</span>';
    clearTimeout(feedTimer);
    feedTimer = setTimeout(() => { $('feed').innerHTML = ''; }, 3500);
  }

  // ── effects ────────────────────────────────────────────────
  function playIntro(s) {
    const me = s.players[s.you], opp = s.players[1 - s.you];
    if (!me || !opp || calm()) return;
    const el = $('vs-intro');
    $('vs-a').innerHTML = ava(me, 'xl') + '<b>' + esc(me.name) + '</b>';
    $('vs-b').innerHTML = ava(opp, 'xl') + '<b>' + esc(opp.name) + '</b>';
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
    CZS.buzz([10, 60, 10]);
    setTimeout(() => el.classList.remove('go'), 2200);
  }
  function flash(kind) {
    const el = $('flash');
    el.className = 'flash'; void el.offsetWidth; el.className = 'flash ' + kind;
  }
  function confetti() {
    if (calm()) return;
    const box = $('confetti'), colors = ['#e31c12', '#f5efe6', '#4fc85a', '#ffb020', '#b91b12'];
    box.replaceChildren();
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('i');
      c.style.left = (Math.random() * 100) + '%';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', (Math.random() * 240 - 120).toFixed(0) + 'px');
      c.style.setProperty('--rot', (Math.random() * 900 - 450).toFixed(0) + 'deg');
      c.style.animationDelay = (Math.random() * 0.5).toFixed(2) + 's';
      c.style.animationDuration = (1.8 + Math.random() * 1.4).toFixed(2) + 's';
      box.appendChild(c);
    }
    setTimeout(() => box.replaceChildren(), 4000);
  }
  function onTyping(t) {
    if (!st || t.p === st.you || st.status !== 'round') return;
    const el = $('pl-opp');
    el.classList.add('is-typing');
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => el.classList.remove('is-typing'), 1300);
  }

  // ── bot offer while searching ──────────────────────────────
  function botOfferLoop() {
    if (botOfferTimer) return;
    if (!botOfferAt) { botOfferAt = Date.now() + BOT_OFFER_AFTER; botAutoAt = botOfferAt + BOT_AUTO_IN; }
    const tick = () => {
      if (!st || st.status !== 'lobby' || !st.public || st.players.length >= 2) return stopBotOffer();
      const now = Date.now();
      const box = $('bot-offer');
      const sec = Math.floor((now - (searchingSince || now)) / 1000);
      $('search-clock').textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
      $('bot-offer-ava').className = 'ava bot lv-' + level;
      if (now >= botOfferAt) {
        box.style.display = '';
        const left = Math.max(0, botAutoAt - now);
        $('bot-offer-text').innerHTML = 'Nikt nie wpada. <b>' + esc(botName()) + '</b> wchodzi za <b class="n">' + Math.ceil(left / 1000) + '</b> s';
        $('bot-offer-bar').style.transform = 'scaleX(' + (left / BOT_AUTO_IN).toFixed(3) + ')';
        if (left <= 0) return requestBot();
      } else box.style.display = 'none';
      botOfferTimer = setTimeout(tick, 200);
    };
    tick();
  }
  function botName() { return { latwy: 'Bot Kaseta', sredni: 'Bot Winyl', trudny: 'Bot Mikser' }[level]; }
  function stopBotOffer() {
    clearTimeout(botOfferTimer); botOfferTimer = 0; botOfferAt = 0; botAutoAt = 0; botRequested = false;
    $('bot-offer').style.display = 'none';
  }
  async function requestBot() {
    clearTimeout(botOfferTimer); botOfferTimer = 0;
    if (botRequested || !code) return;
    botRequested = true;
    $('bot-offer-text').textContent = 'dołącza bot…';
    const r = await post('bot', { level });
    if (!r.ok) { botRequested = false; botOfferAt = Date.now() + BOT_REOFFER; botAutoAt = botOfferAt + BOT_AUTO_IN; botOfferLoop(); }
  }
  $('bot-now').addEventListener('click', requestBot);
  $('bot-wait').addEventListener('click', () => {
    clearTimeout(botOfferTimer); botOfferTimer = 0;
    botOfferAt = Date.now() + BOT_REOFFER; botAutoAt = botOfferAt + BOT_AUTO_IN;
    $('bot-offer').style.display = 'none';
    botOfferLoop();
  });

  // ── guessing ───────────────────────────────────────────────
  const input = $('guess'), ac = $('ac');
  function clearAc(){clearTimeout(acTimer);clearTimeout(acBlurTimer);acSeq++;acItems=[];acFocus=-1;ac.replaceChildren();ac.classList.remove('show');input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')}
  function searchAc(){
    clearAc();
    const q=input.value.trim(),seq=acSeq,round=st?.roundNo,room=code;
    if(q.length<2||!st||st.status!=='round'||input.disabled||guessPending)return;
    acTimer=setTimeout(async()=>{
      const r = await CZS.api('GET', '/api/autocomplete/songs?query=' + encodeURIComponent(q));
      if(seq!==acSeq||q!==input.value.trim()||round!==st?.roundNo||room!==code||st?.status!=='round'||input.disabled||document.activeElement!==input)return;
      if(!r.ok){$('feed').textContent=r.status===429?'Za dużo wyszukiwań — odczekaj chwilę.':'Nie udało się wyszukać — spróbuj ponownie.';return;}
      acItems = (Array.isArray(r.data) ? r.data : []).slice(0, 8);
      acFocus = acItems.length ? 0 : -1;
      drawAc();
    },120);
  }
  // Skip intermediate IME/predictive-text states; compositionend triggers the final search.
  input.addEventListener('input',e=>{if(!e.isComposing)searchAc()});
  input.addEventListener('compositionend',searchAc);
  function drawAc() {
    if(!acItems.length){clearAc();return;}
    ac.innerHTML=acItems.map((s,i)=>'<button type="button" tabindex="-1" role="option" id="duel-option-'+i+'" aria-selected="'+(i===acFocus)+'" data-i="'+i+'" class="'+(i===acFocus?'f':'')+'">'+esc(s.title)+'</button>').join('');
    ac.classList.add('show');input.setAttribute('aria-expanded','true');if(acFocus>=0)input.setAttribute('aria-activedescendant','duel-option-'+acFocus);
  }
  ac.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.target.closest('button'))e.preventDefault()});
  ac.addEventListener('click',e=>{const b=e.target.closest('button');if(b)submitGuess(acItems[+b.dataset.i])});
  input.addEventListener('keydown', (e) => {
    if(e.isComposing)return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!acItems.length||!ac.classList.contains('show')) return;
      e.preventDefault();
      acFocus = (acFocus + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
      drawAc();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if(ac.classList.contains('show')&&acItems[acFocus])submitGuess(acItems[acFocus]);
    }else if(e.key==='Escape')clearAc();
  });
  input.addEventListener('blur',()=>{acSeq++;clearTimeout(acTimer);acBlurTimer=setTimeout(clearAc,180)});
  input.addEventListener('focus',()=>{clearTimeout(acBlurTimer);if(input.value.trim().length>=2)searchAc()});
  async function submitGuess(song){
    if(!song||!st||st.status!=='round'||input.disabled||guessPending)return;
    const room=code,round=st.roundNo;guessPending=true;input.value='';clearAc();
    let r;try{r=await post('guess',{guessId:song.id,roundNo:round})}finally{guessPending=false}
    if(code!==room||st?.roundNo!==round||st?.status!=='round')return;
    if(!r.ok){$('feed').textContent=r.status===0?'Brak połączenia — spróbuj ponownie.':r.data.error||'Nie udało się wysłać odpowiedzi.';return;}
    if(r.data.locked&&st.round){st.round.lockedUntil=r.data.lockedUntil;lockState();}
  }

  // ── leaving ────────────────────────────────────────────────
  async function leaveRoom() {
    const inMatch = st && ['countdown', 'round', 'between'].includes(st.status);
    if (inMatch && !confirm('Wyjście w trakcie meczu oznacza walkower. Na pewno?')) return;
    if (code && token) post('leave');
    if (es) es.close();
    es = null; st = null; stopAudio(); stopBotOffer();
    sessionStorage.removeItem(tokKey(code));
    code = token = null;
    history.replaceState(null, '', '/pojedynek');
    show('v-start');
  }
  $('lobby-leave').addEventListener('click', leaveRoom);
  $('ready-btn').addEventListener('click', () => { const me = st && st.players[st.you]; post('ready', { ready: !(me && me.ready) }); });
  $('copy-btn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('invite-url').value); $('copy-btn').textContent = 'skopiowano'; }
    catch (e) { $('invite-url').select(); }
    setTimeout(() => { $('copy-btn').textContent = 'kopiuj'; }, 1600);
  });
  window.addEventListener('beforeunload', (e) => {
    if (st && ['countdown', 'round', 'between'].includes(st.status)) { e.preventDefault(); e.returnValue = ''; }
  });

  // ── live counter ───────────────────────────────────────────
  // Polled while on the start screen or searching in a public lobby; keeps us
  // counted as present so others see someone is around.
  const plural = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? b : c;
  let liveTimer = 0, liveData = null, searchingSince = 0;
  function livePolling() {
    const want = $('v-start').classList.contains('show') || (st && st.status === 'lobby' && st.public && st.players.length < 2);
    clearTimeout(liveTimer);
    if (!want || document.hidden) return;
    CZS.api('GET', '/api/duels/stats?watch=1').then(r => { if (r.ok) { liveData = r.data; drawLive(); } });
    liveTimer = setTimeout(livePolling, 10000);
  }
  function drawLive() {
    const d = liveData; if (!d) return;
    const inLobby = st && st.status === 'lobby';
    const others = Math.max(0, d.online - 1);
    const waitHere = d.waiting[type] - (inLobby && st.public ? 1 : 0);
    const otherType = type === 'audio' ? 'tekst' : 'audio';
    let html, hot = false;
    if (!inLobby && waitHere > 0) {
      hot = true;
      html = '<span class="dot on"></span><span><b>' + waitHere + '</b> ' + plural(waitHere, 'osoba czeka', 'osoby czekają', 'osób czeka') + ' na rywala &mdash; szybka gra połączy cię od razu</span>';
    } else if (others > 0) {
      html = '<span class="dot on"></span><span><b>' + others + '</b> ' + plural(others, 'inna osoba', 'inne osoby', 'innych osób') + ' w 1 vs 1'
        + (d.playing ? ' &middot; ' + d.playing + ' ' + plural(d.playing, 'mecz trwa', 'mecze trwają', 'meczów trwa') : '')
        + (!inLobby && d.waiting[otherType] ? ' &middot; w trybie ' + otherType + ' ktoś czeka' : '') + '</span>';
    } else {
      html = '<span class="dot"></span><span>' + (inLobby ? 'na razie nikogo więcej tu nie ma' : 'na razie jesteś tu sam &mdash; zagraj z botem albo zaproś kogoś linkiem') + '</span>';
    }
    if (!inLobby) $('bot-pick').classList.toggle('hot', !hot && others === 0);
    const el = inLobby ? $('lobby-live') : $('live');
    el.innerHTML = html; el.classList.toggle('hot', hot);
  }
  document.addEventListener('visibilitychange', livePolling);
  window.addEventListener('pagehide', () => {
    try { fetch('/api/duels/stats?watch=0', { keepalive: true, headers: { 'X-User-Id': CZS.uid() } }); } catch (e) { /* ignore */ }
  });
  document.querySelectorAll('#type-seg button').forEach(b => b.addEventListener('click', drawLive));
  $('share-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('share-url').value); $('share-copy').textContent = 'skopiowano'; }
    catch (e) { $('share-url').select(); }
    setTimeout(() => { $('share-copy').textContent = 'kopiuj'; }, 1600);
  });

  // ── boot ───────────────────────────────────────────────────
  syncSeg();
  CZS.ready.then(async () => {
    nickVisible();
    if (!urlCode) return show('v-start');
    const saved = sessionStorage.getItem(tokKey(urlCode));
    const r = await CZS.api('GET', '/api/duels/' + urlCode);
    if (!r.ok) { history.replaceState(null, '', '/pojedynek'); show('v-start'); $('start-msg').textContent = 'Ten pokój już nie istnieje — załóż nowy.'; return; }
    const tok = r.data.token; // a stale token cannot recover another player's room
    if (tok) return enter(urlCode, tok);
    if (r.data.full || r.data.status !== 'lobby') {
      history.replaceState(null, '', '/pojedynek'); show('v-start');
      $('start-msg').textContent = 'Ten pojedynek ma już komplet graczy.'; return;
    }
    const host = r.data.players[0];
    type = r.data.type; syncSeg();
    $('join-title').innerHTML = esc(host ? host.name : 'ktoś') + ' <em>wyzywa</em> cię';
    $('join-sub').textContent = 'pojedynek 1 vs 1 · ' + r.data.type + ' · do 3 wygranych';
    show('v-join');
  });
})();

