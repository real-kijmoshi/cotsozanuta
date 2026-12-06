# beta-2.0.1 — rendered UX audit update

Preserved black/red music-first visual language and native HTML/CSS/JS. Page CSS/JS extracted without replacing frontend framework. Daily is primary, Endless/Ranked/1v1 remain distinct; personal ranking available. Autocomplete has accessible labels/options, keyboard controls, pointer handling; auth modal has focus management; reduced-motion support and offline/reconnect feedback improved.

Browser smoke tests on Chromium desktop/mobile and WebKit iPhone 13 exercise Daily text game, route viewport widths and two-player lobby/ready. First WebKit run identified discography overflow (4 px); responsive fix passed subsequent run. Later run identified 404 overflow (17 px), specifically footer and decorative background; responsive wrapping and decoration bounds implemented, retest passed final CI.

Axe baseline from run 47686125936: homepage 1 critical aria-required-children node + 19 serious contrast nodes; ranking 4 contrast, leagues 1, duels 3, terms 12, privacy 11; discography zero violations. Replaced invalid tablist groups and improved text contrast, final audit comparison below. Axe test is a report, not a zero-violations gate. Physical Safari keyboard/audio, VoiceOver, every modal state and every game mode remain unverified. Navigation timings from fixture pages do not certify live-site performance.

## Final CI evidence

Final CI on code commit `964195584f5c945e91eaba8f6ece147fb0caf90f`: [run 47686549842](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47686549842) completed SUCCESS. Clean install and npm audit (0 vulnerabilities); 19 unit, 5 HTTP and 10 Playwright tests passed, zero failures, two intentionally skipped duplicate mobile axe audits. All viewport smoke checks passed, including 404. Axe still reported 24 contrast nodes: home 3, leagues 1, duel 3, terms 9, privacy 8; ranking and discography zero, no critical violations in measured fixture views. Not full WCAG certification.

---

## Historical beta-2.0.0 report (superseded where noted above)

# Cotsozanuta 2.0 — UX / accessibility audit

Scope: **static source review of all 12 HTML views plus shared account/theme CSS and JS**, not a rendered mobile/desktop audit. No browser, screenshots, Lighthouse, axe or real Safari were available. Do not interpret source observations as visual test passes. Preserve existing black/red visual language, typography, music-first tone and HTML/CSS/JS stack.

## Product direction

The homepage should answer "what can I play now?" within one screen. Daily is primary, Endless is free practice, Ranked and 1v1 are distinct competitive paths. Text/audio selection stays visible and contextual. Account is optional for trying the game and prompted only when it adds value. Keep the current branding, not a new dashboard aesthetic.

Implemented: Daily moved to first homepage card; direct Daily action; quickstart is on demand rather than a delayed modal; its play action now opens Daily. The shared calendar and countdown now use Warsaw time. These changes have source syntax validation, not visual or interaction acceptance.

## Page-by-page findings and acceptance criteria

| View | Evidence / issue | Priority and remediation | Acceptance test |
|---|---|---|---|
| / (index.html), home | 4,562 lines at baseline, multiple actions, splash hero, account card and leaderboard; previous delayed onboarding interrupted user. | P1: Daily first, primary visual emphasis and compact action area; keep Ranked and 1v1 visible without scrolling on target phone; avoid blocking first visit. First source changes implemented. | 390px/430px and 1440px: find and launch each mode; no forced account or delayed overlay. |
| / Daily, Ranked, Survival, Endless and /c/:code | Shared global state, input auto-focus, direct fetches, placeholder-only autocomplete, client countdown. | P1: clear clue + answer + primary audio action; accessible labeled combobox/listbox, touch pointer selection, stale response cancellation, input visibility above keyboard, absolute server deadline, error/retry same round, no ghost updates on mode change. | Real iPhone Safari keyboard, VoiceOver; play/pause/replay; tap/Enter; latency/offline; screen rotation and timer background/resume. |
| /ranking | Separate all-time/season/daily navigation, responsive CSS, limits to top rows. | P2: personal position independent of top list, clarify ties/verified labels, persistent filters, loading/empty/error states. Warsaw date key implemented. | Player outside top 100, logged out/in, empty season, filter retained and focus visible. |
| /u/:username (profil.html) | Heatmap horizontally scrolls; password fields use placeholder; public summary combines historical and played data. | P2: label verified vs imported stats, clarify personal bests, accessible field labels and account action confirmations; date key implemented. | Empty/new/old/imported-only account, long nick, keyboard access, deletion/re-auth. |
| /ligi and /ligi/:code | Invite preview previously displayed members and scores; owner leave can delete league. | P1: membership privacy fix implemented; invitation preview still shows league name/count and join action. Separate transfer and destructive deletion; communicate errors. | Guest preview has no member rows; after join standings appear; owner transfer and safe leave. |
| /pojedynek and /d/:code | Quick/private, lobby, live SSE, session storage room token and autocomplete. | P1: distinguish waiting/reconnecting/disconnected/expired; keep invite and ready accessible; render server clock, prevent duplicate actions, show rematch/forfeit state, mobile keyboard. | Two isolated contexts, one loses connection, reconnect within grace, rematch; no stale room data. |
| /discografia | Search input and responsive CSS; fetch catalog. | P2: named search, accessible empty/loading/error, keyboard navigation, long album/title overflow; lazy covers. | Slow/failing catalog, no results, long artist names at 320px. |
| /admin | Dense forms and charts, mobile breakpoint; localStorage token, unlabelled inputs. | P1: explicit labels, strong authentication, non-destructive default, admin Daily conflict messages, accessible confirmations and predictable date. Played-date edit guard implemented server-side. | Mobile/desktop authorized/unauthorized, no secret exposure, attempted edit of used date yields clear conflict. |
| /admin/stats | Charts and scrolling tables, bearer token storage. | P2: explain trusted vs telemetry metrics, date semantics, table alternatives for charts, loading/error. | No data, large data, responsive table, unauthorized view and token expiry. |
| /regulamin | Static text, headings. | P2: verify documented Survival, Daily timezone, private league, data verification rules against actual code; check keyboard and reading width. | Mobile/desktop text readability, links and updated game rules. |
| /polityka-prywatnosci | Static privacy text with localStorage/transfer descriptions. | P1: ensure disclosure matches actual cookies, account imports, public profiles, retention, providers and deletion behavior. Source text mentions both local-only storage and import; clarify. Legal review required; no unsupported compliance claim. | Data inventory vs privacy text; all links and mobile table widths. |
| 404 and /scheduled-maintenance | Standalone responsive views. | P2: accessible main landmark, direct recovery/home action, meaningful status and no reload loop. | Direct missing URL; maintenance state, keyboard, offline fallback, correct HTTP status. |

## Cross-cutting issues

- Accessibility: real labels and semantic buttons, accessible combobox options, state announcements without excessive audio/chatty updates, focus trapping and restoration, Escape, reduced motion across animations, contrast measured rather than assumed, 44px touch targets where feasible.
- Mobile: account code uses visualViewport for navigation; this does not prove gameplay answer visibility. Test iOS safe-area and keyboard behavior, avoid unwanted focus/scroll, maintain one-handed controls.
- States: common loading, retryable failure, empty, offline/reconnecting and unauthorized states. Ranked retries must preserve the session and pending round, never silently start new ranked games.
- Audio: one controller for play/pause/progress/error/end; no stale listeners, avoid autoplay without gesture, retain volume and clear feedback if preview unavailable.
- Architecture: extract feature modules incrementally from index.html, shared API client, audio state, dialog manager, date utilities and design tokens. No new framework. Establish E2E coverage before large extraction.
- PWA: versioned assets and controlled update UX; mixed old/new clients are a release risk after explicit Ranked skip change.
- Performance: baseline not measured. Proposed gates: mobile LCP ≤2.5s, CLS ≤0.1, INP ≤200ms at 75th percentile in field data when available; local Lighthouse/trace for lab regression, audio request and autocomplete latency measured separately. Do not claim these targets were achieved.

## Visual regression acceptance

Capture existing brand reference, then compare actual browser screenshots at 320, 390, 430, 768 and 1440 CSS pixels; test real Safari, Chromium and WebKit. Include home, game states, leaderboard, account modal, league invite, duel lobby/round/reconnect, admin forms and static pages. Manual keyboard/VoiceOver review in addition to axe; no critical accessibility violations; no horizontally clipped controls. Status: NOT RUN.
