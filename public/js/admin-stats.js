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

  // ── LOGIN & NAV ───────────────────────────────────────────
  const loginView = document.getElementById('login-view')
  const adminView = document.getElementById('admin-view')
  const pwdInput  = document.getElementById('pwd-input')
  const loginErr  = document.getElementById('login-error')
  const loginBtn  = document.getElementById('login-btn')

  async function tryLogin(pwd) {
    loginBtn.disabled = true; loginErr.textContent = ''
    try {
      const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pwd }) })
      if (r.ok) {

        loginView.style.display = 'none'; adminView.classList.add('show')
        await init()
      } else {
        loginErr.textContent = 'złe hasło'
        localStorage.removeItem('admToken')
      }
    } catch(e) {
      loginErr.textContent = 'błąd połączenia'
    }
    loginBtn.disabled = false
  }

  loginBtn.addEventListener('click', () => tryLogin(pwdInput.value))
  pwdInput.addEventListener('keydown', e => e.key === 'Enter' && tryLogin(pwdInput.value))
  document.getElementById('logout-btn').addEventListener('click', async () => { try { const r=await fetch('/api/admin/logout',{method:'POST'});if(r.ok)location.reload();else toast('Nie udało się wylogować','err') }catch(e){toast('Błąd połączenia','err')} })

  // Auto-login fallback
  localStorage.removeItem('admToken') // obsolete bearer credentials are not accepted
  fetch('/api/admin/session',{cache:'no-store'}).then(r=>{if(r.ok){loginView.style.display='none';adminView.classList.add('show');return init()}}).catch(()=>{loginErr.textContent='błąd połączenia'})

  // ── CHARTS HELPERS ───────────────────────────────────────
  function getCanvas(id) {
    const el = document.getElementById(id)
    if (!el) return null
    const dpr = window.devicePixelRatio || 1
    const w = el.parentElement.clientWidth || 400
    el.width  = w * dpr; el.height = 180 * dpr
    el.style.width  = w + 'px'; el.style.height = '180px'
    const ctx = el.getContext('2d'); ctx.scale(dpr, dpr)
    return { ctx, w, h: 180 }
  }

  // ── shared canvas setup ──────────────────────────────────
  function getCanvas(id, heightPx) {
    const el = document.getElementById(id)
    if (!el) return null
    const dpr = window.devicePixelRatio || 1
    const w = el.parentElement.clientWidth || 400
    const hh = heightPx || 190
    el.width  = w * dpr; el.height = hh * dpr
    el.style.width  = w + 'px'; el.style.height = hh + 'px'
    const ctx = el.getContext('2d'); ctx.scale(dpr, dpr)
    return { ctx, w, h: hh }
  }

  function drawYAxis(ctx, pad, ch, maxVal, steps) {
    ctx.fillStyle = 'rgba(138,127,122,0.55)'; ctx.font = '9px Courier New'; ctx.textAlign = 'right'
    for (let g = 0; g <= steps; g++) {
      const frac = g / steps
      const y = pad.t + ch - frac * ch
      const val = Math.round(maxVal * frac)
      ctx.fillText(val, pad.l - 4, y + 3)
    }
  }

  function drawGrid(ctx, pad, cw, ch, steps) {
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1
    for (let g = 1; g <= steps; g++) {
      const y = pad.t + ch - (g / steps) * ch
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cw, y); ctx.stroke()
    }
  }

  function drawStackedBarChart(id, labels, series) {
    const canvasData = getCanvas(id)
    if (!canvasData) return
    const { ctx, w, h } = canvasData
    const pad = { t: 18, r: 8, b: 30, l: 38 }
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
    const n = labels.length
    if (!n) return

    const totals = []
    let maxVal = 1
    for (let i = 0; i < n; i++) {
      let sum = series.reduce((a, sr) => a + (sr.values[i] || 0), 0)
      totals.push(sum)
      if (sum > maxVal) maxVal = sum
    }

    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.015)'
    ctx.fillRect(pad.l, pad.t, cw, ch)
    drawGrid(ctx, pad, cw, ch, 4)

    const barW = Math.max(2, cw / n - 3)
    const gap  = cw / n
    const showLabels = n <= 20

    for (let i = 0; i < n; i++) {
      let base = 0
      for (const sr of series) {
        const val = sr.values[i] || 0
        if (val === 0) continue
        const bh  = (val / maxVal) * ch
        const x   = pad.l + i * gap + (gap - barW) / 2
        const y   = pad.t + ch - base - bh
        ctx.fillStyle = sr.color
        ctx.fillRect(x, y, barW, bh)
        base += bh
      }
      // value label on top of bar
      if (showLabels && totals[i] > 0) {
        const topY = pad.t + ch - (totals[i] / maxVal) * ch - 3
        ctx.fillStyle = 'rgba(240,236,232,0.55)'; ctx.font = 'bold 8px Courier New'; ctx.textAlign = 'center'
        ctx.fillText(totals[i], pad.l + i * gap + gap / 2, topY)
      }
    }

    ctx.fillStyle = 'rgba(138,127,122,0.7)'; ctx.font = '9px Courier New'; ctx.textAlign = 'center'
    const step = Math.max(1, Math.floor(n / 8))
    for (let i = 0; i < n; i += step) {
      ctx.fillText(labels[i], pad.l + i * gap + gap / 2, h - 8)
    }
    drawYAxis(ctx, pad, ch, maxVal, 4)
  }

  function drawSimpleBarChart(id, labels, values, color) {
    const canvasData = getCanvas(id)
    if (!canvasData) return
    const { ctx, w, h } = canvasData
    const pad = { t: 18, r: 8, b: 30, l: 38 }
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
    const n = labels.length
    if (!n) return

    const maxVal = Math.max(...values, 1)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.015)'
    ctx.fillRect(pad.l, pad.t, cw, ch)
    drawGrid(ctx, pad, cw, ch, 4)

    const barW = Math.max(2, cw / n - 3)
    const gap  = cw / n
    const showLabels = n <= 20

    for (let i = 0; i < n; i++) {
      const val = values[i] || 0
      const bh  = (val / maxVal) * ch
      const x   = pad.l + i * gap + (gap - barW) / 2
      const y   = pad.t + ch - bh
      ctx.fillStyle = color
      ctx.fillRect(x, y, barW, bh)
      if (showLabels && val > 0) {
        ctx.fillStyle = 'rgba(240,236,232,0.55)'; ctx.font = 'bold 8px Courier New'; ctx.textAlign = 'center'
        ctx.fillText(val, x + barW / 2, y - 3)
      }
    }

    ctx.fillStyle = 'rgba(138,127,122,0.7)'; ctx.font = '9px Courier New'; ctx.textAlign = 'center'
    const step = Math.max(1, Math.floor(n / 8))
    for (let i = 0; i < n; i += step) {
      ctx.fillText(labels[i], pad.l + i * gap + gap / 2, h - 8)
    }
    drawYAxis(ctx, pad, ch, maxVal, 4)
  }

  function drawLineChart(id, labels, values, color, yMax, refLine) {
    const canvasData = getCanvas(id)
    if (!canvasData) return
    const { ctx, w, h } = canvasData
    const pad = { t: 18, r: 8, b: 30, l: 38 }
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
    const n = labels.length
    if (!n) return

    const maxVal = yMax || Math.max(...values, 1)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.015)'; ctx.fillRect(pad.l, pad.t, cw, ch)
    drawGrid(ctx, pad, cw, ch, 4)

    // optional reference line (avg/median)
    if (refLine != null) {
      const ry = pad.t + ch - (refLine / maxVal) * ch
      ctx.save()
      ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(234,179,8,0.5)'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(pad.l, ry); ctx.lineTo(pad.l + cw, ry); ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(234,179,8,0.7)'; ctx.font = '8px Courier New'; ctx.textAlign = 'left'
      ctx.fillText('⌀ ' + refLine, pad.l + 3, ry - 3)
      ctx.restore()
    }

    const pts = values.map((v, i) => ({ x: pad.l + i * (cw / (n - 1 || 1)), y: pad.t + ch - (v / maxVal) * ch }))

    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch)
    grad.addColorStop(0, color.replace(/[\d.]+\)$/, '0.18)'))
    grad.addColorStop(1, 'transparent')
    ctx.beginPath(); ctx.moveTo(pts[0].x, pad.t + ch)
    pts.forEach(p => ctx.lineTo(p.x, p.y))
    ctx.lineTo(pts[pts.length - 1].x, pad.t + ch)
    ctx.closePath(); ctx.fillStyle = grad; ctx.fill()

    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'
    pts.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y))
    ctx.stroke()

    ctx.fillStyle = color
    pts.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill() })

    ctx.fillStyle = 'rgba(138,127,122,0.7)'; ctx.font = '9px Courier New'; ctx.textAlign = 'center'
    const step = Math.max(1, Math.floor(n / 8))
    for (let i = 0; i < n; i += step) ctx.fillText(labels[i], pts[i].x, h - 8)
    drawYAxis(ctx, pad, ch, maxVal, 4)
  }

  // ── INIT AND DATA PETITION ──────────────────────────────────
  let cachedStats = null;
  let cachedRanked = null;
  let cachedUsers = null;
  let resizeListenerAdded = false;
  let currentRankedMode = 'sprint60';
  const RANKED_MODE_LABELS = { sprint60: '1 min', sprint180: '3 min', survival: 'survival' };

  // Populate DOM from cached objects (used on initial load and refresh)
  function populateFromCaches() {
    const stats = cachedStats; const ranked = cachedRanked; const users = cachedUsers

    document.getElementById('stats-loading').style.display = 'none'
    document.getElementById('stats-content').style.display = 'block'

    // Populating KPIs Row 1
    const totalAll = stats.gamePlays?.totals?.all ?? stats.totals.plays
    document.getElementById('kpi-all-plays').textContent = totalAll
    
    const dailyTotal = stats.gamePlays?.totals?.daily ?? stats.totals.plays
    document.getElementById('kpi-daily-plays').textContent = dailyTotal
    document.getElementById('kpi-daily-sub').innerHTML = `<span style="color:var(--green)">${stats.totals.correct}</span> / <span style="color:var(--red)">${stats.totals.giveup}</span> (W/L)`

    document.getElementById('kpi-endless-plays').textContent = stats.gamePlays?.totals?.endless ?? 0
    document.getElementById('kpi-endless-sub').textContent = 'uruchomienia endless'

    document.getElementById('kpi-ranked-plays').textContent = stats.gamePlays?.totals?.ranked ?? 0
    document.getElementById('kpi-ranked-sub').textContent = `zgłoszenia: ${ranked.total || 0}`

    const audioTotal = stats.gamePlays?.totals?.audio ?? 0
    document.getElementById('kpi-audio-plays').textContent = audioTotal
    document.getElementById('kpi-audio-sub').textContent = `mediana/gracz: ${stats.gamesPerUserByCat?.audio?.median ?? '—'}`
    document.getElementById('kpi-text-plays').textContent = stats.gamePlays?.totals?.text ?? 0
    document.getElementById('kpi-text-sub').innerHTML = `mediana/gracz: ${stats.gamesPerUserByCat?.text?.median ?? '—'}`

    // Populating KPIs Row 2
    document.getElementById('kpi-streak-cur').textContent = stats.streak?.current ?? '—'
    document.getElementById('kpi-streak-best').innerHTML = `najlepsza seria: ${stats.streak?.best ?? '—'}`

    const peakGameCount = stats.peakDay ? stats.peakDay.plays : 0
    document.getElementById('kpi-peak').textContent = peakGameCount
    document.getElementById('kpi-peak-date').textContent = stats.peakDay ? stats.peakDay.date : '—'

    const rate = stats.totals.plays ? Math.round(stats.totals.correct / stats.totals.plays * 100) : 0
    document.getElementById('kpi-success-pct').textContent = rate + '%'
    const el2 = document.getElementById('kpi-success-pct2')
    if (el2) el2.textContent = rate + '%'

    document.getElementById('kpi-words-avg').textContent = stats.avgWords?.correct ?? '—'
    document.getElementById('kpi-words-sub').innerHTML = `poddane: <span style="color:var(--red)">${stats.avgWords?.giveup ?? '—'}</span>`

    // Populating Engagement KPIs
    document.getElementById('kpi-avg-games-user').textContent = stats.avgGamesPerUser ?? '—'
    document.getElementById('kpi-median-games-user-sub').textContent = `mediana: ${stats.medianGamesPerUser ?? '—'}`
    document.getElementById('kpi-median-correct').textContent = stats.medianWords?.correct ?? '—'
    document.getElementById('kpi-avg-correct-sub').textContent = `śr: ${stats.avgWords?.correct ?? '—'}`
    document.getElementById('kpi-median-giveup').textContent = stats.medianWords?.giveup ?? '—'
    document.getElementById('kpi-avg-giveup-sub').textContent = `śr: ${stats.avgWords?.giveup ?? '—'}`
    if (stats.peakBucket) {
      document.getElementById('kpi-peak-bucket').textContent = stats.peakBucket.label + ' słów'
      document.getElementById('kpi-peak-bucket-sub').textContent = `${stats.peakBucket.correct + stats.peakBucket.giveup} gier w tym zakresie`
    }

    // Populating User Identity KPIs
    if (users) {
      document.getElementById('kpi-unique-users').textContent = users.totalUnique ?? '—'
      document.getElementById('kpi-new-week').textContent = users.newUsersThisWeek ?? '—'
      document.getElementById('kpi-new-month-sub').textContent = `nowi w tym miesiącu: ${users.newUsersThisMonth ?? '—'}`
      document.getElementById('kpi-dau-today').textContent = users.dauToday ?? '—'
      document.getElementById('kpi-dau-avg-sub').textContent = `śr. dzienny (7 dni): ${users.avgDauWeek ?? '—'}`
    }

    // Populating Trends and Growth Analysis report
    const t = stats.trends || {}
    const weekPct = t.week !== null ? t.week : 0
    const weekDiff = (t.thisWeekPlays || 0) - (t.lastWeekPlays || 0)
    const weekColor = weekPct >= 0 ? 'var(--green)' : 'var(--red)'
    const weekArrow = weekPct >= 0 ? '▲' : '▼'
    document.getElementById('trend-week-val').textContent = (weekDiff >= 0 ? '+' : '') + weekDiff + ' gier'
    document.getElementById('trend-week-pct').textContent = `${weekArrow} ${Math.abs(weekPct)}% WoW`
    document.getElementById('trend-week-pct').style.color = weekColor
    document.getElementById('trend-week-desc').innerHTML = `Ten tydzień: <strong style="color:var(--text);">${t.thisWeekPlays || 0}</strong> vs ubiegły tydzień: <strong style="color:var(--sub);">${t.lastWeekPlays || 0}</strong>`

    // Monthly Trend details
    const monthPct = t.month !== null ? t.month : 0
    const monthDiff = (t.thisMonthPlays || 0) - (t.lastMonthPlays || 0)
    const monthColor = monthPct >= 0 ? 'var(--green)' : 'var(--red)'
    const monthArrow = monthPct >= 0 ? '▲' : '▼'
    document.getElementById('trend-month-val').textContent = (monthDiff >= 0 ? '+' : '') + monthDiff + ' gier'
    document.getElementById('trend-month-pct').textContent = `${monthArrow} ${Math.abs(monthPct)}% MoM`
    document.getElementById('trend-month-pct').style.color = monthColor
    document.getElementById('trend-month-desc').innerHTML = `Ten miesiąc: <strong style="color:var(--text);">${t.thisMonthPlays || 0}</strong> vs ubiegły miesiąc: <strong style="color:var(--sub);">${t.lastMonthPlays || 0}</strong>`

    // General Ranked trends
    const rankedModeLbl = RANKED_MODE_LABELS[ranked.mode || currentRankedMode] || currentRankedMode
    document.getElementById('trend-ranked-mode-lbl').textContent = rankedModeLbl
    document.getElementById('leaderboard-mode-lbl').textContent = rankedModeLbl
    document.getElementById('chart-ranked-avg-mode-lbl').textContent = rankedModeLbl
    document.getElementById('chart-ranked-sub-mode-lbl').textContent = rankedModeLbl
    document.getElementById('trend-ranked-avg').textContent = ranked.avgScore || '0'
    document.getElementById('trend-ranked-desc').innerHTML = `Najwyższy wynik: <strong style="color:var(--yellow);">${ranked.topScore || 0}</strong> (unikalne wpisy: <strong>${ranked.total || 0}</strong>)`

    // DRAW CHARTS
    renderCharts()

    // RENDER LEADERBOARD (already unique on its best score server-side!)
    const lbTbody = document.getElementById('leaderboard-tbody')
    if (ranked.topScores?.length) {
      lbTbody.innerHTML = ranked.topScores.map((e, i) => `<tr>
        <td class="rank-lbl">#${i + 1}</td>
        <td>${esc(e.name)}</td>
        <td class="score-lbl text-right">${e.score}</td>
        <td class="text-right" style="color:var(--sub)">${e.date}</td>
      </tr>`).join('')
    } else {
      lbTbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--sub2)">brak danych rankingowych</td></tr>`
    }

    // RENDER DAILY TABLE
    const dailyTbody = document.getElementById('daily-tbody')
    if (stats.perDay?.length) {
      const recentDaily = stats.perDay.slice().reverse().slice(0, 15) // last 15 days
      dailyTbody.innerHTML = recentDaily.map(d => `<tr>
        <td style="font-weight:bold">${d.date}</td>
        <td class="text-center">${d.plays}</td>
        <td class="text-center" style="color:var(--green)">${d.correct}</td>
        <td class="text-center" style="color:var(--red)">${d.giveup}</td>
        <td class="text-right" style="color:var(--blue)">${d.avgWords}w</td>
      </tr>`).join('')
    } else {
      dailyTbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--sub2)">brak danych historycznych</td></tr>`
    }

    // RENDER COUNTRIES TABLE
    const countryTbody = document.getElementById('country-tbody')
    if (countryTbody) {
      const rows = stats.countries || []
      if (rows.length) {
        countryTbody.innerHTML = rows.slice(0, 25).map(c => `<tr>
          <td style="font-weight:bold">${flagEmoji(c.country)} ${c.country === '??' ? 'nieznany' : esc(c.country)}</td>
          <td class="text-center">${c.users || 0}</td>
          <td class="text-center" style="color:var(--green)">${c.text || 0}</td>
          <td class="text-center" style="color:var(--yellow)">${c.audio || 0}</td>
          <td class="text-right" style="font-weight:bold">${c.total || 0}</td>
        </tr>`).join('')
      } else {
        countryTbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--sub2)">brak danych geograficznych (dane pojawią się po wdrożeniu za CDN)</td></tr>`
      }
    }

    // RENDER ENGAGEMENT (text vs audio) TABLE
    const engTbody = document.getElementById('engagement-tbody')
    if (engTbody) {
      const g = stats.gamesPerUserByCat || {}
      const mkRow = (label, d, color) => `<tr>
        <td style="font-weight:bold;color:${color}">${label}</td>
        <td class="text-center">${d?.players ?? 0}</td>
        <td class="text-center">${d?.avg ?? '—'}</td>
        <td class="text-right" style="font-weight:bold">${d?.median ?? '—'}</td>
      </tr>`
      engTbody.innerHTML = mkRow('Tekstowe', g.text, 'var(--green)') + mkRow('Audio', g.audio, 'var(--yellow)')
    }

    // Ensure resize listener only added once
    if (!resizeListenerAdded) {
      window.addEventListener('resize', debounce(() => { renderCharts() }, 250))
      resizeListenerAdded = true
    }
  }

  function renderCharts() {
    if (!cachedStats || !cachedRanked) return;

    // DRAW TIMELINE CHART (30 DAYS)
    if (cachedStats.gamePlays?.breakdown?.length) {
      const last30 = cachedStats.gamePlays.breakdown.slice(-30)
      const dateLabels = last30.map(x => x.date.slice(5))

      drawStackedBarChart('chart-gameplays-daily', dateLabels, [
        { name: 'Dzienny', values: last30.map(x => x.daily), color: 'rgba(34,197,94,0.75)' },
        { name: 'Endless', values: last30.map(x => x.endless), color: 'rgba(59,130,246,0.65)' },
        { name: 'Ranked',  values: last30.map(x => x.ranked), color: 'rgba(239,68,68,0.55)' },
        { name: 'Audio',   values: last30.map(x => x.audio || 0), color: 'rgba(234,179,8,0.6)' }
      ])
    }

    // DRAW MONTHLY CHART
    if (cachedStats.gamePlays?.monthly?.length) {
      const monthly = cachedStats.gamePlays.monthly
      const mLabels = monthly.map(x => x.month)
      drawStackedBarChart('chart-gameplays-monthly', mLabels, [
        { name: 'Dzienny', values: monthly.map(x => x.daily), color: 'rgba(34,197,94,0.75)' },
        { name: 'Endless', values: monthly.map(x => x.endless), color: 'rgba(59,130,246,0.65)' },
        { name: 'Ranked',  values: monthly.map(x => x.ranked), color: 'rgba(239,68,68,0.55)' },
        { name: 'Audio',   values: monthly.map(x => x.audio || 0), color: 'rgba(234,179,8,0.6)' }
      ])
    }

    // DRAW DAILY SUCCESS RATE LINE CHART
    if (cachedStats.perDay?.length) {
      const last30 = cachedStats.perDay.slice(-30)
      const dateLabels = last30.map(x => x.date.slice(5))
      const successRates = last30.map(x => x.plays ? Math.round(x.correct / x.plays * 100) : 0)
      const avgSuccess = successRates.length ? Math.round(successRates.reduce((a, b) => a + b, 0) / successRates.length) : null
      drawLineChart('chart-daily-success', dateLabels, successRates, 'rgba(34,197,94,0.85)', 100, avgSuccess)

      // WORDS COUNTER CHART — with avg reference line
      const avgWords = last30.map(x => x.avgWords)
      const globalAvg = cachedStats.avgWords?.correct ?? null
      drawLineChart('chart-daily-words', dateLabels, avgWords, 'rgba(59,130,246,0.8)', null, globalAvg)
    }

    // DRAW RANKED CHARTS
    if (cachedRanked.byMonth?.length) {
      const rMonths = cachedRanked.byMonth.map(x => x.month)
      const rSubmissions = cachedRanked.byMonth.map(x => x.submissions)
      const rAvgScores = cachedRanked.byMonth.map(x => x.avgScore)

      drawSimpleBarChart('chart-ranked-submissions', rMonths, rSubmissions, 'rgba(234,179,8,0.65)')
      drawLineChart('chart-ranked-avg', rMonths, rAvgScores, 'rgba(34,197,94,0.85)')
    }

    // DRAW USER GROWTH CHARTS
    if (cachedUsers) {
      if (cachedUsers.newByMonth?.length) {
        const mLabels = cachedUsers.newByMonth.map(x => x.month)
        const mValues = cachedUsers.newByMonth.map(x => x.new_users)
        drawSimpleBarChart('chart-new-users-month', mLabels, mValues, 'rgba(168,85,247,0.7)')
      }
      if (cachedUsers.dauByDate?.length) {
        const last30dau = cachedUsers.dauByDate.slice(-30)
        const dauLabels = last30dau.map(x => x.date.slice(5))
        const dauValues = last30dau.map(x => x.dau)
        drawLineChart('chart-dau', dauLabels, dauValues, 'rgba(59,130,246,0.85)')
      }
    }

    // DRAW WORD DISTRIBUTION CHART
    if (cachedStats?.wordDistribution?.length) {
      const dist = cachedStats.wordDistribution
      drawStackedBarChart('chart-word-dist', dist.map(b => b.label), [
        { name: 'Wygrane',  values: dist.map(b => b.correct), color: 'rgba(34,197,94,0.75)' },
        { name: 'Poddane',  values: dist.map(b => b.giveup),  color: 'rgba(239,68,68,0.55)' },
      ])
    }
  }

  async function init() {
    try {
      // 1. Fetch main stats
      const sr1 = await API('/api/admin/stats-overview')
      const stats = await sr1.json()
      cachedStats = stats

      // 2. Fetch ranked overview
      const sr2 = await API('/api/admin/ranked-overview?mode=' + encodeURIComponent(currentRankedMode))
      const ranked = await sr2.json()
      cachedRanked = ranked

      // 3. Fetch user growth overview
      const sr3 = await API('/api/admin/users-overview')
      const users = sr3.ok ? await sr3.json() : null
      cachedUsers = users
      populateFromCaches()

      // attach refresh button handler
      const refreshBtn = document.getElementById('refresh-btn')
      if (refreshBtn) refreshBtn.addEventListener('click', refreshStats)

      // attach ranked mode tab handlers
      document.querySelectorAll('#admin-rank-mode-tabs .rank-mode-tab').forEach(tab => {
        tab.addEventListener('click', () => selectRankedMode(tab.dataset.mode))
      })

    } catch (err) {
      console.error(err)
      toast('Nie udało się załadować danych statystycznych', 'err')
    }
  }

  // Refresh handler to re-fetch latest stats without reloading page
  async function refreshStats() {
    const btn = document.getElementById('refresh-btn')
    if (btn) { btn.disabled = true; var prev = btn.textContent; btn.textContent = 'odświeżanie...'}
    try {
      const r1 = await API('/api/admin/stats-overview')
      if (r1.ok) cachedStats = await r1.json()
      const r2 = await API('/api/admin/ranked-overview?mode=' + encodeURIComponent(currentRankedMode))
      if (r2.ok) cachedRanked = await r2.json()
      const r3 = await API('/api/admin/users-overview')
      cachedUsers = r3.ok ? await r3.json() : cachedUsers
      populateFromCaches()
      toast('Zaktualizowano statystyki')
    } catch (e) {
      console.error(e)
      toast('Błąd podczas odświeżania', 'err')
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = prev }
    }
  }

  // Switch the ranked leaderboard/charts to another sub-mode's board without
  // refetching the (unrelated) main stats/users overviews.
  async function selectRankedMode(mode) {
    if (mode === currentRankedMode || !RANKED_MODE_LABELS[mode]) return
    const tabs = document.querySelectorAll('#admin-rank-mode-tabs .rank-mode-tab')
    tabs.forEach(t => { t.disabled = true })
    try {
      const r = await API('/api/admin/ranked-overview?mode=' + encodeURIComponent(mode))
      if (!r.ok) throw new Error('bad response')
      cachedRanked = await r.json()
      currentRankedMode = mode
      tabs.forEach(t => t.classList.toggle('active', t.dataset.mode === mode))
      populateFromCaches()
    } catch (e) {
      console.error(e)
      toast('Błąd ładowania rankingu dla tego trybu', 'err')
    } finally {
      tabs.forEach(t => { t.disabled = false })
    }
  }

  // Helper clear esc — now shared via /utils.js

  // Turn a 2-letter ISO country code into its flag emoji ("PL" → 🇵🇱)
  function flagEmoji(cc) {
    if (!cc || cc.length !== 2 || cc === '??' || !/^[A-Za-z]{2}$/.test(cc)) return '🌐'
    return String.fromCodePoint(...cc.toUpperCase().split('').map(c => 0x1F1E6 + c.charCodeAt(0) - 65))
  }

  // Debouncing for resize performance
  function debounce(func, wait) {
    let timeout
    return functionExecuted = (...args) => {
      const later = () => {
        clearTimeout(timeout)
        func(...args)
      }
      clearTimeout(timeout)
      timeout = setTimeout(later, wait)
    }
  }

