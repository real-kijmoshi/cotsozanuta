# Cotsozanuta

A lyrics-based word-guessing game built around [Otsochodzi](https://genius.com/artists/Otsochodzi). A single word from a song is revealed — guess the track title. The fewer hints you need, the higher your score.

## Game Modes

| Mode | Description |
|------|-------------|
| **Daily** | One fixed song per day, shared by all players. Come back tomorrow for a new challenge. |
| **Endless** | Random song each round. Play as many times as you want, optionally filtered by album. |
| **Ranked** | 60-second timed blitz — guess as many songs as possible, then post your score to the leaderboard. |
| **Audio** | Guess the song from a Deezer preview snippet instead of lyrics. Available in endless and daily modes. |

Ranked sub-modes: **Sprint 60s**, **Sprint 180s**, **Survival** (per-song timer).

## Accounts & Competition

Accounts are optional (nick + password) — everything still works as a guest.

| Feature | Description |
|---------|-------------|
| **Verified daily** | The daily is played against the server: words are revealed one by one and the answer is never sent up front. |
| **Daily ranking** | Accounts only, first try on the puzzle's own day. Ordered by words used, then time. |
| **Seasons** | Monthly ranked seasons per mode × game type, plus the all-time board. Account scores get a verified badge. |
| **Challenges** | `/c/:code` — a friend plays the exact same song sequence; only their first attempt counts. |
| **Leagues** | Private groups (`/ligi`) with weekly/monthly standings from daily results (10 − extra words, min. 1 point). |
| **Achievements** | 22 badges for streaks, speed, wins, rankings, leagues, challenges and duels. |
| **1 vs 1** | `/pojedynek` — live duel over Server-Sent Events: same song for both, first correct guess takes the round, first to 3. Quick match or invite link (`/d/:code`), rematch, forfeit on leaving. |
| **Profiles** | `/u/:nick` — streak, daily stats, calendar, ranked records, season placements, duels, achievements. |

On register/login the device's guest history (daily plays, leaderboard entries, local calendar) is merged into the account. Guests can still post ranked scores but cannot use a registered nick.

## Tech Stack

- **Runtime:** Node.js ≥ 18
- **Server:** Express 5 with Helmet (CSP), compression, and per-route rate limiting
- **Database:** SQLite via `better-sqlite3` (daily schedule, stats, leaderboard, game plays, toasts)
- **Lyrics:** Genius API with disk-based caching (`db/cache/`)
- **Audio:** Deezer's public search API for 30s preview MP3s, played directly from Deezer's CDN (no server-side download/caching)
- **Frontend:** Vanilla HTML/CSS/JS (no build step)

## Setup

### Prerequisites

- Node.js ≥ 18
- A [Genius API](https://genius.com/api-clients) access token

### Installation

```bash
npm install
```

### Environment

Create a `.env` file in the project root:

```env
GENIUS_ACCESS_TOKEN=your_token_here
ADMIN_PASSWORD=your_admin_password_here
ADMIN_JWT_SECRET=optional_jwt_secret  # defaults to ADMIN_PASSWORD
ADMIN_JWT_EXPIRES=12h                  # token lifetime
PORT=3000                              # optional, defaults to 3000

# Optional: "Continue with Discord" login (button appears only when both are set)
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=https://your.domain/api/auth/discord/callback  # optional, defaults to this host
```

**Discord login setup:** create an application at <https://discord.com/developers/applications>,
copy its Client ID and Client Secret (OAuth2 tab) into `.env`, and add
`https://<your domain>/api/auth/discord/callback` under OAuth2 → Redirects. Only the `identify`
scope is requested. New players get an account named after their Discord name; existing players
can connect Discord from their profile settings.

### Run

```bash
node .
```

The server warms up (fetches song metadata, caches audio) then starts on `http://localhost:3000`.

## API Reference

### Game

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/game/endless` | Random song for endless mode. Optional `?albums=id1,id2` filter; `?sessionId=` for ranked; `?audio=1` for audio mode. |
| `GET` | `/api/game/audio/endless` | Random song for audio endless mode. |
| `GET` | `/api/game/daily/:date` | Daily availability `{ date, hasAudio, hasLyrics }` — the answer is not exposed (see `/api/daily`). |
| `GET` | `/api/game/result` | Record game result `{ mode, outcome, wordsRevealed, durationMs }`. |
| `GET` | `/api/lyrics?songId=&wordIndex=` | Reveal a specific word from a song's lyrics. |
| `GET` | `/api/autocomplete/songs?query=` | Song title suggestions for the guess input. |
| `GET` | `/api/albums` | List all known albums. |
| `GET` | `/api/toasts` | Active announcement toasts (public). |

### Stats

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/daily-stats/:date` | Aggregated stats for a daily game date. |
| `POST` | `/api/daily-stats/:date` | Submit a result `{ wordsRevealed, outcome }`. |

### Ranked

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/ranked/start` | Start a session `{ mode }` → `{ sessionId }`. |
| `GET` | `/api/ranked/song?sessionId=` | Next song for an active ranked session. |
| `POST` | `/api/ranked/correct` | Record a correct guess `{ sessionId, songId }` → `{ score }`. |

### Leaderboard

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/leaderboard` | Ranked scores. Optional `?mode=sprint60\|sprint180\|survival`. |
| `GET` | `/api/leaderboard/season?mode=&gameType=&season=YYYY-MM` | Monthly season board + list of seasons. |
| `POST` | `/api/leaderboard` | Submit a score `{ name, sessionId }` → `{ rank, best, achievements }`. Logged-in players post under their nick. |

### Accounts (`/api/auth`)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/me` | Current user (or `null`). |
| `POST` | `/register` · `/login` | `{ username, password, history? }` — sets the `czs_sess` HttpOnly cookie and links the device. |
| `POST` | `/logout` · `/password` · `/delete` | Session end, password change (revokes other sessions), account deletion. |
| `GET` | `/available?username=` | Nick availability. |
| `GET` | `/discord?next=&mode=login\|link` → `/discord/callback` | Discord OAuth2; returns to `next` with `#auth=discord-login\|new\|linked\|taken\|error`. |
| `POST` | `/discord/unlink` · `/import` | Disconnect Discord (needs a password set) / merge this browser's guest history after a redirect login. |

### Daily (`/api/daily`)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/start` · `/reveal` · `/guess` · `/giveup` | Server-side daily play `{ date, type: tekst\|audio, ... }`. |
| `GET` | `/leaderboard?date=&type=` | Daily ranking (+ your own place). |
| `GET` | `/history` | Own plays (login required). |

### Social

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/challenges` | Create a challenge from a finished ranked session → `{ code }`. |
| `GET` | `/api/challenges/:code` | Challenge info + standings. |
| `POST` | `/api/challenges/:code/result` | Submit an attempt `{ sessionId, name? }`. |
| `GET` `POST` | `/api/leagues` | My leagues / create one. |
| `POST` | `/api/leagues/join` · `/api/leagues/:code/leave` | Join by code / leave. |
| `GET` | `/api/leagues/:code` | League standings (public). |
| `GET` | `/api/users/:username` | Public profile. |

### Duels (`/api/duels`)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/` · `/quick` | Open a private room / join a waiting stranger (or open a public room) `{ type, name? }` → `{ code, token }`. |
| `GET` | `/:code` | Room preview for the join screen. |
| `POST` | `/:code/join` | Take the free seat `{ name? }` → `{ token }`. |
| `GET` | `/:code/events?token=` | SSE stream: `state` snapshots (per player, answer never included mid-round), `miss`, `achievements`. |
| `POST` | `/:code/ready` · `/guess` · `/rematch` · `/leave` | Player actions `{ token, ... }`. |

Matches live in memory (single process, like ranked sessions); finished duels are stored in the `duels` table.

### Admin

Admin routes require a JWT bearer token in the `Authorization: Bearer <token>` header. For convenience the legacy `x-admin-password` header is still accepted.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/admin/login` | Verify admin password `{ password }` and return `{ token }`. |
| `GET` | `/api/admin/songs` | List all cached songs. |
| `GET` | `/api/admin/lyrics/:songId` | Fetch lyrics for a song. |
| `GET` | `/api/admin/daily` | List all daily challenge entries. |
| `POST` | `/api/admin/daily` | Add/update a daily entry `{ date, songID, wordIndex }`. |
| `DELETE` | `/api/admin/daily/:date` | Remove a daily entry by date. |
| `GET` | `/api/admin/stats-overview` | Aggregated stats across all dates. |
| `GET` | `/api/admin/ranked-overview` | Ranked mode stats. Optional `?mode=` param. |
| `GET` | `/api/admin/users-overview` | User analytics (DAU, new users, engagement). |
| `GET` | `/api/admin/song-health` | Per-song health status (lyrics, audio, errors). |
| `GET` | `/api/admin/toasts` | List all announcement toasts. |
| `POST` | `/api/admin/toasts` | Create a toast `{ title, subtitle, icon, ... }`. |
| `PUT` | `/api/admin/toasts/:id` | Update a toast. |
| `DELETE` | `/api/admin/toasts/:id` | Delete a toast. |

## Admin Panel

`/admin` — Full management interface:

- **Daily editor**: date picker, song search with autocomplete, lyrics viewer with word index selection, save/delete
- **Stats**: KPIs, daily/monthly charts, guess distribution, audio vs text breakdown
- **Ranked mode**: sub-mode stats, monthly charts, top 10 leaderboard
- **Song health**: per-song status table (lyrics, audio, errors) with filters
- **Announcements (toasts)**: create, edit, delete scheduled announcements with full customization (colors, position, duration, date range, once-per-user)
- **Schedule table**: all daily entries with cover art, clickable to pre-fill editor
- Dedicated stats page at `/admin/stats`

## Auto-Daily

When no manual daily entry is scheduled for today, the server automatically picks a song deterministically from the artist's major albums. The selection is seeded from the date string so the same date always maps to the same song, and the result is persisted to the database. Past dates without entries return 404.

## Project Structure

```
index.js                    # App entry point, middleware, route mounting, startup
src/
  config.js                 # Central config, skip patterns
  state.js                  # Shared mutable state (artist ID, cached albums, song health)
  songPicker.js             # Song selection + auto-daily fallback
  warmup.js                 # Startup warmup sequence
  warmupServer.js           # SSE warmup progress page
  rankedSessions.js         # Ranked session store and cleanup
  rankedIssue.js            # Song issuing for ranked runs (incl. frozen challenge sequences)
  auth.js                   # Password hashing, sessions, user middleware, display names
  discord.js                # Discord OAuth2 helpers (state cookie, token exchange, nick picking)
  achievements.js           # Achievement definitions and unlock checks
  duels.js                  # Live 1v1 match engine (rooms, rounds, timers, SSE push)
  rateLimiters.js           # Per-route rate limiters
  geo.js                    # Country detection from CDN headers
  middleware/
    adminAuth.js            # JWT + legacy admin auth
  routes/
    pages.js                # Static HTML page routes
    admin.js                # Admin API endpoints
    game.js                 # Game API (endless, audio, daily, result)
    ranked.js               # Ranked session API
    content.js              # Lyrics, autocomplete, discography, albums, toasts
    stats.js                # Public daily stats API
    leaderboard.js          # Public leaderboard + seasons API
    auth.js                 # Accounts API
    daily.js                # Server-verified daily + daily ranking
    challenges.js           # Challenge links
    leagues.js              # Private leagues
    users.js                # Public profiles
    duels.js                # Live 1v1 API + SSE stream
utils/
  genius.js                 # Genius API client with disk caching (incl. Deezer preview matching)
  db.js                     # SQLite database, schema, migrations, prepared statements
  social.js                 # Accounts/competition schema + prepared statements
db/
  app.db                    # SQLite database file
  cache/                    # Auto-generated Genius API + audio cache (gitignored)
public/
  views/                    # Frontend HTML pages (game, ranking, profil, ligi, …)
  account.js / account.css  # Shared account UI (nav chip, login modal, achievement toasts)
  theme.css                 # Shared theme for profile and leagues pages
  images/                   # Static image assets
```

## Toast / Announcement System

The admin can create scheduled announcements that display as toast notifications on the main page. Each toast supports:

- **Title** and optional **subtitle**
- **Icon** (emoji)
- **Colors**: background, border, accent (left stripe)
- **Position**: top/bottom × left/center/right
- **Duration**: auto-hide after N ms (0 = manual close only)
- **Date range**: optional start/end dates for scheduling
- **Once per user**: show only once per browser (localStorage)
- **Enabled/disabled** toggle

Active toasts are fetched from `/api/toasts` on page load. Multiple toasts are staggered with delays.

## Caching

Song metadata and lyrics are cached to disk under `db/cache/` to minimise Genius API requests. The cache is populated on startup and updated on first fetch of each song. Audio snippets are cached under `db/cache/audio/`.

## Beta 2.0.2 — deployment prerequisites

Competitive audio is clipped on the server. Install FFmpeg with libmp3lame (`sudo apt-get install ffmpeg` on Debian/Ubuntu) and verify `ffmpeg -version` before rollout. Set `FFMPEG_PATH` if the binary is not in PATH. Test the actual Deezer preview origin, authorization and playback on staging. No raw CDN fallback is provided if clipping fails. Keep a single Node process; live duels use additive `active_duel_rooms` SQLite checkpoints. Reconnect both clients within 60 seconds after restart, or the match is cancelled without a result. Back up SQLite consistently, rehearse restore, and refresh old PWA tabs before updating. See RELEASE_CHECKLIST.md.

Admin logins now use revocable 12-hour HttpOnly cookies; existing bearer tokens and `x-admin-password` calls are no longer accepted. Reauthenticate after deploy. `/api/admin/recheck` is now POST. Rotate the admin password/secret if prior browser-stored tokens or credentials were exposed.
