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
    account: null,           // { hasPassword, discord: {name}|null } for the logged-in user
    providers: { discord: false },
    discordIcon: '<svg width="18" height="14" viewBox="0 0 127.14 96.36" fill="currentColor" aria-hidden="true"><path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z"/></svg>',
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
    const r=await api('POST', '/api/auth/logout');
    if(!r.ok){toast(r.data.error||'Nie udało się wylogować');return;}
    setMe(null);
    toast('wylogowano');
  }
  CZS.logout = logout;

  // ── Auth modal ──────────────────────────────────────────
  let overlay = null, panel = null, tab = 'login', pendingResolve = null, previousFocus = null;
  function buildAuth() {
    overlay = document.createElement('div');
    overlay.id = 'auth-overlay';
    panel = document.createElement('div');
    panel.id = 'auth-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'auth-title');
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
      + '<div id="auth-oauth" style="display:none"><a class="auth-discord" id="auth-discord" href="/api/auth/discord">' + CZS.discordIcon + '<span>kontynuuj z Discordem</span></a>'
      + '<div class="auth-or"><span>albo nick i hasło</span></div></div>'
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
    panel.querySelector('#auth-err').setAttribute('role','alert');
    panel.addEventListener('keydown', e => {
      if (e.key==='Escape') { e.preventDefault(); closeAuth(); return; }
      if(e.key!=='Tab')return;
      const items=[...panel.querySelectorAll('button:not([disabled]),a[href],input:not([disabled])')].filter(el=>el.getClientRects().length);
      if(!items.length)return;
      if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus()}
      else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus()}
    });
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
    previousFocus=document.activeElement;
    setTab(t || 'login');
    panel.querySelector('#auth-oauth').style.display = CZS.providers.discord ? '' : 'none';
    panel.querySelector('#auth-discord').href = '/api/auth/discord?next=' + encodeURIComponent(location.pathname + location.search);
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
    if(previousFocus?.isConnected)previousFocus.focus();
    previousFocus=null;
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

  // ── Mobile: app-style bottom tab bar + keyboard awareness ──
  const TABS = [
    { href: '/', label: 'graj', match: (p) => p === '/' || p.startsWith('/c/'),
      icon: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>' },
    { href: '/ranking', label: 'ranking', match: (p) => p.startsWith('/ranking'),
      icon: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>' },
    { href: '/pojedynek', label: '1 vs 1', match: (p) => p.startsWith('/pojedynek') || p.startsWith('/d/'),
      icon: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5L13 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/>' },
    { href: '/ligi', label: 'ligi', match: (p) => p.startsWith('/ligi'),
      icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.6c2.8.2 5 2 5 4.9"/>' },
    { href: null, label: 'ty', match: (p) => p.startsWith('/u/'),
      icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>' },
  ];
  function buildTabbar() {
    if (document.getElementById('tabbar')) return;
    const nav = document.createElement('div'); // not <nav>: page CSS styles every nav as a top bar
    nav.id = 'tabbar';
    nav.setAttribute('role', 'navigation');
    nav.setAttribute('aria-label', 'Nawigacja');
    const path = location.pathname;
    nav.innerHTML = TABS.map((t, i) => '<a class="tb' + (t.match(path) ? ' active' : '') + '" data-i="' + i + '" href="' + (t.href || '#') + '">'
      + '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + t.icon + '</svg>'
      + '<span>' + t.label + '</span></a>').join('');
    document.body.appendChild(nav);
    document.body.classList.add('has-tabbar');
    const me = nav.querySelector('[data-i="4"]');
    me.addEventListener('click', (e) => {
      if (CZS.me) return; // href already points at the profile
      e.preventDefault();
      openAuth('login');
    });
    const syncMe = () => { me.href = CZS.me ? CZS.profileUrl(CZS.me.username) : '#'; me.querySelector('span').textContent = CZS.me ? 'profil' : 'zaloguj'; };
    syncMe();
    CZS.onAuth(syncMe);
  }
  // Soft keyboard: expose its height as --kb (iOS keeps fixed bars behind it) and flag body.kb-open.
  function watchKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    // The keyboard can only be up while a text field has focus. iOS sometimes
    // skips the last resize after it closes, which used to leave the answer bar
    // floating mid-screen at the old keyboard height; without focus it is 0.
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color)$/i.test(a.type))); };
    const upd = () => {
      let kb = typing() ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      if (kb < 80) kb = 0; // browser toolbars, not a keyboard
      document.documentElement.style.setProperty('--kb', kb + 'px');
      document.documentElement.style.setProperty('--vvh', vv.height + 'px');
      document.body.classList.toggle('kb-open', kb > 120 || (typing() && vv.height < window.screen.height * 0.6));
    };
    // The keyboard animates in and out; read it again while it settles.
    let settle = [];
    const soon = () => { settle.forEach(clearTimeout); upd(); settle = [60, 250, 500, 900].map(ms => setTimeout(upd, ms)); };
    vv.addEventListener('resize', upd);
    vv.addEventListener('scroll', upd);
    window.addEventListener('resize', upd);
    window.addEventListener('orientationchange', soon);
    document.addEventListener('focusin', soon);
    document.addEventListener('focusout', soon);
    document.addEventListener('visibilitychange', soon);
    upd();
  }
  // Light haptics where supported (Android); silently a no-op elsewhere.
  CZS.buzz = (pattern) => { try { if (navigator.vibrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate(pattern); } catch (e) { /* ignore */ } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { buildTabbar(); watchKeyboard(); });
  else { buildTabbar(); watchKeyboard(); }
  // Resolves with the user once logged in (opens the modal when needed).
  CZS.requireLogin = (reason) => CZS.me ? Promise.resolve(CZS.me) : openAuth('register', reason);

  // Refresh session state (also used after linking / unlinking Discord or setting a password).
  CZS.refreshMe = () => api('GET', '/api/auth/me').then(r => {
    if (r.ok) { CZS.account = r.data.account || null; CZS.providers = r.data.providers || { discord: false }; }
    setMe(r.ok ? r.data.user : null);
    return CZS.me;
  });

  // Back from Discord: #auth=<result> tells us what happened.
  const authResult = (location.hash.match(/^#auth=([a-z-]+)$/) || [])[1];
  if (authResult) history.replaceState(null, '', location.pathname + location.search);

  CZS.ready = CZS.refreshMe().then(async (me) => {
    if (!authResult) return me;
    if ((authResult === 'discord-login' || authResult === 'discord-new') && me) {
      const r = await api('POST', '/api/auth/import', { history: localDailyHistory() });
      toast(authResult === 'discord-new' ? 'konto założone przez Discorda — witaj, ' + me.username + '!' : 'zalogowano jako ' + me.username);
      if (r.ok) celebrate(r.data.achievements);
      listeners.forEach(fn => { try { fn(CZS.me); } catch (e) { /* ignore */ } }); // history may have changed
    } else if (authResult === 'discord-linked') toast('Discord połączony z kontem');
    else if (authResult === 'discord-taken') toast('To konto Discord jest już połączone z innym kontem', 4500);
    else if (authResult === 'discord-error') toast('Nie udało się zalogować przez Discorda — spróbuj ponownie', 4500);
    return me;
  });

  // Update notices are opt-in: never reload during a game or discard local data.
  function watchUpdates(){
    if(!('serviceWorker' in navigator))return;
    let previous=navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      const current=navigator.serviceWorker.controller;
      if(previous&&current&&previous!==current&&!document.getElementById('czs-update')){
        const el=document.createElement('div');el.id='czs-update';el.className='czs-toast show czs-update';el.setAttribute('role','status');
        const text=document.createElement('span');text.textContent='Dostępna aktualizacja. Odśwież po zakończeniu gry.';
        const btn=document.createElement('button');btn.type='button';btn.textContent='Odśwież';btn.addEventListener('click',()=>location.reload());
        const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Zamknij komunikat');close.addEventListener('click',()=>el.remove());
        el.append(text,btn,close);document.body.appendChild(el);
      }
      previous=current;
    });
    navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)reg.update().catch(()=>{})});
    }).catch(()=>{});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchUpdates,{once:true});else watchUpdates();
  window.CZS = CZS;
})();
