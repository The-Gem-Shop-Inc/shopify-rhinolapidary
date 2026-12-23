# B12A18 | Detached transport and revocation confirmation

**Concur with RECON-03 at detached scope. Recommend the isolated 23 B change for separate Product Owner review. Connected entry remains blocked.** See the [joint checklist and case trace](../epic-l-policy2-b12a18-joint-checklist.md) and [machine-readable evidence](../../../data/epic-l-policy2-b12a18-joint-review.json) with raw SHA-256 `f98a33600fc203bee88da6b6a2db2b6ea1f257ba78316405a536308fb3fcc373`.

## Local revisions

| Responsibility | Commit |
| --- | --- |
| Accepted storefront | `a7eac69ceddc859cadabfc72ba0250beb59c439c` |
| Backend reference | `309a39287e22c71eddecebb91f1e13855efd7f3a` |
| [Detached reproducer](../../../scripts/reproduce-epic-l-policy2-b12a18.mjs) | `8638279beb0fc43e54cef6d44a1133b36999f895` |
| Candidate only, feat/b12a18-eof-review | `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1` |
| Revocation, measurement and ledger tests | `ab2af938ac535fcd84c65c8aad3f5f28fb91bb87` |
| Locked source drafts | `0c43bc152768ba0d93cc4cc2e0dc36e583d1d531` |
| Original review packet and static checks | `7753092a025b3dea3e41e1ac8ea6f99ca67723f5` |

Read the pinned reconciliation record, qualification, generator, transport, ledger and tests using Git from C:\rlcc. Unrelated working files were excluded. Verified the explicit Node executable and process-local resolution, the backend tree and raw source digests. Regenerated the successor into an empty target using the exact previous transport. Verified both the generator check and byte equality. The generator SHA-256 is `b9c2982c3cc2416eef8f8c68322e6ba8894959d8b5b6c2f64a61766e784e322b`. The successor matches `9e11dd90ee3613fdc68ddec29a412d7e283098dbfa19ecf7ea11a18a8120849b`. Contract 1.2.0 remains 35,548 bytes, SHA-256 `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e`.

## Independent recheck on 2026-12-23

Continued from the existing local record `06bccb9dc5618d079aa406c6a029e5f1d4ad92b1` on the requested branch. Revised locked controls and independent tests at `0c010785c58fdb77b6721cf99f139fc7f5d670a7`. Updated evidence packet at `31ece25216e5f0798340b17b87f51dc108df6d12`. The local shell default was Node 24.13.0. The backend record's default of 26.1.0 describes its earlier environment. Used only the pinned Node 24.14.1 for qualification, without changing system settings.

The earlier C09 draft covered last-byte freeze alone. Freezing before the inherited successful browser exit would prevent that exit. The [revised order](../epic-l-policy2-b12a18-joint-checklist.md#c09-ordering-for-source-review) requires exact divergent lifetimes, the refused ninth request, proof of release, a fresh admission, late settlement, then verified revocation and a separate valid probe for the final freeze. The catalog hold and nine browser holds share one privileged ticket interface. The source checks verify ordering and pins only. The historical launch path and substring assertions remain ineligible for use. All 47 variants remain unexecuted.

## Independent transport and settlement results

| Run | Node HTTPS with disposable synthetic D1/R2 | Offline custody, settlement and SQLite | Cleanup |
| --- | --- | --- | --- |
| Backend adverse, retained | 20/22, exit 1 | — | Port released |
| First independent replay | 22/22 in 89.783 s | 30/30 in 0.925 s | Verified |
| Committed replay | 22/22 in 63.219 s | 30/30 in 0.898 s | Verified |
| 2026-12-23 replay | 22/22 in 79.137 s | 30/30 in 1.032 s | Verified |

The first backend overlap assertion ran after the client had completed its timeout response but before the server observed wire completion. Active, wire and distinct counts were 1/1/1. That subtest and its parent failed. The bounded wait for 1/0/1 corrected the test ordering with no transport change. Preserved the original record and earlier RECON-02 adverse evidence. The three independent runs repeat the same cases. Each 22 includes the parent. No browser used the private service.

- **Distinct slots** resolve the B12A17 concurrency objection. One private timeout survivor, one held response and six common requests reproduced 7 active, 7 wire and 8 outstanding. A ninth request was denied with unchanged private call count. Following release and observed terminal settlement, admission resumed. A slot persists through private settlement, handler completion and response finish or close. Empty wire counts alone cannot authorize shutdown.
- **Exact correlation** resolves the route-only objection for the validated envelope. A prior same-route completion, other nonce and other credential bypassed the hold. A matching duplicate could not transfer it. Denial after claim cancelled and froze. An identical physical copy racing the intended browser transaction remains a separate attribution problem. The two-connection test established a single durable admission and receipt. The actual incomplete-body test froze before the last byte and returned 503 with neither a new private call nor a receipt. The held watchdog expired and aborted once with zero outstanding work after stop.
- **Custody** passed 12 existing checks, eight settlement checks and ten new SQLite checks. Reviewed closed canonical encoding, signature verification against the registered reviewer digest, time, exact run and tuple, append-only revisions, stale digests, unsettled snapshots, lock contention and restart refusal. SQLite on this runtime reports experimental status.
- **Additional independent race** passed 1/1. The backend test maps all caught exceptions to a refusal. The [separate race](../../../scripts/test-epic-l-policy2-b12a18-ledger.mjs) requires both processes to report the same unredeemed run before release. It fails on startup, busy or process errors. One redeemed and one received the exact ledger refusal. Fresh processes observed persistence and refused both an exact replay and an independently signed receipt with a different valid issue time for the same run. Independently verified the single stored row, exact receipt bytes, snapshot digest and Ed25519 signature.
- **Limit** The local SQLite transaction protects its own rows. Its synthetic evidence digest and favorable flags cannot certify real D1/R2 state. No enrolled independent reviewer, external storage fence, authenticated permit, actual disposal proof or crash recovery process was qualified. Keep the external stop and custody gates in the checklist.

## Revocation qualification

The isolated branch changes only `scripts/lib/epic-l-policy2/trade-client/gateway-v12.js` and `scripts/fixtures/epic-l-policy2-b12a12/rhino-customer-gateway.js`. Source SHA-256 `f52ba11ed7f41cedb512dcf66fbabe9c23d5491141c578223b0365ea8bec009b`. Generated SHA-256 `d09fb9420c4dafdfa9ffdccd2f68eb223d42900e6d09dc3bb1a60a5c3615eea3`. The candidate requires exactly 204 and absence of Content-Type, then either no body or a first read ending without a chunk. Retains the bounded abort, current revoking guard, focus and exact localized notice. A chunk, read failure, rejection or timeout cannot confirm. A stale page must stay invalidated.

| Scope | Result |
| --- | --- |
| Accepted storefront broader suite | **65/70** in 185.863 s, same five exact confirmation timeouts |
| Isolated candidate against unchanged B12A12 tests | **19/19** in 68.310 s |
| [Additional revocation suite](../../../scripts/test-epic-l-policy2-b12a18-revocation.mjs) | **18/18** including asset regeneration |
| [Inventories and six cold routes](../../../scripts/test-epic-l-policy2-b12a18-inventory.mjs) | **2/2** |
| Additional independent SQLite race | **1/1** |
| Static source and packet review | **6/6** |
| Above four additional suites together | **27/27** in 56.987 s (earlier 24/24 in 55.429 s) |
| B12A, B12A6, B12A7, B12A8 and SF05 | **13/13** in 122.386 s |

The pinned client still requires a null body and stays uncertain with Chromium's empty stream. Failures affected resume/rotation, revoke-first, delayed revoke, freeze without BroadcastChannel and revoke after ordinary rate exhaustion. The isolated branch passed the same strengthened cases. No fixture, assertion or policy baseline on the accepted branch was replaced. The isolated checkout was removed after verification. The local branch and pinned Git blobs remain.

The expanded tests also reject a zero-length chunk with a pending end-of-stream and an interrupted read after an initial wait. A mutation observer counts exact confirmation inserts even if subsequently cleared. Both new negatives stayed uncertain. The original browser probe first passed 15/16. It incorrectly required a dropped socket to surface as Fetch rejection. The fixture can deny a retransmitted nonce. The corrected probe requires either TypeError without replay or 403 with exactly one replay. It requires a single simulated commitment and exact uncertainty for both. The successful repeats saw one replay and 403. This is a disconnected observation only.

The 204, wrong status, truncated 200, dropped response and real 15 s timeout use the B12A12 loopback double. Controlled Fetch projections exercise null body, invalid media type, nonempty, locked and failed streams, delayed EOF, freeze, peer and storage invalidation and document replacement. The existing suite separately covers a delayed cookie erasing a newer family cookie. These tests cannot prove wire framing hidden by Fetch, actual durable revocation, trusted TLS or physical browser identity. Require private, browser and wire witnesses separately.

## RHINO-JS 2.0.0

Gzip level 9 over concatenated raw bytes in the frozen inventory order. Each group and aggregate compressed independently. K/J bytes read from `fb2d0d562a7e139912a9fc49ce157240c9ae062e` without merging.

| Selection | Customer | Other | Aggregate | Remaining to 20,480 |
| --- | ---: | ---: | ---: | ---: |
| Current | 6,606 | 12,473 | 18,535 | 1,945 |
| Current plus K/J | 6,606 | 11,791 | 17,702 | 2,778 |
| Pinned successor | 8,023 | 12,473 | 19,973 | 507 |
| Pinned successor plus K/J | 8,023 | 11,791 | 19,129 | 1,351 |
| Isolated EOF | 8,047 | 12,473 | 19,996 | 484 |
| Isolated EOF plus K/J | 8,047 | 11,791 | 19,151 | 1,329 |

The only changed file is the successor gateway, 3,856 to 3,879 B under the rounded 3,904 B limit. The group grows 24 B with 17 B remaining under 8,064. The combined aggregate grows 22 B. The packet records every standalone file. The repeat compared every size, group, aggregate and browser measurement directly with the stored results. The validator **rejects both experimental selections for positive file growth**. Ratified thresholds and source identities are unchanged.

| Cold route | Pinned customer initial / complete | Candidate customer initial / complete | Candidate all Rhino initial / complete | Customer caps |
| --- | ---: | ---: | ---: | ---: |
| Support hub | 0 / 0 | 0 / 0 | 1,649 / 1,649 | 0 / 0 |
| Contact | 0 / 0 | 0 / 0 | 1,649 / 1,649 | 0 / 0 |
| Status | 4,833 / 4,833 | 4,856 / 4,856 | 6,505 / 6,505 | 4,864 / 4,864 |
| Registration | 6,936 / 8,182 | 6,959 / 8,205 | 8,608 / 9,854 | 7,040 / 8,320 |
| Support request | 6,445 / 7,691 | 6,468 / 7,714 | 8,117 / 9,363 | 6,528 / 7,808 |
| Warranty inquiry | 6,445 / 7,691 | 6,468 / 7,714 | 8,117 / 9,363 | 6,528 / 7,808 |

The 1,246 B evidence file loaded once after deliberate review on each of the three forms. Decoded script bytes matched the selected sources. The 10,240 B Rhino route ceiling retains 386 B on registration. Status has eight customer bytes left. Hosted performance remains separate.

The repeat measured SF05 in 72.396 s (original packet 76.428 s) across 15 states at 1140, 768, 390 and 320 px, 60 accessibility checks, zero axe findings, overflow or external browser requests. B12A6 measured 12 routes, 30 distinct nonces and 28 audits with zero violations or overflow. Both governed builds matched six current and two pinned successor outputs. Static brand performance, homepage performance, navigation, global IA, storefront JS and Rhino sections passed. Global IA still reports ten dependencies. Two Epic G sections have preset warnings. The separate section-pattern validator still fails for the Epic G directory, Epic G navigation and B08 intake markers. Carry the inherited Theme Check warning. No hosted check or preview.

## Reproduction

Run from the storefront root in a fresh PowerShell process with existing pinned local dependencies and Git objects. Keep the original broad run visible even on its expected five failures. No connected runner is used.

```powershell
$nodeHome=Join-Path $env:NVM_HOME 'v24.14.1'
$node=Join-Path $nodeHome 'node.exe'
if((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash -ne '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f'){throw "runtime drift"}
$env:PATH=$nodeHome+';'+$env:PATH
$env:WRANGLER_SEND_METRICS='false'
if((Get-Command node.exe).Source -ne $node){throw "wrong resolution"}
& $node scripts/reproduce-epic-l-policy2-b12a18.mjs
& $node --test --test-concurrency=1 scripts/test-epic-l-policy2-b12a18-revocation.mjs scripts/test-epic-l-policy2-b12a18-inventory.mjs scripts/test-epic-l-policy2-b12a18-ledger.mjs scripts/test-epic-l-policy2-b12a18-review.mjs
& $node --test --test-concurrency=1 --test-timeout=360000 scripts/test-epic-l-policy2-storefront.mjs scripts/test-epic-l-policy2-b12a.mjs scripts/test-epic-l-policy2-b12a6.mjs scripts/test-epic-l-policy2-b12a7.mjs scripts/test-epic-l-policy2-b12a8.mjs
$files=foreach($name in 'b12a12-review','b12a12','b12a13-policy','b12a13-headers','b12a13-routes','b12a14-runtime','b12a14-source','b12a15-reconciliation'){"scripts/test-epic-l-policy2-$name.mjs"}
& $node --test --test-concurrency=1 --test-timeout=360000 @files scripts/test-rhino-js-2.mjs scripts/test-epic-l-policy2-b12a17-review.mjs
& $node scripts/build-epic-l-policy2-trade.mjs --check
& $node scripts/build-epic-l-policy2-trade.mjs --successor --check
& $node scripts/validate-brand-performance-budget.js "--report-dir=test-results/b12a18/performance"
foreach($part in 'navigation-spec','global-navigation-ia','storefront-js-contracts','rhino-sections','homepage-performance','rhino-section-patterns'){
 & $node scripts/validate-$part.js
 Write-Output "$part returned $LASTEXITCODE"
}
```

For the separate 19-case run, create a fresh detached worktree under the storefront's ignored test-results directory at `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1`. This allows normal dependency resolution from the parent. In that directory run the successor build check and `& $node --test --test-timeout=300000 scripts/test-epic-l-policy2-b12a12.mjs`. Verify a clean worktree before removing only that checkout. Do not update the active inventory.

## Decision requested

Approve or decline this exact isolated gateway identity and 23 B file increase. Recommend approval to avoid false uncertainty after a completed empty revoke. Preserve all ceilings and require a separate reviewed growth record and successor selection. Next proposed batch **B12A19** should reconcile the decision and repeat the full disconnected suite against the selected identity. In parallel, specify independent transaction observation, external stop and the actual D1/R2 custody fence with the backend owner. All 47 connected variants remain unexecuted. All eight operational blockers remain active.
