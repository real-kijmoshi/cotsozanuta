// Shared account layer for every page: session state, nav chip, login /
// sign-up modal, achievement toasts and a small fetch helper.
// Usage: put <div data-acct-slot></div> in the nav, load /utils.js then this.
(function () {
  'use strict';
  const escH = typeof esc === 'function' ? esc : (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function uid() {
    let id = null;
    try { id = localStorage.getItem('czs_userId'); } catch (e) { /* storage blocked */ }
    if (!id) {
      id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'usr_' + Math.random().toString(36).slice(2, 11) + '_' + Date.now().toString(36);
      try { localStorage.setItem('czs_userId', id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  async function api(method, url, body) {
    try {
      const r = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': uid() },
        body: body ? JSON.stringify(body) : undefined,
      });
      let data = null;
      try { data = await r.json(); } catch (e) { /* empty */ }
      return { ok: r.ok, status: r.status, data: data || {} };
    } catch (e) {
      return { ok: false, status: 0, data: { error: 'Brak połączenia z serwerem' } };
    }
  }

  // Daily history kept by the game page in localStorage → imported on sign-up.
  function localDailyHistory() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('daily_')) continue;
        const audio = k.startsWith('daily_audio_');
        const date = k.slice(audio ? 12 : 6);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        try {
          const d = JSON.parse(localStorage.getItem(k));
          if (d && (d.outcome === 'correct' || d.outcome === 'giveup')) out.push({ date, type: audio ? 'audio' : 'tekst', outcome: d.outcome, revealCount: d.revealCount || 0 });
        } catch (e) { /* skip */ }
      }
    } catch (e) { /* ignore */ }
    return out;
  }

  const listeners = [];
  const CZS = {
    me: null,
    uid, api, esc: escH,
    profileUrl: (name) => '/u/' + encodeURIComponent(name),
    onAuth(fn) { listeners.push(fn); },
  };
  let loaded = false; // don't flash "zaloguj" before /me answers
  function setMe(user) {
    loaded = true;
    CZS.me = user || null;
    renderSlots();
    listeners.forEach(fn => { try { fn(CZS.me); } catch (e) { console.warn('[acct] listener', e); } });
  }

  // ── Toasts ──────────────────────────────────────────────
  function toast(msg, ms) {
    const el = document.createElement('div');
    el.className = 'czs-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 350); }, ms || 2600);
  }
  function celebrate(list) {
    if (!Array.isArray(list) || !list.length) return;
    let stack = document.getElementById('ach-stack');
    if (!stack) { stack = document.createElement('div'); stack.id = 'ach-stack'; document.body.appendChild(stack); }
    // Several unlocks at once → one quiet toast, not a pile of cards.
    const el = document.createElement('div');
    el.className = 'ach-toast';
    el.title = list.map(a => a.name + (a.desc ? ' — ' + a.desc : '')).join('\n');
    el.innerHTML = '<div class="ach-ico">' + escH(list[0].icon || '🏆') + '</div><div>'
      + '<div class="ach-lbl">' + (list.length > 1 ? list.length + ' nowe osiągnięcia' : 'nowe osiągnięcie') + '</div>'
      + '<div class="ach-name">' + list.map(a => escH(a.name)).join(' · ') + '</div></div>';
    stack.appendChild(el);
    setTimeout(() => requestAnimationFrame(() => el.classList.add('show')), 600);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 5000);
  }
  CZS.toast = toast;
  CZS.celebrate = celebrate;

  // ── Nav chip ────────────────────────────────────────────
  function renderSlots() {
    if (!loaded) return;
    document.querySelectorAll('[data-acct-slot]').forEach(slot => {
      if (!CZS.me) {
        slot.innerHTML = '<button class="acct-btn login" type="button" aria-label="Zaloguj">'
          + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>'
          + '<span>zaloguj</span></button>';
        slot.querySelector('button').addEventListener('click', () => openAuth('login'));
        return;
      }
      const n = CZS.me.username;
      slot.innerHTML = '<div class="acct-wrap"><button class="acct-btn" type="button" aria-haspopup="true" aria-label="Konto: ' + escH(n) + '">'
        + '<span class="acct-avatar">' + escH(n.charAt(0).toUpperCase()) + '</span><span class="acct-name">' + escH(n) + '</span></button>'
        + '<div class="acct-menu" role="menu">'
        + '<div class="acct-menu-head"><b>' + escH(n) + '</b><span>twoje konto</span></div>'
        + '<a href="' + CZS.profileUrl(n) + '">&#9632; mój profil</a>'
        + '<a href="/ligi">&#9632; ligi</a>'
        + '<a href="/ranking">&#9632; rankingi</a>'
        + '<button type="button" data-logout>&#9632; wyloguj</button>'
        + '</div></div>';
      const btn = slot.querySelector('.acct-btn'), menu = slot.querySelector('.acct-menu');
      btn.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
      slot.querySelector('[data-logout]').addEventListener('click', logout);
    });
  }
  document.addEventListener('click', () => document.querySelectorAll('.acct-menu.open').forEach(m => m.classList.remove('open')));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.acct-menu.open').forEach(m => m.classList.remove('open'));
    if (panel && panel.classList.contains('open')) closeAuth();
  });

  async function logout() {
    await api('POST', '/api/auth/logout');
    setMe(null);
    toast('wylogowano');
  }
  CZS.logout = logout;

  // ── Auth modal ──────────────────────────────────────────
  let overlay = null, panel = null, tab = 'login', pendingResolve = null;
  function buildAuth() {
    overlay = document.createElement('div');
    overlay.id = 'auth-overlay';
    panel = document.createElement('div');
    panel.id = 'auth-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.innerHTML =
      '<div class="auth-head"><span class="auth-title" id="auth-title">Twoje <span>konto</span></span>'
      + '<button class="auth-close" type="button" aria-label="Zamknij">&#10005;</button></div>'
      + '<div class="auth-tabs"><button type="button" data-tab="login">zaloguj</button><button type="button" data-tab="register">załóż konto</button></div>'
      + '<form class="auth-body" novalidate>'
      + '<div class="auth-reason" id="auth-reason" style="display:none"></div>'
      + '<div class="auth-perks" id="auth-perks">'
      + '<div class="auth-perk"><b>ranking dnia</b> — kto zgadł najszybciej</div>'
      + '<div class="auth-perk"><b>ligi</b> — rywalizuj ze znajomymi</div>'
      + '<div class="auth-perk"><b>wyzwania</b> — ta sama runda dla ziomka</div>'
      + '<div class="auth-perk"><b>osiągnięcia</b> i profil z serią</div>'
      + '</div>'
      + '<div class="auth-field"><label for="auth-user">nick</label><input id="auth-user" name="username" autocomplete="username" maxlength="20" spellcheck="false" autocapitalize="off"><div class="auth-hint" id="auth-user-hint"></div></div>'
      + '<div class="auth-field"><label for="auth-pass">hasło</label><input id="auth-pass" name="password" type="password" maxlength="128"><div class="auth-hint" id="auth-pass-hint"></div></div>'
      + '<div class="auth-err" id="auth-err"></div>'
      + '<button class="auth-submit" type="submit" id="auth-submit">zaloguj &#8594;</button>'
      + '<div class="auth-small" id="auth-small"></div>'
      + '</form>';
    document.body.appendChild(overlay);
    document.body.appendChild(panel);
    overlay.addEventListener('click', closeAuth);
    panel.querySelector('.auth-close').addEventListener('click', closeAuth);
    panel.querySelectorAll('.auth-tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    panel.querySelector('form').addEventListener('submit', submit);
    const userIn = panel.querySelector('#auth-user');
    let t = null;
    userIn.addEventListener('input', () => {
      clearTimeout(t);
      const hint = panel.querySelector('#auth-user-hint');
      hint.textContent = ''; hint.className = 'auth-hint';
      if (tab !== 'register') return;
      const v = userIn.value.trim();
      if (v.length < 3) return;
      t = setTimeout(async () => {
        const r = await api('GET', '/api/auth/available?username=' + encodeURIComponent(v));
        if (userIn.value.trim() !== v || tab !== 'register') return;
        if (r.data.error) { hint.textContent = r.data.error; hint.className = 'auth-hint bad'; }
        else if (r.data.available) { hint.textContent = '✓ nick wolny'; hint.className = 'auth-hint ok'; }
        else { hint.textContent = 'nick zajęty'; hint.className = 'auth-hint bad'; }
      }, 350);
    });
  }
  function setTab(t) {
    tab = t;
    panel.querySelectorAll('.auth-tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    const reg = t === 'register';
    panel.querySelector('#auth-submit').innerHTML = reg ? 'załóż konto &#8594;' : 'zaloguj &#8594;';
    panel.querySelector('#auth-pass').setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    panel.querySelector('#auth-pass-hint').textContent = reg ? 'min. 6 znaków' : '';
    panel.querySelector('#auth-user-hint').textContent = reg ? '3–20 znaków: litery, cyfry, _ . -' : '';
    panel.querySelector('#auth-user-hint').className = 'auth-hint';
    panel.querySelector('#auth-err').textContent = '';
    const hist = localDailyHistory().length;
    panel.querySelector('#auth-small').innerHTML = reg
      ? (hist ? 'Twoja historia dzienna z tej przeglądarki (' + hist + ' dni) zostanie przeniesiona na konto. ' : '')
        + 'Zakładając konto akceptujesz <a href="/regulamin">regulamin</a> i <a href="/polityka-prywatnosci">politykę prywatności</a>.'
      : 'Nie masz konta? Przełącz na „załóż konto” — zajmie to 10 sekund.';
  }
  function openAuth(t, reason) {
    if (!panel) buildAuth();
    setTab(t || 'login');
    const r = panel.querySelector('#auth-reason');
    r.style.display = reason ? '' : 'none';
    r.textContent = reason || '';
    overlay.classList.add('show');
    requestAnimationFrame(() => panel.classList.add('open'));
    setTimeout(() => panel.querySelector('#auth-user').focus(), 60);
    return new Promise(res => { pendingResolve = res; });
  }
  function closeAuth() {
    if (!panel) return;
    panel.classList.remove('open');
    overlay.classList.remove('show');
    if (pendingResolve) { pendingResolve(CZS.me); pendingResolve = null; }
  }
  async function submit(e) {
    e.preventDefault();
    const btn = panel.querySelector('#auth-submit'), err = panel.querySelector('#auth-err');
    const username = panel.querySelector('#auth-user').value.trim();
    const password = panel.querySelector('#auth-pass').value;
    if (!username || !password) { err.textContent = 'Podaj nick i hasło'; return; }
    btn.disabled = true; err.textContent = '';
    const r = await api('POST', '/api/auth/' + (tab === 'register' ? 'register' : 'login'), { username, password, history: localDailyHistory() });
    btn.disabled = false;
    if (!r.ok) { err.textContent = r.data.error || 'Coś poszło nie tak'; return; }
    panel.querySelector('#auth-pass').value = '';
    setMe(r.data.user);
    closeAuth();
    toast(tab === 'register' ? 'konto założone — witaj, ' + r.data.user.username + '!' : 'zalogowano jako ' + r.data.user.username);
    celebrate(r.data.achievements);
  }
  CZS.openAuth = openAuth;
  // Resolves with the user once logged in (opens the modal when needed).
  CZS.requireLogin = (reason) => CZS.me ? Promise.resolve(CZS.me) : openAuth('register', reason);

  CZS.ready = api('GET', '/api/auth/me').then(r => { setMe(r.ok ? r.data.user : null); return CZS.me; });

  window.CZS = CZS;
})();
