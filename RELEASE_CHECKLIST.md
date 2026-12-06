# Cotsozanuta 2.0 — release gate

**Decision: NO-GO.** Scope: beta-2.0.0 at eb0614acadb4007145ffbe8ba9405f95d36ea474 plus audit docs. Do not promote solely because 14 targeted tests passed.

## Required before promotion

- [x] Pin baseline and record changes in logical commits.
- [x] Implement shared ranked pending issuance and account ownership checks.
- [x] Add explicit Ranked skip and correct Survival first-miss behavior.
- [x] Share Warsaw calendar between core server and player pages.
- [x] Tighten CSRF origin policy, hide private league standings from nonmembers.
- [x] Separate newly awarded daily achievements from imported history.
- [x] Make Daily completion/histogram atomic; protect already-played puzzle from admin edits.
- [x] Execute 14 isolated tests, verify Git blob hashes and compile 27 changed JS/script units.
- [ ] P0: replace client-controlled guest identity with server-issued proof, safely handle legacy adoption and guest-to-account transition.
- [ ] P0: durable unique result/submission IDs, transaction receipts and restart-safe Ranked/challenge/duel behavior.
- [ ] P0: run real Express + better-sqlite3 integration with an isolated temporary database and deterministic song provider. Assert zero skipped mandatory tests.
- [ ] P0: run Playwright Chromium/WebKit and real mobile Safari; cover every mode, account linking and two independent multiplayer contexts.
- [ ] P1: round version/request idempotency, server deadline, stale responses, challenge shared sequence consistency, Daily start/finish eligibility policy.
- [ ] P1: rate-limit/proxy topology, production Secure cookies, Discord state, admin authentication/CSP, SSE token redaction and authorization.
- [ ] P1: prevent untrusted telemetry/history from appearing as verified profile or competitive statistics.
- [ ] P1: ownership transfer and account-deletion behavior for leagues; no accidental destructive cascade.
- [ ] P1: PWA update/backward compatibility, offline/reconnect, service worker cache policy and UI mobile keyboard.
- [ ] P1: graceful shutdown/health readiness, live game restart behavior and database failure drills.
- [ ] P2: finish page UX/accessibility, frontend module extraction, perf audit and regression budgets.
- [ ] Review privacy policy/game rules and historical UTC keys; do not silently rewrite old records.
- [ ] Dependency audit and package/lock install on actual target Node version.
- [ ] Verify production deploy topology (including whether branch pushes auto-deploy), secrets configuration, and backup/restore on nonproduction copy.
- [ ] Explicit approval for production deployment and for any future PostgreSQL data migration.

## Safe staging procedure

1. Create dedicated staging environment with a blank DB, dummy accounts and fixtures. Do not reuse production database or secrets. Add test DB path guard first.
2. Run npm ci, npm test under Node 22+, HTTP integration, E2E, accessibility, performance and failure scenarios. Record exact commit, commands, results, timestamps and artifacts; do not mark an unexecuted test passed.
3. Validate old and new clients across the Ranked skip API change, service-worker update and cache rollback. Confirm PUBLIC_ORIGIN/forwarded scheme against reverse proxy and cookie flags.
4. Back up SQLite using a consistent online backup or controlled shutdown; include WAL considerations. Restore to a disposable environment and verify counts/schema.
5. Roll out only after blockers close. Start with one worker; monitor error rates, result duplicates, song issuance, SSE reconnects, auth failures, midnight transitions. Rollback uses previous application commit and verified compatible data; no automatic deletion/rewriting of user records.
6. If staging/production auto-deploys from beta, treat current changes as unapproved for promotion until gates close; pause promotion, not production user traffic.

## Explicit non-actions

No production DB touched, no production leaderboard submissions, no migration to PostgreSQL, no framework replacement, no deployment command executed. Existing historical achievements and guest records preserved. No visual or full runtime test pass claimed. The release manager must verify external deployment configuration and existing data compatibility.
