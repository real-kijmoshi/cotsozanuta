function fmtDate(d){
    if(!d)return '';
    const [y,m,day]=d.split('-');
    return day+'.'+m+'.'+y;
  }
  function fmtMonth(m){
    const months=['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień'];
    const parts=m.split('-');
    return months[parseInt(parts[1])-1]+' '+parts[0];
  }

  const MODE_LABELS = { sprint60:'1 minuta', sprint180:'3 minuty', survival:'survival' };
  const GT_LABELS = { tekst:'tekst', audio:'audio' };
  const MONTHS = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'];
  let currentMode = 'sprint60';
  let currentGt = 'tekst';
  let view = (new URLSearchParams(location.search).get('view')) || 'all';
  if (!['all','season','daily'].includes(view)) view = 'all';
  let seasons = [], season = null;
  const todayISO = () => CZSCalendar.dayKey();
  let dailyDate = todayISO();
  let loadSeq = 0;

  function nameCell(e) {
    const n = e.name || e.username;
    if (e.verified || e.username) return '<a class="plink" href="' + CZS.profileUrl(n) + '">' + esc(n) + '</a><span class="vbadge" title="zarejestrowany gracz">✓</span>';
    return esc(n);
  }
  function fmtDur(ms) {
    if (ms == null) return '';
    const s = ms / 1000;
    if (s < 60) return s.toFixed(1) + ' s';
    const m = Math.floor(s / 60);
    return m < 60 ? m + ':' + String(Math.floor(s % 60)).padStart(2, '0') : Math.floor(m / 60) + ' h';
  }
  function shiftDate(iso, d) { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
  function seasonLabel(sz) { const [y, m] = sz.split('-'); return MONTHS[parseInt(m) - 1] + ' ' + y; }

  function syncChrome() {
    document.querySelectorAll('#rank-view-tabs .rank-view-tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
    document.getElementById('rank-mode-tabs').style.display = view === 'daily' ? 'none' : '';
    document.getElementById('rank-subnav').classList.toggle('show', view !== 'all');
    document.getElementById('rank-pill').textContent = view === 'daily' ? 'ranking dnia' : view === 'season' ? 'sezon rankingowy' : 'tryb rankingowy';
    if (view !== 'all') document.getElementById('monthly-section').style.display = 'none';
    document.getElementById('rank-cta').style.display = view === 'daily' && !CZS.me ? '' : 'none';
    const lbl = document.getElementById('sub-label'), prev = document.getElementById('sub-prev'), next = document.getElementById('sub-next');
    if (view === 'daily') {
      lbl.textContent = fmtDate(dailyDate) + (dailyDate === todayISO() ? ' · dziś' : '');
      next.disabled = dailyDate >= todayISO();
      prev.disabled = false;
    } else if (view === 'season' && season) {
      const i = seasons.indexOf(season);
      lbl.textContent = 'sezon: ' + seasonLabel(season);
      prev.disabled = i < 0 || i >= seasons.length - 1;
      next.disabled = i <= 0;
    }
  }

  async function load(mode, gt) {
    if (mode && MODE_LABELS[mode]) currentMode = mode;
    if (gt && GT_LABELS[gt]) currentGt = gt;
    const seq = ++loadSeq;
    const loadingEl = document.getElementById('rank-loading');
    const contentEl = document.getElementById('rank-content');
    loadingEl.style.display = 'flex';
    loadingEl.innerHTML = '<div class="spinner"></div><div class="load-msg">ładowanie rankingu…</div>';
    contentEl.style.display = 'none';
    syncChrome();
    try {
      const q = 'mode=' + encodeURIComponent(currentMode) + '&gameType=' + encodeURIComponent(currentGt);
      let board, unit = 'pkt', sub = null, subtitle, me=null;
      if (view === 'daily') {
        const r = await fetch('/api/daily/leaderboard?limit=100&date=' + dailyDate + '&type=' + currentGt, { credentials: 'same-origin' });
        if(!r.ok)throw Error('daily leaderboard');
        const d = await r.json();
        me=d.me;
        board = (d.top || []).map(e => ({ name: e.username, username: e.username, score: e.words, date: null, sub: fmtDur(e.durationMs) }));
        unit = currentGt === 'audio' ? 'fr.' : 'sł.'; sub = 'czas';
        subtitle = d.total + ' ' + (d.total === 1 ? 'gracz' : 'graczy') + ' · dzienny · ' + GT_LABELS[currentGt];
      } else if (view === 'season') {
        const r = await fetch('/api/leaderboard/season?limit=100&' + q + (season ? '&season=' + season : ''));
        if(!r.ok)throw Error('season leaderboard');
        const d = await r.json();
        seasons = d.seasons && d.seasons.length ? d.seasons : [d.current];
        if (!seasons.includes(d.current)) seasons.unshift(d.current);
        season = d.season;
        board = (d.board || []).map(e => ({ ...e, sub: e.runs + ' ' + (e.runs === 1 ? 'gra' : 'gier') }));
        sub = 'gry';
        subtitle = board.length + ' ' + (board.length === 1 ? 'gracz' : 'graczy') + ' · ' + seasonLabel(season) + ' · ' + MODE_LABELS[currentMode] + ' · ' + GT_LABELS[currentGt];
      } else {
        const [lbRes, monthlyRes] = await Promise.all([fetch('/api/leaderboard?limit=100&' + q), fetch('/api/leaderboard/monthly?' + q)]);
        if(!lbRes.ok||!monthlyRes.ok)throw Error('leaderboard');
        board = await lbRes.json();
        renderMonthly(await monthlyRes.json());
        const total = Array.isArray(board) ? board.length : 0;
        subtitle = total + ' ' + (total === 1 ? 'wynik' : total < 5 ? 'wyniki' : 'wyników') + ' · ' + MODE_LABELS[currentMode] + ' · ' + GT_LABELS[currentGt];
      }
      if(view!=='daily'){
        const own=await CZS.api('GET','/api/leaderboard/personal?'+q+'&view='+view+(season?'&season='+encodeURIComponent(season):''));
        if(own.ok)me=own.data.me;
      }
      if (seq !== loadSeq) return;
      const personal=document.getElementById('personal-rank');
      personal.hidden=!me;
      if(me)personal.textContent=me.rank?'Twoja pozycja: #'+me.rank+' · '+(view==='daily'?me.words+' '+unit:me.best+' pkt'):'Twój wynik: '+(me.outcome==='giveup'?'poddano':'poza rankingiem');
      loadingEl.style.display = 'none';
      contentEl.style.display = 'block';
      syncChrome();
      document.getElementById('rank-subtitle').textContent = subtitle;
      renderPodium(board, unit);
      renderTable(board, unit, sub);
    } catch (e) {
      if (seq !== loadSeq) return;
      loadingEl.innerHTML =
        '<div style="font-family:var(--mono);font-size:.62rem;letter-spacing:.14em;text-transform:uppercase;color:rgba(227,28,18,0.7);text-align:center;padding:60px 0">Błąd ładowania rankingu</div>';
    }
  }

  document.querySelectorAll('#rank-view-tabs .rank-view-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (tab.dataset.view === view) return;
      view = tab.dataset.view;
      history.replaceState(null, '', view === 'all' ? '/ranking' : '/ranking?view=' + view);
      load();
    });
  });
  document.getElementById('sub-prev').addEventListener('click', () => {
    if (view === 'daily') dailyDate = shiftDate(dailyDate, -1);
    else { const i = seasons.indexOf(season); if (i < seasons.length - 1) season = seasons[i + 1]; }
    load();
  });
  document.getElementById('sub-next').addEventListener('click', () => {
    if (view === 'daily') { if (dailyDate < todayISO()) dailyDate = shiftDate(dailyDate, 1); }
    else { const i = seasons.indexOf(season); if (i > 0) season = seasons[i - 1]; }
    load();
  });
  document.getElementById('rank-cta-btn').addEventListener('click', () => CZS.openAuth('register'));
  CZS.onAuth(() => { syncChrome(); load(); });
  document.querySelectorAll('#rank-mode-tabs .rank-mode-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (tab.classList.contains('active')) return;
      document.querySelectorAll('#rank-mode-tabs .rank-mode-tab').forEach(t => t.classList.toggle('active', t === tab));
      load(tab.dataset.mode);
    });
  });
  document.querySelectorAll('#rank-type-tabs .rank-type-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (tab.classList.contains('active')) return;
      document.querySelectorAll('#rank-type-tabs .rank-type-tab').forEach(t => t.classList.toggle('active', t === tab));
      load(null, tab.dataset.gt);
    });
  });

  function renderPodium(board, unit) {
    unit = unit || 'pkt';
    const section = document.getElementById('podium-section');
    if (!board || board.length < 1) {
      section.style.display = 'none';
      document.getElementById('podium-row').innerHTML = '';
      return;
    }
    section.style.display = 'block';
    const medals = ['🥇','🥈','🥉'];
    const slots  = [
      { cls: 'p1', idx: 0 },
      { cls: 'p2', idx: 1 },
      { cls: 'p3', idx: 2 },
    ];
    const html = slots.map(({cls, idx}) => {
      const e = board[idx];
      if (!e) return '<div class="podium-slot ' + cls + '"><div class="podium-block"></div></div>';
      return '<div class="podium-slot ' + cls + '">' +
        '<div class="podium-name">' + nameCell(e) + '</div>' +
        '<div class="podium-score">' + e.score + '<span>' + unit + '</span></div>' +
        '<div class="podium-date">' + (e.sub && !e.date ? esc(e.sub) : fmtDate(e.date)) + '</div>' +
        '<div class="podium-block">' + medals[idx] + '</div>' +
      '</div>';
    }).join('');
    document.getElementById('podium-row').innerHTML = html;
  }

  function renderTable(board, unit, subCol) {
    unit = unit || 'pkt';
    const wrap = document.getElementById('table-wrap');
    if (!board || !board.length) {
      wrap.innerHTML = '<div class="empty-msg">Brak wyników &mdash; bądź pierwszy!</div>';
      return;
    }
    const medalClass = ['gold','silver','bronze'];
    const medals     = ['🥇','🥈','🥉'];
    const rows = board.map((e, i) => {
      const rankCls = i < 3 ? ' ' + medalClass[i] : '';
      const rankLabel = i < 3 ? medals[i] : '#' + (i+1);
      return '<tr>' +
        '<td class="td-rank' + rankCls + '">' + rankLabel + '</td>' +
        '<td class="td-name">' + nameCell(e) + '</td>' +
        '<td class="td-score">' + e.score + '<span class="td-score-unit">' + unit + '</span></td>' +
        (subCol ? '<td class="td-sub">' + esc(e.sub || '') + '</td>' : '<td class="td-date">' + fmtDate(e.date) + '</td>') +
      '</tr>';
    }).join('');
    wrap.innerHTML =
      '<table class="rank-table">' +
        '<thead><tr>' +
          '<th>#</th><th>Gracz</th>' +
          '<th class="right">' + (unit === 'pkt' ? 'Wynik' : 'Słowa') + '</th><th class="right">' + (subCol === 'czas' ? 'Czas' : subCol === 'gry' ? 'Gry' : 'Data') + '</th>' +
        '</tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table>';
  }

  function renderMonthly(monthly) {
    const grid = document.getElementById('monthly-grid');
    if (!monthly || !monthly.length) {
      document.getElementById('monthly-section').style.display = 'none';
      grid.innerHTML = '';
      return;
    }
    document.getElementById('monthly-section').style.display = 'block';
    const sorted = monthly.slice().sort((a,b) => b.month.localeCompare(a.month));
    grid.innerHTML = sorted.map(r => {
      return '<div class="monthly-row">' +
        '<div class="monthly-month-lbl">' + esc(fmtMonth(r.month)) + '</div>' +
        '<div class="monthly-submissions">' + r.submissions + ' ' + (r.submissions===1?'wynik':r.submissions<5?'wyniki':'wyników') + '</div>' +
        '<div class="monthly-top-score">' + r.topScore + '<span>pkt&nbsp;max</span></div>' +
      '</div>';
    }).join('');
  }

  load();

