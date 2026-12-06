const API = async (path, opts) => {
    const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) }, credentials:'same-origin' });
    if (r.status === 401) { localStorage.removeItem('admToken'); location.reload(); throw new Error('Unauthorized'); }
    return r;
  }

  // ── TOAST ─────────────────────────────────────────────────
  let toastTimer
  function toast(msg, type = 'ok') {
    const el = document.getElementById('toast')
    el.textContent = msg; el.className = 'show ' + type
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => el.className = '', 2400)
  }

  // ── LOGIN ──────────────────────────────────────────────────
  const loginView = document.getElementById('login-view')
  const adminView = document.getElementById('admin-view')
  const pwdInput  = document.getElementById('pwd-input')
  const loginErr  = document.getElementById('login-error')
  const loginBtn  = document.getElementById('login-btn')

  async function tryLogin(pwd) {
    loginBtn.disabled = true; loginErr.textContent = ''
    const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pwd }) })
    if (r.ok) {

      loginView.style.display = 'none'; adminView.classList.add('show')
      await init()
    } else {
      loginErr.textContent = 'złe hasło'
    }
    loginBtn.disabled = false
  }
  loginBtn.addEventListener('click', () => tryLogin(pwdInput.value))
  pwdInput.addEventListener('keydown', e => e.key === 'Enter' && tryLogin(pwdInput.value))
  document.getElementById('logout-btn').addEventListener('click', async () => { try { const r=await fetch('/api/admin/logout',{method:'POST'});if(r.ok)location.reload();else toast('Nie udało się wylogować','err') }catch(e){toast('Błąd połączenia','err')} })

  const today = CZSCalendar.dayKey()

  // auto-login if token stored
  localStorage.removeItem('admToken') // obsolete bearer credentials are not accepted
  fetch('/api/admin/session',{cache:'no-store'}).then(r=>{if(r.ok){loginView.style.display='none';adminView.classList.add('show');return init()}}).catch(()=>{loginErr.textContent='błąd połączenia'})

  // ── SONG SEARCH / AUTOCOMPLETE ─────────────────────────────
  let allSongs = [], selectedSong = null
  const songSearch  = document.getElementById('song-search')
  const songAc      = document.getElementById('song-ac')
  const songIdInput = document.getElementById('song-id-input')

  function renderAc(list) {
    if (!list.length) { songAc.classList.remove('show'); return }
    songAc.innerHTML = list.slice(0, 30).map(s =>
      `<div class="ac-item" data-id="${s.id}">
        ${s.cover ? `<img class="ac-thumb" src="${esc(s.cover)}" alt="" data-hide-on-error="true">` : `<div class="ac-thumb-ph">♪</div>`}
        <span class="ac-title">${esc(s.title)}</span>
        <span class="ac-id">#${s.id}</span>
      </div>`
    ).join('')
    songAc.classList.add('show')
    songAc.querySelectorAll('.ac-item').forEach(el => {
      el.addEventListener('click', () => pickSong(allSongs.find(s => String(s.id) === el.dataset.id)))
    })
  }

  function pickSong(s) {
    if (!s) return
    selectedSong = s
    songSearch.value = s.title
    songIdInput.value = s.id
    songAc.classList.remove('show')
  }

  let acTimer
  songSearch.addEventListener('input', () => {
    clearTimeout(acTimer)
    acTimer = setTimeout(() => {
      const q = songSearch.value.trim().toLowerCase()
      if (!q) { songAc.classList.remove('show'); return }
      renderAc(allSongs.filter(s => s.title.toLowerCase().includes(q)))
    }, 120)
  })
  songSearch.addEventListener('blur', () => setTimeout(() => songAc.classList.remove('show'), 160))

  songIdInput.addEventListener('input', () => {
    const found = allSongs.find(s => String(s.id) === songIdInput.value.trim())
    if (found) { songSearch.value = found.title; selectedSong = found }
  })

  // ── LYRICS ─────────────────────────────────────────────────
  let wordsArr = [], selectedWordIdx = 0
  const lyricsSection  = document.getElementById('lyrics-section')
  const lyricsBox      = document.getElementById('lyrics-box')
  const lyricsMeta     = document.getElementById('lyrics-meta')
  const wordIdxDisplay = document.getElementById('word-idx-display')
  const wordIdxInput   = document.getElementById('word-idx-input')

  document.getElementById('load-lyrics-btn').addEventListener('click', async () => {
    const sid = songIdInput.value.trim() || selectedSong?.id
    if (!sid) { toast('wybierz piosenkę', 'err'); return }
    lyricsSection.classList.remove('show')
    lyricsBox.innerHTML = '<span class="spinner-sm"></span>ładowanie…'
    lyricsSection.classList.add('show')
    const r = await API(`/api/admin/lyrics/${sid}`)
    if (!r.ok) { const d = await r.json(); toast(d.error || 'błąd', 'err'); lyricsSection.classList.remove('show'); return }
    const d = await r.json()
    lyricsMeta.textContent = `${d.title} · ${d.wordCount} słów`
    wordsArr = d.lyrics.split(/\s+/).filter(Boolean)
    selectedWordIdx = 0
    wordIdxInput.value = 0
    renderLyrics()
  })

  function renderLyrics() {
    lyricsBox.innerHTML = wordsArr.map((w, i) =>
      `<span class="w-token${i === selectedWordIdx ? ' selected' : i < selectedWordIdx ? ' before-selected' : ''}" data-i="${i}">${esc(w)}</span> `
    ).join('')
    lyricsBox.querySelectorAll('.w-token').forEach(el => {
      el.addEventListener('click', () => setWordIdx(parseInt(el.dataset.i)))
    })
    scrollToSelected()
    updateIdxDisplay()
  }

  function setWordIdx(i) {
    selectedWordIdx = i
    wordIdxInput.value = i
    renderLyrics()
  }

  wordIdxInput.addEventListener('input', () => {
    const v = parseInt(wordIdxInput.value)
    if (!isNaN(v) && v >= 0 && v < wordsArr.length) setWordIdx(v)
  })

  function scrollToSelected() {
    const el = lyricsBox.querySelector('.selected')
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  function updateIdxDisplay() {
    const ctx = wordsArr.slice(Math.max(0, selectedWordIdx - 2), selectedWordIdx + 8).join(' ')
    wordIdxDisplay.textContent = `indeks: ${selectedWordIdx} · kontekst: „${ctx}"`
  }

  // ── SAVE ENTRY ─────────────────────────────────────────────
  document.getElementById('save-entry-btn').addEventListener('click', async () => {
    const date = document.getElementById('entry-date').value
    const sid  = parseInt(songIdInput.value.trim())
    const wi   = parseInt(wordIdxInput.value)
    if (!date) { toast('wybierz datę', 'err'); return }
    if (!sid)  { toast('wybierz piosenkę', 'err'); return }
    if (isNaN(wi) || wi < 0) { toast('nieprawidłowy indeks', 'err'); return }
    const r = await API('/api/admin/daily', { method: 'POST', body: JSON.stringify({ date, songID: sid, wordIndex: wi }) })
    if (r.ok) { toast('zapisano ✓'); await loadSchedule() }
    else { const d = await r.json(); toast(d.error || 'błąd', 'err') }
  })

  // ── SCHEDULE TABLE ─────────────────────────────────────────
  const scheduleWrap = document.getElementById('schedule-wrap')

  async function loadSchedule() {
    const r = await API('/api/admin/daily')
    if (!r.ok) { scheduleWrap.innerHTML = '<div class="tbl-empty">błąd ładowania</div>'; return }
    const daily = await r.json()
    if (!daily.length) { scheduleWrap.innerHTML = '<div class="tbl-empty">brak wpisów</div>'; return }
    const rows = daily.slice().sort((a, b) => b.date.localeCompare(a.date)).map(e => {
      const song = allSongs.find(s => String(s.id) === String(e.songID))
      const isToday = e.date === today
      return `<tr>
        <td class="${isToday ? 'tbl-date-today' : ''}">${e.date}${isToday ? ' ←' : ''}</td>
        <td>${song?.cover ? `<img class="tbl-cover" src="${esc(song.cover)}" alt="">` : `<span class="tbl-cover-ph">♪</span>`}</td>
        <td>${song ? esc(song.title) : `#${e.songID}`}</td>
        <td style="color:var(--sub)">@${e.wordIndex}</td>
        <td><button class="tbl-del" data-date="${e.date}" title="usuń">✕</button></td>
      </tr>`
    }).join('')
    scheduleWrap.innerHTML = `<table id="schedule-table"><thead><tr><th>data</th><th></th><th>piosenka</th><th>indeks</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
    scheduleWrap.querySelectorAll('.tbl-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm(`Usunąć wpis dla ${btn.dataset.date}?`)) return
        const r = await API(`/api/admin/daily/${btn.dataset.date}`, { method: 'DELETE' })
        if (r.ok) { toast('usunięto'); await loadSchedule() }
        else toast('błąd', 'err')
      })
    })
    // click row to prefill form
    scheduleWrap.querySelectorAll('tbody tr').forEach((tr, i) => {
      const entry = daily.slice().sort((a, b) => b.date.localeCompare(a.date))[i]
      tr.style.cursor = 'pointer'
      tr.addEventListener('click', e => {
        if (e.target.classList.contains('tbl-del')) return
        document.getElementById('entry-date').value = entry.date
        songIdInput.value = entry.songID
        const s = allSongs.find(s => String(s.id) === String(entry.songID))
        if (s) { songSearch.value = s.title; selectedSong = s }
        wordIdxInput.value = entry.wordIndex
        lyricsSection.classList.remove('show')
        window.scrollTo({ top: 0, behavior: 'smooth' })
      })
    })
  }

  // ── INIT ───────────────────────────────────────────────────
  async function init() {
    // set today as default date
    document.getElementById('entry-date').value = today
    // load all songs
    const r = await API('/api/admin/songs')
    if (r.ok) allSongs = await r.json()
    await Promise.allSettled([loadSchedule(), loadStats(), loadSongHealth(), loadToasts()])
    loadRanked()  // fire-and-forget, independent of other panels
  }

  // ── STATS ──────────────────────────────────────────────────
  async function loadStats() {
    const r = await API('/api/admin/stats-overview')
    document.getElementById('stats-loading').style.display = 'none'
    if (!r.ok) return
    const d = await r.json()
    document.getElementById('stats-content').style.display = 'block'

    // KPIs
    const rate = d.totals.plays ? Math.round(d.totals.correct / d.totals.plays * 100) : 0
    document.getElementById('kpi-total').textContent   = d.totals.plays
    document.getElementById('kpi-correct').textContent = d.totals.correct
    document.getElementById('kpi-giveup').textContent  = d.totals.giveup
    document.getElementById('kpi-rate').textContent    = rate + '%'
    document.getElementById('kpi-days').textContent    = d.perDay.length
    document.getElementById('kpi-avg-day').textContent = d.perDay.length ? (d.totals.plays / d.perDay.length).toFixed(1) : '—'

    // KPIs row 2
    document.getElementById('kpi-streak-cur').textContent  = d.streak?.current ?? '—'
    document.getElementById('kpi-streak-best').textContent = d.streak?.best    ?? '—'
    if (d.peakDay) {
      document.getElementById('kpi-peak').textContent      = d.peakDay.plays
      document.getElementById('kpi-peak-date').textContent = d.peakDay.date
    }
    function trendFmt(pct, thisVal, lastVal) {
      if (pct === null || pct === undefined) return { text: '—', cls: '', sub: '' }
      const sign = pct > 0 ? '+' : ''
      return { text: sign + pct + '%', cls: pct > 0 ? 'up' : pct < 0 ? 'down' : '', sub: lastVal + ' → ' + thisVal }
    }
    const wt = trendFmt(d.trends?.week,  d.trends?.thisWeekPlays,  d.trends?.lastWeekPlays)
    const mt = trendFmt(d.trends?.month, d.trends?.thisMonthPlays, d.trends?.lastMonthPlays)
    const weekEl  = document.getElementById('kpi-week-trend')
    const monthEl = document.getElementById('kpi-month-trend')
    weekEl.textContent  = wt.text; weekEl.className  = 'kpi-val ' + wt.cls
    monthEl.textContent = mt.text; monthEl.className = 'kpi-val ' + mt.cls
    document.getElementById('kpi-week-sub').textContent  = wt.sub
    document.getElementById('kpi-month-sub').textContent = mt.sub
    document.getElementById('kpi-avg-correct-w').textContent = d.avgWords?.correct ?? '—'
    document.getElementById('kpi-avg-giveup-w').textContent  = d.avgWords?.giveup  ?? '—'

    // audio vs lyrics
    const gp = d.gamePlays?.totals ?? {}
    const totalAudio = gp.audio ?? 0
    const totalText  = gp.text  ?? 0
    const totalAll   = (gp.all ?? (totalAudio + totalText)) || d.totals.plays
    document.getElementById('kpi-audio-plays').textContent = totalAudio
    document.getElementById('kpi-text-plays').textContent  = totalText
    document.getElementById('kpi-audio-sub').textContent   = totalAll ? Math.round(totalAudio / totalAll * 100) + '% wszystkich' : '—'
    document.getElementById('kpi-audio-share').textContent = totalAll ? Math.round(totalAudio / totalAll * 100) + '%' : '—'

    // ── Comprehensive stats from game_results ──────────────────
    if (d.comprehensive) {
      const c = d.comprehensive
      const modes = c.modeTotals || []

      function fmtDur(ms) { if (!ms) return '—'; if (ms < 60000) return Math.round(ms/1000) + 's'; return (ms/60000).toFixed(1) + 'm' }
      function fmtPct(v) { return v !== null && v !== undefined ? v + '%' : '—' }

      for (const m of modes) {
        const prefix = 'kpi-gr-' + m.mode + '-wr'
        const subEl = document.getElementById('kpi-gr-' + m.mode + '-sub')
        const valEl = document.getElementById(prefix)
        if (valEl) { valEl.textContent = fmtPct(m.winRate); valEl.className = 'kpi-val ' + (m.winRate >= 50 ? 'green' : m.winRate >= 30 ? 'yellow' : 'red') }
        if (subEl) subEl.textContent = m.wins + ' / ' + m.total + ' · śr. ' + (m.avgWords || '—') + ' słów'
      }

      document.getElementById('kpi-gr-total-results').textContent = c.totalGameResults || 0
      document.getElementById('kpi-gr-dau').textContent = c.dauMetrics?.today || 0
      document.getElementById('kpi-gr-dau-sub').textContent = 'śr. 7d: ' + (c.dauMetrics?.avg7d || 0) + ' · śr. 30d: ' + (c.dauMetrics?.avg30d || 0)

      const gpu = c.gamesPerUserDist
      if (gpu) {
        document.getElementById('kpi-gr-avg-gpu').textContent = gpu.avg || '—'
        document.getElementById('kpi-gr-gpu-sub').textContent = 'med: ' + (gpu.median ?? '—') + ' · p75: ' + (gpu.p75 ?? '—') + ' · p90: ' + (gpu.p90 ?? '—')
      }

      const sd = c.streakDist
      if (sd) {
        document.getElementById('kpi-gr-streak').textContent = sd.median ?? '—'
        document.getElementById('kpi-gr-streak-sub').textContent = 'najl. med: ' + (sd.bestMedian ?? '—') + ' · max: ' + (sd.bestMax || 0)
      }

      // Avg duration (weighted across all modes)
      const durModes = modes.filter(m => m.avgDuration)
      if (durModes.length) {
        const totalGames = durModes.reduce((s, m) => s + m.total, 0)
        const weightedDur = totalGames ? durModes.reduce((s, m) => s + m.avgDuration * m.total, 0) / totalGames : 0
        document.getElementById('kpi-gr-avg-dur').textContent = fmtDur(weightedDur)
        document.getElementById('kpi-gr-dur-sub').textContent = durModes.map(m => m.mode + ': ' + fmtDur(m.avgDuration)).join(' · ')
      }
    }

    // last 30 days for bar charts
    const last30 = d.perDay.slice(-30)

    drawBarChart('chart-daily', last30.map(x => x.date.slice(5)), [
      { values: last30.map(x => x.correct), color: 'rgba(34,197,94,0.7)' },
      { values: last30.map(x => x.giveup),  color: 'rgba(227,28,18,0.5)', stacked: true }
    ])

    drawBarChart('chart-monthly', d.byMonth.map(x => x.month.slice(0, 7)), [
      { values: d.byMonth.map(x => x.correct), color: 'rgba(34,197,94,0.65)' },
      { values: d.byMonth.map(x => x.giveup),  color: 'rgba(227,28,18,0.45)', stacked: true }
    ])

    drawLineChart('chart-rate', last30.map(x => x.date.slice(5)),
      last30.map(x => x.plays ? Math.round(x.correct / x.plays * 100) : 0),
      'rgba(227,28,18,0.8)', 100)

    drawLineChart('chart-words', last30.map(x => x.date.slice(5)),
      last30.map(x => x.avgWords),
      'rgba(240,236,232,0.5)')

    // guess distribution date selector
    const sel = document.getElementById('dist-date-select')
    sel.innerHTML = d.perDay.slice().reverse().map(x =>
      `<option value="${x.date}">${x.date} (${x.plays} gier)</option>`
    ).join('')
    if (d.perDay.length) {
      sel.value = d.perDay[d.perDay.length - 1].date
      await loadDist(sel.value)
    }
    sel.addEventListener('change', () => loadDist(sel.value))
  }

  async function loadDist(date) {
    const r = await fetch(`/api/daily-stats/${date}`)
    if (!r.ok) return
    const d = await r.json()
    const el = document.getElementById('dist-bars')
    if (!d.total) { el.innerHTML = '<div style="color:var(--sub2);font-size:.6rem">brak danych</div>'; return }
    const maxB = Math.max(...d.buckets.map(b => b.correct + b.giveup), 1)
    el.innerHTML = d.buckets.filter(b => b.correct || b.giveup).map(b => {
      const cw = Math.round(b.correct / maxB * 100)
      const gw = Math.round(b.giveup  / maxB * 100)
      return `<div class="gd-row">
        <div class="gd-lbl">${b.words}w</div>
        <div class="gd-track">
          <div class="gd-fill-c" style="width:0%" data-w="${cw}"></div>
          <div class="gd-fill-g" style="width:0%;left:${cw}%" data-w="${gw}"></div>
        </div>
        <div class="gd-count">${b.correct + b.giveup}</div>
      </div>`
    }).join('')
    requestAnimationFrame(() => {
      el.querySelectorAll('.gd-fill-c,.gd-fill-g').forEach(b => b.style.width = b.dataset.w + '%')
    })
  }

  // ── SONG HEALTH ─────────────────────────────────────────
  let shData = []
  async function loadSongHealth() {
    try {
      const r = await API('/api/admin/song-health')
      document.getElementById('sh-loading').style.display = 'none'
      if (!r.ok) return
      const d = await r.json()
      document.getElementById('sh-content').style.display = 'block'
      shData = d.songs || []

      const noLyrics = shData.filter(s => !s.hasLyrics).length
      const noAudio  = shData.filter(s => s.hasLyrics && !s.hasDeezer).length

      document.getElementById('sh-total').textContent   = d.total
      document.getElementById('sh-ok').textContent      = d.ok
      document.getElementById('sh-failed').textContent   = d.failed
      document.getElementById('sh-no-lyrics').textContent = noLyrics
      document.getElementById('sh-no-audio').textContent  = noAudio

      renderShTable('all')

      document.getElementById('sh-filter').addEventListener('change', function () {
        renderShTable(this.value)
      })
    } catch (e) {
      document.getElementById('sh-loading').textContent = 'błąd ładowania'
    }
  }

  function renderShTable(filter) {
    let songs = shData
    if (filter === 'ok') songs = shData.filter(s => s.hasLyrics && s.hasDeezer && !s.lastError)
    else if (filter === 'no-lyrics') songs = shData.filter(s => !s.hasLyrics)
    else if (filter === 'no-audio') songs = shData.filter(s => s.hasLyrics && !s.hasDeezer)
    else if (filter === 'errors') songs = shData.filter(s => s.lastError)

    const rows = songs.map(s => {
      let statusCls, statusText
      if (s.hasLyrics && s.hasDeezer && !s.lastError) { statusCls = 'ok'; statusText = 'OK' }
      else if (s.lastError) { statusCls = 'err'; statusText = 'BŁĄD' }
      else if (!s.hasLyrics) { statusCls = 'err'; statusText = 'BRAK TEKSTU' }
      else { statusCls = 'warn'; statusText = 'BRAK AUDIO' }

      const issues = []
      if (!s.hasLyrics) issues.push('tekst')
      if (s.hasLyrics && !s.hasDeezer) issues.push('audio')
      if (s.lastError) issues.push(esc(s.lastError))

      const dzInput = (!s.hasDeezer && s.hasLyrics)
        ? `<div style="display:flex;gap:4px;align-items:center">
             <input type="text" class="sh-dz-input" data-id="${s.id}" placeholder="Deezer track URL or id" style="flex:1;min-width:120px;font-size:.55rem;padding:4px 6px">
             <button class="btn sh-dz-save" data-id="${s.id}" style="font-size:.5rem;padding:4px 8px">zapisz</button>
           </div>`
        : (s.hasDeezer ? '<span style="color:var(--ok);font-size:.55rem">✓</span>' : '—')

      return `<tr>
        <td>${s.cover ? `<img class="tbl-cover" src="${esc(s.cover)}" alt="" data-hide-on-error="true">` : `<span class="tbl-cover-ph">♪</span>`}</td>
        <td>${esc(s.title)}</td>
        <td style="color:var(--sub)">#${s.id}</td>
        <td><span class="sh-status ${statusCls}">${statusText}</span></td>
        <td style="color:var(--sub)">${s.hasLyrics ? '✓' : '✗'} tekst</td>
        <td style="color:var(--sub)">${s.hasDeezer ? '✓' : '✗'} audio</td>
        <td class="sh-err">${issues.length ? issues.join(', ') : '—'}</td>
        <td>${dzInput}</td>
      </tr>`
    }).join('')

    const wrap = document.getElementById('sh-table-wrap')
    if (songs.length) {
      wrap.innerHTML = `<div class="sh-scroll"><table class="sh-table">
        <thead><tr><th></th><th>piosenka</th><th>id</th><th>status</th><th>tekst</th><th>audio</th><th>problemy</th><th>deezer</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`

      // Wire up set-deezer buttons
      wrap.querySelectorAll('.sh-dz-save').forEach(btn => {
        btn.addEventListener('click', async () => {
          const songId = btn.dataset.id
          const input = wrap.querySelector(`.sh-dz-input[data-id="${songId}"]`)
          const url = (input?.value || '').trim()
          if (!url) { toast('wpisz URL', 'err'); return }
          btn.disabled = true
          btn.textContent = '...'
          const r = await API('/api/admin/set-deezer', { method: 'POST', body: JSON.stringify({ songId: Number(songId), deezerUrl: url }) })
          const d = await r.json()
          btn.disabled = false
          btn.textContent = 'zapisz'
          if (r.ok) {
            toast('zapisano ✓')
            // Update local data
            const song = shData.find(s => String(s.id) === songId)
            if (song) { song.hasDeezer = true; song.lastError = null }
            renderShTable(document.getElementById('sh-filter').value)
          } else {
            toast(d.error || 'błąd', 'err')
          }
        })
      })
    } else {
      wrap.innerHTML = '<div style="color:var(--sub2);font-size:.6rem;letter-spacing:.1em;padding:12px">brak wyników</div>'
    }
  }

  // ── RECHECK SONGS ──────────────────────────────────────────
  document.getElementById('sh-recheck-btn').addEventListener('click', async () => {
    const btn = document.getElementById('sh-recheck-btn')
    const progWrap = document.getElementById('sh-recheck-progress')
    const progBar  = document.getElementById('sh-recheck-bar')
    const progMsg  = document.getElementById('sh-recheck-msg')
    btn.disabled = true
    btn.textContent = 'sprawdzanie…'
    progWrap.style.display = 'block'
    progBar.style.width = '0%'
    progMsg.textContent = 'rozpoczynanie…'

    try {
      const resp = await fetch('/api/admin/recheck', {
        method:'POST',credentials:'same-origin'
      })
      if(!resp.ok)throw new Error('Nie udało się rozpocząć sprawdzania')
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop()
        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          try {
            const d = JSON.parse(line.slice(5))
            if (d.phase === 'progress') {
              const pct = Math.round(d.current / d.total * 100)
              progBar.style.width = pct + '%'
              progMsg.textContent = `sprawdzanie ${d.current}/${d.total} (${pct}%)`
            } else if (d.phase === 'done') {
              progBar.style.width = '100%'
              progMsg.textContent = 'gotowe ✓'
              toast('sprawdzono wszystkie piosenki ✓')
              await loadSongHealth()
            } else if (d.phase === 'error') {
              progMsg.textContent = 'błąd: ' + d.message
              toast('błąd: ' + d.message, 'err')
            }
          } catch (_) { /* SSE partial message, ignore */ }
        }
      }
    } catch (e) {
      progMsg.textContent = 'błąd połączenia'
      toast('błąd połączenia', 'err')
    }

    btn.disabled = false
    btn.textContent = 'ponownie sprawdź'
  })

  // ── TOASTS MANAGEMENT ──────────────────────────────────────
  let toastsData = [], editingToastId = null
  const toastFormWrap = document.getElementById('toast-form-wrap')

  async function loadToasts() {
    const r = await API('/api/admin/toasts')
    document.getElementById('toasts-loading').style.display = 'none'
    if (!r.ok) return
    document.getElementById('toasts-content').style.display = 'block'
    toastsData = await r.json()
    renderToastsTable()
  }

  function renderToastsTable() {
    const wrap = document.getElementById('toasts-table-wrap')
    if (!toastsData.length) {
      wrap.innerHTML = '<div style="color:var(--sub2);font-size:.6rem;letter-spacing:.1em;padding:12px">brak ogłoszeń</div>'
      return
    }
    const now = new Date().toISOString().slice(0, 10)
    const rows = toastsData.map(t => {
      const isScheduled = t.start_date || t.end_date
      const isActive = t.enabled && (!t.start_date || t.start_date <= now) && (!t.end_date || t.end_date >= now)
      let statusHtml
      if (!t.enabled) statusHtml = '<span class="sh-status warn">WYŁĄCZONE</span>'
      else if (isActive) statusHtml = '<span class="sh-status ok">AKTYWNE</span>'
      else statusHtml = '<span class="sh-status err">POZA DATAMI</span>'

      const schedule = []
      if (t.start_date) schedule.push('od ' + t.start_date)
      if (t.end_date) schedule.push('do ' + t.end_date)
      const scheduleStr = schedule.length ? schedule.join(' ') : 'bez ograniczeń'

      return `<tr data-id="${t.id}">
        <td style="font-size:.85rem">${esc(t.icon || '🔔')}</td>
        <td><strong>${esc(t.title)}</strong>${t.subtitle ? '<br><span style="color:var(--sub);font-size:.55rem">' + esc(t.subtitle) + '</span>' : ''}</td>
        <td style="color:var(--sub);font-size:.58rem">${scheduleStr}</td>
        <td>${t.duration ? (t.duration / 1000).toFixed(1) + 's' : 'ręczne'}</td>
        <td>${t.once_per_user ? 'raz' : 'zawsze'}</td>
        <td>${statusHtml}</td>
        <td>
          <button class="tbl-del toast-edit" data-id="${t.id}" title="edytuj">✎</button>
          <button class="tbl-del toast-del" data-id="${t.id}" title="usuń">✕</button>
        </td>
      </tr>`
    }).join('')

    wrap.innerHTML = `<table class="sh-table">
      <thead><tr><th></th><th>tytuł</th><th>harmonogram</th><th>czas</th><th>powtarzanie</th><th>status</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`

    wrap.querySelectorAll('.toast-edit').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); openToastForm(parseInt(btn.dataset.id)) })
    })
    wrap.querySelectorAll('.toast-del').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation()
        if (!confirm('Usunąć ogłoszenie?')) return
        const r = await API('/api/admin/toasts/' + btn.dataset.id, { method: 'DELETE' })
        if (r.ok) { toast('usunięto'); await loadToasts() }
        else toast('błąd', 'err')
      })
    })
  }

  function openToastForm(id) {
    const t = id ? toastsData.find(x => x.id === id) : null
    editingToastId = t ? t.id : null
    document.getElementById('toast-form-title').textContent = t ? 'edytuj ogłoszenie' : 'nowe ogłoszenie'
    document.getElementById('tf-title').value = t ? t.title : ''
    document.getElementById('tf-subtitle').value = t ? (t.subtitle || '') : ''
    document.getElementById('tf-icon').value = t ? (t.icon || '🔔') : '🔔'
    document.getElementById('tf-bg').value = t ? (t.bg_color || '') : ''
    document.getElementById('tf-border').value = t ? (t.border_color || '') : ''
    document.getElementById('tf-accent').value = t ? (t.accent_color || '') : ''
    document.getElementById('tf-position').value = t ? (t.position || 'top') : 'top'
    document.getElementById('tf-duration').value = t ? (t.duration ?? 6500) : 6500
    document.getElementById('tf-start').value = t ? (t.start_date || '') : ''
    document.getElementById('tf-end').value = t ? (t.end_date || '') : ''
    document.getElementById('tf-once').checked = t ? !!t.once_per_user : true
    document.getElementById('tf-enabled').checked = t ? !!t.enabled : true
    toastFormWrap.style.display = 'block'
    toastFormWrap.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  document.getElementById('toast-new-btn').addEventListener('click', () => openToastForm(null))
  document.getElementById('toast-form-cancel').addEventListener('click', () => { toastFormWrap.style.display = 'none'; editingToastId = null })

  document.getElementById('tf-save').addEventListener('click', async () => {
    const payload = {
      title: document.getElementById('tf-title').value,
      subtitle: document.getElementById('tf-subtitle').value,
      icon: document.getElementById('tf-icon').value,
      bg_color: document.getElementById('tf-bg').value,
      border_color: document.getElementById('tf-border').value,
      accent_color: document.getElementById('tf-accent').value,
      position: document.getElementById('tf-position').value,
      duration: parseInt(document.getElementById('tf-duration').value) || 0,
      start_date: document.getElementById('tf-start').value || null,
      end_date: document.getElementById('tf-end').value || null,
      once_per_user: document.getElementById('tf-once').checked,
      enabled: document.getElementById('tf-enabled').checked,
    }
    if (!payload.title.trim()) { toast('podaj tytuł', 'err'); return }
    let r
    if (editingToastId) {
      r = await API('/api/admin/toasts/' + editingToastId, { method: 'PUT', body: JSON.stringify(payload) })
    } else {
      r = await API('/api/admin/toasts', { method: 'POST', body: JSON.stringify(payload) })
    }
    if (r.ok) {
      toast(editingToastId ? 'zaktualizowano' : 'utworzono')
      toastFormWrap.style.display = 'none'
      editingToastId = null
      await loadToasts()
    } else {
      const d = await r.json().catch(() => ({}))
      toast(d.error || 'błąd', 'err')
    }
  })

  document.getElementById('tf-preview').addEventListener('click', () => {
    const icon = document.getElementById('tf-icon').value || '🔔'
    const title = document.getElementById('tf-title').value || 'Podgląd tytułu'
    const sub = document.getElementById('tf-subtitle').value || 'Podgląd podtytułu'
    const bg = document.getElementById('tf-bg').value || 'rgba(10,6,6,0.96)'
    const border = document.getElementById('tf-border').value || 'rgba(227,28,18,0.45)'
    const accent = document.getElementById('tf-accent').value || '#e31c12'
    const pos = document.getElementById('tf-position').value
    const dur = parseInt(document.getElementById('tf-duration').value) || 6500

    const el = document.createElement('div')
    el.style.cssText = `
      position:fixed;z-index:9999;max-width:min(92vw,420px);width:max-content;
      background:${bg};border:1px solid ${border};border-left:4px solid ${accent};
      border-radius:6px;box-shadow:0 12px 40px rgba(0,0,0,0.55);
      padding:14px 18px;display:flex;align-items:center;gap:14px;
      font-family:var(--cond);color:var(--text);opacity:0;transition:opacity .3s;
    `
    if (pos.includes('top')) el.style.top = '18px'
    if (pos.includes('bottom')) el.style.bottom = '18px'
    if (pos.includes('left')) el.style.left = '18px'
    if (pos.includes('right')) el.style.right = '18px'
    if (!pos.includes('left') && !pos.includes('right')) { el.style.left = '50%'; el.style.transform = 'translateX(-50%)' }

    el.innerHTML = `
      <div style="width:34px;height:34px;border-radius:50%;background:rgba(227,28,18,0.18);display:flex;align-items:center;justify-content:center;font-size:1.1rem;flex-shrink:0">${esc(icon)}</div>
      <div style="flex:1;min-width:0"><div style="font-family:var(--display);font-size:1.05rem;letter-spacing:.04em;text-transform:uppercase;line-height:1.1;margin-bottom:3px">${esc(title)}</div><div style="font-size:.82rem;color:var(--sub);line-height:1.25">${esc(sub)}</div></div>
      <button style="background:none;border:none;color:var(--sub);font-size:1.1rem;cursor:pointer;padding:4px" data-remove-parent="true" aria-label="Zamknij">&#10005;</button>
    `
    document.body.appendChild(el)
    requestAnimationFrame(() => el.style.opacity = '1')
    if (dur > 0) setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400) }, dur)
  })

  // ── RANKED OVERVIEW ────────────────────────────────────────
  async function loadRanked() {
    const r = await API('/api/admin/ranked-overview')
    document.getElementById('ranked-loading').style.display = 'none'
    if (!r.ok) return
    const d = await r.json()
    document.getElementById('ranked-content').style.display = 'block'

    document.getElementById('kpi-r-total').textContent = d.total || '—'
    document.getElementById('kpi-r-avg').textContent   = d.total ? d.avgScore : '—'
    document.getElementById('kpi-r-top').textContent   = d.total ? d.topScore : '—'

    if (d.byMonth.length) {
      drawBarChart('chart-ranked-monthly', d.byMonth.map(x => x.month), [
        { values: d.byMonth.map(x => x.submissions), color: 'rgba(240,236,232,0.55)' }
      ])
      drawLineChart('chart-ranked-avg', d.byMonth.map(x => x.month),
        d.byMonth.map(x => x.avgScore), 'rgba(34,197,94,0.8)')
    }

    const lbEl = document.getElementById('ranked-lb')
    if (d.topScores.length) {
      lbEl.innerHTML = `<table class="mini-lb">
        <thead><tr><th>#</th><th>gracz</th><th>wynik</th><th>data</th></tr></thead>
        <tbody>${d.topScores.map((e, i) => `<tr>
          <td class="rank">${i + 1}</td>
          <td>${esc(e.name)}</td>
          <td class="score-val">${e.score}</td>
          <td style="color:var(--sub)">${e.date}</td>
        </tr>`).join('')}</tbody>
      </table>`
    } else {
      lbEl.innerHTML = '<div style="color:var(--sub2);font-size:.6rem;letter-spacing:.1em">brak danych rankingowych</div>'
    }
  }

  // ── PURE-CANVAS CHARTS ─────────────────────────────────────
  function getCanvas(id) {
    const el = document.getElementById(id)
    const dpr = window.devicePixelRatio || 1
    const w = el.parentElement.clientWidth || 400
    el.width  = w * dpr; el.height = 160 * dpr
    el.style.width  = w + 'px'; el.style.height = '160px'
    const ctx = el.getContext('2d'); ctx.scale(dpr, dpr)
    return { ctx, w, h: 160 }
  }

  function drawBarChart(id, labels, series) {
    const { ctx, w, h } = getCanvas(id)
    const pad = { t: 8, r: 8, b: 28, l: 32 }
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
    const n = labels.length
    if (!n) return

    // stacked max
    const maxVal = Math.max(...labels.map((_, i) => series.reduce((s, sr) => s + (sr.values[i] || 0), 0)), 1)

    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.03)'
    ctx.fillRect(pad.l, pad.t, cw, ch)

    // grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1
    for (let g = 1; g <= 4; g++) {
      const y = pad.t + ch - (g / 4) * ch
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cw, y); ctx.stroke()
    }

    const barW = Math.max(2, cw / n - 2)
    const gap  = cw / n

    for (let i = 0; i < n; i++) {
      let base = 0
      for (const sr of series) {
        const val = sr.values[i] || 0
        const bh  = (val / maxVal) * ch
        const x   = pad.l + i * gap + (gap - barW) / 2
        const y   = pad.t + ch - base - bh
        ctx.fillStyle = sr.color
        ctx.fillRect(x, y, barW, bh)
        base += bh
      }
    }

    // x labels (show ~6)
    ctx.fillStyle = 'rgba(138,127,122,0.8)'; ctx.font = '9px Courier New'; ctx.textAlign = 'center'
    const step = Math.max(1, Math.floor(n / 6))
    for (let i = 0; i < n; i += step) {
      ctx.fillText(labels[i], pad.l + i * gap + gap / 2, h - 8)
    }

    // y axis max label
    ctx.textAlign = 'right'; ctx.fillText(maxVal, pad.l - 3, pad.t + 8)
  }

  function drawLineChart(id, labels, values, color, yMax) {
    const { ctx, w, h } = getCanvas(id)
    const pad = { t: 8, r: 8, b: 28, l: 32 }
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
    const n = labels.length
    if (!n) return

    const maxVal = yMax || Math.max(...values, 1)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fillRect(pad.l, pad.t, cw, ch)

    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1
    for (let g = 1; g <= 4; g++) {
      const y = pad.t + ch - (g / 4) * ch
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cw, y); ctx.stroke()
    }

    const pts = values.map((v, i) => ({ x: pad.l + i * (cw / (n - 1 || 1)), y: pad.t + ch - (v / maxVal) * ch }))

    // fill under line
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch)
    grad.addColorStop(0, color.replace(/[\d.]+\)$/, '0.25)'))
    grad.addColorStop(1, 'transparent')
    ctx.beginPath(); ctx.moveTo(pts[0].x, pad.t + ch)
    pts.forEach(p => ctx.lineTo(p.x, p.y))
    ctx.lineTo(pts[pts.length - 1].x, pad.t + ch)
    ctx.closePath(); ctx.fillStyle = grad; ctx.fill()

    // line
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'
    pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y))
    ctx.stroke()

    // dots
    ctx.fillStyle = color
    pts.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill() })

    ctx.fillStyle = 'rgba(138,127,122,0.8)'; ctx.font = '9px Courier New'; ctx.textAlign = 'center'
    const step = Math.max(1, Math.floor(n / 6))
    for (let i = 0; i < n; i += step) ctx.fillText(labels[i], pts[i].x, h - 8)
    ctx.textAlign = 'right'; ctx.fillText(maxVal, pad.l - 3, pad.t + 8)
  }


