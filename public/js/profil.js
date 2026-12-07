const MODE_LABELS = { sprint60: '1 min', sprint180: '3 min', survival: 'survival' };
  const MONTHS = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'];
  const username = decodeURIComponent(location.pathname.split('/')[2] || '');
  const $ = (id) => document.getElementById(id);
  const fmtDay = (ts) => new Date(ts).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtDur = (ms) => ms == null ? '—' : ms < 60000 ? (ms / 1000).toFixed(1) + 's' : Math.floor(ms / 60000) + 'm';
  const plural = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c;
  const kpi = (v, l) => '<div class="kpi">' + v + '<span>' + l + '</span></div>';

  // ── Tabs ─────────────────────────────────────────────────────
  // The hash keeps the open tab (#osiagniecia), so a link can point at one.
  const TABS = ['przeglad', 'dzienny', 'ranking', 'pojedynki', 'osiagniecia', 'ustawienia'];
  let profile = null;
  function showTab(name, push) {
    if (!TABS.includes(name)) name = 'przeglad';
    if (name === 'ustawienia' && !(profile && profile.isMe)) name = 'przeglad';
    document.querySelectorAll('.p-tab').forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    document.querySelectorAll('.p-panel').forEach(p => { p.hidden = p.dataset.panel !== name; });
    if (name === 'dzienny') requestAnimationFrame(() => document.querySelectorAll('.dist-fill').forEach(b => b.style.width = b.dataset.w + '%'));
    if (name === 'osiagniecia' || name === 'przeglad') requestAnimationFrame(() => document.querySelectorAll('.fam-bar i').forEach(b => b.style.width = b.dataset.w + '%'));
    if (name === 'przeglad') $('heat').scrollLeft = 9999;
    const hash = name === 'przeglad' ? '' : '#' + name;
    if (push && location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
  }
  $('p-tabs').addEventListener('click', (e) => { const b = e.target.closest('.p-tab'); if (b) showTab(b.dataset.tab, true); });
  $('p-tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('.p-tab')].filter(b => b.style.display !== 'none');
    const i = tabs.findIndex(b => b.classList.contains('active'));
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    showTab(next.dataset.tab, true); next.focus();
  });
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { showTab(g.dataset.goto, true); scrollTo({ top: 0, behavior: 'smooth' }); } });
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1), false));

  // ── Daily ────────────────────────────────────────────────────
  function dailyCard(title, d, unitShort) {
    const keys = []; for (let i = 1; i <= 9; i++) if (d.dist[i]) keys.push(String(i)); if (d.dist['10+']) keys.push('10+');
    const max = keys.reduce((m, k) => Math.max(m, d.dist[k]), 1);
    const dist = keys.length ? keys.map(k => '<div class="dist-row"><div class="dist-lbl">' + k + ' ' + unitShort + '</div><div class="dist-track"><div class="dist-fill" data-w="' + Math.round(d.dist[k] / max * 100) + '"></div></div><div class="dist-cnt">' + d.dist[k] + '</div></div>').join('')
      : '<div class="empty-msg" style="padding:12px 0">brak trafień</div>';
    return '<div class="card dcard"><h3>' + title + ' <small>' + d.played + ' ' + plural(d.played, 'gra', 'gry', 'gier') + '</small></h3>'
      + '<div class="mini"><div><b>' + d.wins + '</b><span>trafione</span></div><div><b>' + d.winRate + '%</b><span>winrate</span></div>'
      + '<div><b>' + (d.avgWords ?? '—') + '</b><span>śr. ' + unitShort + '</span></div><div><b>' + fmtDur(d.fastestMs) + '</b><span>najszybciej</span></div></div>'
      + dist + '</div>';
  }

  function heatmap(cal) {
    const todayIso = CZSCalendar.dayKey(); const today = new Date(todayIso + "T00:00:00Z");
    const weeks = 26;
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const dow = (end.getUTCDay() + 6) % 7; // Monday = 0
    const start = new Date(end); start.setUTCDate(end.getUTCDate() - dow - (weeks - 1) * 7);
    let html = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const cls = iso > todayIso ? 'future' : (cal[iso] || '');
      html += '<i class="' + cls + (iso === todayIso ? ' today' : '') + '" title="' + iso + (cal[iso] ? ' · ' + (cal[iso] === 'correct' ? 'zgadnięte' : 'poddane') : '') + '"></i>';
    }
    $('heat').innerHTML = html;
    $('heat-range').textContent = 'ostatnie ' + weeks + ' tygodni';
  }

  // ── Achievements ─────────────────────────────────────────────
  // Shown per family (one card per metric), not per step: the card carries
  // the highest tier reached, a pip per step and progress toward the next.
  let achFilter = 'all';

  function families(list) {
    const map = new Map();
    for (const a of list) {
      if (!map.has(a.family)) map.set(a.family, { key: a.family, cat: a.cat, steps: [] });
      map.get(a.family).steps.push(a);
    }
    return [...map.values()].map(f => {
      f.steps.sort((x, y) => x.step - y.step);
      f.got = f.steps.filter(a => a.unlockedAt);
      f.top = f.got[f.got.length - 1] || null;
      f.next = f.steps.find(a => !a.unlockedAt) || null;
      f.lastAt = f.got.reduce((m, a) => Math.max(m, a.unlockedAt), 0);
      return f;
    });
  }

  function progressOf(a) {
    const p = a && a.progress;
    if (!p) return null;
    if (p.lower) {
      const fmt = (ms) => (ms / 1000).toFixed(1) + 's';
      return { pct: p.value == null ? 0 : Math.max(0, Math.min(99, Math.round(p.target / p.value * 100))),
        label: p.value == null ? 'poniżej ' + fmt(p.target) : fmt(p.value) + ' → ' + fmt(p.target) };
    }
    const v = Math.min(p.value || 0, p.target);
    return { pct: Math.round(v / p.target * 100), label: v + ' / ' + p.target };
  }

  function rarityLabel(r) {
    if (r == null) return '';
    if (r === 0) return 'nikt jeszcze';
    return r < 1 ? '<1% graczy' : (r >= 10 ? Math.round(r) : r) + '% graczy';
  }

  function famTitle(f) {
    return f.steps.map(a => (a.unlockedAt ? '✓ ' : '· ') + a.name + ' (' + a.tierName + ') — ' + a.desc
      + (a.unlockedAt ? ', ' + fmtDay(a.unlockedAt) : '') + ' · ' + rarityLabel(a.rarity)).join('\n');
  }

  function famCard(f) {
    const shown = f.top || f.steps[0];
    const pr = progressOf(f.next);
    const done = !f.next;
    const pips = f.steps.length > 1 ? '<span class="pips">' + f.steps.map(a => '<i class="t-' + a.tierKey + (a.unlockedAt ? ' on' : '') + '"></i>').join('') + '</span>' : '';
    const line = done ? 'komplet' + (f.steps.length > 1 ? '' : ' · ' + fmtDay(f.top.unlockedAt)) : esc(f.next.desc);
    return '<div class="fam' + (f.top ? ' got t-' + f.top.tierKey : ' locked') + (done ? ' done' : '') + '" title="' + esc(famTitle(f)) + '">'
      + '<div class="fam-i">' + shown.icon + '</div>'
      + '<div class="fam-body">'
      + '<div class="fam-top"><span class="fam-n">' + esc(shown.name) + '</span>' + pips + '</div>'
      + '<div class="fam-d">' + line + '</div>'
      + (pr ? '<div class="fam-prog"><div class="fam-bar"><i data-w="' + pr.pct + '"></i></div><span>' + pr.label + '</span></div>' : '')
      + '</div></div>';
  }

  function renderAchievements(p) {
    const all = p.achievements;
    const got = all.filter(a => a.unlockedAt).length;
    const pts = all.filter(a => a.unlockedAt).reduce((n, a) => n + a.points, 0);
    $('tab-ach-n').textContent = got + '/' + all.length;
    $('ach-summary').innerHTML = '<div class="as-row"><div class="as-big"><b>' + got + '</b><span>/ ' + all.length + ' odblokowanych</span></div>'
      + '<div class="as-pts"><b>' + pts + '</b> pkt</div></div>'
      + '<div class="fam-bar big"><i data-w="' + Math.round(got / all.length * 100) + '"></i></div>';

    const cats = [{ key: 'all', name: 'wszystkie' }].concat(p.achievementCategories || []);
    $('ach-filters').innerHTML = cats.map(c => '<button class="seg' + (achFilter === c.key ? ' active' : '') + '" data-cat="' + c.key + '">' + c.name + '</button>').join('');

    const fams = families(all);
    $('ach').innerHTML = (p.achievementCategories || []).filter(c => achFilter === 'all' || c.key === achFilter).map(c => {
      const list = fams.filter(f => f.cat === c.key)
        .sort((x, y) => (y.got.length ? 1 : 0) - (x.got.length ? 1 : 0));
      const n = all.filter(a => a.cat === c.key);
      return '<div class="ach-cat"><div class="section-label">' + c.name + ' <span class="sl-right">'
        + n.filter(a => a.unlockedAt).length + ' / ' + n.length + '</span></div><div class="section-divider"></div>'
        + '<div class="fam-grid">' + list.map(famCard).join('') + '</div></div>';
    }).join('');
  }
  $('ach-filters').addEventListener('click', (e) => {
    const b = e.target.closest('.seg'); if (!b || !profile) return;
    achFilter = b.dataset.cat;
    renderAchievements(profile);
    requestAnimationFrame(() => document.querySelectorAll('.fam-bar i').forEach(x => x.style.width = x.dataset.w + '%'));
  });

  function renderOverviewAch(p) {
    const fams = families(p.achievements);
    const recent = p.achievements.filter(a => a.unlockedAt).sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 5);
    const next = fams.filter(f => f.next && f.next.progress)
      .map(f => ({ f, pct: progressOf(f.next).pct })).sort((x, y) => y.pct - x.pct).slice(0, 3).map(x => x.f);
    $('ov-recent').innerHTML = recent.length ? recent.map(a => '<div class="rec t-' + a.tierKey + '" title="' + esc(a.desc) + '"><span class="rec-i">' + a.icon + '</span><span class="rec-n">' + esc(a.name) + '</span><span class="rec-d">' + fmtDay(a.unlockedAt) + '</span></div>').join('') : '<div class="empty-msg">jeszcze nic &mdash; <a class="plink" href="/">zagraj dzienną</a></div>';
    $('ov-next').innerHTML = next.length ? next.map(famCard).join('') : '<div class="empty-msg">wszystko odblokowane</div>';
  }

  // ── Render ───────────────────────────────────────────────────
  function render(p) {
    profile = p;
    document.title = p.username + ' – profil – Cotsozanuta';
    $('p-avatar').textContent = p.username.charAt(0).toUpperCase();
    $('p-name').innerHTML = esc(p.username);
    $('p-sub').textContent = 'w grze od ' + fmtDay(p.createdAt) + (p.streak.current ? ' · seria trwa: ' + p.streak.current + ' 🔥' : '');
    $('p-actions').innerHTML = '<button class="btn" id="share-btn">udostępnij profil</button>';
    $('share-btn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(location.origin + location.pathname); CZS.toast('link do profilu skopiowany'); } catch (e) { /* ignore */ }
    });

    const wins = p.daily.tekst.wins + p.daily.audio.wins, played = p.daily.tekst.played + p.daily.audio.played;
    const got = p.achievements.filter(a => a.unlockedAt);
    const pts = got.reduce((n, a) => n + a.points, 0);
    $('kpis').innerHTML = [
      ['<b class="accent">' + p.streak.current + '</b>', 'seria 🔥'],
      ['<b>' + p.streak.best + '</b>', 'najlepsza seria'],
      ['<b>' + wins + '</b>', 'dziennych trafień'],
      ['<b>' + (played ? Math.round(wins / played * 100) : 0) + '%</b>', 'winrate dzienny'],
      ['<b class="gold">' + pts + '</b>', 'pkt osiągnięć'],
    ].map(([v, l]) => kpi(v, l)).join('');
    heatmap(p.calendar);
    renderOverviewAch(p);

    // Daily + endless
    $('daily').innerHTML = dailyCard('Tekst', p.daily.tekst, 'sł.') + dailyCard('Audio', p.daily.audio, 'fr.');
    if (p.importedDailyCount) $('daily').insertAdjacentHTML('beforeend', '<p class="dim" style="grid-column:1/-1">' + Number(p.importedDailyCount) + ' wpisów importowanych zachowano w historii; nie wpływają na zweryfikowane statystyki.</p>');
    const en = p.endless || { tekst: { played: 0, wins: 0 }, audio: { played: 0, wins: 0 } };
    const rate = (x) => x.played ? Math.round(x.wins / x.played * 100) + '%' : '—';
    $('endless').innerHTML = kpi('<b>' + en.tekst.wins + '</b>', 'trafione · tekst') + kpi('<b>' + rate(en.tekst) + '</b>', 'winrate · tekst')
      + kpi('<b>' + en.audio.wins + '</b>', 'trafione · audio') + kpi('<b>' + rate(en.audio) + '</b>', 'winrate · audio');

    // Ranked
    if (!p.ranked.length) $('ranked').innerHTML = '<div class="empty-msg">brak zapisanych wyników rankingowych &mdash; <a class="plink" href="/?mode=ranked">zagraj</a></div>';
    else {
      const rows = p.ranked.slice().sort((a, b) => a.mode.localeCompare(b.mode) || a.gameType.localeCompare(b.gameType));
      $('ranked').innerHTML = '<table class="tbl"><thead><tr><th>tryb</th><th>rodzaj</th><th class="r">rekord</th><th class="r">gier</th></tr></thead><tbody>'
        + rows.map(r => '<tr><td>' + MODE_LABELS[r.mode] + '</td><td class="dim">' + r.gameType + '</td><td class="r big">' + r.best + '</td><td class="r dim">' + r.runs + '</td></tr>').join('')
        + '</tbody></table>';
    }
    $('seasons').innerHTML = p.seasons.length ? p.seasons.map(sz => {
      const [y, m] = sz.season.split('-');
      return '<div class="sbadge' + (sz.live ? ' live' : '') + '" title="' + (sz.live ? 'sezon trwa' : 'sezon zakończony') + '"><b>#' + sz.rank + '</b>'
        + (sz.rank <= 3 ? ['🥇', '🥈', '🥉'][sz.rank - 1] + ' ' : '') + MONTHS[parseInt(m) - 1] + ' ' + y + ' · ' + MODE_LABELS[sz.mode] + ' · ' + sz.gameType + (sz.live ? ' · trwa' : '') + '</div>';
    }).join('') : '<div class="empty-msg" style="width:100%">brak miejsc w top 10 sezonu</div>';

    // Duels
    const du = p.duels || { played: 0, wins: 0, draws: 0, losses: 0, recent: [] };
    $('duel-kpis').innerHTML = kpi('<b>' + du.played + '</b>', 'rozegrane') + kpi('<b class="accent">' + du.wins + '</b>', 'wygrane')
      + kpi('<b>' + du.draws + '</b>', 'remisy') + kpi('<b>' + du.losses + '</b>', 'przegrane')
      + kpi('<b>' + (du.played ? Math.round(du.wins / du.played * 100) : 0) + '%</b>', 'winrate');
    if (!du.played) $('duels').innerHTML = '<div class="empty-msg">brak pojedynków &mdash; <a class="plink" href="/pojedynek">zagraj 1 vs 1</a></div>';
    else {
      const RES = { win: ['wygrana', 'var(--ok)'], loss: ['przegrana', '#ff6b5e'], draw: ['remis', 'var(--sub)'] };
      $('duels').innerHTML = '<table class="tbl"><thead><tr><th>rywal</th><th>rodzaj</th><th class="r">wynik</th><th class="r">kiedy</th></tr></thead><tbody>'
        + du.recent.map(d => {
          const opp = d.opponentVerified ? '<a class="plink" href="' + CZS.profileUrl(d.opponent) + '">' + esc(d.opponent) + '</a>' : esc(d.opponent);
          return '<tr><td>' + opp + '</td><td class="dim">' + d.type + '</td><td class="r"><span style="color:' + RES[d.result][1] + '">' + RES[d.result][0] + '</span> '
            + d.score[0] + ':' + d.score[1] + (d.forfeit ? ' <span class="dim">(w.o.)</span>' : '') + '</td><td class="r dim">' + fmtDay(d.at) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }

    renderAchievements(p);

    $('tab-settings').style.display = p.isMe ? '' : 'none';
    $('loading').style.display = 'none';
    $('content').style.display = '';
    showTab(location.hash.slice(1), false);
  }

  async function load() {
    const r = await CZS.api('GET', '/api/users/' + encodeURIComponent(username));
    if (!r.ok) {
      $('p-name').textContent = 'nie ma gracza';
      $('p-sub').textContent = r.status === 404 ? 'konto nie istnieje lub zostało usunięte' : 'błąd ładowania';
      $('loading').innerHTML = '<a class="btn primary big" href="/">wróć do gry &#8594;</a>';
      return;
    }
    render(r.data);
  }
  CZS.onAuth(() => load());

  // Login methods: Discord link state, "set password" for Discord-only accounts.
  function applyAccountSettings() {
    const a = CZS.account;
    if (!a) return;
    const card = $('discord-card');
    card.style.display = CZS.providers.discord || a.discord ? '' : 'none';
    $('dc-logo').innerHTML = CZS.discordIcon;
    $('dc-status').textContent = a.discord ? 'połączono' + (a.discord.name ? ' jako ' + a.discord.name : '') + ' — możesz logować się jednym kliknięciem' : 'połącz, żeby logować się bez hasła';
    $('dc-link').style.display = a.discord ? 'none' : '';
    $('dc-link').href = '/api/auth/discord?mode=link&next=' + encodeURIComponent(location.pathname);
    $('dc-unlink').style.display = a.discord ? '' : 'none';
    $('pw-title').textContent = a.hasPassword ? 'Zmień hasło' : 'Ustaw hasło';
    $('pw-old').style.display = a.hasPassword ? '' : 'none';
    $('del-pw').type = a.hasPassword ? 'password' : 'text';
    $('del-pw').placeholder = a.hasPassword ? 'potwierdź hasłem' : 'wpisz swój nick, żeby potwierdzić';
  }
  CZS.ready.then(applyAccountSettings);
  CZS.onAuth(applyAccountSettings);
  $('dc-unlink').addEventListener('click', async () => {
    const r = await CZS.api('POST', '/api/auth/discord/unlink');
    $('dc-msg').className = 'msg ' + (r.ok ? 'ok' : 'err');
    $('dc-msg').textContent = r.ok ? 'Discord odłączony' : (r.data.error || 'błąd');
    if (r.ok) CZS.refreshMe();
  });

  $('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('pw-msg');
    const r = await CZS.api('POST', '/api/auth/password', { oldPassword: $('pw-old').value, newPassword: $('pw-new').value });
    msg.className = 'msg ' + (r.ok ? 'ok' : 'err');
    msg.textContent = r.ok ? (CZS.account && !CZS.account.hasPassword ? 'hasło ustawione — możesz też logować się nickiem' : 'hasło zmienione — inne urządzenia zostały wylogowane') : (r.data.error || 'błąd');
    if (r.ok) { $('pw-old').value = ''; $('pw-new').value = ''; CZS.refreshMe(); }
  });
  $('del-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter, msg = $('del-msg');
    if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = 'na pewno? kliknij ponownie'; return; }
    const v = $('del-pw').value;
    const r = await CZS.api('POST', '/api/auth/delete', { password: v, confirm: v });
    if (!r.ok) { msg.className = 'msg err'; msg.textContent = r.data.error || 'błąd'; btn.dataset.confirm = ''; btn.textContent = 'usuń konto na zawsze'; return; }
    location.href = '/';
  });

