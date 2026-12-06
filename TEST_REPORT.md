# beta-2.0.1 — current test evidence

Code head: `964195584f5c945e91eaba8f6ece147fb0caf90f`. Node 22 on GitHub Actions Ubuntu 24.04. Commands: npm ci, npm audit --omit=dev --audit-level=high, npm test, npm run test:integration, npm run test:e2e. Playwright Chromium desktop, Chromium mobile and WebKit iPhone 13 emulation. No production credentials or data used; Express and better-sqlite3 fixture with mocked Genius/Deezer/Discord.

- [Run 47686125936](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686125936): 19/19 unit, 5/5 HTTP (includes parent test), Playwright 9 passed, 1 failed, 2 intentionally skipped (duplicate desktop-only audits). Failure: WebKit 404 horizontal overflow 17 px, including footer links and decorative background. Discography passed after its earlier failure. Axe audit detected homepage ARIA and contrast on several pages. Production dependency audit failed with 9 vulnerabilities.
- [Run 47686419881](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686419881): npm lock-refresh job succeeded and reported zero vulnerabilities. Candidate lock reviewed and committed, manifest dependencies unchanged. 404 layout/ARIA/contrast fixes in this code revision.
- [Run 47686549842](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686549842): final code head. Clean npm ci, dependency audit, unit tests and HTTP integration steps confirmed successful. Browser step completed successfully; see final evidence below.

Coverage: unit suites exercise ranked lifecycle, calendar/security, Daily persistence, signed identity and SQLite ranked state. HTTP tests cover identity, repeated Ranked/Survival actions, Daily, import, competitive telemetry, league ownership/privacy, duel authorization and mocked OAuth. Browser checks cover Daily text flow, all public view widths and two isolated contexts entering a duel. They are smoke/regression tests, not complete per-mode and full-match acceptance.

Axe measures selected fixture views; navigation timings are local CI measurements, not public-site Core Web Vitals. No physical iPhone, real OAuth/music provider, production reverse proxy, real data migration/restore or high-load multiplayer test was run.

## Final CI evidence

Final CI on code commit `964195584f5c945e91eaba8f6ece147fb0caf90f`: [run 47686549842](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686549842) completed SUCCESS. Clean install and npm audit (0 vulnerabilities); 19 unit, 5 HTTP and 10 Playwright tests passed, zero failures, two intentionally skipped duplicate mobile axe audits. All viewport smoke checks passed, including 404. Axe still reported 24 contrast nodes: home 3, leagues 1, duel 3, terms 9, privacy 8; ranking and discography zero, no critical violations in measured fixture views. Not full WCAG certification.

---

## Historical beta-2.0.0 report (superseded where noted above)

# Cotsozanuta 2.0 — test evidence

Date: 2026-12-06. Code under test: eb0614acadb4007145ffbe8ba9405f95d36ea474. **14 executed, 14 passed, 0 failed, 0 skipped in the local run.** This does not imply 100% application coverage.

## Execution

Local Node.js v22.16.0, command: node --test. Only the exact three new core modules plus calendar and three test files were present in the local fixture tree. No Express server, production package installation or deployed API was exercised. The final run reported duration 179.309063 ms.

| File / cases | Executed result |
|---|---|
| test/rankedLifecycle.test.js — concurrent GET/retry, consume, failed prepare, finish while loading, expiry while loading, account owner, guest UID | 7 PASS |
| test/calendar-security.test.js — winter/summer, DST next midnight, valid date arithmetic, exact origin, proxy/referer/fetch metadata | 5 PASS |
| test/dailyPersistence.test.js — duplicate completion and rollback on statistic write failure | 2 PASS |

Daily persistence uses Node's built-in experimental node:sqlite DatabaseSync, with an in-memory schema and transaction adapter matching the relevant SQL. This is an isolated database test of the persistence module, **not** a test of better-sqlite3 or the production schema. On Node versions without node:sqlite those two tests explicitly skip; release test execution must use Node 22+ and reject skipped tests.

## Verified Git blob identities

| File | Git blob SHA |
|---|---|
| src/rankedLifecycle.js | 5f215bf08955c6ae697115a8e1827c3008142989 |
| test/rankedLifecycle.test.js | bd57eb8e1ca8b9367b70dff4763c38bc0ba82e3e |
| public/calendar.js | eeda9b58d7d51e48cb9703d94ed0dd0d3dc618a6 |
| src/middleware/csrf.js | 8a2cbbaeaded702283763584de63bce1b419c818 |
| test/calendar-security.test.js | f6e095bbe3b838a1a9088a1ddf749149e81d89c4 |
| src/dailyPersistence.js | c2525d374b6be7dfddd81e8e72bf34d85c4752e0 |
| test/dailyPersistence.test.js | 024b26f1a13428604a420bfaadf9e544fd99cfa7 |

Each matching GitHub blob SHA was verified before updating the branch ref. In addition, 27 changed JavaScript sources/inline script blocks were compiled with the JavaScript Function constructor for syntax validation; all compiled. This is syntax checking only, not executing those files or validating SQL statements at boot.

## Not executed / blockers

- npm ci, npm audit, actual Express boot, better-sqlite3 migration and integration: local repository clone failed DNS and dependencies unavailable.
- Playwright Chromium, WebKit and physical mobile Safari: unavailable in this runtime.
- Live beta/production gameplay: intentionally not exercised to avoid leaderboard contamination.
- Lighthouse, axe, performance budgets and physical VoiceOver: not executed.
- Discord real provider, reverse-proxy cookie flags, SSE across proxy, database backup/restore, graceful shutdown, crash/restart and concurrency across processes: not executed.
- No Playwright suite is present in this commit; matrix below is a mandatory backlog, not an executed suite.

## Required isolated integration fixture

Use a fresh temporary working directory/database, deterministic fake catalog (distinct songs and audio URLs), controlled server clock, dummy OAuth server and test-only secrets. Database path is currently hard-coded in utils/db.js: do not run destructive integration tests from a production checkout. Introduce a guarded injectable database path before adding HTTP/E2E suites. Assert that the production database path is rejected by test harness. Close server, streams, timers and DB after each test. No production base URLs, tokens or leaderboards.

## Mandatory E2E and integration matrix

| Area | Scenarios | Status |
|---|---|---|
| Daily text/audio | start, resume, reveal, wrong/correct/giveup, duplicate write, archive, Warsaw midnight, DST, no preview, admin edit guard | NOT RUN |
| Ranked sprint60/sprint180 | owner binding, duplicate GET, explicit skip, wrong cap, correct, deadline, timer background, stale request, duplicate result after restart, guest signup | NOT RUN |
| Survival | first wrong, timeout, retry same pending, explicit finish, no free reroll, cap, next-song failure | NOT RUN |
| Endless text/audio | albums, hints, autocomplete, play/pause, next, offline and retry | NOT RUN |
| Accounts | register/login/logout, guest adoption, imported history, password change/delete, two accounts in same browser, verified stats | NOT RUN |
| Discord | mocked success/cancel/state mismatch/expiry/link conflict and callback redirects | NOT RUN |
| Challenges | creator result, fixed sequence, two challengers, duplicate result, sequence extension, failure and retry | NOT RUN |
| Leagues | invitation preview, outsider data protection, join, member board, leave/transfer, owner account deletion | NOT RUN |
| 1v1 | isolated contexts A/B; quick/private, ready, round, answer, disconnect/reconnect, rematch, forfeit, token authorization | NOT RUN |
| Profile/ranking | personal rank outside top N, ties, verified/imported distinction, season, achievements, empty state | NOT RUN |
| PWA and reliability | cache update, offline, mixed client/server versions, warmup, SIGTERM, restart and DB fault injection | NOT RUN |
| Accessibility & performance | keyboard, focus, reduced motion, screen reader, axe, Lighthouse, mobile keyboard, audio latency and memory | NOT RUN |

Recommended browser matrix: Chromium 390x844, 430x932, 768x1024, 1440x900; WebKit mobile emulation plus real iPhone Safari. WebKit emulation does not prove actual iOS behavior. Use two new contexts per multiplayer test and assert isolated player data.
