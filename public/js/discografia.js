let allAlbums = [];
  let sortMode  = 'alpha';
  let searchQ   = '';

  async function loadDiscography() {
    try {
      const r = await fetch('/api/discography');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      allAlbums = await r.json();

      const totalSongs  = allAlbums.reduce((s, a) => s + a.songs.length, 0);
      const totalDailyAppearances = allAlbums.reduce((s, a) => s + a.songs.reduce((x, sg) => x + sg.dailyCount, 0), 0);
      document.getElementById('disc-subtitle').textContent =
        allAlbums.length + ' albumów · ' + totalSongs + ' piosenek · ' + totalDailyAppearances + ' łącznych wystąpień dziennych';

      document.getElementById('disc-loading').style.display = 'none';
      document.getElementById('albums-grid').style.display  = 'flex';
      render();
    } catch (e) {
      document.getElementById('disc-loading').innerHTML =
        '<div class="empty-msg">Błąd ładowania dyskografii. Spróbuj odświeżyć stronę.</div>';
    }
  }

  function getFilteredAlbums() {
    let albums = allAlbums.slice();
    const q = searchQ.trim().toLowerCase();

    if (q) {
      albums = albums.map(album => {
        const nameMatch = album.albumName.toLowerCase().includes(q);
        const filteredSongs = album.songs.filter(s =>
          s.title.toLowerCase().includes(q) ||
          (s.artists || []).some(a => a.name.toLowerCase().includes(q))
        );
        if (!nameMatch && !filteredSongs.length) return null;
        return { ...album, songs: nameMatch ? album.songs : filteredSongs, _hasMatch: true };
      }).filter(Boolean);
    }

    if (sortMode === 'daily') {
      albums.sort((a, b) => {
        const aMax = a.songs.reduce((m, s) => Math.max(m, s.dailyCount), 0);
        const bMax = b.songs.reduce((m, s) => Math.max(m, s.dailyCount), 0);
        const aTotal = a.songs.reduce((t, s) => t + s.dailyCount, 0);
        const bTotal = b.songs.reduce((t, s) => t + s.dailyCount, 0);
        return bTotal !== aTotal ? bTotal - aTotal : bMax !== aMax ? bMax - aMax : 0;
      });
    }

    return albums;
  }

  function render() {
    const albums = getFilteredAlbums();
    const grid = document.getElementById('albums-grid');

    const totalSongs = albums.reduce((s, a) => s + a.songs.length, 0);
    document.getElementById('disc-summary').textContent =
      albums.length + ' albumów, ' + totalSongs + ' piosenek';

    if (!albums.length) {
      grid.innerHTML = '<div class="empty-msg">Brak wyników dla &ldquo;' + esc(searchQ) + '&rdquo;</div>';
      return;
    }

    grid.innerHTML = albums.map((album, ai) => {
      const coverHtml = album.albumCover
        ? '<img class="album-cover" ' + coverAttrs(album.albumCover) + ' alt="" loading="lazy" data-hide-on-error="true">'
        : '<div class="album-cover-ph">&#9836;</div>';

      const totalDailyInAlbum = album.songs.reduce((s, sg) => s + sg.dailyCount, 0);
      const dailyBadge = totalDailyInAlbum > 0
        ? '<span class="album-daily-badge">&#128197; ' + totalDailyInAlbum + ' raz' + (totalDailyInAlbum === 1 ? '' : 'y') + ' w trybie dziennym</span>'
        : '';

      const sortedSongs = sortMode === 'daily'
        ? album.songs.slice().sort((a, b) => b.dailyCount - a.dailyCount)
        : album.songs;

      const songsHtml = sortedSongs.map(sg => {
        const miniCover = sg.cover
          ? '<img class="song-mini-cover" ' + coverAttrs(sg.cover) + ' alt="" loading="lazy" data-hide-on-error="true">'
          : '<div class="song-mini-cover-ph">&#9836;</div>';
        const artistStr = (sg.artists || []).map(a => esc(a.name)).join(', ');
        const dailyHtml = sg.dailyCount > 0
          ? '<div class="song-daily-count">' + sg.dailyCount + '<span>dziennych</span></div>'
          : '<div class="song-daily-count" style="color:var(--sub2)">—<span>dziennych</span></div>';
        return '<div class="song-row">' + miniCover +
          '<div class="song-info"><div class="song-title">' + esc(sg.title) + '</div>' +
          (artistStr ? '<div class="song-artists">' + artistStr + '</div>' : '') +
          '</div>' + dailyHtml + '</div>';
      }).join('');

      return '<div class="album-block" data-idx="' + ai + '">' +
        '<div class="album-header">' +
          coverHtml +
          '<div class="album-meta">' +
            '<div class="album-name">' + esc(album.albumName) + '</div>' +
            '<div class="album-sub">' + album.songs.length + ' ' + (album.songs.length === 1 ? 'piosenka' : 'piosenek') + '</div>' +
            dailyBadge +
          '</div>' +
          '<span class="album-toggle">&#9658;</span>' +
        '</div>' +
        '<div class="album-songs">' + songsHtml + '</div>' +
      '</div>';
    }).join('');

    // Attach toggle listeners
    grid.querySelectorAll('.album-header').forEach(header => {
      header.addEventListener('click', () => {
        header.closest('.album-block').classList.toggle('expanded');
      });
    });

    // Auto-expand if searching
    if (searchQ.trim()) {
      grid.querySelectorAll('.album-block').forEach(b => b.classList.add('expanded'));
    }
  }

  // Search
  let searchTimer = null;
  document.getElementById('disc-search').addEventListener('input', function() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchQ = this.value; render(); }, 180);
  });

  // Sort
  document.querySelectorAll('#sort-ctrl button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#sort-ctrl button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      sortMode = btn.dataset.sort;
      render();
    });
  });

  loadDiscography();

