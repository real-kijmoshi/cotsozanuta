# Cotsozanuta 2.0.2 — release checklist

Candidate code: `2792ab571bb5106521a3f1a69617965abf338ba7` — [CI](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47708956201).

## Completed in code / CI

- [x] Server-issued guest identity, durable Ranked results, OAuth state checks and league succession.
- [x] Server-authoritative competitive audio, Daily reveal retry, synchronized timers.
- [x] Persistent live duel checkpoints; actual process kill/restart test.
- [x] Durable duel result retry; admin session revocation and no URL SSE tokens.
- [x] Unit, integration and Playwright test steps green; seven audited routes have zero axe findings.
- [x] Production dependency audit reports zero known vulnerabilities.

## Mandatory host gates before official production GO

- [ ] Install FFmpeg with libmp3lame **before** restarting the app. Debian/Ubuntu: `sudo apt-get update && sudo apt-get install -y ffmpeg`; check `ffmpeg -hide_banner -encoders | grep libmp3lame`. Use a supported Node version (CI uses Node 22).
- [ ] Back up the real database, store a protected copy off-host and test restoration separately. `npm run backup` uses VACUUM INTO for the default db/app.db; check your actual database path and persistent volume.
- [ ] Deploy this branch on staging using one app process and persistent SQLite storage. Set production environment, strong admin secret/password and correct HTTPS proxy/cookie settings; never copy live credentials into CI.
- [ ] Verify real Genius/Deezer playback and Discord login/linking; confirm provider usage rights. Check all game modes, rank posting, admin login/logout, leagues and two real clients reconnecting to SSE through the proxy.
- [ ] Physical iPhone Safari: audio autoplay/gesture, keyboard, layout; manual accessibility and load smoke. Refresh old PWA tabs; old admin bearer clients must switch to cookie login.
- [ ] Confirm backup, rollback and health monitoring; only then promote to production.

## Rollback

Keep the previous beta-2.0.1 code and verified backup. Stop writers before rollback; prefer preserving the current database if backward compatibility has been verified on a copy. Do not blindly overwrite newly recorded results or drop new tables. Restore a pre-release backup only with an explicit data-loss plan.

Decision: GO for staging, conditional production GO. No production deployment has been executed by this audit.
