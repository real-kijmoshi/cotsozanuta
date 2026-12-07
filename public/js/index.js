let songId=null,wordIndex=0,revealedWords=[],solved=false,dailyDate=CZSCalendar.dayKey(),acFocused=-1,activeMode='endless',revealCount=0,songTitle=null,hintsUnlocked=false,gameStartTime=0
  let songCover=null,songArtists=[],songFeatured=[],lyricWords=null
  let settings={wordsPerReveal:1,startMode:'random',albumMode:'all',selectedAlbums:[]}
  try{const s=JSON.parse(localStorage.getItem('settings'));if(s){settings.wordsPerReveal=s.wordsPerReveal||1;settings.startMode=s.startMode||'random';settings.albumMode=s.albumMode||'all';settings.selectedAlbums=Array.isArray(s.selectedAlbums)?s.selectedAlbums:[]}}catch(e){console.warn('[settings] load failed',e)}
  function saveSettings(){try{localStorage.setItem('settings',JSON.stringify(settings))}catch(e){console.warn('[settings] save failed',e)}}
  let endlessStreak=0,rankedCombo=0,lastTickSec=-1,autoNextTimer=0
  let rankedActive=false,rankedScore=0,rankedTimer=null,rankedSecondsLeft=60,rankedSessionId=null,rankedRoundId=null,rankedDeadline=0,rankedOffset=0,rankedLoadSeq=0
  // ─── RANKED SUB-MODES ───────────────────────────────────────
  // Each sub-mode has its own leaderboard on the server. sprint* run a single
  // whole-game clock; survival runs a per-song clock that resets each song and
  // ends the run the moment it hits zero.
  let rankedMode='sprint60'
  const RANKED_META={
    sprint60: {kind:'sprint',   label:'1 minuta',  short:'1 min',  durationS:60,  desc:'60 sekund &mdash; zgadnij ile możesz'},
    sprint180:{kind:'sprint',   label:'3 minuty',  short:'3 min',  durationS:180, desc:'180 sekund &mdash; wersja na wytrzymałość'},
    survival: {kind:'survival', label:'Survival',  short:'survival',perSongS:30,  desc:'30s na piosenkę &mdash; jeden błąd i koniec'},
  }
  const RANKED_ORDER=['sprint60','sprint180','survival']
  function rankedScoreNoun(n){return n===1?'piosenka':(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20))?'piosenki':'piosenek'}
  // ─── AUDIO MODE STATE ───────────────────────────────────────
  // gameType toggles between the classic lyrics game and the Deezer-preview audio game.
  // The snippet grows with each reveal (ms), mirroring the word-by-word reveal.
  let gameType='audio',currentIsAudio=false
  let audioPollTimer=null,audioSnippetIdx=0,audioLimitMs=0,audioPrevLimit=0,audioContinueFromPrev=false
  // ms unlocked per reveal step. Tapering ratio (~x2 early, ~x1.4 late) instead of a
  // flat doubling: 0.5s was too short to carry any signal, and stopping at 16s left
  // nearly half of the 30s preview (see AUDIO_FULL_MS) never reachable via hints.
  const AUDIO_SNIPPETS=[1000,2000,3500,6000,10000,16000,24000]
  const AUDIO_FULL_MS=30*1000                                // Deezer previews are 30s — that's the whole track available
  let userId=CZS.uid()
  if(!userId){
    if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'){userId=crypto.randomUUID()}
    else{userId='usr_'+Math.random().toString(36).slice(2,11)+'_'+Date.now().toString(36)}
    try{localStorage.setItem('czs_userId',userId)}catch(e){console.warn('[userId] save failed',e)}
  }
  // Declared here (not down by the rest of the stats code) because showState('splash')
  // runs during initial script execution and calls renderStats() -> getAllStats(),
  // which needs STATS_KEY already initialized — a `const` declared later in the
  // script is in the temporal dead zone until its own statement runs.
  const STATS_KEY='czs_stats'
  let statsCategory='lyrics' // 'lyrics' | 'audio'
  const splash=document.getElementById('splash'),loading=document.getElementById('loading'),game=document.getElementById('game'),dailyUnavailable=document.getElementById('daily-unavailable'),errorScreen=document.getElementById('error')
  const dateBar=document.getElementById('date-bar'),dateLabel=document.getElementById('date-label')
  const historyEl=document.getElementById('word-history'),currentEl=document.getElementById('current-word')
  const input=document.getElementById('song-input'),acList=document.getElementById('ac-list')
  let acTimer=null,acController=null,acSeq=0,acBlurTimer=null
  const feedback=document.getElementById('feedback'),revealBtn=document.getElementById('reveal-btn')
  const giveupBtn=document.getElementById('giveup-btn'),answerReveal=document.getElementById('answer-reveal')
  // Blurred cover behind the game screen while an answer is shown.
  const backdrop=document.createElement('div');backdrop.id='reveal-backdrop';backdrop.setAttribute('aria-hidden','true')
  document.body.prepend(backdrop)
  const settingsBtn=document.getElementById('settings-btn'),settingsPanel=document.getElementById('settings-panel')
  const rankedBar=document.getElementById('ranked-bar'),rankedTimerEl=document.getElementById('ranked-timer')
  const rankedScoreVal=document.getElementById('ranked-score-val'),rankedEnd=document.getElementById('ranked-end')
  const reFinalScore=document.getElementById('re-final-score'),reBoard=document.getElementById('re-board')
  const reNameInput=document.getElementById('re-name-input'),reSubmitBtn=document.getElementById('re-submit-btn')
  const reEyebrow=document.getElementById('re-eyebrow'),rankedModeLbl=document.getElementById('ranked-mode-lbl')
  const rankedSelect=document.getElementById('ranked-select')

  const settingsOverlay=document.getElementById('settings-overlay')
  function openSettings(){
    settingsPanel.classList.add('open')
    settingsBtn.classList.add('active')
    settingsOverlay.classList.add('show')
    document.body.style.overflow='hidden'
    loadAlbums()
  }
  function closeSettings(){
    settingsPanel.classList.remove('open')
    settingsBtn.classList.remove('active')
    settingsOverlay.classList.remove('show')
    document.body.style.overflow=''
  }
  settingsBtn.addEventListener('click',()=>settingsPanel.classList.contains('open')?closeSettings():openSettings())
  settingsOverlay.addEventListener('click',closeSettings)
  document.getElementById('settings-close').addEventListener('click',closeSettings)
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&settingsPanel.classList.contains('open'))closeSettings()})
  // Apply saved settings to UI
  document.querySelectorAll('#wpr-ctrl button').forEach(b=>b.classList.toggle('active',parseInt(b.dataset.val)===settings.wordsPerReveal))
  const syncSfxCtrl=()=>document.querySelectorAll('#sfx-ctrl button').forEach(b=>b.classList.toggle('active',(b.dataset.val==='1')===(localStorage.getItem('czs_sfx')!=='0')))
  syncSfxCtrl()
  document.querySelectorAll('#sfx-ctrl button').forEach(b=>b.addEventListener('click',()=>{if(window.CZSFX)CZSFX.setSound(b.dataset.val==='1');else localStorage.setItem('czs_sfx',b.dataset.val);syncSfxCtrl()}))
  document.querySelectorAll('#start-ctrl button').forEach(b=>b.classList.toggle('active',b.dataset.val===settings.startMode))
  revealBtn.textContent='+'+settings.wordsPerReveal+' słowo'
  document.querySelectorAll('#wpr-ctrl button').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('#wpr-ctrl button').forEach(b=>b.classList.remove('active'))
      btn.classList.add('active')
      settings.wordsPerReveal=parseInt(btn.dataset.val)
      revealBtn.textContent='+'+settings.wordsPerReveal+' słowo'
      saveSettings()
    })
  })
  document.querySelectorAll('#start-ctrl button').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('#start-ctrl button').forEach(b=>b.classList.remove('active'))
      btn.classList.add('active')
      settings.startMode=btn.dataset.val
      saveSettings()
    })
  })

  // ─── ALBUM FILTER SETTINGS ───────────────────────────────
  let albumList=[]
  function renderAlbumPicker(){
    const picker=document.getElementById('album-picker')
    if(!picker)return
    if(!albumList.length){picker.innerHTML='<div id="album-picker-msg">brak danych o albumach</div>';return}
    picker.innerHTML=albumList.map(a=>{
      const checked=settings.selectedAlbums.includes(a.id)?' checked':''
      return'<label class="album-cb-row"><input type="checkbox" value="'+esc(a.id)+'"'+checked+'>'
        +'<div class="album-cb-box"></div>'
        +'<span class="album-cb-name">'+esc(a.name)+'</span></label>'
    }).join('')
    picker.querySelectorAll('input[type=checkbox]').forEach(cb=>{
      cb.addEventListener('change',()=>{
        settings.selectedAlbums=[...picker.querySelectorAll('input[type=checkbox]:checked')].map(c=>c.value)
        saveSettings()
      })
    })
  }
  async function loadAlbums(){
    const picker=document.getElementById('album-picker')
    if(albumList.length>0){if(settings.albumMode==='albums')renderAlbumPicker();return}
    if(picker&&settings.albumMode==='albums')picker.innerHTML='<div id="album-picker-msg">ładowanie&#8230;</div>'
    try{
      const r=await fetch('/api/albums')
      const data=await r.json()
      if(Array.isArray(data))albumList=data
      if(settings.albumMode==='albums')renderAlbumPicker()
    }catch(e){if(picker&&settings.albumMode==='albums')picker.innerHTML='<div id="album-picker-msg">błąd ładowania</div>'}
  }
  // Apply saved album mode to UI
  document.querySelectorAll('#album-mode-ctrl button').forEach(b=>b.classList.toggle('active',b.dataset.val===settings.albumMode))
  const _albumPicker=document.getElementById('album-picker')
  if(settings.albumMode==='albums'&&_albumPicker)_albumPicker.style.display='block'
  document.querySelectorAll('#album-mode-ctrl button').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('#album-mode-ctrl button').forEach(b=>b.classList.remove('active'))
      btn.classList.add('active')
      settings.albumMode=btn.dataset.val
      saveSettings()
      const picker=document.getElementById('album-picker')
      if(settings.albumMode==='albums'){
        picker.style.display='block'
        loadAlbums()
      }else{
        picker.style.display='none'
      }
    })
  })

  function fmtISO(d){return typeof d==='string'?d:CZSCalendar.dayKey(d)}
  function fmtLabel(d){return new Date(d+'T12:00:00Z').toLocaleDateString('pl-PL',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}
  function isHeader(w){return /^\[/.test(w)}
  function showState(s){
    if(s!=='game'){clearSuggestions();backdrop.classList.remove('show')}
    splash.style.display=s==='splash'?'':'none'
    loading.classList.toggle('show',s==='loading')
    game.classList.toggle('show',s==='game')
    document.body.classList.toggle('in-game',s==='game')
    document.body.classList.add('app-home');document.body.classList.toggle('on-splash',s==='splash')
    dailyUnavailable.classList.toggle('show',s==='daily-unavailable')
    errorScreen.classList.toggle('show',s==='error')
    if(s==='splash'){renderStats();if(typeof renderAccountCard==='function')renderAccountCard()}
    if(s==='game'){
      const gt=document.getElementById('gt-label')
      if(gt)updateGtLabel()
    }
  }
  document.getElementById('gt-back').addEventListener('click',()=>document.getElementById('home-link').click())
  function setFeedback(text,type){feedback.textContent=text;feedback.className=type||''}
  function showError(message){
    const msgEl=document.getElementById('err-msg')
    if(msgEl)msgEl.textContent=message||'Nie udało się załadować gry. Spróbuj ponownie za chwilę.'
    showState('error')
  }

  // ─── CONFETTI ────────────────────────────────────────────
  function renderWords(n=1){
    const batch=revealedWords.slice(-n)
    const past=revealedWords.slice(0,-n)
    historyEl.innerHTML=past.length===0?'':past.map((w,i)=>{
      const age=past.length-i,op=Math.max(0.14,0.62-age*0.1).toFixed(2)
      return '<span style="opacity:'+op+'">'+esc(w)+'</span>'
    }).join(' ')
    historyEl.scrollTop=historyEl.scrollHeight
    currentEl.classList.remove('word-anim')
    void currentEl.offsetWidth
    const txt=batch.join(' ')
    if(window.CZSFX)CZSFX.decode(currentEl,txt);else currentEl.textContent=txt
    currentEl.classList.add('word-anim')
  }
  async function fetchWord(){
    if(lyricWords){
      while(wordIndex<lyricWords.length){
        const w=lyricWords[wordIndex]
        if(isHeader(w)){wordIndex++;continue}
        return w
      }
      return null
    }
    while(true){
      const r=await fetch('/api/lyrics?songId='+songId+'&wordIndex='+wordIndex)
      const d=await r.json()
      if(d.error)return null
      if(isHeader(d.word)){wordIndex++;continue}
      return d.word
    }
  }
  async function startGame(data){
    showState('loading')
    gameStartTime=Date.now()
    songId=data.songId;songTitle=data.title||null;songCover=data.cover||null
    if(songCover)new Image().src=coverThumb(songCover) // warm the cache for the reveal
    songArtists=data.artists||[];songFeatured=data.featured||[]
    lyricWords=Array.isArray(data.words)?data.words:null
    revealedWords=[];solved=false;revealCount=0
    currentIsAudio=gameType==='audio'
    if(activeMode==='endless'&&settings.startMode==='random'&&data.wordCount>1){
      wordIndex=Math.floor(Math.random()*Math.max(1,data.wordCount-20))
    }else{
      wordIndex=data.wordIndex||0
    }
    input.value='';input.disabled=false;acList.innerHTML='';acList.classList.remove('show');acFocused=-1
    revealBtn.disabled=false
    const wLabel='+'+settings.wordsPerReveal+' słowo'
    revealBtn.textContent=wLabel
    document.getElementById('next-btn').classList.remove('show')
    giveupBtn.classList.add('show')
    giveupBtn.textContent=activeMode==='ranked'?(RANKED_META[rankedMode].kind==='survival'?'poddaj się':'pomiń'):'poddaj się'
    answerReveal.classList.remove('show');answerReveal.innerHTML='';backdrop.classList.remove('show')
    const _ds=document.getElementById('daily-stats');if(_ds){_ds.classList.remove('show');_ds.innerHTML=''}
    const _ss=document.getElementById('share-section');if(_ss)_ss.style.display='none'
    stopDailyCountdown()
    setFeedback('')
    hintsUnlocked=false
    document.getElementById('hint-album').textContent=data.hints&&data.hints.album?data.hints.album:''
    document.getElementById('hint-release').textContent=data.hints&&data.hints.releaseDate?data.hints.releaseDate:''
    document.getElementById('hint-tags').classList.add('hidden')
    updateHintLock()
    if(currentIsAudio){
      document.getElementById('lyric-block').classList.add('hidden')
      document.getElementById('audio-block').classList.remove('hidden')
      await setupAudioRound(data.deezer)
      if(activeMode==='ranked'&&Number.isInteger(data.audioStep))applyDailyAudioReveal(data.audioStep,false)
      showState('game');if(matchMedia('(pointer:fine)').matches)input.focus()
      if(window.Arcade&&Arcade.active())Arcade.roundStarted()
      return
    }
    document.getElementById('lyric-block').classList.remove('hidden')
    document.getElementById('audio-block').classList.add('hidden')
    const w=await fetchWord()
    if(w===null){showError('Brak tekstu dla tej piosenki. Spróbuj ponownie.');return}
    revealedWords.push(w);wordIndex++
    renderWords();showState('game');if(matchMedia('(pointer:fine)').matches)input.focus()
    if(window.Arcade&&Arcade.active())Arcade.roundStarted()
  }
  async function loadEndless(){
    showState('loading');setFeedback('')
    let endlessUrl='/api/game/endless'
    if(settings.albumMode==='albums'&&settings.selectedAlbums.length){
      endlessUrl+='?albums='+encodeURIComponent(settings.selectedAlbums.join(','))
    }
    const r=await fetch(endlessUrl),d=await r.json()
    if(d.error){showError(d.error);return}
    await startGame(d)
  }
  // ─── AUDIO MODE ───────────────────────────────────────────────
  const audioEl=document.getElementById('audio-player')
  let _audioReady=false
  const AUDIO_TOTAL_MS=AUDIO_SNIPPETS[AUDIO_SNIPPETS.length-1]
  // Waveform above the timeline: unlocked part lit, played part red, bouncing while it plays.
  const waveFx=window.CZSFX?CZSFX.wave(document.getElementById('fx-wave'),()=>({
    pos:audioEl.currentTime*1000,limit:AUDIO_SNIPPETS[audioSnippetIdx],total:AUDIO_TOTAL_MS,
    playing:!audioEl.paused,solved,seed:songId||rankedRoundId||dailyDate.toDateString()
  })):{wake(){}}
  function setAudioPlayingUI(playing){
    const btn=document.getElementById('audio-play-btn')
    const icon=document.getElementById('audio-play-icon')
    const label=document.getElementById('audio-play-label')
    if(!btn)return
    btn.classList.toggle('playing',playing)
    waveFx.wake()
    btn.setAttribute('aria-label',playing?'odtwarzanie fragmentu':'odtwórz fragment')
    if(icon)icon.innerHTML=playing?'<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>':'<path d="M8 5v14l11-7z"/>'
    if(label)label.textContent=playing?'Gra…':'Zagraj'
  }
  function buildAudioSegments(){
    const wrap=document.getElementById('audio-segments')
    if(!wrap||wrap.childElementCount)return
    let prev=0
    for(const s of AUDIO_SNIPPETS){
      const seg=document.createElement('div')
      seg.className='audio-seg'
      seg.style.flexGrow=String(s-prev)
      wrap.appendChild(seg);prev=s
    }
  }
  function refreshAudioSegments(){
    document.querySelectorAll('#audio-segments .audio-seg').forEach((seg,i)=>{
      seg.classList.toggle('unlocked',i<=audioSnippetIdx)
      seg.classList.toggle('current',i===audioSnippetIdx&&!solved)
    })
    waveFx.wake(900)
  }
  function setAudioPlayhead(pos){
    const ph=document.getElementById('audio-playhead')
    if(!ph)return
    ph.style.left=Math.min(100,Math.max(0,pos/AUDIO_TOTAL_MS*100))+'%'
  }
  function fmtSec(ms){return (ms/1000).toFixed(1)+' sekundy'}
  function updateAudioLabel(){
    const el=document.getElementById('audio-snippet-label')
    if(el)el.textContent=fmtSec(solved?AUDIO_TOTAL_MS:AUDIO_SNIPPETS[audioSnippetIdx])
  }
  let _audioPoll=null
  function startAudioPoll(){
    stopAudioPoll()
    const el=document.getElementById('audio-snippet-label')
    _audioPoll=setInterval(()=>{
      if(audioEl.paused){stopAudioPoll();setAudioPlayingUI(false);return}
      const pos=audioEl.currentTime*1000
      if(audioLimitMs>0&&pos>=audioLimitMs){
        audioEl.pause();audioEl.currentTime=0
        setAudioPlayhead(audioLimitMs);stopAudioPoll();setAudioPlayingUI(false);updateAudioLabel()
      }else{
        setAudioPlayhead(pos)
        if(el)el.textContent=fmtSec(Math.min(pos,audioLimitMs))
      }
    },100)
  }
  function stopAudioPoll(){clearInterval(_audioPoll);_audioPoll=null}
  audioEl.addEventListener('ended',()=>{stopAudioPoll();setAudioPlayingUI(false)})
  audioEl.addEventListener('error',()=>{setFeedback('błąd audio','info');setAudioPlayingUI(false)})
  async function setupAudioRound(previewUrl){
    audioSnippetIdx=0;audioLimitMs=AUDIO_SNIPPETS[0];audioContinueFromPrev=false
    stopAudioPoll()
    buildAudioSegments();refreshAudioSegments()
    updateAudioLabel();setAudioPlayhead(0);setAudioPlayingUI(false);waveFx.wake(2000)
    revealBtn.textContent='+ dźwięk'
    _audioReady=false
    if(!previewUrl){audioEl.removeAttribute('src');audioEl.load();setFeedback('audio niedostępne','info');return}
    audioEl.src=previewUrl
    audioEl.load()
    _audioReady=true
  }
  function playAudioSnippet(){
    if(!_audioReady||!audioEl.src)return
    audioLimitMs=solved?AUDIO_FULL_MS:AUDIO_SNIPPETS[audioSnippetIdx]
    if(audioContinueFromPrev){
      audioEl.currentTime=audioPrevLimit/1000
      audioContinueFromPrev=false
    }else{
      audioEl.currentTime=0
    }
    setAudioPlayhead(audioEl.currentTime*1000)
    audioEl.play().then(()=>{setAudioPlayingUI(true);startAudioPoll()}).catch(()=>{setAudioPlayingUI(false);setFeedback('Nie udało się odtworzyć — dotknij odtwarzania ponownie.','info')})
  }
  function applyDailyAudioReveal(count,play=true,url=null){
    if(!Number.isInteger(count)||count<0||count>=AUDIO_SNIPPETS.length)return
    audioPrevLimit=AUDIO_SNIPPETS[audioSnippetIdx]
    audioSnippetIdx=count;revealCount=count
    audioLimitMs=AUDIO_SNIPPETS[count]
    refreshAudioSegments();updateAudioLabel();updateHintLock()
    revealBtn.textContent='+ dźwięk'+(count?' · '+count:'')
    if(activeMode==='daily')saveDailyProgress('in-progress')
    if(url){stopAudio();audioEl.src=url;audioEl.load();audioContinueFromPrev=false}
    if(play&&audioEl.paused){audioContinueFromPrev=!url&&audioPrevLimit<audioLimitMs;playAudioSnippet()}
  }
  function dailyAudioSrc(step){return '/api/daily/audio?date='+encodeURIComponent(fmtISO(dailyDate))+'&step='+step}
  async function revealRankedAudio(){
    if(solved||guessPending||revealBtn.dataset.busy||!rankedActive)return
    if(audioSnippetIdx>=AUDIO_SNIPPETS.length-1){if(audioEl.paused)playAudioSnippet();return}
    const sid=rankedSessionId,round=rankedRoundId,target=audioSnippetIdx+1
    revealBtn.dataset.busy='1';revealBtn.disabled=true
    try{
      const r=await CZS.api('POST','/api/ranked/audio/reveal',{sessionId:sid,roundId:round,target})
      if(sid!==rankedSessionId||round!==rankedRoundId||!rankedActive||solved)return
      if(!r.ok){if(r.status===409&&Number.isInteger(r.data?.revealed))return fetchRankedRound(sid);setFeedback('Nie udało się odblokować dźwięku — spróbuj ponownie.','wrong');return}
      applyDailyAudioReveal(r.data.revealed,true,r.data.deezer)
    }catch(e){setFeedback('Brak połączenia — spróbuj ponownie.','wrong')}
    finally{delete revealBtn.dataset.busy;if(!solved)revealBtn.disabled=false}
  }
  async function revealDailyAudio(){
    if(solved||guessPending||revealBtn.dataset.busy)return
    if(audioSnippetIdx>=AUDIO_SNIPPETS.length-1){setFeedback('to już cały dostępny fragment','info');if(audioEl.paused)playAudioSnippet();return}
    const seq=_dailyLoadSeq,date=fmtISO(dailyDate),type=dailyType(),target=audioSnippetIdx+1
    revealBtn.dataset.busy='1';revealBtn.disabled=true
    try{
      const r=await dailyApi('reveal',{target})
      if(seq!==_dailyLoadSeq||activeMode!=='daily'||date!==fmtISO(dailyDate)||type!==dailyType()||solved)return
      if(!r.ok){
        if(r.status===409&&Number.isInteger(r.data?.revealed))applyDailyAudioReveal(r.data.revealed,false,dailyAudioSrc(r.data.revealed))
        setFeedback('Nie udało się odblokować dźwięku — spróbuj ponownie.','wrong');return
      }
      applyDailyAudioReveal(r.data.revealed,true,dailyAudioSrc(r.data.revealed))
      setFeedback('')
    }catch(e){if(seq===_dailyLoadSeq&&activeMode==='daily')setFeedback('Brak połączenia — spróbuj ponownie.','wrong')}
    finally{delete revealBtn.dataset.busy;if(!solved)revealBtn.disabled=false}
  }
  function extendAudioSnippet(opts){
    if(activeMode==='ranked')return revealRankedAudio()
    if(activeMode==='daily'){
      if(opts&&opts.noSync)return
      return revealDailyAudio()
    }
    if(solved)return
    if(audioSnippetIdx>=AUDIO_SNIPPETS.length-1){
      setFeedback('to już cały dostępny fragment','info')
      audioContinueFromPrev=false
      if(audioEl.paused)playAudioSnippet()
      return
    }
    audioPrevLimit=AUDIO_SNIPPETS[audioSnippetIdx]
    audioSnippetIdx++;revealCount++
    audioLimitMs=AUDIO_SNIPPETS[audioSnippetIdx]
    refreshAudioSegments();updateAudioLabel();updateHintLock()
    revealBtn.textContent='+ dźwięk'+(revealCount>0?' · '+revealCount:'')
    saveDailyProgress('in-progress')
    // Already playing: just raising audioLimitMs is enough — the poll loop
    // (startAudioPoll) reads it live each tick, so playback keeps going
    // uninterrupted instead of jumping/restarting at the old cutoff.
    if(audioEl.paused){
      audioContinueFromPrev=true
      playAudioSnippet()
    }
  }
  function stopAudio(){stopAudioPoll();audioEl.pause();audioEl.currentTime=0;setAudioPlayingUI(false)}
  async function loadAudioEndless(){
    stopAudio()
    showState('loading');setFeedback('')
    let url='/api/game/audio/endless'
    if(settings.albumMode==='albums'&&settings.selectedAlbums.length){
      url+='?albums='+encodeURIComponent(settings.selectedAlbums.join(','))
    }
    let r,d
    try{r=await fetch(url,{headers:{'X-User-Id':CZS.uid()}});d=await r.json()}
    catch(e){showError('Błąd serwera. Spróbuj ponownie.');return}
    if(!r.ok||d.error){showError(d.error||'Brak piosenek z audio. Spróbuj ponownie.');return}
    await startGame(d)
  }
  // ─── DAILY (server-authoritative) ─────────────────────────────
  // The server hands out words one reveal at a time and checks guesses; the
  // answer only arrives once the round is over. localStorage keeps a copy of
  // the outcome purely for the calendar / history views.
  function dailyKey(d){return 'daily_'+(gameType==='audio'?'audio_':'')+fmtISO(d)}
  function dailyType(){return gameType==='audio'?'audio':'tekst'}
  function dailyApi(action,extra){return CZS.api('POST','/api/daily/'+action,Object.assign({date:fmtISO(dailyDate),type:dailyType()},extra||{}))}
  function saveDailyProgress(outcome){
    if(activeMode!=='daily')return
    try{
      localStorage.setItem(dailyKey(dailyDate),JSON.stringify({
        revealCount,solved,outcome:outcome||'in-progress',
        songTitle,songCover,songArtists,songFeatured
      }))
    }catch(e){console.warn('[daily] save progress failed',e)}
  }
  function applySong(song){
    if(!song)return
    songId=song.songId;songTitle=song.title||null;songCover=song.cover||null
    if(songCover)new Image().src=coverThumb(songCover)
    songArtists=song.artists||[];songFeatured=song.featured||[]
  }
  async function showDailyStats(){
    const el=document.getElementById('daily-stats')
    if(!el)return
    const dateStr=fmtISO(dailyDate)
    try{
      const r=await fetch('/api/daily-stats/'+dateStr)
      const d=await r.json()
      if(!d.total){
        el.innerHTML='<div class="ds-header"><span>statystyki</span><span>brak danych</span></div>'
        el.classList.add('show');return
      }
      const pct=v=>Math.round(v/d.total*100)
      const maxBucket=Math.max(...d.buckets.map(b=>b.correct+b.giveup),1)
      let html='<div class="ds-header"><span>dzisiejsze próby</span><span>'+d.total+' '+(d.total===1?'gracz':d.total<5?'graczy':'graczy')+' \u00b7 '+Math.round(d.correctCount/d.total*100)+'% zgadło</span></div>'
      html+='<div class="ds-legend"><span class="ds-leg-correct">&#9632; trafione</span><span class="ds-leg-giveup">&#9632; poddane</span></div>'
      html+='<div class="ds-bars">'
      for(const b of d.buckets){
        if(!b.correct&&!b.giveup)continue
        const total=b.correct+b.giveup
        const cw=Math.round(b.correct/maxBucket*100)
        const gw=Math.round(b.giveup/maxBucket*100)
        html+=`<div class="ds-row">`
        html+=`<div class="ds-lbl">${b.words}w</div>`
        html+=`<div class="ds-track"><div class="ds-fill-correct" style="width:0%" data-w="${cw}"></div><div class="ds-fill-giveup" style="width:0%;left:${cw}%" data-w="${gw}"></div></div>`
        html+=`<div class="ds-count">${total}</div>`
        html+=`</div>`
      }
      html+='</div>'
      el.innerHTML=html
      el.classList.add('show')
      requestAnimationFrame(()=>{
        el.querySelectorAll('.ds-fill-correct,.ds-fill-giveup').forEach(bar=>{
          bar.style.width=bar.dataset.w+'%'
        })
      })
    }catch(e){el.innerHTML=''}
  }
  function fmtDur(ms){
    if(ms==null)return ''
    const s=ms/1000
    if(s<60)return s.toFixed(1)+' s'
    const m=Math.floor(s/60),r=Math.floor(s%60)
    if(m<60)return m+':'+String(r).padStart(2,'0')
    return Math.floor(m/60)+' h'
  }
  let _dailyRankResult=null
  async function showDailyRank(result){
    if(result!==undefined)_dailyRankResult=result
    const el=document.getElementById('daily-rank')
    if(!el||activeMode!=='daily')return
    const dateStr=fmtISO(dailyDate),type=dailyType()
    const r=await CZS.api('GET','/api/daily/leaderboard?date='+dateStr+'&type='+type+'&limit=10')
    if(!r.ok||activeMode!=='daily'||fmtISO(dailyDate)!==dateStr){return}
    const d=r.data,res=d.me||_dailyRankResult
    const unit=type==='audio'?'fr.':'sł.'
    const me=d.me
    const right=me&&me.rank
      ?'<span>jesteś <b class="'+(me.rank===1?'gold':'')+'">#'+me.rank+'</b> / '+d.total+' &middot; +'+me.points+' pkt</span>'
      :'<span>'+d.total+' '+(d.total===1?'gracz':'graczy')+'</span>'
    let html='<div class="dr-head"><span>ranking dnia</span>'+right+'</div>'
    if(!d.top.length){html+='<div class="dr-empty">nikt jeszcze nie trafił &mdash; bądź pierwszy</div>'}
    else{
      const row=e=>'<div class="dr-row'+(CZS.me&&e.username===CZS.me.username?' me':'')+(e.rank===1?' top1':'')+'"><span class="dr-rank">'+e.rank+'.</span>'
        +'<span class="dr-name"><a class="plink" href="'+CZS.profileUrl(e.username)+'">'+esc(e.username)+'</a></span>'
        +'<span class="dr-words">'+e.words+' '+unit+'</span><span class="dr-time">'+fmtDur(e.durationMs)+'</span></div>'
      html+=d.top.slice(0,5).map(row).join('')
      if(me&&me.rank&&me.rank>Math.min(5,d.top.length)){
        html+='<div class="dr-gap">&middot;&middot;&middot;</div>'+row({rank:me.rank,username:me.username,words:me.words,durationMs:me.durationMs})
      }
    }
    if(!CZS.me){
      html+='<div class="dr-cta"><button id="dr-join">Załóż konto</button> '+(res&&res.outcome==='correct'&&dateStr===fmtISO(new Date())?'&mdash; dzisiejszy wynik trafi do rankingu.':'i rywalizuj w rankingu dnia.')+'</div>'
    }else if(res&&!res.ranked){
      html+='<div class="dr-note">'+(dateStr!==fmtISO(new Date())?'archiwum &mdash; wyniki z poprzednich dni nie trafiają do rankingu':'ta gra została rozpoczęta przed zalogowaniem w innym dniu')+'</div>'
    }
    el.innerHTML=html
    el.classList.add('show')
    const j=document.getElementById('dr-join')
    if(j)j.addEventListener('click',()=>CZS.openAuth('register','Twój dzisiejszy wynik zostanie przeniesiony na konto i trafi do rankingu dnia.'))
  }
  function resetRoundUI(){
    input.value='';input.disabled=false
    acList.innerHTML='';acList.classList.remove('show');acFocused=-1
    revealBtn.disabled=false
    document.getElementById('next-btn').classList.remove('show')
    answerReveal.classList.remove('show');answerReveal.innerHTML='';backdrop.classList.remove('show')
    const _ds=document.getElementById('daily-stats');if(_ds){_ds.classList.remove('show');_ds.innerHTML=''}
    const _dr=document.getElementById('daily-rank');if(_dr){_dr.classList.remove('show');_dr.innerHTML=''}
    const _ss=document.getElementById('share-section');if(_ss)_ss.style.display='none'
    stopDailyCountdown()
    setFeedback('')
  }
  function showDailyFinished(outcome,result,fresh){
    solved=true;input.disabled=true;revealBtn.disabled=true
    giveupBtn.classList.remove('show')
    hintsUnlocked=true
    document.getElementById('hint-tags').classList.remove('hidden')
    document.getElementById('hint-lock').textContent='';document.getElementById('hint-lock').classList.remove('ready')
    if(currentIsAudio){audioSnippetIdx=AUDIO_SNIPPETS.length-1;refreshAudioSegments();updateAudioLabel();stopAudio();audioEl.src=dailyAudioSrc(7);audioEl.load()}
    if(outcome==='correct'){
      setFeedback('trafiłeś ✓','correct')
      answerReveal.innerHTML=buildRevealCard('zgadłeś ✓')
      if(fresh)celebrateHit()
    }else{
      setFeedback('poddałeś się','wrong')
      answerReveal.innerHTML=buildRevealCard('to była')
    }
    answerReveal.classList.add('show')
    saveDailyProgress(outcome)
    showDailyStats()
    showDailyRank(result||null)
    showShareSection()
    input.blur()
  }
  async function startDailyGame(d){
    gameStartTime=Date.now()
    songId=null;songTitle=null;songCover=null;songArtists=[];songFeatured=[]
    lyricWords=null;wordIndex=0
    revealedWords=Array.isArray(d.words)?d.words.slice():[]
    revealCount=d.revealed||0;solved=false
    currentIsAudio=gameType==='audio'
    resetRoundUI()
    const finished=d.state==='correct'||d.state==='giveup'
    hintsUnlocked=finished
    document.getElementById('hint-album').textContent=d.hints&&d.hints.album?d.hints.album:''
    document.getElementById('hint-release').textContent=d.hints&&d.hints.releaseDate?d.hints.releaseDate:''
    document.getElementById('hint-tags').classList.toggle('hidden',!hintsUnlocked)
    updateHintLock()
    giveupBtn.textContent='poddaj się'
    if(currentIsAudio){
      document.getElementById('lyric-block').classList.add('hidden')
      document.getElementById('audio-block').classList.remove('hidden')
      await setupAudioRound(d.deezer)
      audioSnippetIdx=Math.min(revealCount,AUDIO_SNIPPETS.length-1)
      audioLimitMs=AUDIO_SNIPPETS[audioSnippetIdx]
      refreshAudioSegments();updateAudioLabel()
      revealBtn.textContent='+ dźwięk'+(revealCount>0?' · '+revealCount:'')
    }else{
      document.getElementById('lyric-block').classList.remove('hidden')
      document.getElementById('audio-block').classList.add('hidden')
      const wLabel='+'+settings.wordsPerReveal+' słowo'
      revealBtn.textContent=revealCount>0?wLabel+' · '+revealCount:wLabel
      renderWords(1)
    }
    showState('game')
    if(finished){applySong(d.song);showDailyFinished(d.state,d.result,false)}
    else{giveupBtn.classList.add('show');saveDailyProgress('in-progress');if(matchMedia('(pointer:fine)').matches)input.focus()}
  }
  function showDailyUnavailable(html){
    document.getElementById('du-date-label').textContent=fmtLabel(dailyDate)
    document.getElementById('du-msg').innerHTML=html
    showState('daily-unavailable')
  }
  let _dailyLoadSeq=0
  async function loadDaily(){
    const seq=++_dailyLoadSeq
    showState('loading');setFeedback('')
    const r=await dailyApi('start')
    if(seq!==_dailyLoadSeq||activeMode!=='daily')return
    if(!r.ok){
      if(r.data&&r.data.noAudio)return showDailyUnavailable('Piosenka dzienna nie ma dostępnego audio.<br>Zagraj w trybie tekstowym lub wybierz inny dzień.')
      if(r.status===400)return showDailyUnavailable('Nie można załadować piosenki dla tej daty.<br>Wybierz inny dzień lub tryb gry.')
      if(r.status===404)return showDailyUnavailable('Na ten dzień nie ustawiono jeszcze piosenki dziennej.<br>Wróć jutro lub zagraj w innym trybie.')
      return showError(r.data&&r.data.error||'Błąd serwera. Spróbuj ponownie.')
    }
    await startDailyGame(r.data)
  }
  async function dailyReveal(){
    const seq=_dailyLoadSeq,date=fmtISO(dailyDate),type=dailyType(),request={count:settings.wordsPerReveal,expectedRevealed:revealCount}
    let r=await dailyApi('reveal',request)
    if(r.status===0&&seq===_dailyLoadSeq&&date===fmtISO(dailyDate)&&type===dailyType())r=await dailyApi('reveal',request)
    if(seq!==_dailyLoadSeq||activeMode!=='daily'||date!==fmtISO(dailyDate)||type!==dailyType()||solved)return
    if(r.status===409&&Array.isArray(r.data?.allWords)){revealedWords=r.data.allWords;revealCount=r.data.revealed;renderWords(0);updateHintLock();revealBtn.textContent='+'+settings.wordsPerReveal+' słowo · '+revealCount;saveDailyProgress('in-progress');setFeedback('','');return}
    if(!r.ok){if(r.status===400)loadDaily();else setFeedback('Nie udało się odsłonić słów — spróbuj ponownie.','wrong');return}
    const words=r.data.words||[]
    if(!words.length){setFeedback('koniec słów','info');return}
    revealedWords.push(...words);revealCount=r.data.revealed
    renderWords(words.length);setFeedback('');saveDailyProgress('in-progress');updateHintLock()
    const wLabel='+'+settings.wordsPerReveal+' słowo'
    revealBtn.textContent=wLabel+' · '+revealCount
  }
  async function checkDailyGuess(id){
    if(revealBtn.dataset.busy)return
    const seq=_dailyLoadSeq,date=fmtISO(dailyDate),type=dailyType()
    guessPending=true
    let r
    try{r=await dailyApi('guess',{guessId:id})}finally{guessPending=false}
    if(seq!==_dailyLoadSeq||date!==fmtISO(dailyDate)||type!==dailyType())return
    if(activeMode!=='daily'||solved)return
    if(!r.ok){
      if(r.status===400&&r.data&&r.data.error==='Gra zakończona'){loadDaily();return}
      wrongGuess('błąd serwera — spróbuj ponownie',true);return
    }
    const d=r.data
    if(d.correct){
      applySong(d.song);recordGameResult('correct',revealCount)
      showDailyFinished('correct',d.result,true)
      CZS.celebrate(d.achievements)
      return
    }
    if(d.closed){applySong(d.song);recordGameResult('giveup',revealCount);showDailyFinished('giveup',d.result,false);return}
    if(currentIsAudio&&typeof d.revealed==='number'&&d.revealed>revealCount){applyDailyAudioReveal(d.revealed,true,dailyAudioSrc(d.revealed))}
    wrongGuess(undefined,true)
  }
  async function dailyGiveUp(){
    const seq=_dailyLoadSeq,date=fmtISO(dailyDate),type=dailyType()
    guessPending=true;giveupBtn.disabled=true
    let r
    try{r=await dailyApi('giveup')}finally{guessPending=false;giveupBtn.disabled=false}
    if(seq!==_dailyLoadSeq||activeMode!=='daily'||date!==fmtISO(dailyDate)||type!==dailyType()||solved)return
    if(!r.ok){setFeedback('błąd serwera — spróbuj ponownie','wrong');return}
    const outcome=r.data.result?.outcome==='correct'?'correct':'giveup'
    applySong(r.data.song);recordGameResult(outcome,revealCount)
    showDailyFinished(outcome,r.data.result,false)
  }
  function setActiveMode(mode){
    activeMode=mode
    document.querySelectorAll('.mode-card,.mode-bar-btn').forEach(c=>c.classList.toggle('active',c.dataset.mode===mode))
  }
  function startMode(mode){
    if(window.Arcade)Arcade.quit()
    stopAudio();cancelAutoNext();endlessStreak=0;rankedCombo=0
    setActiveMode(mode)
    if(mode==='daily'){dailyDate=CZSCalendar.dayKey();stopRankedTimer();dateBar.classList.add('show');dateLabel.textContent=fmtLabel(dailyDate);loadDaily()}
    else if(mode==='ranked'){stopRankedTimer();dateBar.classList.remove('show');openRankedSelect()}
    else{stopRankedTimer();dateBar.classList.remove('show');gameType==='audio'?loadAudioEndless():loadEndless()}
  }
  // ─── RANKED SUB-MODE PICKER ─────────────────────────────────
  function openRankedSelect(){
    rankedChallenge=null;rankedChallengeInfo=null
    const wrap=document.getElementById('rs-modes')
    wrap.innerHTML=RANKED_ORDER.map(m=>{
      const meta=RANKED_META[m]
      const clock=meta.kind==='survival'?'∞':meta.short
      return '<button class="rs-mode" data-mode="'+m+'">'
        +'<span class="rs-mode-clock">'+clock+'</span>'
        +'<span class="rs-mode-body"><span class="rs-mode-name">'+meta.label+'</span>'
        +'<span class="rs-mode-desc">'+meta.desc+'</span></span>'
        +'<span class="rs-mode-arrow">&#8594;</span>'
        +'</button>'
    }).join('')
    wrap.querySelectorAll('.rs-mode').forEach(b=>{
      b.addEventListener('click',()=>{closeRankedSelect();loadRanked(b.dataset.mode)})
    })
    rankedSelect.classList.add('show')
  }
  function closeRankedSelect(){rankedSelect.classList.remove('show')}
  document.getElementById('rs-cancel').addEventListener('click',()=>{
    closeRankedSelect()
    document.querySelectorAll('.mode-card,.mode-bar-btn').forEach(c=>c.classList.remove('active'))
    activeMode='endless';showState('splash')
  })
  document.querySelectorAll('.mode-card,.mode-bar-btn').forEach(btn=>{
    btn.addEventListener('click',()=>startMode(btn.dataset.mode))
  })
  // ─── GAME TYPE SWITCH (Tekst / Audio) ────────────────────────
  function setGameType(t){
    if(window.Arcade)Arcade.quit()
    gameType=t
    stopAudio();stopRankedTimer();dateBar.classList.remove('show')
    document.querySelectorAll('#type-switch button').forEach(b=>b.classList.toggle('active',b.dataset.type===t))
    // Audio now supports every mode (Endless / Daily / Ranked) — show the full bar.
    document.querySelectorAll('.mode-bar-btn').forEach(b=>b.classList.remove('hidden'))
    document.querySelectorAll('.mode-card,.mode-bar-btn').forEach(c=>c.classList.remove('active'))
    showState('splash')
  }
  document.querySelectorAll('#type-switch button').forEach(btn=>{
    btn.addEventListener('click',()=>setGameType(btn.dataset.type))
  })
  document.getElementById('prev-day').addEventListener('click',()=>{dailyDate=CZSCalendar.shiftDay(dailyDate,-1);dateLabel.textContent=fmtLabel(dailyDate);loadDaily()})
  document.getElementById('du-prev-day-btn').addEventListener('click',()=>{dailyDate=CZSCalendar.shiftDay(dailyDate,-1);dateLabel.textContent=fmtLabel(dailyDate);loadDaily()})
  document.getElementById('du-endless-btn').addEventListener('click',()=>startMode('endless'))
  document.getElementById('next-day').addEventListener('click',()=>{if(fmtISO(dailyDate)<fmtISO(new Date())){dailyDate=CZSCalendar.shiftDay(dailyDate,1);dateLabel.textContent=fmtLabel(dailyDate);loadDaily()}})
  const HINT_WORDS_NEEDED=5
  function updateHintLock(){
    const lock=document.getElementById('hint-lock')
    if(!lock)return
    if(activeMode==='ranked'){lock.textContent='';return}
    const hasHintData=!!(document.getElementById('hint-album').textContent||document.getElementById('hint-release').textContent)
    if(!hasHintData){lock.textContent='';return}
    if(hintsUnlocked){lock.textContent='';return}
    const left=Math.max(0,HINT_WORDS_NEEDED-revealCount)
    if(left>0){
      const wLabel=currentIsAudio?(left===1?'fragment':left>=2&&left<=4?'fragmenty':'fragmentów'):(left===1?'słowo':left>=2&&left<=4?'słowa':'słów')
      lock.textContent='wskazówka dostępna za '+left+' '+wLabel
      lock.classList.remove('ready')
    }else{
      lock.textContent='wskazówka dostępna'
      lock.classList.add('ready')
    }
  }
  document.getElementById('hint-lock').addEventListener('click',()=>{
    if(activeMode==='ranked')return
    if(revealCount<HINT_WORDS_NEEDED)return
    if(hintsUnlocked)return
    hintsUnlocked=true
    FX.sfx.swoosh()
    document.getElementById('hint-tags').classList.remove('hidden')
    document.getElementById('hint-lock').textContent=''
    document.getElementById('hint-lock').classList.remove('ready')
  })
  revealBtn.addEventListener('click',async()=>{
    if(solved||guessPending||revealBtn.dataset.busy)return
    FX.kick(revealBtn,'kick')
    if(currentIsAudio){extendAudioSnippet();return}
    if(activeMode==='daily'){if(revealBtn.dataset.busy)return;revealBtn.dataset.busy='1';try{await dailyReveal()}finally{delete revealBtn.dataset.busy}return}
    let added=0
    while(added<settings.wordsPerReveal){
      const w=await fetchWord()
      if(w===null){if(added===0)setFeedback('koniec słów','info');break}
      revealedWords.push(w);wordIndex++;revealCount++;added++
    }
    if(added>0){FX.sfx.reveal();renderWords(added);setFeedback('');saveDailyProgress('in-progress');updateHintLock()}
    const wLabel='+'+settings.wordsPerReveal+' słowo'
    revealBtn.textContent=revealCount>0?wLabel+' \u00b7 '+revealCount:wLabel
  })
  function clearSuggestions(){clearTimeout(acTimer);clearTimeout(acBlurTimer);acSeq++;acController?.abort();acController=null;acList.replaceChildren();acList.classList.remove('show');acFocused=-1;input.removeAttribute('aria-activedescendant')}
  // Small client-side cache so backtracking or re-typing the same query is free.
  const acCache=new Map()
  function acCacheSet(k,v){if(acCache.size>40)acCache.delete(acCache.keys().next().value);acCache.set(k,v)}
  function searchSuggestions(){
    clearSuggestions()
    const q=input.value.trim(),seq=acSeq
    if(q.length<2||solved||input.disabled||guessPending)return
    acTimer=setTimeout(async()=>{
      const current=()=>seq===acSeq&&q===input.value.trim()&&!solved&&!input.disabled&&document.activeElement===input
      if(!current())return
      // Serve from cache when available — no network round-trip needed.
      if(acCache.has(q)){
        renderAcResults(acCache.get(q));return
      }
      acController=new AbortController()
      try{
        const r=await fetch('/api/autocomplete/songs?query='+encodeURIComponent(q),{signal:acController.signal})
        if(r.status===429){if(current())setFeedback('Za dużo wyszukiwań — odczekaj chwilę.','info');return}
        const songs=await r.json()
        if(!current())return
        if(!r.ok||!Array.isArray(songs)){setFeedback('Nie udało się wyszukać — spróbuj ponownie.','info');return}
        acCacheSet(q,songs)
        renderAcResults(songs)
      }catch(e){if(e.name!=='AbortError'&&current())setFeedback('Brak połączenia — ponów wyszukiwanie.','info')}
    },250)
  }
  // Skip intermediate IME/predictive-text states; compositionend triggers the final search.
  input.addEventListener('input',e=>{if(!e.isComposing)searchSuggestions()})
  input.addEventListener('compositionend',searchSuggestions)
  function renderAcResults(songs){
    acList.innerHTML='';acFocused=-1
    if(!songs.length){
      const li=document.createElement('li');li.className='ac-empty';li.setAttribute('role','option');li.setAttribute('aria-disabled','true')
      li.textContent='nic nie pasuje — spróbuj inaczej'
      acList.appendChild(li);acList.classList.add('show');return
    }
    songs.forEach(song=>{
          const li=document.createElement('li')
          li.dataset.id=song.id
          li.id='song-option-'+song.id;li.setAttribute('role','option');li.setAttribute('aria-selected','false')
          const img=document.createElement('img')
          img.className='ac-cover'
          img.src=coverThumb(song.cover)||'';if(song.cover&&img.src!==song.cover)img.dataset.full=song.cover
          img.alt=''
          img.loading='lazy'
          img.decoding='async'
          img.onerror=()=>img.style.display='none'
          if(!song.cover)img.style.display='none'
          const info=document.createElement('div')
          info.className='ac-info'
          const titleEl=document.createElement('span')
          titleEl.className='ac-title'
          li.dataset.title=song.title
          const chars=[...song.title],hl=Array.isArray(song.hl)?song.hl:null
          if(hl&&hl[0]>=0&&hl[1]>hl[0]&&hl[1]<=chars.length){
            const mk=document.createElement('mark');mk.textContent=chars.slice(hl[0],hl[1]).join('')
            titleEl.append(chars.slice(0,hl[0]).join(''),mk,chars.slice(hl[1]).join(''))
          }else titleEl.textContent=song.title
          const artistEl=document.createElement('span')
          artistEl.className='ac-artists'
          artistEl.textContent=(song.artists||[]).map(a=>a.name).join(', ')
          info.appendChild(titleEl)
          if(song.artists&&song.artists.length)info.appendChild(artistEl)
          li.appendChild(img)
          li.appendChild(info)
          li.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')e.preventDefault()})
          li.addEventListener('click',()=>selectSong(song.id,song.title))
          acList.appendChild(li)
        })
        acList.classList.add('show')
  }
  new MutationObserver(()=>{input.setAttribute('aria-expanded',String(acList.classList.contains('show')));if(!acList.classList.contains('show'))input.removeAttribute('aria-activedescendant')}).observe(acList,{attributes:true,attributeFilter:['class']});
  input.addEventListener('keydown',e=>{
    if(e.isComposing)return
    const items=acList.classList.contains('show')?acList.querySelectorAll('li[data-id]'):[]
    if(e.key==='ArrowDown'){e.preventDefault();acFocused=Math.min(acFocused+1,items.length-1);items.forEach((el,i)=>{el.classList.toggle('focused',i===acFocused);el.setAttribute('aria-selected',String(i===acFocused))});if(items[acFocused]){input.setAttribute('aria-activedescendant',items[acFocused].id);items[acFocused].scrollIntoView({block:'nearest'})}else input.removeAttribute('aria-activedescendant')}
    else if(e.key==='ArrowUp'){e.preventDefault();acFocused=Math.max(acFocused-1,-1);items.forEach((el,i)=>{el.classList.toggle('focused',i===acFocused);el.setAttribute('aria-selected',String(i===acFocused))});if(items[acFocused]){input.setAttribute('aria-activedescendant',items[acFocused].id);items[acFocused].scrollIntoView({block:'nearest'})}else input.removeAttribute('aria-activedescendant')}
    else if(e.key==='Enter'){e.preventDefault();const t=acFocused>=0?items[acFocused]:items[0];if(t)selectSong(t.dataset.id,t.dataset.title);else if(!input.value.trim()&&!solved&&!revealBtn.disabled)revealBtn.click()}
    else if(e.key==='Escape'){clearSuggestions();input.blur()}
  })
  input.addEventListener('blur',()=>{acSeq++;acController?.abort();clearTimeout(acTimer);acBlurTimer=setTimeout(clearSuggestions,180)})
  input.addEventListener('focus',()=>{clearTimeout(acBlurTimer);if(input.value.trim().length>=2&&!solved&&!guessPending)searchSuggestions()})
  function selectSong(id,title){if(solved||guessPending||revealBtn.dataset.busy)return;clearSuggestions();input.value=title;checkGuess(id)}
  function wrongGuess(msg,noExtend){
    if(window.CZS&&CZS.buzz)CZS.buzz(35)
    FX.sfx.miss();if(activeMode==='ranked')rankedCombo=0
    FX.impact(null,'miss');FX.jolt(document.getElementById(currentIsAudio?'audio-block':'lyric-block'),6)
    setFeedback(msg||'nie to \u2014 spróbuj ponownie','wrong')
    input.value='';input.classList.add('shake')
    setTimeout(()=>input.classList.remove('shake'),280)
    setTimeout(()=>{if(!solved&&game.classList.contains('show')&&matchMedia('(pointer:fine)').matches)input.focus()},50)
    if(currentIsAudio&&!noExtend)extendAudioSnippet()
  }
  let guessPending=false
  async function checkGuess(id){
    if(solved||guessPending||revealBtn.dataset.busy)return
    if(activeMode==='daily')return checkDailyGuess(id)
    if(activeMode==='ranked'){
      // Ranked: the client never knows the answer — the server verifies the guess.
      if(!rankedSessionId)return
      guessPending=true
      const sid=rankedSessionId,round=rankedRoundId
      let d=null
      try{
        const body={sessionId:sid,roundId:round,actionId:crypto.randomUUID(),guessId:id}
        let r=await CZS.api('POST','/api/ranked/correct',body)
        if(r.status===0)r=await CZS.api('POST','/api/ranked/correct',body)
        d=r.status===0?null:r.data
      }catch(e){console.warn('[ranked] guess POST failed',e)}
      finally{guessPending=false}
      if(!rankedActive||solved||sid!==rankedSessionId||round!==rankedRoundId)return
      if(!d){showError('Brak połączenia — ponów tę samą rundę.');return}
      if(d.expired){if(typeof d.score==='number')rankedScore=d.score;endRankedRound();return}
      if(d.error==='Stale round — reload the current song'){fetchRankedRound(sid);return}
      if(typeof d.score==='number'){rankedScore=d.score;rankedScoreVal.textContent=rankedScore}
      if(d.correct){endGame('correct');return}
      if(d.correct===false&&d.attemptsLeft===0){
        if(RANKED_META[rankedMode].kind==='survival'){endRankedRound();return}
        setFeedback('koniec prób \u2014 następna','wrong');endGame('skip');return
      }
      wrongGuess(d.error?d.error:undefined)
      return
    }
    if(String(id)===String(songId)){endGame('correct')}
    else{
      const a=window.Arcade&&Arcade.active()?Arcade.miss():null
      if(a&&a.stop)return
      wrongGuess(a&&a.msg)
    }
  }
  function buildRevealCard(label){
    const artistNames=songArtists.map(a=>esc(a.name)).join(', ')
    const featNames=songFeatured.length?'ft. '+songFeatured.map(a=>esc(a.name)).join(', '):''
    const win=/✓/.test(label)
    const coverHtml=songCover
      ?'<img class="ans-cover" '+coverAttrs(songCover)+' alt="" data-hide-on-error="true">'
      :'<div class="ans-cover-placeholder">&#9836;</div>'
    setBackdrop(songCover)
    return '<div class="ans-card'+(win?' win':' lose')+'">'
      +'<div class="ans-art">'+coverHtml+'<span class="ans-label">'+esc(label)+'</span></div>'
      +'<div class="ans-info">'
      +'<span class="ans-song">'+(songTitle?esc(songTitle):'&mdash;')+'</span>'
      +(artistNames?'<span class="ans-artists">'+artistNames+'</span>':'')
      +(featNames?'<span class="ans-feat">'+featNames+'</span>':'')
      +'</div></div>'
  }
  // Blurred cover behind the whole game screen while the answer is shown.
  function setBackdrop(url){
    const token=backdrop.dataset.token=String(Math.random())
    if(!url||!/^https:\/\//.test(url)){backdrop.classList.remove('show');return}
    loadCover(url,u=>{
      if(backdrop.dataset.token!==token||!u)return
      backdrop.style.backgroundImage='url("'+u.replace(/["\\]/g,'')+'")'
      requestAnimationFrame(()=>backdrop.classList.add('show'))
    })
  }
  // ─── FEEDBACK: hit stamps, streaks, sounds ───────────────────
  // Every correct answer lands with a sound, a buzz and a stamp that says how
  // fast it was. Endless keeps a streak (best per type is remembered) and
  // climbs one note per hit; ranked counts a combo and pops +1 on the score.
  const FX=window.CZSFX||{sfx:new Proxy({},{get:()=>()=>{}}),stamp(){},pop(){},kick(){},buzz(){},impact(){},jolt(){},danger(){},count:(el,v,ms,f)=>{if(el)el.innerHTML=f?f(v):v;return Promise.resolve()}}
  const bestKey=()=>'czs_best_streak_'+(gameType==='audio'?'audio':'tekst')
  const bestStreak=()=>Number(localStorage.getItem(bestKey()))||0
  function solvedIn(){
    if(currentIsAudio)return 'po '+(AUDIO_SNIPPETS[audioSnippetIdx]/1000).toString().replace('.',',')+' s'
    const n=revealedWords.length;return 'po '+n+' '+(n===1?'słowie':'słowach')
  }
  function updateGtLabel(){
    const gt=document.getElementById('gt-label');if(!gt)return
    if(window.Arcade&&Arcade.active()){gt.textContent=Arcade.label();return}
    const base=({daily:'dzienny',endless:'bez końca',ranked:'rankingowy'}[activeMode]||'')+' · '+(gameType==='audio'?'audio':'tekst')
    if(activeMode==='endless'&&endlessStreak>0)gt.innerHTML=esc(base)+' <b class="gt-streak">seria '+endlessStreak+'</b>'
    else gt.textContent=base
  }
  function celebrateHit(){
    const how=solvedIn()
    const at=currentIsAudio?document.getElementById('audio-play-btn'):currentEl
    const next=endlessStreak+1
    if(window.Arcade&&Arcade.active()&&Arcade.hit(how,at))return
    const big=activeMode==='ranked'?rankedCombo>=2:activeMode==='endless'?(next>bestStreak()&&next>=3)||next===3||next===5||next%10===0:true
    FX.impact(at,big?'gold':'win')
    if(activeMode==='ranked'){
      rankedCombo++
      FX.sfx.hit(Math.min(rankedCombo-1,9));FX.buzz(18)
      FX.pop(rankedScoreVal,'+1');FX.kick(rankedScoreVal,'slam')
      FX.stamp(rankedCombo>=3?'combo ×'+rankedCombo:'trafione',how,rankedCombo>=3?'gold':'win',650)
      return
    }
    if(activeMode==='endless'){
      endlessStreak++
      const best=bestStreak(),record=endlessStreak>best&&endlessStreak>=3
      if(endlessStreak>best)localStorage.setItem(bestKey(),String(endlessStreak))
      if(record||endlessStreak===3||endlessStreak===5||endlessStreak%10===0){
        FX.sfx.milestone();FX.buzz([12,40,12,40,30])
        FX.stamp('seria '+endlessStreak,record?'nowy rekord':how,'gold',1400)
      }else{
        FX.sfx.hit(endlessStreak-1);FX.buzz([12,40,24])
        FX.stamp('trafione',how+(endlessStreak>1?' · seria '+endlessStreak:''),'win')
      }
      updateGtLabel()
      return
    }
    FX.sfx.milestone();FX.buzz([12,40,24])
    FX.stamp('trafione',how,'win',1400)
  }
  function breakStreak(){
    if(activeMode==='ranked'){rankedCombo=0;return}
    if(activeMode!=='endless')return
    const was=endlessStreak
    if(was>0)FX.sfx.lose()
    endlessStreak=0;updateGtLabel()
    return was
  }
  // Endless flows on by itself after a hit; any touch, scroll or key stops it.
  function cancelAutoNext(){clearTimeout(autoNextTimer);autoNextTimer=0;document.getElementById('next-btn').classList.remove('auto')}
  function armAutoNext(ms){
    cancelAutoNext()
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const b=document.getElementById('next-btn')
    void b.offsetWidth;b.classList.add('auto')
    autoNextTimer=setTimeout(()=>{autoNextTimer=0;if(b.classList.contains('show')&&activeMode==='endless'&&game.classList.contains('show'))b.click()},ms||3400)
  }
  document.addEventListener('pointerdown',e=>{if(autoNextTimer&&!e.target.closest('#next-btn'))cancelAutoNext()},{passive:true})
  document.addEventListener('keydown',e=>{
    const nb=document.getElementById('next-btn')
    if(e.key==='Enter'&&nb.classList.contains('show')&&document.activeElement!==input&&!e.target.closest('input,textarea,button,a')){e.preventDefault();nb.click();return}
    // the Enter that picked the answer bubbles up here too: it must not cancel the auto-next it just armed
    if(autoNextTimer&&e.target!==input)cancelAutoNext()
  })
  function endGame(type){
    solved=true;input.disabled=true;revealBtn.disabled=true
    giveupBtn.classList.remove('show')
    const broke=type==='correct'?(celebrateHit(),0):breakStreak()||0
    if(currentIsAudio){audioSnippetIdx=AUDIO_SNIPPETS.length-1;refreshAudioSegments();updateAudioLabel()}
    if(activeMode!=='ranked'){hintsUnlocked=true;document.getElementById('hint-tags').classList.remove('hidden');document.getElementById('hint-lock').textContent='';document.getElementById('hint-lock').classList.remove('ready')}
    if(type==='correct'){
      setFeedback('trafiłeś ✓','correct')
      if(activeMode==='ranked'){
        // Score was already updated from the server's verdict in checkGuess.
        recordGameResult('correct',revealCount)
        // Survival: freeze the per-song clock the instant they solve, so the
        // ~600ms transition can't wrongly time them out mid-fetch.
        if(RANKED_META[rankedMode].kind==='survival')clearInterval(rankedTimer)
        const sid=rankedSessionId
        setTimeout(()=>{if(rankedActive&&sid===rankedSessionId)fetchRankedRound(sid)},600)
        return
      }
      recordGameResult('correct',revealCount)
      answerReveal.innerHTML=buildRevealCard('zgadłeś ✓')
      answerReveal.classList.add('show')
      if(activeMode==='endless'){document.getElementById('next-btn').classList.add('show');armAutoNext(window.Arcade&&Arcade.active()?Arcade.autoNextMs():0)}
      showShareSection()
    }else if(type==='skip'){
      recordGameResult('giveup',revealCount)
      const sid=rankedSessionId
      setTimeout(()=>{if(rankedActive&&sid===rankedSessionId)fetchRankedRound(sid)},0)
      return
    }else{
      setFeedback(broke>=2?'poddałeś się · seria przerwana na '+broke+' (rekord: '+bestStreak()+')':'poddałeś się','wrong')
      answerReveal.innerHTML=buildRevealCard('to była')
      answerReveal.classList.add('show')
      recordGameResult('giveup',revealCount)
      if(activeMode==='endless')document.getElementById('next-btn').classList.add('show')
      if(window.Arcade&&Arcade.active())Arcade.gaveUp()
      showShareSection()
    }
    input.blur()
  }
  function fmtTimer(s){return Math.floor(s/60)+':'+(s%60<10?'0':'')+s%60}
  function startRankedTimer(){
    const meta=RANKED_META[rankedMode]
    rankedActive=true
    rankedScoreVal.textContent=rankedScore
    rankedModeLbl.textContent=meta.short
    rankedBar.classList.add('show')
    clearInterval(rankedTimer)
    const tick=()=>{
      if(!rankedActive)return
      rankedSecondsLeft=Math.max(0,Math.ceil((rankedDeadline-Date.now()-rankedOffset)/1000))
      rankedTimerEl.textContent=fmtTimer(rankedSecondsLeft)
      const warnAt=meta.kind==='survival'?5:10
      rankedTimerEl.classList.toggle('warn',rankedSecondsLeft<=warnAt)
      if(rankedSecondsLeft!==lastTickSec){
        lastTickSec=rankedSecondsLeft
        if(rankedSecondsLeft>0&&rankedSecondsLeft<=warnAt&&!document.hidden){FX.sfx.tick(rankedSecondsLeft<=3);FX.danger(rankedSecondsLeft+(10-warnAt))}
        else FX.danger(0)
      }
      if(rankedSecondsLeft<=0&&!guessPending)endRankedRound()
    }
    rankedTimer=setInterval(tick,200);tick()
  }
  function stopRankedTimer(){clearInterval(rankedTimer);FX.danger(0);rankedActive=false;rankedLoadSeq++;rankedBar.classList.remove('show')}
  let rankedChallenge=null,rankedChallengeInfo=null
  const reNameRow=document.getElementById('re-name-row'),reAcctRow=document.getElementById('re-acct-row'),reMsg=document.getElementById('re-msg')
  const reChBtn=document.getElementById('re-ch-btn'),reChLink=document.getElementById('re-ch-link'),reChUrl=document.getElementById('re-ch-url'),reVs=document.getElementById('re-vs')
  const rePlayAgain=document.getElementById('re-play-again')
  function guestName(){return reNameInput.value.trim()||localStorage.getItem('czs_last_username')||''}
  async function endRankedRound(){
    if(!rankedActive)return
    rankedActive=false;clearInterval(rankedTimer);rankedBar.classList.remove('show');FX.danger(0)
    recordGameResult('giveup',revealCount)
    const meta=RANKED_META[rankedMode]
    reEyebrow.textContent=(rankedChallenge?'wyzwanie':'rankingowy')+' · '+meta.label+' · '+(meta.kind==='survival'?'koniec gry':'koniec czasu')
    rollFinalScore(rankedScore)
    reNameInput.value=localStorage.getItem('czs_last_username')||'';reSubmitBtn.disabled=false
    reMsg.textContent='';reAcctRow.classList.remove('show');reAcctRow.innerHTML=''
    reChLink.classList.remove('show');reChBtn.disabled=false;reChBtn.style.display=''
    reVs.style.display='none';reVs.innerHTML=''
    const old=document.getElementById('re-vs-verdict');if(old)old.remove()
    rePlayAgain.innerHTML=rankedChallenge?'zagraj normalnie &#8594;':'zagraj ponownie &#8594;'
    reBoard.innerHTML=''
    rankedEnd.classList.add('show')
    showState('splash')
    if(rankedChallenge){
      reChBtn.style.display='none'
      if(CZS.me){reNameRow.style.display='none';await submitChallengeResult()}
      else{reNameRow.style.display='';renderChallengeBoard(rankedChallengeInfo);reNameInput.focus()}
      return
    }
    await loadLeaderboard(0,rankedMode,gameType==='audio'?'audio':'tekst')
    if(CZS.me){reNameRow.style.display='none';await submitRankedScore()}
    else{
      reNameRow.style.display=''
      reAcctRow.innerHTML='<span>chcesz mieć swój nick na stałe? <a href="#" id="re-login-link">załóż konto</a></span>'
      reAcctRow.classList.add('show')
      document.getElementById('re-login-link').addEventListener('click',e=>{
        e.preventDefault()
        CZS.openAuth('register','Po założeniu konta wynik zapisze się pod Twoim nickiem.').then(u=>{if(u&&!reSubmitBtn.disabled)submitRankedScore()})
      })
      reNameInput.focus()
    }
  }
  // The final score counts up; beating your own best for this mode gets a ribbon.
  let rollToken=0
  function rollFinalScore(score){
    const token=++rollToken,key='czs_pb_'+rankedMode+'_'+(gameType==='audio'?'audio':'tekst')
    const prev=Number(localStorage.getItem(key))||0,record=score>prev&&score>0
    if(record)localStorage.setItem(key,String(score))
    let pb=document.getElementById('re-pb')
    if(!pb){pb=document.createElement('div');pb.id='re-pb';reFinalScore.after(pb)}
    pb.className='re-pb';pb.textContent='';reFinalScore.classList.remove('record')
    const fmt=v=>v+'<span>'+rankedScoreNoun(v)+'</span>'
    FX.count(reFinalScore,score,null,v=>token===rollToken?fmt(v):reFinalScore.innerHTML).then(()=>{
      if(token!==rollToken)return
      reFinalScore.innerHTML=fmt(score)
      if(record){
        reFinalScore.classList.add('record');pb.className='re-pb new';pb.textContent=prev?'nowy rekord · było '+prev:'pierwszy rekord'
        FX.sfx.record();FX.buzz([12,40,12,40,30]);FX.impact(reFinalScore,'gold')
      }else if(prev)pb.textContent='twój rekord: '+prev
    })
  }
  async function loadLeaderboard(highlightScore,mode,gt){
    const m=mode||rankedMode
    const g=gt||(gameType==='audio'?'audio':'tekst')
    try{
      const r=await fetch('/api/leaderboard?mode='+encodeURIComponent(m)+'&gameType='+encodeURIComponent(g)+'&limit=20'),board=await r.json()
      if(!board.length){reBoard.innerHTML='<div class="re-empty">brak wyników</div>';return}
      const myName=CZS.me?CZS.me.username:null
      reBoard.innerHTML=board.map((e,i)=>{
        const hl=(myName&&e.verified&&e.name===myName)||(!myName&&highlightScore&&e.score===highlightScore)?'highlight':''
        const nm=e.verified?'<a class="plink" href="'+CZS.profileUrl(e.name)+'">'+esc(e.name)+'</a><span class="vbadge">✓</span>':esc(e.name)
        return '<div class="re-board-row '+hl+'"><span class="re-rank">#'+(i+1)+'</span><span class="re-bname">'+nm+'</span><span class="re-bscore">'+e.score+'</span><span class="re-bdate">'+e.date+'</span></div>'
      }).join('')
    }catch(e){reBoard.innerHTML='<div class="re-empty">błąd ładowania</div>'}
  }
  async function submitRankedScore(){
    if(!rankedSessionId)return
    reSubmitBtn.disabled=true;reMsg.textContent=''
    const body={sessionId:rankedSessionId}
    if(!CZS.me)body.name=reNameInput.value.trim()
    const r=await CZS.api('POST','/api/leaderboard',body)
    if(!r.ok){reSubmitBtn.disabled=false;reMsg.textContent=r.data.error||'Nie udało się zapisać wyniku';return}
    if(!CZS.me){try{localStorage.setItem('czs_last_username',r.data.name)}catch(e){console.warn('[username] save failed',e)}}
    reNameRow.style.display='none'
    reAcctRow.innerHTML='<span>zapisano jako <b>'+esc(r.data.name)+'</b>'+(r.data.best>r.data.score?' &middot; rekord: '+r.data.best:'')+'</span><span class="re-rankpill">#'+r.data.rank+'</span>'
    reAcctRow.classList.add('show')
    CZS.celebrate(r.data.achievements)
    await loadLeaderboard(rankedScore)
    loadSplashLeaderboard()
  }
  function renderChallengeBoard(d,myScore){
    if(!d){reBoard.innerHTML='';return}
    reBoard.innerHTML=(d.results||[]).map((e,i)=>'<div class="re-board-row'+(e.me?' highlight':'')+'"><span class="re-rank">#'+(i+1)+'</span><span class="re-bname">'
      +(e.verified?'<a class="plink" href="'+CZS.profileUrl(e.name)+'">'+esc(e.name)+'</a><span class="vbadge">✓</span>':esc(e.name))
      +'</span><span class="re-bscore">'+e.score+'</span></div>').join('')||'<div class="re-empty">brak wyników</div>'
    reVs.innerHTML='<div class="re-vs-side"><b>'+(myScore!=null?myScore:rankedScore)+'</b><span>ty</span></div><div class="re-vs-mid">VS</div><div class="re-vs-side"><b>'+d.creatorScore+'</b><span>'+esc(d.creator)+'</span></div>'
    reVs.style.display='flex'
  }
  async function submitChallengeResult(){
    reSubmitBtn.disabled=true;reMsg.textContent=''
    const body={sessionId:rankedSessionId}
    if(!CZS.me)body.name=reNameInput.value.trim()
    const r=await CZS.api('POST','/api/challenges/'+encodeURIComponent(rankedChallenge)+'/result',body)
    if(!r.ok){reSubmitBtn.disabled=false;reMsg.textContent=r.data.error||'Nie udało się zapisać';return}
    if(!CZS.me&&body.name){try{localStorage.setItem('czs_last_username',body.name)}catch(e){console.warn('[username] save failed',e)}}
    reNameRow.style.display='none'
    rankedChallengeInfo=r.data
    renderChallengeBoard(r.data,r.data.score)
    const v=document.createElement('div')
    v.id='re-vs-verdict'
    const tie=r.data.score===r.data.creatorScore
    v.className='re-vs-verdict '+(r.data.beatCreator?'win':tie?'':'lose')
    v.textContent=r.data.beatCreator?'wygrana! 🏆':tie?'remis':'tym razem przegrana'
    reVs.after(v)
    if(r.data.alreadySubmitted||r.data.counted===false)reMsg.textContent='liczy się tylko pierwsze podejście do wyzwania'
    if(r.data.beatCreator){FX.sfx.milestone();FX.buzz([12,40,12,40,30]);FX.stamp('wygrana','pobiłeś twórcę wyzwania','gold',1600)}
    CZS.celebrate(r.data.achievements)
  }
  reSubmitBtn.addEventListener('click',()=>{
    if(!reNameInput.value.trim()){reNameInput.focus();return}
    if(rankedChallenge)submitChallengeResult()
    else submitRankedScore()
  })
  reNameInput.addEventListener('keydown',e=>{if(e.key==='Enter')reSubmitBtn.click()})
  reChBtn.addEventListener('click',async()=>{
    if(!rankedSessionId)return
    const body={sessionId:rankedSessionId}
    if(!CZS.me){
      const n=guestName()
      if(!n){reMsg.textContent='wpisz swój nick powyżej, żeby wysłać wyzwanie';reNameRow.style.display='';reNameInput.focus();return}
      body.name=n
    }
    reChBtn.disabled=true;reMsg.textContent=''
    const r=await CZS.api('POST','/api/challenges',body)
    if(!r.ok){reChBtn.disabled=false;reMsg.textContent=r.data.error||'Nie udało się utworzyć wyzwania';return}
    const url=location.origin+'/c/'+r.data.code
    reChUrl.value=url;reChLink.classList.add('show');reChBtn.style.display='none'
    if(navigator.share&&/Mobi|Android/i.test(navigator.userAgent)){
      navigator.share({title:'Cotsozanuta — wyzwanie',text:'Pobij mój wynik: '+rankedScore+' '+rankedScoreNoun(rankedScore)+' ('+RANKED_META[rankedMode].label+')',url}).catch(()=>{})
    }
  })
  document.getElementById('re-ch-copy').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(reChUrl.value);CZS.toast('link skopiowany — wyślij go znajomym')}
    catch(e){reChUrl.select()}
  })
  rePlayAgain.addEventListener('click',()=>{
    rankedEnd.classList.remove('show')
    rankedChallenge=null;rankedChallengeInfo=null
    loadRanked()
  })

  // ─── CHALLENGE LINKS (/c/:code) ─────────────────────────────
  const challengeIntro=document.getElementById('challenge-intro')
  async function openChallengeIntro(code){
    const r=await CZS.api('GET','/api/challenges/'+encodeURIComponent(code))
    history.replaceState(null,'','/')
    if(!r.ok){CZS.toast(r.data.error||'Wyzwanie nie istnieje',3200);return}
    const d=r.data,meta=RANKED_META[d.mode]||RANKED_META.sprint60
    rankedChallengeInfo=d
    document.getElementById('ci-eyebrow').textContent='wyzwanie · '+meta.label+' · '+(d.gameType==='audio'?'audio':'tekst')
    document.getElementById('ci-title').textContent=d.creator+' rzuca Ci wyzwanie'
    document.getElementById('ci-score').textContent=d.creatorScore
    document.getElementById('ci-score-lbl').textContent=rankedScoreNoun(d.creatorScore)+' do pobicia'
    document.getElementById('ci-meta').innerHTML='Te same piosenki, w tej samej kolejności. <b>'+meta.desc+'</b>.<br>Liczy się tylko pierwsze podejście &middot; zagrało już '+d.players+' '+(d.players===1?'osoba':'osób')
    document.getElementById('ci-board').innerHTML=d.results.slice(0,5).map((e,i)=>'<div class="re-board-row'+(e.me?' highlight':'')+'"><span class="re-rank">#'+(i+1)+'</span><span class="re-bname">'+esc(e.name)+(e.verified?'<span class="vbadge">✓</span>':'')+'</span><span class="re-bscore">'+e.score+'</span></div>').join('')
    const accept=document.getElementById('ci-accept')
    const played=d.results.some(e=>e.me)
    accept.innerHTML=played?'zobacz wyniki':'przyjmij wyzwanie &#8594;'
    accept.onclick=()=>{
      challengeIntro.classList.remove('show')
      if(played)return
      gameType=d.gameType==='audio'?'audio':'lyrics'
      document.querySelectorAll('#type-switch button').forEach(b=>b.classList.toggle('active',b.dataset.type===gameType))
      rankedChallenge=d.code
      stopAudio();dateBar.classList.remove('show')
      loadRanked(d.mode)
    }
    challengeIntro.classList.add('show')
  }
  document.getElementById('ci-cancel').addEventListener('click',()=>{challengeIntro.classList.remove('show');rankedChallengeInfo=null})
  ;(function(){const m=location.pathname.match(/^\/c\/([a-z0-9]{4,16})\/?$/);if(m)openChallengeIntro(m[1])})()
  // PWA shortcuts / deep links: /?mode=daily|endless|ranked
  ;(function(){const m=new URLSearchParams(location.search).get('mode');if(m==='daily'||m==='endless'||m==='ranked'){history.replaceState(null,'',location.pathname);setTimeout(()=>startMode(m),0)}})()
  // Ranked reuses the endless endpoint with the session; audio mode adds &audio=1
  // so the server restricts the pool to songs with a Deezer preview.
  function rankedSongUrl(id){return '/api/game/endless?sessionId='+encodeURIComponent(id)+(gameType==='audio'?'&audio=1':'')}
  async function fetchRankedRound(sid){
    const seq=++rankedLoadSeq,sentAt=Date.now()
    const r=await CZS.api("GET",rankedSongUrl(sid))
    const receivedAt=Date.now()
    if(seq!==rankedLoadSeq||sid!==rankedSessionId||activeMode!=="ranked")return
    if(!r.ok){
      if(r.status===400&&rankedActive){if(typeof r.data?.score==='number')rankedScore=r.data.score;endRankedRound();return}
      showError(r.data?.error||"Nie udało się załadować rundy — spróbuj ponownie.");return
    }
    const d=r.data
    rankedRoundId=d.roundId;rankedDeadline=d.deadline;rankedOffset=Number.isFinite(d.serverReceivedAt)?((d.serverReceivedAt-sentAt)+(d.serverNow-receivedAt))/2:d.serverNow-receivedAt;rankedScore=d.score||0
    await startGame(d)
    if(seq===rankedLoadSeq&&sid===rankedSessionId)startRankedTimer()
  }
  async function loadRanked(mode){
    if(mode&&RANKED_META[mode])rankedMode=mode
    setActiveMode('ranked')
    stopRankedTimer()
    rankedSessionId=null;rankedRoundId=null;rankedScore=0
    const seq=rankedLoadSeq
    showState('loading');setFeedback('')
    // Start server-side session first, then fetch first song
    let sid=null
    try{
      const body={mode:rankedMode,gameType:gameType==='audio'?'audio':'tekst'}
      if(rankedChallenge)body.challenge=rankedChallenge
      const sr=await fetch('/api/ranked/start',{method:'POST',headers:{'Content-Type':'application/json','X-User-Id':CZS.uid()},body:JSON.stringify(body)})
      const sd=await sr.json()
      if(sd.sessionId)sid=sd.sessionId
      else if(sd.error){showError(sd.error);return}
    }catch(e){showError('Błąd serwera. Spróbuj ponownie.');return}
    if(!sid){showError('Błąd serwera. Spróbuj ponownie.');return}
    if(seq!==rankedLoadSeq||activeMode!=='ranked')return
    rankedSessionId=sid
    await fetchRankedRound(sid)
  }
  giveupBtn.addEventListener('click',async()=>{
    if(solved||guessPending||revealBtn.dataset.busy)return
    if(activeMode==='ranked'){
      guessPending=true
      const sid=rankedSessionId
      try {
        const r=await CZS.api('POST','/api/ranked/skip',{sessionId:sid,roundId:rankedRoundId,actionId:crypto.randomUUID()})
        if(!rankedActive||sid!==rankedSessionId)return
        if(r.data?.expired){endRankedRound();return}
        if(!r.ok){setFeedback(r.data?.error||'Nie udało się pominąć — spróbuj ponownie','wrong');return}
        if(RANKED_META[rankedMode].kind==='survival'){endRankedRound();return}
        endGame('skip');return
      } finally { guessPending=false }
    }
    if(activeMode==='daily'){dailyGiveUp();return}
    endGame('giveup')
  })
  document.getElementById('next-btn').addEventListener('click',()=>{cancelAutoNext();if(window.Arcade&&Arcade.active())return Arcade.next();gameType==='audio'?loadAudioEndless():loadEndless()})
  document.getElementById('audio-play-btn').addEventListener('click',()=>{
    if(_audioReady&&audioEl.src&&!audioEl.paused){
      audioEl.pause();stopAudioPoll();setAudioPlayingUI(false)
    }else{
      playAudioSnippet()
    }
  })
  document.getElementById('home-link').addEventListener('click',e=>{
    e.preventDefault()
    if(window.Arcade)Arcade.quit()
    rankedChallenge=null;rankedChallengeInfo=null
    stopRankedTimer()
    stopAudio()
    gameType='audio'
    document.querySelectorAll('.mode-bar-btn').forEach(b=>b.classList.remove('hidden'))
    document.querySelectorAll('#type-switch button').forEach(b=>b.classList.toggle('active',b.dataset.type==='audio'))
    dateBar.classList.remove('show')
    document.querySelectorAll('.mode-card,.mode-bar-btn').forEach(c=>c.classList.remove('active'))
    showState('splash')
  })
  document.getElementById('err-retry-btn').addEventListener('click',()=>{
    if(activeMode==='daily')loadDaily()
    else if(activeMode==='ranked'){if(rankedSessionId)fetchRankedRound(rankedSessionId);else loadRanked()}
    else gameType==='audio'?loadAudioEndless():loadEndless()
  })
  showState('splash')

  // ─── QUICKSTART MODAL ────────────────────────────────────
  const qsOverlay=document.getElementById('qs-overlay')
  const qsPanel=document.getElementById('qs-panel')

  function openQs(){
    qsPanel.style.display='flex'
    requestAnimationFrame(()=>{
      qsPanel.classList.add('open')
      qsOverlay.classList.add('show')
    })
    document.body.style.overflow='hidden'
  }
  function closeQs(){
    qsPanel.classList.remove('open')
    qsOverlay.classList.remove('show')
    document.body.style.overflow=''
    setTimeout(()=>{if(!qsPanel.classList.contains('open'))qsPanel.style.display='none'},280)
  }
  document.getElementById('howto-btn').addEventListener('click',openQs)
  document.getElementById('qs-close').addEventListener('click',closeQs)
  qsOverlay.addEventListener('click',closeQs)
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&qsPanel.classList.contains('open'))closeQs()})
  document.getElementById('qs-play-btn').addEventListener('click',()=>{closeQs();startMode('daily')})
  // Quickstart is available on demand; never interrupt the first game.

  // ─── SPLASH LEADERBOARD ───────────────────────────────────
  let splashLbMode='sprint60'
  let splashLbGt='tekst'
  let splashLbScope='all'
  const MONTHS_PL=['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień']
  let _slbSeq=0
  async function loadSplashLeaderboard(mode,gt){
    if(mode&&RANKED_META[mode])splashLbMode=mode
    if(gt)splashLbGt=gt
    const el=document.getElementById('slb-rows')
    if(!el)return
    const seq=++_slbSeq
    el.innerHTML='<div class="slb-empty">ładowanie…</div>'
    const q='mode='+encodeURIComponent(splashLbMode)+'&gameType='+encodeURIComponent(splashLbGt)+'&limit=10'
    try{
      let board
      const lbl=document.getElementById('slb-season-lbl')
      if(splashLbScope==='season'){
        const r=await fetch('/api/leaderboard/season?'+q),d=await r.json()
        board=d.board||[]
        const parts=(d.season||'').split('-')
        if(lbl)lbl.textContent=parts[1]?'sezon: '+MONTHS_PL[parseInt(parts[1])-1]+' '+parts[0]:''
      }else{
        const r=await fetch('/api/leaderboard?'+q)
        board=await r.json()
        if(lbl)lbl.textContent=''
      }
      if(seq!==_slbSeq)return
      if(!Array.isArray(board)||!board.length){
        el.innerHTML='<div class="slb-empty">'+(splashLbScope==='season'?'nowy sezon &mdash; zgarnij pierwsze miejsce!':'brak wyników &mdash; bądź pierwszy!')+'</div>'
        return
      }
      const medalClass=['gold','silver','bronze']
      el.innerHTML=board.slice(0,10).map((e,i)=>{
        const mc=i<3?' '+medalClass[i]:''
        const rankLabel=i===0?'&#x1F947;':i===1?'&#x1F948;':i===2?'&#x1F949;':'#'+(i+1)
        const nm=e.verified?'<a class="plink" href="'+CZS.profileUrl(e.name)+'">'+esc(e.name)+'</a><span class="vbadge" title="zarejestrowany gracz">✓</span>':esc(e.name)
        return '<div class="slb-row'+mc+'">'
          +'<span class="slb-rank">'+rankLabel+'</span>'
          +'<span class="slb-name">'+nm+'</span>'
          +'<span class="slb-score-wrap"><span class="slb-score">'+e.score+'</span><span class="slb-score-unit">pkt</span></span>'
          +'</div>'
      }).join('')
    }catch(e){
      if(seq===_slbSeq)el.innerHTML='<div class="slb-empty">błąd ładowania</div>'
    }
  }
  document.querySelectorAll('#slb-scope-tabs .slb-scope-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('#slb-scope-tabs .slb-scope-tab').forEach(t=>t.classList.toggle('active',t===tab))
      splashLbScope=tab.dataset.scope
      loadSplashLeaderboard()
    })
  })
  document.querySelectorAll('#slb-tabs .slb-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('#slb-tabs .slb-tab').forEach(t=>t.classList.toggle('active',t===tab))
      loadSplashLeaderboard(tab.dataset.mode)
    })
  })
  document.querySelectorAll('#slb-type-tabs .slb-type-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      document.querySelectorAll('#slb-type-tabs .slb-type-tab').forEach(t=>t.classList.toggle('active',t===tab))
      loadSplashLeaderboard(null,tab.dataset.gt)
    })
  })
  loadSplashLeaderboard()

  // ─── SPLASH ACCOUNT CARD ──────────────────────────────
  let _meProfile=null,_meProfileAt=0
  // ─── HERO WOW LAYER ──────────────────────────────────────
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const finePointer=window.matchMedia('(pointer: fine)').matches
  ;(function heroIntro(){
    const h1=document.getElementById('hero-title')
    if(!h1)return
    // split letters (keeps the <em> for "otso")
    let i=0
    const split=(node)=>{
      for(const ch of Array.from(node.childNodes)){
        if(ch.nodeType===3){
          const frag=document.createDocumentFragment()
          for(const c of ch.textContent){
            const sp=document.createElement('span');sp.className='hl';sp.textContent=c===' '?'\u00a0':c // inline-block would swallow a plain space
            sp.style.setProperty('--i',i++);sp.style.setProperty('--r',((i%3)-1)*6+'deg')
            frag.appendChild(sp)
          }
          node.replaceChild(frag,ch)
        }else split(ch)
      }
    }
    split(h1)
    let seen=false;try{seen=sessionStorage.getItem('czs_intro')==='1';sessionStorage.setItem('czs_intro','1')}catch(e){}
    if(!seen&&!reduceMotion){
      h1.classList.add('intro')
      setTimeout(()=>{splash.classList.add('landed');setTimeout(()=>splash.classList.remove('landed'),950)},120+i*42+380)
    }
    // occasional RGB split on "otso"
    const em=h1.querySelector('em')
    if(em&&!reduceMotion)setInterval(()=>{
      if(splash.style.display==='none'||document.hidden)return
      em.classList.remove('glitch');void em.offsetWidth;em.classList.add('glitch')
    },5200)
  })()
  ;(function heroEq(){
    const eq=document.getElementById('hero-eq')
    if(!eq)return
    let h=''
    const n=window.innerWidth<520?34:56
    for(let k=0;k<n;k++){
      const mid=1-Math.abs(k-n/2)/(n/2)            // taller in the middle
      const hh=(0.35+Math.random()*0.65)*(0.45+mid*0.55)
      h+='<i style="--h:'+hh.toFixed(2)+';--d:'+(0.45+Math.random()*0.8).toFixed(2)+'s;--dl:-'+(Math.random()*1.5).toFixed(2)+'s"></i>'
    }
    eq.innerHTML=h
    // bars speed up while hovering a mode
    document.querySelectorAll('.mode-card,#duel-card').forEach(c=>{
      c.addEventListener('mouseenter',()=>splash.classList.add('boost'))
      c.addEventListener('mouseleave',()=>splash.classList.remove('boost'))
    })
  })()
  // Real album art behind the logo: three slow rows, black-and-red, poster style.
  ;(function coverWall(){
    const wall=document.getElementById('cover-wall')
    if(!wall||(navigator.connection&&navigator.connection.saveData))return
    setTimeout(async()=>{
      try{
        const r=await fetch('/api/discography');if(!r.ok)return
        const data=await r.json();const seen=new Set(),covers=[]
        for(const a of (Array.isArray(data)?data:[])){
          const list=[a.albumCover,...(a.songs||[]).map(x=>x.cover)]
          for(const c of list){if(c&&/^https:\/\//.test(c)&&!seen.has(c)){seen.add(c);covers.push(c)}if(covers.length>=14)break}
          if(covers.length>=14)break
        }
        if(covers.length<6)return
        const rows=[0,1,2].map(k=>{
          const list=covers.slice(k*3).concat(covers.slice(0,k*3))
          const one=list.map(c=>'<img '+coverAttrs(c)+' alt="" loading="lazy">').join('')
          return '<div class="cw-row'+(k===1?' rev':'')+'"><div class="cw-track">'+one+one+'</div></div>'
        })
        wall.innerHTML=rows.join('')
        wall.querySelectorAll('img').forEach(i=>i.addEventListener('error',()=>{i.style.visibility='hidden'},{once:true}))
        requestAnimationFrame(()=>{wall.classList.add('show');document.getElementById('splash').classList.add('has-wall')})
        // Stop the scroll when nobody can see it: off screen, in a game, or tab hidden.
        const sync=()=>wall.classList.toggle('paused',document.hidden||!wallSeen||document.body.classList.contains('in-game'))
        let wallSeen=true
        if('IntersectionObserver' in window)new IntersectionObserver(e=>{wallSeen=e[0].isIntersecting;sync()}).observe(wall)
        document.addEventListener('visibilitychange',sync)
        new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']})
      }catch(e){/* decorative only */}
    },250)
  })()
  ;(function heroMarquee(){
    const a=document.getElementById('hm-a'),b=document.getElementById('hm-b')
    if(!a||!b)return
    const fill=(names)=>{
      const row=(list)=>{const one=list.map((w,k)=>'<span'+(k%3===1?' class="s"':'')+'>'+esc(w)+'</span>').join('');return one+one}
      a.innerHTML=row(names)
      b.innerHTML=row(names.slice().reverse())
    }
    fill(['otsochodzi','zgadnij','tekst','audio','1 vs 1','rap','dzienny','ranking'])
    fetch('/api/albums').then(r=>r.ok?r.json():null).then(list=>{
      const names=(Array.isArray(list)?list:[]).map(x=>x&&x.name).filter(Boolean).slice(0,10)
      if(names.length>=3)fill(names)
    }).catch(()=>{})
  })()
  // live line: today's guesses + countdown to Warsaw midnight
  var _heroLiveAt=0,_heroCount=null,_cdTimer=0,_dailyMidnight=0 // var: renderAccountCard may call heroLive() before this line runs
  function heroLive(){
    const el=document.getElementById('hero-live')
    if(!el)return
    const draw=()=>{
      if(splash.style.display==='none'){clearInterval(_cdTimer);_cdTimer=0;return}
      const now=new Date();if(_dailyMidnight<=now.getTime())_dailyMidnight=CZSCalendar.nextMidnight(now);const next=_dailyMidnight
      const t=Math.max(0,Math.floor((next-now.getTime())/1000))
      const cd=String(Math.floor(t/3600)).padStart(2,'0')+':'+String(Math.floor(t%3600/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
      const c=_heroCount
      const left=c==null?'':(c.correct>0
        ?'<span class="live-dot"></span><span><b>'+c.correct.toLocaleString('pl-PL')+'</b> '+(c.correct===1?'osoba zgadła':(c.correct%10>=2&&c.correct%10<=4&&(c.correct%100<12||c.correct%100>14))?'osoby zgadły':'osób zgadło')+' dzisiejszą</span><span class="sep">/</span>'
        :'<span class="live-dot"></span><span>nikt jeszcze nie zgadł dzisiejszej</span><span class="sep">/</span>')
      el.innerHTML=left+'<span>nowa piosenka za <span class="cd">'+cd+'</span></span>'
      el.classList.add('show')
    }
    if(!_cdTimer)_cdTimer=setInterval(draw,1000)
    draw()
    if(Date.now()-_heroLiveAt<60000)return
    _heroLiveAt=Date.now()
    fetch('/api/daily-stats/'+CZSCalendar.dayKey()).then(r=>r.ok?r.json():null).then(d=>{
      if(d){_heroCount={correct:d.correctCount||0,total:d.total||0};draw()}
    }).catch(()=>{})
  }
  ;(function heroPointer(){
    if(!finePointer||reduceMotion)return
    document.querySelectorAll('.mode-card').forEach(card=>{
      card.classList.add('tilt')
      card.addEventListener('pointermove',e=>{
        const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height
        card.style.setProperty('--mx',(x*100).toFixed(1)+'%');card.style.setProperty('--my',(y*100).toFixed(1)+'%')
        card.style.setProperty('--ry',((x-.5)*10).toFixed(2)+'deg');card.style.setProperty('--rx',((.5-y)*8).toFixed(2)+'deg')
      })
      card.addEventListener('pointerleave',()=>{card.style.setProperty('--rx','0deg');card.style.setProperty('--ry','0deg')})
    })
    // soft red glow trailing the cursor, home screen only
    const glow=document.getElementById('cursor-glow')
    let tx=innerWidth/2,ty=innerHeight/3,cx=tx,cy=ty,raf=0
    const step=()=>{
      cx+=(tx-cx)*0.12;cy+=(ty-cy)*0.12
      glow.style.transform='translate3d('+cx.toFixed(1)+'px,'+cy.toFixed(1)+'px,0)'
      raf=(Math.abs(tx-cx)+Math.abs(ty-cy)>0.5)?requestAnimationFrame(step):0
    }
    window.addEventListener('pointermove',e=>{
      tx=e.clientX;ty=e.clientY
      document.body.classList.toggle('glow-on',splash.style.display!=='none')
      if(!raf)raf=requestAnimationFrame(step)
    },{passive:true})
  })()

  // 1v1 live counter on the home screen (doesn't count you as present).
  var _duelLiveAt=0 // var: renderAccountCard can run before this line
  async function refreshDuelLive(){
    const el=document.getElementById('dc-live')
    if(!el||splash.style.display==='none'||document.hidden)return
    if(Date.now()-_duelLiveAt<15000)return
    _duelLiveAt=Date.now()
    const r=await CZS.api('GET','/api/duels/stats')
    if(!r.ok)return
    const w=r.data.waiting.tekst+r.data.waiting.audio,on=r.data.online
    el.classList.toggle('show',on>0)
    el.classList.toggle('hot',w>0)
    el.innerHTML='<i></i>'+(w>0?(w===1?'ktoś czeka':w+' czeka'):on+' online')
  }
  setInterval(refreshDuelLive,20000)
  async function renderAccountCard(){
    refreshDuelLive()
    heroLive()
    const el=document.getElementById('splash-account')
    if(!el)return
    await CZS.ready
    if(!CZS.me){
      el.innerHTML='<div class="sa-card guest"><div class="sa-main"><div class="sa-eyebrow">konto</div>'
        +'<div class="sa-title">Graj o coś więcej</div>'
        +'<div class="sa-sub">Ranking dnia, ligi, historia pojedynków, odznaki i seria.</div></div>'
        +'<div class="sa-actions"><button class="sa-btn primary" id="sa-register">załóż konto</button><button class="sa-btn" id="sa-login">zaloguj</button></div></div>'
      document.getElementById('sa-register').addEventListener('click',()=>CZS.openAuth('register'))
      document.getElementById('sa-login').addEventListener('click',()=>CZS.openAuth('login'))
      return
    }
    const name=CZS.me.username
    if(!_meProfile||_meProfile.username!==name||Date.now()-_meProfileAt>30000){
      const r=await CZS.api('GET','/api/users/'+encodeURIComponent(name))
      if(r.ok){_meProfile=r.data;_meProfileAt=Date.now()}
    }
    if(!CZS.me||CZS.me.username!==name)return
    const p=_meProfile&&_meProfile.username===name?_meProfile:null
    const wins=p?p.daily.tekst.wins+p.daily.audio.wins:0
    const ach=p?p.achievements.filter(a=>a.unlockedAt).length:0
    el.innerHTML='<div class="sa-card"><div class="sa-main"><div class="sa-eyebrow">twoje konto</div>'
      +'<div class="sa-title"><a href="'+CZS.profileUrl(name)+'">'+esc(name)+'</a></div>'
      +'<div class="sa-sub">'+(p&&p.streak.current?'seria trwa &mdash; nie przerwij jej dziś':'zagraj dzienną i zacznij serię')+'</div></div>'
      +'<div class="sa-kpis"><div class="sa-kpi"><b>'+(p?p.streak.current:0)+'</b><span>seria 🔥</span></div>'
      +'<div class="sa-kpi"><b>'+wins+'</b><span>dziennych</span></div>'
      +'<div class="sa-kpi"><b>'+ach+'</b><span>odznak</span></div></div>'
      +'<div class="sa-actions"><a class="sa-link" href="'+CZS.profileUrl(name)+'">profil &#8594;</a><a class="sa-link" href="/ligi">ligi &#8594;</a></div></div>'
  }
  CZS.onAuth(()=>{
    _meProfile=null;_serverDaily=null
    if(splash.style.display!=='none')renderAccountCard()
    loadSplashLeaderboard()
    if(activeMode==='daily'&&solved)showDailyRank()
  })

  // ─── PLAYER STATS ─────────────────────────────────────
  // Stats are kept per game category: "lyrics" (tekst) and "audio".
  // (STATS_KEY / statsCategory declared earlier — see comment near userId.)
  function migrateLegacyStats(){
    try{
      const raw=localStorage.getItem(STATS_KEY)
      if(!raw)return
      const parsed=JSON.parse(raw)
      if(parsed&&typeof parsed==='object'&&!parsed.lyrics&&!parsed.audio&&typeof parsed.gamesPlayed==='number'){
        localStorage.setItem(STATS_KEY,JSON.stringify({lyrics:parsed,audio:emptyStats()}))
      }
    }catch(e){console.warn('[stats] migrate legacy failed',e)}
  }
  function emptyStats(){return{gamesPlayed:0,gamesWon:0,gamesGivenUp:0,currentStreak:0,maxStreak:0,lastWinDate:null,totalWordsToWin:0,dist:{}}}
  function getStats(category){
    migrateLegacyStats()
    try{
      const s=JSON.parse(localStorage.getItem(STATS_KEY))
      if(s&&typeof s==='object'){
        const cat=s[category]
        if(cat&&typeof cat==='object')return{...emptyStats(),...cat}
      }
    }catch(e){console.warn('[stats] get failed',e)}
    return emptyStats()
  }
  function saveStats(category,s){try{const all=getAllStats();all[category]=s;localStorage.setItem(STATS_KEY,JSON.stringify(all))}catch(e){console.warn('[stats] save failed',e)}}
  function getAllStats(){
    migrateLegacyStats()
    try{const s=JSON.parse(localStorage.getItem(STATS_KEY));if(s&&typeof s==='object')return{lyrics:emptyStats(),audio:emptyStats(),...s}}catch(e){console.warn('[stats] getAll failed',e)}
    return{lyrics:emptyStats(),audio:emptyStats()}
  }
  function recordGameResult(outcome,wordsRevealed){
    const durationMs=gameStartTime?Date.now()-gameStartTime:0
    const mode=activeMode==='daily'?'daily':activeMode==='ranked'?'ranked':currentIsAudio?'audio':'endless'
    // Server-side recording (fire-and-forget)
    fetch('/api/game/result',{
      method:'POST',
      headers:{'Content-Type':'application/json','X-User-Id':CZS.uid()},
      body:JSON.stringify({mode,rankedMode:activeMode==='ranked'?rankedMode:null,outcome,wordsRevealed:revealCount,durationMs})
    }).catch(e=>console.warn('[game] result POST failed',e))
    // Local stats (client-side)
    if(activeMode==='ranked')return
    const category=currentIsAudio?'audio':'lyrics'
    const st=getStats(category),today=fmtISO(new Date()),yesterday=CZSCalendar.shiftDay(today,-1)
    st.gamesPlayed++
    if(outcome==='correct'){
      st.gamesWon++
      const wv=Math.max(1,wordsRevealed+1)
      st.totalWordsToWin+=wv
      if(st.lastWinDate!==today){
        st.currentStreak=st.lastWinDate===yesterday?st.currentStreak+1:1
        st.maxStreak=Math.max(st.maxStreak,st.currentStreak)
        st.lastWinDate=today
      }
      const key=wv>=15?'15+':String(wv)
      st.dist[key]=(st.dist[key]||0)+1
    }else{
      st.gamesGivenUp++
    }
    saveStats(category,st)
  }
  function renderStats(){
    const panel=document.getElementById('splash-stats')
    if(!panel)return
    const all=getAllStats()
    const hasAny=all.lyrics.gamesPlayed+all.audio.gamesPlayed
    if(!hasAny){panel.innerHTML='';return}
    const st=getStats(statsCategory)
    const winRate=st.gamesPlayed?Math.round(st.gamesWon/st.gamesPlayed*100):0
    const avgWords=st.gamesWon>0?(st.totalWordsToWin/st.gamesWon).toFixed(1):'—'
    const isAudio=statsCategory==='audio'
    const allKeys=[]
    for(let i=1;i<=14;i++){if(st.dist[String(i)])allKeys.push(String(i))}
    if(st.dist['15+'])allKeys.push('15+')
    const maxCount=allKeys.reduce((m,k)=>Math.max(m,st.dist[k]||0),1)
    const pw=n=>isAudio?(n===1?'fragment':n<5?'fragmenty':'fragmentów'):(n===1?'słowo':n<5?'słowa':'słów')
    const distHtml=allKeys.map(k=>{
      const cnt=st.dist[k]||0,pct=Math.round(cnt/maxCount*100)
      const isPlus=k==='15+',n=isPlus?15:parseInt(k)
      const lbl=isPlus?('15+ '+(isAudio?'fragmentów':'słów')):(n+' '+pw(n))
      return'<div class="ss-dist-row"><div class="ss-dist-lbl">'+lbl+'</div><div class="ss-dist-track"><div class="ss-dist-fill" style="width:0%" data-w="'+pct+'"></div></div><div class="ss-dist-count">'+cnt+'</div></div>'
    }).join('')
    panel.innerHTML=
      '<div class="ss-header">'
        +'<span class="ss-title">&#9632;&nbsp; twoje statystyki</span>'
        +'<button id="stats-reset-btn" class="ss-reset-btn">usuń</button>'
      +'</div>'
      +'<div class="ss-cat-tabs" role="group" aria-label="Kategoria statystyk">'
        +'<button class="ss-cat-tab'+(statsCategory==='lyrics'?' active':'')+'" data-cat="lyrics">tekst</button>'
        +'<button class="ss-cat-tab'+(statsCategory==='audio'?' active':'')+'" data-cat="audio">audio</button>'
      +'</div>'
      +'<div class="slb-divider"></div>'
      +'<div class="ss-kpis">'
        +'<div class="ss-kpi"><div class="ss-kpi-val accent">'+winRate+'%</div><div class="ss-kpi-lbl">winrate</div></div>'
        +'<div class="ss-kpi"><div class="ss-kpi-val">'+st.gamesPlayed+'</div><div class="ss-kpi-lbl">rozegrane</div></div>'
        +'<div class="ss-kpi"><div class="ss-kpi-val">'+st.currentStreak+'</div><div class="ss-kpi-lbl">seria 🔥</div></div>'
        +'<div class="ss-kpi"><div class="ss-kpi-val">'+avgWords+'</div><div class="ss-kpi-lbl">śr. '+(isAudio?'fragmentów':'słów')+'</div></div>'
      +'</div>'
      +(distHtml?'<div class="ss-dist-title">'+(isAudio?'fragmenty do trafienia':'słowa do trafienia')+'</div><div class="ss-dist-rows">'+distHtml+'</div>':'')
    requestAnimationFrame(()=>panel.querySelectorAll('.ss-dist-fill').forEach(b=>b.style.width=b.dataset.w+'%'))
    document.getElementById('stats-reset-btn').addEventListener('click',function(){
      if(this.dataset.confirm==='1'){
        const all=getAllStats();all[statsCategory]=emptyStats();localStorage.setItem(STATS_KEY,JSON.stringify(all))
        renderStats()
      }else{
        this.dataset.confirm='1'
        this.textContent='na pewno?'
        const self=this
        setTimeout(()=>{if(self.dataset.confirm==='1'){self.dataset.confirm='';self.textContent='usuń'}},3000)
      }
    })
    panel.querySelectorAll('.ss-cat-tab').forEach(tab=>{
      tab.addEventListener('click',()=>{
        statsCategory=tab.dataset.cat
        renderStats()
      })
    })
  }

  // ─── CALENDAR MODAL ───────────────────────────────────
  let calYear=new Date().getFullYear(),calMonth=new Date().getMonth()
  const CAL_MONTHS=['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień']
  // Server-side history (logged in) merged with this browser's local copy.
  let _serverDaily=null
  async function fetchServerDaily(){
    if(!CZS.me){_serverDaily=null;return}
    const r=await CZS.api('GET','/api/daily/history')
    _serverDaily=r.ok&&Array.isArray(r.data)?r.data:null
  }
  const OUTCOME_RANK={'correct':3,'giveup':2,'in-progress':1}
  function localDailyDate(k){return k.startsWith('daily_audio_')?k.slice(12):k.slice(6)}
  function getDailyHistory(){
    const h={}
    const put=(date,o)=>{if(!o)return;if(!h[date]||(OUTCOME_RANK[o]||0)>(OUTCOME_RANK[h[date]]||0))h[date]=o}
    try{
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i)
        if(!k||!k.startsWith('daily_'))continue
        try{const d=JSON.parse(localStorage.getItem(k));if(d&&d.outcome)put(localDailyDate(k),d.outcome)}catch(e){console.warn('[daily] parse entry failed',e)}
      }
    }catch(e){console.warn('[daily] iterate history failed',e)}
    if(_serverDaily)for(const e of _serverDaily)put(e.date,e.outcome)
    return h
  }
  function calcDailyStreaks(h){
    const correct=new Set(Object.entries(h).filter(([,v])=>v==='correct').map(([k])=>k))
    let cur=0
    let sd=CZSCalendar.dayKey()
    if(!correct.has(sd))sd=CZSCalendar.shiftDay(sd,-1)
    while(correct.has(sd)){cur++;sd=CZSCalendar.shiftDay(sd,-1)}
    const sorted=[...correct].sort()
    let best=0,run=0
    for(let i=0;i<sorted.length;i++){
      run=i===0?1:((new Date(sorted[i])-new Date(sorted[i-1]))/86400000===1?run+1:1)
      if(run>best)best=run
    }
    return{cur,best}
  }
  function renderCal(){
    const h=getDailyHistory()
    const today=fmtISO(new Date())
    document.getElementById('cal-month-lbl').textContent=CAL_MONTHS[calMonth]+' '+calYear
    const now=new Date()
    document.getElementById('cal-next').disabled=calYear===now.getFullYear()&&calMonth===now.getMonth()
    const firstDow=new Date(calYear,calMonth,1).getDay()
    const startOffset=firstDow===0?6:firstDow-1
    const daysInMonth=new Date(calYear,calMonth+1,0).getDate()
    let html=''
    for(let i=0;i<startOffset;i++)html+='<div class="cal-day"></div>'
    for(let day=1;day<=daysInMonth;day++){
      const ds=calYear+'-'+String(calMonth+1).padStart(2,'0')+'-'+String(day).padStart(2,'0')
      const isToday=ds===today,isFuture=ds>today
      const outcome=h[ds]
      let dotCls=''
      if(!isFuture){
        if(outcome==='correct')dotCls='correct'
        else if(outcome==='giveup')dotCls='giveup'
        else if(outcome==='in-progress')dotCls='progress'
        else dotCls='empty'
      }
      html+='<div class="cal-day'+(isToday?' today':'')+'"><span class="cal-day-num">'+day+'</span>'+(isFuture?'':'<div class="cal-dot '+dotCls+'"></div>')+'</div>'
    }
    document.getElementById('cal-grid').innerHTML=html
    const{cur,best}=calcDailyStreaks(h)
    document.getElementById('cal-streak-cur').textContent=cur
    document.getElementById('cal-streak-best').textContent=best
  }
  function openCal(){
    calYear=new Date().getFullYear();calMonth=new Date().getMonth()
    renderCal()
    if(CZS.me)fetchServerDaily().then(()=>{renderCal();if(_calActiveTab==='history')renderHistory(_histFilter)})
    const panel=document.getElementById('cal-panel')
    panel.style.display='flex'
    requestAnimationFrame(()=>{
      panel.classList.add('open')
      document.getElementById('cal-overlay').classList.add('show')
    })
    document.body.style.overflow='hidden'
  }
  function closeCal(){
    const panel=document.getElementById('cal-panel')
    panel.classList.remove('open')
    document.getElementById('cal-overlay').classList.remove('show')
    document.body.style.overflow=''
    setTimeout(()=>{if(!panel.classList.contains('open'))panel.style.display='none'},220)
  }
  document.getElementById('cal-btn').addEventListener('click',openCal)
  document.getElementById('cal-close').addEventListener('click',closeCal)
  document.getElementById('cal-overlay').addEventListener('click',closeCal)
  document.getElementById('cal-prev').addEventListener('click',()=>{
    calMonth--;if(calMonth<0){calMonth=11;calYear--};renderCal()
  })
  document.getElementById('cal-next').addEventListener('click',()=>{
    const now=new Date()
    if(calYear<now.getFullYear()||(calYear===now.getFullYear()&&calMonth<now.getMonth())){
      calMonth++;if(calMonth>11){calMonth=0;calYear++};renderCal()
    }
  })
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.getElementById('cal-panel').classList.contains('open'))closeCal()})

  /* ══════════════════════════════════════════════════════════
   *  CAL TABS — Kalendarz / Historia
   * ══════════════════════════════════════════════════════════ */
  let _calActiveTab='calendar'
  function switchCalTab(tab){
    _calActiveTab=tab
    document.querySelectorAll('.cal-tab-btn').forEach(b=>{
      b.classList.toggle('active',b.dataset.tab===tab)
    })
    const calBody=document.querySelector('.cal-body')
    const histPanel=document.getElementById('cal-tab-history')
    if(tab==='calendar'){
      calBody.style.display='';histPanel.style.display='none'
    }else{
      calBody.style.display='none';histPanel.style.display='flex'
      renderHistory(_histFilter)
    }
  }
  document.querySelectorAll('.cal-tab-btn').forEach(btn=>{
    btn.addEventListener('click',()=>switchCalTab(btn.dataset.tab))
  })

  /* ══════════════════════════════════════════════════════════
   *  HISTORY TAB
   * ══════════════════════════════════════════════════════════ */
  let _histFilter='all'
  function getAllDailyHistory(){
    const entries=[]
    try{
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i)
        if(!k||!k.startsWith('daily_'))continue
        const date=localDailyDate(k)
        try{
          const d=JSON.parse(localStorage.getItem(k))
          if(d)entries.push({date,type:k.startsWith('daily_audio_')?'audio':'tekst',outcome:d.outcome||'in-progress',songTitle:d.songTitle||null,revealCount:d.revealCount||0})
        }catch(e){console.warn('[daily] parse entry failed',e)}
      }
    }catch(e){console.warn('[daily] iterate history failed',e)}
    if(_serverDaily){
      const seen=new Set(entries.map(e=>e.date+'|'+e.type))
      for(const e of _serverDaily)if(!seen.has(e.date+'|'+e.type))entries.push({date:e.date,type:e.type,outcome:e.outcome,songTitle:null,revealCount:Math.max(0,e.words-1)})
    }
    return entries.sort((a,b)=>b.date.localeCompare(a.date))
  }
  function renderHistory(filter){
    const all=getAllDailyHistory()
    const items=filter==='all'?all:all.filter(e=>e.outcome===filter)
    const list=document.getElementById('hist-list')
    if(!items.length){
      list.innerHTML='<div class="hist-empty">'+(filter==='all'?'Brak historii rozgrywek':'Brak pasujących wyników')+'</div>'
      return
    }
    list.innerHTML=items.map(e=>{
      const [y,m,d]=e.date.split('-')
      const dateStr=d+'.'+m+'.'+y
      const icon=e.outcome==='correct'?'✅':e.outcome==='giveup'?'❌':'⏳'
      const wordsStr=e.revealCount>0?e.revealCount+' sł.':''
      return '<div class="hist-item">'+
        '<span class="hist-date">'+dateStr+'</span>'+
        '<span class="hist-song">'+(e.songTitle?esc(e.songTitle):'—')+(e.type==='audio'?' &#9835;':'')+'</span>'+
        '<span class="hist-words">'+wordsStr+'</span>'+
        '<span class="hist-outcome">'+icon+'</span>'+
      '</div>'
    }).join('')
  }
  document.querySelectorAll('.hist-filter-btn').forEach(btn=>{
    btn.addEventListener('click',()=>{
      _histFilter=btn.dataset.filter
      document.querySelectorAll('.hist-filter-btn').forEach(b=>b.classList.toggle('active',b===btn))
      renderHistory(_histFilter)
    })
  })
  document.getElementById('hist-export-btn').addEventListener('click',()=>{
    const all=getAllDailyHistory()
    const blob=new Blob([JSON.stringify(all,null,2)],{type:'application/json'})
    const url=URL.createObjectURL(blob)
    const a=document.createElement('a')
    a.href=url;a.download='cotsozanuta-historia.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),3000)
  })

  /* ══════════════════════════════════════════════════════════
   *  SHARE SECTION — countdown, streak badge, text/image
   * ══════════════════════════════════════════════════════════ */
  let _countdownTimer=null
  function startDailyCountdown(){
    const el=document.getElementById('share-countdown')
    if(!el)return
    clearInterval(_countdownTimer)
    function tick(){
      const now=new Date()
      const midnight=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1))
      const diff=Math.max(0,Math.floor((midnight-now)/1000))
      const hh=String(Math.floor(diff/3600)).padStart(2,'0')
      const mm=String(Math.floor((diff%3600)/60)).padStart(2,'0')
      const ss=String(diff%60).padStart(2,'0')
      el.innerHTML='następna piosenka za <b>'+hh+':'+mm+':'+ss+'</b>'
    }
    tick()
    _countdownTimer=setInterval(tick,1000)
  }
  function stopDailyCountdown(){clearInterval(_countdownTimer);_countdownTimer=null}

  function generateShareText(mode,date,wordsRevealed,won,streak,isAudio){
    const dateStr=(()=>{try{const[y,m,d]=date.split('-');return d+'.'+m+'.'+y}catch(e){return date}})()
    const modeLabel=mode==='daily'?(isAudio?'Dzienny Audio':'Dzienny'):mode==='endless'?'Niekończący':'Rankingowy'
    const wStr=isAudio?(wordsRevealed===1?'fragment':wordsRevealed<5?'fragmenty':'fragmentów'):(wordsRevealed===1?'słowem':wordsRevealed<5?'słowach':'słowach')
    const resultLine=won?'✅ Odgadnięto w '+wordsRevealed+' '+wStr:'❌ Poddano po '+wordsRevealed+' '+(isAudio?(wordsRevealed<5?'fragmentach':'fragmentach'):'słowach')
    const squares=[]
    for(let i=0;i<Math.max(1,wordsRevealed-1);i++)squares.push('⬛')
    squares.push(won?'🟩':'🟥')
    const streakLine=streak>1?'\n🔥 Seria: '+streak+' dni':''
    return 'COTSOZANUTA 🎵\n📅 '+dateStr+' | Tryb: '+modeLabel+'\n'+resultLine+streakLine+'\n'+squares.join('')+'\ncotsozanuta.pl'
  }

  async function generateShareImage(mode,date,wordsRevealed,won,cover,streak,isAudio){
    const SIZE=1080
    const canvas=document.createElement('canvas')
    canvas.width=SIZE;canvas.height=SIZE
    const ctx=canvas.getContext('2d')

    // Background
    ctx.fillStyle='#060404'
    ctx.fillRect(0,0,SIZE,SIZE)

    // Blurred cover art
    if(cover){
      try{
        await new Promise((res,rej)=>{
          const img=new Image();img.crossOrigin='anonymous'
          img.onload=()=>{
            ctx.save()
            ctx.globalAlpha=0.18
            ctx.filter='blur(40px)'
            ctx.drawImage(img,-80,-80,SIZE+160,SIZE+160)
            ctx.filter='none'
            ctx.globalAlpha=1
            ctx.restore()
            res()
          }
          img.onerror=res
          img.src=cover
        })
      }catch(e){console.warn('[share] cover image load failed',e)}
    }

    // Dark overlay
    ctx.fillStyle='rgba(6,4,4,0.7)'
    ctx.fillRect(0,0,SIZE,SIZE)

    // Red accent bar
    ctx.fillStyle='#e31c12'
    ctx.fillRect(0,SIZE-8,SIZE,8)
    ctx.fillRect(0,0,SIZE,6)

    // Load fonts
    try{await document.fonts.load("bold 72px 'Anton'")}catch(e){console.warn('[share] font load failed',e)}

    // Title
    ctx.font="bold 72px 'Anton', sans-serif"
    ctx.fillStyle='#f2e9e4'
    ctx.letterSpacing='8px'
    ctx.textAlign='center'
    ctx.textBaseline='alphabetic'
    ctx.fillText('COTSOZANUTA',SIZE/2,160)

    // Divider
    ctx.fillStyle='rgba(227,28,18,0.4)'
    ctx.fillRect(SIZE/2-200,185,400,2)

    // Mode + Date
    ctx.font="500 32px 'Barlow Condensed', sans-serif"
    ctx.fillStyle='rgba(242,233,228,0.5)'
    ctx.letterSpacing='4px'
    const modeLabel=mode==='daily'?'DZIENNY':mode==='endless'?'NIEKOŃCZĄCY':'RANKINGOWY'
    const dateStr=(()=>{try{const[y,m,d]=date.split('-');return d+'.'+m+'.'+y}catch(e){return date}})()
    ctx.fillText(modeLabel+' · '+dateStr,SIZE/2,240)

    // Result
    ctx.font="bold 96px 'Anton', sans-serif"
    ctx.fillStyle=won?'#4fc85a':'#e31c12'
    ctx.letterSpacing='2px'
    ctx.fillText(won?'ZGADNIĘTO':'PODDANO',SIZE/2,390)

    ctx.font="500 40px 'Barlow Condensed', sans-serif"
    ctx.fillStyle='rgba(242,233,228,0.75)'
    ctx.letterSpacing='2px'
    const wLabel=isAudio?(wordsRevealed<5?'fragmentach':'fragmentach'):(wordsRevealed===1?'słowem':'słowach')
    ctx.fillText('po '+wordsRevealed+' '+wLabel,SIZE/2,450)

    // Emoji squares
    const squares=[]
    for(let i=0;i<Math.max(1,wordsRevealed-1);i++)squares.push('⬛')
    squares.push(won?'🟩':'🟥')
    ctx.font='52px serif'
    ctx.letterSpacing='4px'
    ctx.fillStyle='#f2e9e4'
    ctx.fillText(squares.join(''),SIZE/2,570)

    // Streak
    if(streak>1){
      ctx.font="500 36px 'Barlow Condensed', sans-serif"
      ctx.fillStyle='rgba(242,233,228,0.55)'
      ctx.letterSpacing='2px'
      ctx.fillText('🔥 SERIA: '+streak+' DNI',SIZE/2,645)
    }

    // URL
    ctx.font="500 28px 'Share Tech Mono', monospace"
    ctx.fillStyle='rgba(227,28,18,0.7)'
    ctx.letterSpacing='1px'
    ctx.fillText('cotsozanuta.pl',SIZE/2,SIZE-50)

    return new Promise(res=>canvas.toBlob(res,'image/png'))
  }

  function showShareSection(){
    // Sharing / saving image disabled for now
    return
    if(activeMode==='ranked')return
    const section=document.getElementById('share-section')
    if(!section)return
    section.style.display='flex'

    // Streak badge
    const h=getDailyHistory()
    const{cur}=calcDailyStreaks(h)
    const badge=document.getElementById('share-streak-badge')
    if(cur>1){
      badge.innerHTML='Seria: <span>'+cur+' dni 🔥</span>'
      badge.style.display=''
    }else{badge.style.display='none'}

    // Countdown (only daily mode)
    if(activeMode==='daily')startDailyCountdown()
    else{const cd=document.getElementById('share-countdown');if(cd)cd.textContent=''}

    // Only allow sharing (text + image) in daily mode
    const imgBtn = document.getElementById('share-img-btn')
    if (imgBtn) imgBtn.style.display = activeMode === 'daily' ? '' : 'none'
    const txtBtn = document.getElementById('share-text-btn')
    if (txtBtn) txtBtn.style.display = activeMode === 'daily' ? '' : 'none'

    // Copied feedback clear
    const copied=document.getElementById('share-copied')
    if(copied)copied.textContent=''
  }

  document.getElementById('share-text-btn').addEventListener('click',async()=>{
    const h=getDailyHistory()
    const{cur}=calcDailyStreaks(h)
    const date=activeMode==='daily'?fmtISO(dailyDate):fmtISO(new Date())
    const text=generateShareText(activeMode,date,revealCount,solved,cur,currentIsAudio)
    const copied=document.getElementById('share-copied')
    try{
      if(navigator.share&&/Mobi|Android/i.test(navigator.userAgent)){
        await navigator.share({text})
      }else{
        await navigator.clipboard.writeText(text)
        if(copied){copied.textContent='✓ skopiowano!';setTimeout(()=>{copied.textContent=''},2200)}
      }
    }catch(e){
      try{
        await navigator.clipboard.writeText(text)
        if(copied){copied.textContent='✓ skopiowano!';setTimeout(()=>{copied.textContent=''},2200)}
      }catch(e2){
        if(copied){copied.textContent='Nie można skopiować';setTimeout(()=>{copied.textContent=''},2200)}
      }
    }
  })

  document.getElementById('share-img-btn').addEventListener('click',async()=>{
    if (activeMode !== 'daily') return
    const h=getDailyHistory()
    const{cur}=calcDailyStreaks(h)
    const date=activeMode==='daily'?fmtISO(dailyDate):fmtISO(new Date())
    const copied=document.getElementById('share-copied')
    try{
      if(copied)copied.textContent='generowanie...'
      const blob=await generateShareImage(activeMode,date,revealCount,solved,songCover,cur,currentIsAudio)
      const url=URL.createObjectURL(blob)
      const a=document.createElement('a')
      a.href=url;a.download='cotsozanuta-'+date+'.png';a.click()
      setTimeout(()=>URL.revokeObjectURL(url),4000)
      if(copied){copied.textContent='✓ obrazek zapisany!';setTimeout(()=>{copied.textContent=''},2200)}
    }catch(e){
      if(copied){copied.textContent='Błąd generowania obrazka';setTimeout(()=>{copied.textContent=''},2200)}
    }
  })

  // ─── ANNOUNCEMENT TOASTS ─────────────────────────────────
  ;(function initAnnouncementToasts(){
    const container=document.getElementById('toast-container')
    if(!container)return

    const POS_STYLES={
      'top':'top:18px;left:50%;transform:translateX(-50%) translateY(-160%);',
      'top-left':'top:18px;left:18px;transform:translateY(-160%);',
      'top-right':'top:18px;right:18px;left:auto;transform:translateY(-160%);',
      'bottom':'bottom:18px;left:50%;transform:translateX(-50%) translateY(160%);',
      'bottom-left':'bottom:18px;left:18px;transform:translateY(160%);',
      'bottom-right':'bottom:18px;right:18px;left:auto;transform:translateY(160%);',
    }
    const SHOW_TRANSFORM={
      'top':'translateX(-50%) translateY(0)','top-left':'translateY(0)','top-right':'translateY(0)',
      'bottom':'translateX(-50%) translateY(0)','bottom-left':'translateY(0)','bottom-right':'translateY(0)',
    }

    function showSingleToast(t){
      const pos=t.position||'top'
      const bg=t.bg_color||'rgba(10,6,6,0.96)'
      const border=t.border_color||'rgba(227,28,18,0.45)'
      const accent=t.accent_color||'#e31c12'
      const dur=typeof t.duration==='number'?t.duration:6500

      const el=document.createElement('div')
      el.setAttribute('role','status')
      el.setAttribute('aria-live','polite')
      el.style.cssText=`position:fixed;z-index:400;max-width:min(92vw,420px);width:max-content;background:${bg};border:1px solid ${border};border-left:4px solid ${accent};border-radius:6px;box-shadow:0 12px 40px rgba(0,0,0,0.55),0 0 24px ${accent}22;padding:14px 18px;display:flex;align-items:center;gap:14px;font-family:var(--cond);color:var(--text);opacity:0;pointer-events:none;transition:transform .45s cubic-bezier(.22,1,.36,1),opacity .35s ease;${POS_STYLES[pos]||POS_STYLES.top}`

      el.innerHTML=`<div style="width:34px;height:34px;border-radius:50%;background:${esc(accent)}30;display:flex;align-items:center;justify-content:center;font-size:1.1rem;flex-shrink:0">${esc(t.icon||'🔔')}</div><div style="flex:1;min-width:0"><div style="font-family:var(--display);font-size:1.05rem;letter-spacing:.04em;text-transform:uppercase;line-height:1.1;margin-bottom:3px">${esc(t.title)}</div>${t.subtitle?'<div style="font-size:.82rem;color:var(--sub);line-height:1.25">'+esc(t.subtitle)+'</div>':''}</div><button aria-label="Zamknij" style="background:none;border:none;color:var(--sub);font-size:1.1rem;cursor:pointer;padding:4px;line-height:1;flex-shrink:0;transition:color .12s">&#10005;</button>`

      container.appendChild(el)
      const closeBtn=el.querySelector('button')
      let hideTimer
      function hide(){
        clearTimeout(hideTimer)
        el.classList.remove('show')
        el.style.opacity='0'
        el.style.transform=POS_STYLES[pos]||POS_STYLES.top
        setTimeout(()=>el.remove(),500)
      }
      closeBtn.addEventListener('click',hide)

      requestAnimationFrame(()=>{
        el.style.opacity='1'
        el.classList.add('show')
        el.style.transform=SHOW_TRANSFORM[pos]||'translateY(0)'
      })

      if(dur>0)hideTimer=setTimeout(hide,dur)
    }

    async function loadToasts(){
      try{
        const r=await fetch('/api/toasts')
        if(!r.ok)return
        const toasts=await r.json()
        if(!toasts.length)return
        const seen=JSON.parse(localStorage.getItem('czs_toast_seen')||'{}')
        let delay=900
        for(const t of toasts){
          const key='toast_'+t.id
          if(t.once_per_user && seen[key])continue
          seen[key]=Date.now()
          setTimeout(()=>showSingleToast(t),delay)
          delay+=1500
        }
        localStorage.setItem('czs_toast_seen',JSON.stringify(seen))
      }catch(e){console.warn('[toast] load failed',e)}
    }
    loadToasts()
  })()


