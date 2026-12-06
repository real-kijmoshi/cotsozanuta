# Cotsozanuta 2.0.2 — release audit

Code tested: `2792ab571bb5106521a3f1a69617965abf338ba7`. Evidence: [CI run](https://github.com/real-kijmoshi/cotsozanuta/actions/runs/47708956201). Previous audit: [beta-2.0.1](https://github.com/real-kijmoshi/cotsozanuta/tree/beta-2.0.1/AUDIT.md).

## Findings and remediation

| Finding | Status in 2.0.2 |
|---|---|
| Client-controlled anonymous identity | Signed server-issued guest identity inherited from 2.0.1 |
| Duplicate Ranked results / process restart | Durable result and session handling inherited from 2.0.1 |
| Timer drift | Authoritative deadlines and round-trip clock-offset estimate |
| Daily Audio reveal desynchronization | Server validates absolute reveal target; UI waits for acknowledgement and retries without double increment |
| Discord OAuth state | Signed, expiring, one-use state bound to initiating identity (2.0.1); live provider remains to be verified |
| Active 1v1 lost on restart | SQLite checkpoints; reconnect both players within 60 seconds to resume; pause deadlines during recovery |
| SSE token leakage | Authenticate through cookie; no URL token accepted |
| Audio fragment client bypass | Server-side clipped MP3 for Daily, Ranked/challenges and duels; authorized step and round; no raw CDN URL in competitive payloads |
| League ownership | Explicit transfer and safe succession (2.0.1) |
| Administrator credentials | Revocable opaque HttpOnly, SameSite Strict cookie; Secure in production; hashed sessions; legacy bearer and password-header auth removed |
| Failed duel result insert | Durable completion intent and retry; unique result identity; no rematch while saving |

## Residual risk

Audio is not cheat-proof: external recognition, manual lookup and disposable identities remain possible; casual Endless retains direct preview behavior. The encoder has bounded input/output, timeouts, concurrency and memory cache; production throughput has not been measured. Recovery assumes a single app process and persistent SQLite volume. Active rooms have finite retention and reconnect deadlines. Provider failures intentionally do not fall back to exposing full competitive audio. Review provider permissions/terms before public release. No production secrets or database were accessed.

## Release decision

Code candidate passes automated checks. GO for staging after FFmpeg installation; production GO is conditional on the host/provider/manual smoke and backup/restore gates in RELEASE_CHECKLIST.md. No deployment or main merge was performed.
