const $ = (id) => document.getElementById(id);
  const urlCode = (location.pathname.split('/')[2] || '').toUpperCase();
  let leagues = [], current = null, period = 'week', standingsCache = null;
  const RULES = '<div class="rules">&#9632; Punkty zbierasz grając <b>dzienną</b> (tekst i audio liczą się osobno) w dniu, w którym wyszła.<br>'
    + '&#9632; Trafienie po <b>1</b> słowie / fragmencie = <b>10 pkt</b>, po 2 = 9 pkt … po 10+ = 1 pkt. Poddanie = 0.<br>'
    + '&#9632; Tabela tygodniowa liczy ostatnie 7 dni, miesięczna — bieżący miesiąc.</div>';

  function chip(r, label) {
    if (!r) return '<span class="today-chip none">' + label + ' –</span>';
    return r.outcome === 'correct' ? '<span class="today-chip correct">' + label + ' ✓' + r.words + '</span>' : '<span class="today-chip giveup">' + label + ' ✗</span>';
  }

  function renderStandings(d) {
    const rows = d.members.slice().sort((a, b) => period === 'week' ? (b.week - a.week || b.month - a.month) : (b.month - a.month || b.week - a.week));
    return '<table class="tbl"><thead><tr><th></th><th>gracz</th><th class="hide-sm">dziś</th><th class="r">' + (period === 'week' ? '7 dni' : 'miesiąc') + '</th></tr></thead><tbody>'
      + rows.map((m, i) => '<tr class="' + (m.me ? 'me' : '') + '"><td class="pos">' + (i < 3 ? ['🥇', '🥈', '🥉'][i] : '#' + (i + 1)) + '</td>'
        + '<td><a class="plink" href="' + CZS.profileUrl(m.username) + '">' + esc(m.username) + '</a>' + (m.owner ? ' <span class="dim" title="założyciel">👑</span>' : '') + '</td>'
        + '<td class="hide-sm">' + chip(m.today.tekst, 'tekst') + chip(m.today.audio, 'audio') + '</td>'
        + '<td class="r big">' + (period === 'week' ? m.week : m.month) + '<span class="dim"> pkt</span></td></tr>').join('')
      + '</tbody></table>';
  }

  function renderLeague(d, el) {
    el = el || $('league');
    standingsCache = d;
    const url = location.origin + '/ligi/' + d.code;
    const count = d.memberCount ?? d.members.length;
    let html = '<div class="card accent anim"><div class="lg-head"><div><div class="lg-title">' + esc(d.name) + '</div>'
      + '<div class="lg-meta">' + count + ' ' + (count === 1 ? 'członek' : 'członków') + ' &middot; kod: ' + d.code + '</div></div>';
    if (d.isMember) html += '<button class="btn danger" id="leave-btn">' + 'opuść' + '</button>';
    html += '</div>';
    if (d.isOwner && d.members.length>1) html += '<div class="row"><label for="transfer-to">Przekaż właściciela</label><select class="input" id="transfer-to">'+d.members.filter(m=>!m.me).map(m=>'<option>'+esc(m.username)+'</option>').join('')+'</select><button class="btn" id="transfer-btn">przekaż</button></div>';
    if (d.isMember) html += '<div class="invite"><input readonly value="' + url + '" id="invite-url"><button id="invite-copy">zaproś</button></div>';
    else html += '<div class="row" style="margin-bottom:16px"><button class="btn primary big" id="join-this">dołącz do ligi &#8594;</button></div>';
    if (d.isMember) html += '<div class="tabs"><button data-p="week" class="' + (period === 'week' ? 'active' : '') + '">7 dni</button><button data-p="month" class="' + (period === 'month' ? 'active' : '') + '">miesiąc</button></div>'
      + '<div id="standings">' + renderStandings(d) + '</div>';
    else html += '<p>Wyniki są dostępne po dołączeniu do ligi.</p>';
    html += RULES + '</div>';
    el.innerHTML = html;
    el.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
      period = b.dataset.p;
      el.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
      $('standings').innerHTML = renderStandings(standingsCache);
    }));
    const copy = $('invite-copy');
    if (copy) copy.addEventListener('click', async () => {
      const shareText = 'Dołącz do mojej ligi „' + d.name + '” na Cotsozanuta';
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) { navigator.share({ title: 'Cotsozanuta — liga', text: shareText, url }).catch(() => {}); return; }
      try { await navigator.clipboard.writeText(url); CZS.toast('link zaproszenia skopiowany'); } catch (e) { $('invite-url').select(); }
    });
    const transfer = $('transfer-btn');
    if (transfer) transfer.addEventListener('click', async () => {
      if (!confirm('Przekazać właściciela wybranemu członkowi?')) return;
      const r=await CZS.api('POST','/api/leagues/'+d.code+'/transfer',{username:$('transfer-to').value});
      if(r.ok){CZS.toast('przekazano ligę');init()}else CZS.toast(r.data.error||'Nie udało się przekazać ligi');
    });
    const leave = $('leave-btn');
    if (leave) leave.addEventListener('click', async () => {
      if (leave.dataset.confirm !== '1') { leave.dataset.confirm = '1'; leave.textContent = 'na pewno?'; setTimeout(() => { leave.dataset.confirm = ''; leave.textContent = 'opuść'; }, 3000); return; }
      const r = await CZS.api('POST', '/api/leagues/' + d.code + '/leave');
      if (r.ok) { CZS.toast(r.data.deleted ? 'pusta liga usunięta' : r.data.transferred ? 'opuszczono ligę i przekazano właściciela' : 'opuściłeś ligę'); history.replaceState(null, '', '/ligi'); current = null; init(); }
    });
    const jt = $('join-this');
    if (jt) jt.addEventListener('click', () => joinCode(d.code));
  }

  async function openLeague(code) {
    current = code;
    document.querySelectorAll('.lg-item').forEach(b => b.classList.toggle('active', b.dataset.code === code));
    $('league').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    const r = await CZS.api('GET', '/api/leagues/' + encodeURIComponent(code));
    if (current !== code) return;
    if (!r.ok) { $('league').innerHTML = '<div class="card"><div class="empty-msg">' + esc(r.data.error || 'błąd ładowania') + '</div></div>'; return; }
    history.replaceState(null, '', '/ligi/' + r.data.code);
    renderLeague(r.data);
  }

  function renderList() {
    $('lg-list').innerHTML = leagues.length
      ? leagues.map(l => '<button class="lg-item' + (l.code === current ? ' active' : '') + '" data-code="' + l.code + '"><b>' + esc(l.name) + '</b><span>' + l.members + ' os.</span></button>').join('')
      : '<div class="empty-msg" style="padding:10px 0">nie należysz jeszcze do żadnej ligi</div>';
    $('lg-list').querySelectorAll('.lg-item').forEach(b => b.addEventListener('click', () => openLeague(b.dataset.code)));
  }

  async function joinCode(code) {
    await CZS.requireLogin('Zaloguj się lub załóż konto, żeby dołączyć do ligi.');
    if (!CZS.me) return;
    const r = await CZS.api('POST', '/api/leagues/join', { code });
    if (!r.ok) { $('join-msg').textContent = r.data.error || 'błąd'; CZS.toast(r.data.error || 'błąd'); return false; }
    CZS.celebrate(r.data.achievements);
    if (!r.data.already) CZS.toast('dołączono do ligi!');
    current = r.data.code;
    await init();
    return true;
  }

  function renderGuest(preview) {
    $('guest').innerHTML = '<div class="card accent anim hero"><h2>Graj ze <em>swoją ekipą</em></h2>'
      + '<p>Załóż prywatną ligę, wyślij znajomym link i codziennie walczcie o punkty w trybie dziennym. Kto zna Otsika najlepiej?</p>'
      + '<div class="row" style="justify-content:center"><button class="btn primary big" id="g-reg">załóż konto</button><button class="btn big" id="g-login">zaloguj</button></div>'
      + '<div class="steps"><div class="step"><b>1. Załóż ligę</b><span>nadaj nazwę — dostaniesz kod i link</span></div>'
      + '<div class="step"><b>2. Zaproś ziomków</b><span>wyślij link na grupkę</span></div>'
      + '<div class="step"><b>3. Grajcie dzienną</b><span>mniej słów = więcej punktów</span></div></div></div>';
    $('g-reg').addEventListener('click', () => CZS.openAuth('register'));
    $('g-login').addEventListener('click', () => CZS.openAuth('login'));
    if (preview) {
      const box = document.createElement('div');
      box.style.marginTop = '18px';
      $('guest').appendChild(box);
      renderLeague(preview, box);
    }
  }

  async function init() {
    await CZS.ready;
    $('loading').style.display = 'none';
    if (!CZS.me) {
      $('app').style.display = 'none';
      $('guest').style.display = '';
      let preview = null;
      if (urlCode) { const r = await CZS.api('GET', '/api/leagues/' + encodeURIComponent(urlCode)); if (r.ok) preview = r.data; }
      renderGuest(preview);
      return;
    }
    $('guest').style.display = 'none';
    $('app').style.display = '';
    const r = await CZS.api('GET', '/api/leagues');
    leagues = r.ok ? r.data : [];
    const target = current || urlCode || (leagues[0] && leagues[0].code);
    current = target || null;
    renderList();
    if (target) openLeague(target);
    else $('league').innerHTML = '<div class="card anim hero"><h2>Brak <em>lig</em></h2><p>Załóż własną ligę po lewej albo dołącz kodem od znajomego.</p>' + RULES + '</div>';
  }

  $('create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await CZS.api('POST', '/api/leagues', { name: $('create-name').value });
    if (!r.ok) { $('create-msg').textContent = r.data.error || 'błąd'; return; }
    $('create-msg').textContent = ''; $('create-name').value = '';
    CZS.celebrate(r.data.achievements);
    CZS.toast('liga założona — zaproś znajomych!');
    current = r.data.code;
    init();
  });
  $('join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('join-msg').textContent = '';
    const code = $('join-code').value.trim();
    if (code && await joinCode(code)) $('join-code').value = '';
  });
  let firstAuth = true;
  CZS.onAuth(() => { if (firstAuth) { firstAuth = false; init(); return; } current = null; init(); });

