# Epic L Policy 2.0 B11D2 — Durable attachment groups and derivative custody

Baseline b5e651ca7ca486ebb735663b49c4c51e2f1cec78. Product Owner approved continued local engineering and opened Docker. No hosted mutation, customer records, production intake or actual operational grants.

## Successor boundary

Migration 0016 is deliberately opt-in in migrations/epic-l-policy2-evidence-next, separate from the historical staff migration sequence. The B11C generated source fixture applies it explicitly. Four new tables and 32 fields are classified in the successor progress inventory; the nested manifest and R2 original/preview namespace are also classified. Historical migrations and schema validation remain unchanged. No production deployment configuration or public route is introduced.

Each immutable group is bound to an exact case, related event, purpose, uploader, command, case version, assignment, verified human binding version and upload grant version. D1 validates count, per-file size, aggregate size, declared format, unique fixture reference and event relationship before reserving. Replay must match the canonical manifest. Five 10 MiB descriptors (50 MiB total) pass; a sixth or oversized member fails. These are per-group limits, not a global quota. Reservations expire after ten minutes. Existing safety hold and initial report behavior are not changed.

## Storage and authority

An original is written conditionally to b11d2/<group>/<slot>/original with exact SHA-256 and verified bytes. It is never overwritten. D1 records original storage only after current authority recheck; the event trigger binds current upload or inspect authority and original digest. An independent inspector processes the original through the existing B11D1 synthetic processor. Preview metadata is durably reserved before the conditional derivative write. The derivative must independently pass the strict PNG validator and match its own digest and size. A lost confirmation can reconcile the existing derivative without rerunning decoding. PDF remains pending; missing or adverse synthetic inspection cannot create a new preview. No admission, original retrieval endpoint, disposition or customer release exists.

Preview retrieval requires current verified human identity, original download grant and separate preview grant. It verifies both original and preview bytes, rechecks grant versions, and returns only a private no-store attachment. This is synthetic review, not customer content release. Dependencies are enumerated only for internal scoped planning; not a releaseable export. All originals, derivatives, missing and uncertain storage remain preserved, regardless of reservation expiry or case state, pending a successor retention/disposition contract. Cross-service authority checks cannot undo a valid read or write already performed; D1 and R2 are not one atomic transaction.

## Compatibility

Historical B11C readSnapshotRows checks exact table coverage and denies an unknown schema. B11A/B11B legacy export counts and dependency planning now explicitly reject successor tables before building incomplete discovery or disclosure manifests. The successor migration is never implicitly applied to established demo or recovery workspaces. This proves fail-closed compatibility, not full successor archive compatibility. Full successor archive capture/restore, independent checkpoint and disposition integration, derivative retention/hold propagation, immutable replacement revision relationships and UI workflow remain unimplemented. Do not activate successor storage until those paths are qualified.

## Docker and scanner qualification

Docker Desktop Linux engine 29.8.2 was available. Existing Creosmark containers were left unchanged. Pulled the official clamav/clamav:stable image and recorded digest sha256:cc5dfc094ba3afcec914ce00a860e9263d24ac6625131fc69c943cdd2bae5f56. Used disposable containers with no mounts, no published ports, --network none, 2 GiB RAM and 1 CPU. Engine 1.5.5; database 28196, November 29, 2026. Generated benign input returned exit 0 and standard EICAR test signature returned exit 1. First shell invocation had a quoting/line-ending issue; rerun using LF-only stdin returned verification exit 0. Engine warned that signatures are older than seven days. No freshclam update attempted. No real clamd integration or malware clearance; actual proof is isolated engine detection only. Image remains cached. Official documentation: https://docs.clamav.net/manual/Installing/Docker.html and https://docs.clamav.net/manual/Usage/ClamdProtocol.html. B11D3 must validate fresh signatures, real stream protocol, enforced scan limits and separate PDF processor before any operational evidence admission.

## Acceptance

Actual local D1/R2 test: three groups including the maximum descriptor reservation, one near-limit 9,917,060-byte PNG, JPEG and PDF candidates, two confirmed previews, one preserved unconfirmed original after authority revocation, restarted runtime, unchanged legacy archive protection and explicit export refusal. Test measures generated data only. A preview write with lost confirmation is reconciled; unauthorized scope, corrupted original input, missing preview grant, self inspection, mismatch replay, over-limit reservation and revoked permission are denied. All eight readiness blockers and R3-009 operational block remain active.

## Final verification

All seven scoped npm gates passed: B11D2 D1/R2 integration, B11D1 six processor tests, B11B evidence integration and two browser/accessibility tests, B11C four archive integration tests and one browser/accessibility test, R3 23/23, registers and Theme Check (646 files, no offenses). Final generated original 9,917,060 bytes; preview 1,111,591 bytes. Three groups, two confirmed previews and one preserved uncertain original. No dependency versions changed. Historical security suites were not rerun; their implementations remain unchanged.
