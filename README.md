<div align="center">

# Cotsozanuta

**Znasz każdą nutę Otsika?** · *Know every Otsochodzi track?*

A daily song-guessing game built around [Otsochodzi](https://genius.com/artists/Otsochodzi).
One word of the lyrics — or a single second of the song — and you name the track.
The less you need, the better your score.

[**▶ Play at cotsozanuta.pl**](https://cotsozanuta.pl) · free, in the browser, no install

<br>

<img src="docs/screenshots/strona-glowna.jpg" width="820" alt="Cotsozanuta home page">

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/tekst.jpg" width="200" alt="Daily in text mode: revealed words and the song-title autocomplete"><br><sub><b>Text</b> · one word at a time</sub></td>
    <td align="center"><img src="docs/screenshots/trafione.jpg" width="200" alt="Correct guess: the answer revealed after 4 words"><br><sub><b>Got it</b> · fewer words, more points</sub></td>
    <td align="center"><img src="docs/screenshots/audio.jpg" width="200" alt="Audio mode: a short snippet playing"><br><sub><b>Audio</b> · name it from a snippet</sub></td>
    <td align="center"><img src="docs/screenshots/pojedynek.jpg" width="200" alt="1 vs 1 lobby"><br><sub><b>1 vs 1</b> · live duels</sub></td>
  </tr>
</table>

<sub>Screenshots from a local run with demo data.</sub>

</div>

## How it plays

1. A single word from an Otsochodzi song appears (or a short audio snippet plays).
2. Type the title — autocomplete forgives typos and word order.
3. Stuck? Reveal another word or a longer snippet. Every extra hint costs points.
4. Come back tomorrow for a new Daily, climb the ranked seasons, or challenge a friend to a live duel.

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
| **1 vs 1** | `/pojedynek` — live duel over Server-Sent Events: same song for both, first correct guess takes the round, first to 3. Quick match or invite link (`/d/:code`), rematch, forfeit on leaving. Nobody around? After 8 s of searching a bot is offered and joins 10 s later (three levels; bot matches are practice and never recorded). |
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

- Node.js ≥ 20 (CI uses 22)
- FFmpeg with libmp3lame
- A [Genius API](https://genius.com/api-clients) access token

### Installation

```bash
npm install
```

### Environment

Create a `.env` file in the project root:

```env
GENIUS_ACCESS_TOKEN=your_token_here
ADMIN_PASSWORD=your_admin_password_here  # strong random value
ADMIN_JWT_SECRET=                        # required, ≥32 chars; signs admin sessions and guest identities
PORT=3000                                # optional, defaults to 3000
NODE_ENV=production                      # in production: Secure cookies, strict checks
PUBLIC_ORIGIN=https://your.domain        # public site origin, used for origin checks
GUEST_IDENTITY_SECRET=...                # key for guest identities (≥32 chars); see note below
TRUST_PROXY=1                            # proxy hops in front of the app: 1 nginx, 2 Cloudflare+nginx, false none
# FFMPEG_PATH=/usr/bin/ffmpeg            # if ffmpeg is not on PATH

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
| `POST` | `/bot` | Practice match against a bot, starts immediately `{ type, level: latwy\|sredni\|trudny, name? }` → `{ code, token }`. |
| `GET` | `/:code` | Room preview for the join screen. |
| `POST` | `/:code/join` | Take the free seat `{ name? }` → `{ token }`. |
| `POST` | `/:code/bot` | Fill your empty seat with a bot `{ token, level }`. |
| `GET` | `/:code/events` | SSE stream: `state` snapshots (per player, answer never included mid-round), `miss`, `typing`, `achievements`. |
| `POST` | `/:code/ready` · `/guess` · `/rematch` · `/leave` | Player actions `{ token, ... }`. |

Matches live in memory (single process) with SQLite checkpoints; finished duels between people are stored in the `duels` table. The bot (`src/duelBot.js`) plans each round up front: when it "recognises" the song, an occasional wrong guess first (it gets the same 2.5 s lock), and sometimes no answer at all. Harder levels know more songs and answer earlier; a light rubber band keeps matches close.

### Admin

Admin routes use an HttpOnly session cookie set by `POST /api/admin/login` (12-hour lifetime, revocable). Bearer tokens and the `x-admin-password` header are not accepted.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/admin/login` | Verify admin password `{ password }` and set the session cookie. |
| `GET` | `/api/admin/session` | Check whether the current session is valid. |
| `POST` | `/api/admin/logout` | Revoke the current session. |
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
  rankedLifecycle.js        # Ranked state transitions and session ownership
  rankedStore.js            # SQLite persistence for ranked sessions
  audioClip.js              # Server-side audio clipping via ffmpeg (competitive modes)
  dailyPersistence.js       # Atomic daily completion + stats
  duelStore.js              # SQLite checkpoints for live duels (restart recovery)
  identityProof.js          # Signed guest identity helpers
  rankedIssue.js            # Song issuing for ranked runs (incl. frozen challenge sequences)
  auth.js                   # Password hashing, sessions, user middleware, display names
  discord.js                # Discord OAuth2 helpers (state cookie, token exchange, nick picking)
  achievements.js           # Achievement definitions and unlock checks
  duels.js                  # Live 1v1 match engine (rooms, rounds, timers, SSE push)
  duelBot.js                # Bot opponent: per-round guess plans by level
  rateLimiters.js           # Per-route rate limiters
  geo.js                    # Country detection from CDN headers
  middleware/
    adminAuth.js            # Cookie-based, revocable admin sessions
    csrf.js                 # Origin checks for state-changing requests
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
scripts/                    # update, maintenance, backup-db, clean-audio, fixture-app (test server)
test/ integration/ e2e/     # unit, HTTP/restart and Playwright tests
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

## Upgrading to 2.0

- **FFmpeg is required.** Competitive audio (Daily, Ranked, challenges, duels) is clipped on the server. Install FFmpeg with libmp3lame (`sudo apt-get install ffmpeg` on Debian/Ubuntu) and check `ffmpeg -hide_banner -encoders | grep libmp3lame` before restarting. Set `FFMPEG_PATH` if it is not on `PATH`.
- **Back up the database first** (`npm run backup`) and keep the previous release around for rollback. Schema changes are additive.
- **Run a single Node process** with persistent SQLite storage. Live duels are checkpointed; after a restart both players have 60 seconds to reconnect, otherwise the match is cancelled without a result.
- **Admin login changed.** Admins now use revocable 12-hour HttpOnly cookies. Old bearer tokens and the `x-admin-password` header are no longer accepted, so log in again after deploying. `/api/admin/recheck` is now `POST`.
- **Behind a reverse proxy**, set `NODE_ENV=production` and `PUBLIC_ORIGIN`, serve over HTTPS (the admin cookie is `Secure` in production), and make sure SSE responses are not buffered.
- **Set `TRUST_PROXY` to match your proxy chain.** Client IPs, and with them every rate limit, come from `X-Forwarded-For`. Too low and all players share the proxy's IP (the 3/min leaderboard limit becomes global); too high, or a proxy count with no proxy at all, and anyone can spoof their IP to dodge limits.
- **Set `GUEST_IDENTITY_SECRET`.** Without it, guest identities and Discord login state are signed with `ADMIN_JWT_SECRET`, so rotating the admin secret logs every player out. On an existing deployment, set it to the current `ADMIN_JWT_SECRET` value first, then rotate `ADMIN_JWT_SECRET` on its own.
- **Health checks:** while the server warms up, `/health` and `/api/*` answer `503` with `Retry-After`; point your monitor or load balancer at `/health` and expect `200` only once the game server is up.
- Open PWA tabs show an "update available" notice instead of reloading mid-game.

## Testing

```bash
npm test                  # unit tests
npm run test:integration  # HTTP + restart tests on an isolated SQLite file (needs ffmpeg)
npx playwright install chromium webkit
npm run test:e2e          # browser tests against a fixture server
```

CI (`.github/workflows/ci.yml`) runs all three suites plus `npm audit` on every push and pull request to `main` and `beta-*`.
