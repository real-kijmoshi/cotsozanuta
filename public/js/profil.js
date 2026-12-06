const MODE_LABELS = { sprint60: '1 min', sprint180: '3 min', survival: 'survival' };
  const MONTHS = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'];
  const username = decodeURIComponent(location.pathname.split('/')[2] || '');
  const $ = (id) => document.getElementById(id);
  const fmtDay = (ts) => new Date(ts).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtDur = (ms) => ms == null ? '—' : ms < 60000 ? (ms / 1000).toFixed(1) + 's' : Math.floor(ms / 60000) + 'm';
  const plural = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c;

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
    $('heat').scrollLeft = 9999;
  }

  function render(p) {
    document.title = p.username + ' – profil – Cotsozanuta';
    $('p-avatar').textContent = p.username.charAt(0).toUpperCase();
    $('p-name').innerHTML = esc(p.username);
    $('p-sub').textContent = 'w grze od ' + fmtDay(p.createdAt) + (p.streak.current ? ' · seria trwa: ' + p.streak.current + ' 🔥' : '');
    $('p-actions').innerHTML = '<button class="btn" id="share-btn">udostępnij profil</button>';
    $('share-btn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(location.href); CZS.toast('link do profilu skopiowany'); } catch (e) { /* ignore */ }
    });

    const wins = p.daily.tekst.wins + p.daily.audio.wins, played = p.daily.tekst.played + p.daily.audio.played;
    const got = p.achievements.filter(a => a.unlockedAt).length;
    $('kpis').innerHTML = [
      ['<b class="accent">' + p.streak.current + '</b>', 'seria 🔥'],
      ['<b>' + p.streak.best + '</b>', 'najlepsza seria'],
      ['<b>' + wins + '</b>', 'dziennych trafień'],
      ['<b>' + (played ? Math.round(wins / played * 100) : 0) + '%</b>', 'winrate dzienny'],
      ['<b class="gold">' + got + '<small style="font-size:.5em;color:var(--sub)">/' + p.achievements.length + '</small></b>', 'osiągnięcia'],
    ].map(([v, l]) => '<div class="kpi">' + v + '<span>' + l + '</span></div>').join('');

    $('daily').innerHTML = dailyCard('Tekst', p.daily.tekst, 'sł.') + dailyCard('Audio', p.daily.audio, 'fr.');
    if(p.importedDailyCount) $('daily').insertAdjacentHTML('beforeend','<p class="dim" style="grid-column:1/-1">'+Number(p.importedDailyCount)+' wpisów importowanych zachowano w historii; nie wpływają na zweryfikowane statystyki.</p>');
    requestAnimationFrame(() => document.querySelectorAll('.dist-fill').forEach(b => b.style.width = b.dataset.w + '%'));
    heatmap(p.calendar);

    if (!p.ranked.length) $('ranked').innerHTML = '<div class="empty-msg">brak zapisanych wyników rankingowych</div>';
    else {
      const rows = p.ranked.slice().sort((a, b) => a.mode.localeCompare(b.mode) || a.gameType.localeCompare(b.gameType));
      $('ranked').innerHTML = '<table class="tbl"><thead><tr><th>tryb</th><th>rodzaj</th><th class="r">rekord</th><th class="r">gier</th></tr></thead><tbody>'
        + rows.map(r => '<tr><td>' + MODE_LABELS[r.mode] + '</td><td class="dim">' + r.gameType + '</td><td class="r big">' + r.best + '</td><td class="r dim">' + r.runs + '</td></tr>').join('')
        + '</tbody></table>';
    }
    $('seasons').innerHTML = p.seasons.map(sz => {
      const [y, m] = sz.season.split('-');
      return '<div class="sbadge' + (sz.live ? ' live' : '') + '" title="' + (sz.live ? 'sezon trwa' : 'sezon zakończony') + '"><b>#' + sz.rank + '</b>'
        + (sz.rank <= 3 ? ['🥇', '🥈', '🥉'][sz.rank - 1] + ' ' : '') + MONTHS[parseInt(m) - 1] + ' ' + y + ' · ' + MODE_LABELS[sz.mode] + ' · ' + sz.gameType + (sz.live ? ' · trwa' : '') + '</div>';
    }).join('');

    const du = p.duels || { played: 0, recent: [] };
    $('duel-sum').textContent = du.played ? du.wins + ' W · ' + du.draws + ' R · ' + du.losses + ' P' : '';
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

    $('ach-count').textContent = got + ' / ' + p.achievements.length;
    $('ach').innerHTML = p.achievements.slice().sort((a, b) => (b.unlockedAt ? 1 : 0) - (a.unlockedAt ? 1 : 0)).map(a =>
      '<div class="ach' + (a.unlockedAt ? '' : ' locked') + '" title="' + (a.unlockedAt ? 'odblokowane ' + fmtDay(a.unlockedAt) : 'zablokowane') + '">'
      + '<div class="ach-i">' + a.icon + '</div><div><div class="ach-n">' + esc(a.name) + '</div><div class="ach-d">' + esc(a.desc) + '</div></div></div>').join('');

    $('settings-section').style.display = p.isMe ? '' : 'none';
    $('loading').style.display = 'none';
    $('content').style.display = '';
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

