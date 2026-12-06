# beta-2.0.1 — current release gate

**Beta/staging only. Production NO-GO pending remaining verification.** Code: `964195584f5c945e91eaba8f6ece147fb0caf90f`. Previous beta-2.0.0 checklist retained below for audit history.

- [x] New branch created without merging or changing main/beta-2.0.0.
- [x] Signed guest identity and isolated imported history.
- [x] Persist Ranked sessions and transactional result receipts; server round IDs/deadlines; retry protections.
- [x] League transfer/succession, personal ranking, SSE identity checks, one-use OAuth state.
- [x] Extract page scripts/styles, remove executable inline scripts, improve responsive UI and accessible controls.
- [x] Real isolated Express/better-sqlite3 integration, 19 unit + 5 HTTP tests pass.
- [x] Remediate vulnerable dependency lock; clean npm ci and npm audit gate pass on final code.
- [x] Latest Playwright smoke tests passed on Chromium desktop/mobile and WebKit iPhone emulation.
- [ ] Resolve remaining axe contrast findings; physical Safari keyboard/audio/VoiceOver.
- [ ] Full all-mode E2E, full 1v1 matches, disconnect/restart/failure stress, real provider callbacks and deployed proxy/security checks.
- [ ] Decide durable live-duel state strategy; test crash/fault recovery; retain single process for Ranked store.
- [ ] Verify older-client rollout, admin auth storage/session lifecycle and all account-change flows.
- [ ] Rehearse database backup/restore and additive schema migration on sanitized copy; no production migration without approval.
- [ ] Deployment approval after evidence and staging acceptance; no main merge yet.

CI: https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686549842

## Final CI evidence

Final CI on code commit `964195584f5c945e91eaba8f6ece147fb0caf90f`: [run 47686549842](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686549842) completed SUCCESS. Clean install and npm audit (0 vulnerabilities); 19 unit, 5 HTTP and 10 Playwright tests passed, zero failures, two intentionally skipped duplicate mobile axe audits. All viewport smoke checks passed, including 404. Axe still reported 24 contrast nodes: home 3, leagues 1, duel 3, terms 9, privacy 8; ranking and discography zero, no critical violations in measured fixture views. Not full WCAG certification.

---

## Historical beta-2.0.0 report (superseded where noted above)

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
