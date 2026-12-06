# Cotsozanuta 2.0.2 — test report

Tested code: `2792ab571bb5106521a3f1a69617965abf338ba7`  
CI evidence: [47708956201](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47708956201)

| Suite | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Unit (Node test runner) | 20 | 0 | 0 |
| HTTP integration / restart | 8 | 0 | 0 |
| Playwright | 13 | 0 | 2 |
| Total reported test counts | 41 | 0 | 2 |

npm audit (production dependencies): zero known vulnerabilities reported at test time.

The two Playwright skips are browser-specific exclusions; counts are runner reports, not a claim of exhaustive coverage. Browser suite uses Chromium desktop, Chromium mobile emulation and WebKit mobile emulation. The seven audited routes report zero axe violations.

## Specific evidence

- Daily Audio authorization, actual decoded MP3 duration, failed HTTP reveal and retry.
- Competitive audio ownership, step validation and byte range support.
- Full 1v1 audio match, checkpoint restoration, injected SQL result-insert failure, retry and unique final result.
- Actual child-process SIGKILL and new process opening the same disposable SQLite file; restored player identity, round clues and correct guess after both clients reconnect.
- Admin cookie login, revocation, rejection of old authentication methods and CSRF checks.

## Not verified here

Live Genius/Deezer/Discord credentials, deployed reverse proxy/SSE behavior, physical iPhone Safari and VoiceOver, production database backup/restore, sustained load, exhaustive browser/game-mode combinations. Test fixtures never use production data.
