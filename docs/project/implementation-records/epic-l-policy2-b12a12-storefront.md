# B12A12 | Disconnected Trade successor review and acceptance

2026-12-22 · Local synthetic engineering only · `feat/epic-l-policy2-storefront`

**Storefront concurs with proposed v1.2.0 for R4B implementation.** The earlier wire objections are resolved at the specified bytes. This is one owner's review. The transport remains unimplemented, privacy concurrence is outstanding and connected execution is blocked. No authorization for hosted testing, Shopify changes, real evidence, external delivery or customer activation.

## Provenance and proposed review pins

| Input | Revision or SHA-256 |
| --- | --- |
| Accepted storefront | 2d28b7eaf83247034005a9c35f49f1979a3c9807 |
| Independent generation and schema review | 7752eac8e02b03a81089d13edbb69b584fffae6e |
| Isolated initial profile | 1696f56138a178a1eef9f705388da13656a607c6 |
| Final client and first extended browser suite | f29653ff6d16c18c50794c7356e9ed474cbf97e1 |
| Tested storefront and corrected browser observer proposed for joint review | e2c2f0af8a60f1b36efea35dc518dd593ba1b519 |
| Tested R4A private parent | 868c489830754e73aec9cc9f28926b99571d50ea |
| R4A proposal and implementation record | 82a1ee2d2ba9880cc572a04b62c03a3690f10c24 |
| Contract Git blob | 0dfb6d05ebcf9a8fe015dce716d714a9f3e49f0a |
| v1.2.0, 35,548 raw bytes | b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e |

Read `C:/rlcc/data/epic-l-policy2-b12a-r4a-successor-proposed.json` directly and reviewed the corresponding `docs/project/implementation-records/epic-l-policy2-b12a-r4a.md` and private source delta. PowerShell Get-FileHash and Node raw Buffer digest agree. Compared git hash-object without filters, the pinned tree entry, raw blob, sidecar, independent canonical serialization and two deterministic generator checks after verifying both generator files against Git. No private module loaded. The backend record reports 87/87 runtime and 20/20 contract results. Those remain backend-owned evidence.

The B12A8 impact report independently matches the recorded comparison after separating its scope label. All twelve routes are affected, zero extra. Against v1.1.0 the existing methods, path patterns, byte ceilings, success codes, limits and generated digest pins remain. The three changed definitions are bootstrapRequest, group and options. Reviewed envelope semantics below cover the manual findings. Historical harness defaults remain disconnected, AWAIT_MUTUAL_REVIEW and UNRESOLVED for durable consent.

## B12A11 objections and decisions

| Question | Storefront decision and evidence | Required R4B evidence |
| --- | --- | --- |
| Durable START_OR_RESUME | Concur. The private establish path in gateway-r4-session.mjs distinguishes current from missing or well-formed stale credentials. A fresh explicit checkbox action is required. Current credentials resume the original deadline without a new cookie. Both modes use source admission and family replay checks. | Trusted listener identity, 10/source/min, ordinary 60/session/min, capacity 100, cross-instance replay and clock highwater. Exercise malformed and duplicate cookies, stale generation and restart. |
| Exact ROTATION_CONFIRM | Concur. Bind current rotated credential and active receipt grant to the exact challenge and successful verification nonce. Confirm uses a fresh nonce, changed CSRF and unchanged absolute expiry. No creation or fallback. The client checks the returned receipt against the challenged reference and withholds it pending confirmation. | Verify the actual adapter consumes the internal credential. Repeat overlapping rotations, both commit orders and delivery of out-of-order cookies under the pinned implementation. |
| Required and forbidden headers | Concur. Every actual operation requires X-Rhino-Gateway 1.2.0, X-Rhino-Time (13 digits, ±60 s) and fresh 32-hex X-Rhino-Nonce. Bootstrap forbids CSRF. Every other operation requires X-Rhino-CSRF and credential. Only upload requires X-Rhino-Reservation-Version, one digit 0–2. GET excludes content type and body. POST uses application/json and PUT uses application/octet-stream. | Reject duplicates, unexpected security headers, encoding, type parameters, unsolicited headers on preflight and untrusted identity. Exact origin, host, method and credentialed CORS. No preflight service calls. |
| Conservative errors | Concur. Only a closed UNAVAILABLE 422 proving structural rejection before private invocation can permit first-attempt correction. Opaque 403, bounded 413, format 415, unknown-route 404, uncertain 503, broken bodies and timeout confer no retry proof. A later 422 never unlocks an ambiguous submission. | Exercise real pre-admission versus post-commit failures. No Set-Cookie on error or internal diagnostic. Bound malformed traffic separately. |
| Explicit exit after rate denial | Concur. Ordinary 403 removes the entire service panel and invalidates peers. Only CSRF and its original deadline remain for a single explicit fresh-nonce revoke. Revocation demands an empty 204 before any confirmed message. The restrictive exception in gateway-request-authority.mjs bypasses only ordinary exhaustion. | Atomic nonce and family revocation with current credential, valid clock and CSRF. Expire cookie only on confirmed success. |
| Uncertain recovery and late UI | Concur. Any verify or confirm failure clears the panel, aborts pending work and signals peers including starts in flight. Re-entry requires reload and fresh consent. BroadcastChannel and a transient storage event carry only an invalidation hint. Freeze, pagehide and persisted pageshow guard suspended pages. | Cookie effects cannot be undone by clearing JS. If both notification paths are blocked, immediate peer clearance cannot be guaranteed. The server must independently deny stale authority. Recheck suspended tabs and missed signals on supported browsers. |
| Reservations and delayed uploads | Concur. The client retains one ordered manifest and group, rejects slot mismatch, group drift and version regression, and sends the acknowledged version on PUT. gateway-evidence.mjs checks the version at admission and across confirmation. Renewal requires explicit retry, same group and manifest, after expiry, maximum two. | Enforce earliest family, receipt and 600 s deadline plus generation, subject and target versions. Repeat renewal during intent, conditional object write, readback, D1 confirmation and orphan reconciliation. |
| Options and generated bytes | Concur. Require contiguous ascending indices from zero, unique permitted purposes and 1–3 distinct generated examples. Exclude documents for MACHINE_PHOTO. Client checks length and digest on download and again on copied bytes before PUT. | The contract lists hashes. Independently generated lengths are JPEG 2,068, PNG 5,835 and PDF 465 bytes. Pin the same lengths in the adapter. Require initiating ownership and no recovered upload rights. |
| Private credentials and projections | Concur. Wire session returns only csrf and expiresAt. The private verify result includes internal session material. Serialize only the closed receipt projection. Reject employee extensions, extra keys, noncanonical JSON and mismatched receipt or status. | Keep the host-only Secure HttpOnly SameSite=Strict Path=/ credential entirely outside JSON. Use a separate fixture secret for domain-separated CSRF. Suppress request paths, values, credentials, proofs, headers, bodies, evidence keys and staff data in logs. |

## Customer implementation and isolation

The original six theme scripts, Liquid, locales and routes are byte-identical to the accepted storefront. The opt-in build selects `scripts/lib/epic-l-policy2/trade-client/gateway-v12.js` and the successor blocks in shared `evidence.js`. The builder removes those blocks before historical minification so symbol selection and historical hashes reproduce. The alternate outputs live only in `scripts/fixtures/epic-l-policy2-b12a12/`. The fixture substitutes those two script responses at their original Trade paths with a test-only profile flag. There is no merchant setting, URL switch or new public route.

The same editable intake, registration, support and status components consume the restricted request function. The gateway enforces catalog cap five, closed final and pending state combinations and exact recovery reference. Existing snapshots retain the idempotency key with fresh proof and nonce. The 15 s browser timeout cannot establish noncommit under the 60 s server limit. Receipt life remains 86,400 s subject to current authority. Safety precautions, manual warranty review, Contact, keyboard access and deferred evidence remain. The only successful upload result is QUARANTINED with admission false.

The fixture in `scripts/lib/epic-l-policy2/b12a12-fixture.mjs` uses the existing Trade loopback HTTPS renderer with scripted synthetic outcomes, disposable cookies and no upstream. It exercises browser state, headers, timeout/loss handling and presentation. It simplifies clocks, grants, rates and storage. It cannot establish private transaction, timing, trust, authorization, provider or custody correctness. The original harness ignores the generated test certificate error and maps test hosts to an ephemeral 127.0.0.1 port. Independent trust configuration is required at R4B.

## Reproduction

Use the clean storefront root, linked Git objects, original read-only backend proposal and installed Node 24.13.0, esbuild 0.28.2, Playwright 1.61.1 Chromium and sharp 0.35.5. The two build commands regenerate only their respective outputs when --check is omitted.

```powershell
node scripts/build-epic-l-policy2-trade.mjs --check
node scripts/build-epic-l-policy2-trade.mjs --successor --check
node --test --test-timeout=130000 scripts/test-epic-l-policy2-b12a12.mjs scripts/test-epic-l-policy2-b12a12-review.mjs
node scripts/measure-epic-l-policy2-b12a12.mjs
foreach ($name in 'b12a','b12a6','b12a7','b12a8','b11f1','b11f2','b11f3','b11f4','b11f5','b11f6','storefront') {
  npm.cmd run "validate:epic-l-policy2-$name"
  if ($LASTEXITCODE -ne 0) { throw $name }
}
node scripts/validate-brand-performance-budget.js
```

The static budget command is expected to fail and remains binding.

## Qualification evidence

| Scope | Results |
| --- | --- |
| Independent v1.2 contract | 14/14 including all 12 route matrices. |
| Disconnected v1.2 Chromium | 19/19. 16 axe and width checks across checkbox, recovered status, rate exit and interrupted evidence. 1140, 768, 390 and 320 px. Zero axe violations, overflow or unexpected external browser requests. Space and Enter tested, including status result focus, intake retry, evidence and revoke. |
| Historical B12A | 1/1, 81 checks with 53 denials. |
| Historical B12A6 | 2/2, all 12 routes, 30 distinct nonces, 28 responsive accessibility checks with zero violations and overflow. |
| Historical B12A7 and B12A8 | 2/2 and 6/6. Six original assets reproduced. Inactive hub and Contact load zero customer JS. |
| Historical B11F1–F6 | 2 + 2 + 2 + 1 + 1 + 1 passed, including F1 and both F4 static prerequisites. F6 completed 45 accessibility checks across 15 states with zero violations, overflow or external browser requests. |
| Historical SF05 | 2/2, six routes, five normal-host denials, 60 accessibility checks across 15 states at four widths. Zero axe violations, overflow, external browser requests, activations or restored evidence rights. |

The historical commands exercised their original local fixtures during client development. No historical assertion or runtime asset changed afterward. The final combined run concerns the new profile and independent review only. The B11F and SF05 results do not establish v1.2 private interoperability.

Browser cases include stale verification nonces and challenges, overlapping confirmations, lost verify before and after cookie installation, missing rotated cookie, lost confirmation, changed deadline, both revoke/rotation orderings, delayed cookie expiry after a new opt-in, in-flight bootstrap invalidation, real Chromium freeze/thaw, missed channel fallback, late read and late 204, expiry, 60 ordinary attempts and explicit exit, unconfirmed revoke, synthetic host denial, invalid catalog, 422 and 202 intake, two-machine interruption, warranty safety, version rollback, changed group, stale delayed upload, interrupted PUT, identical renewed manifest, three sample digests, short and altered bytes, duplicate keys and unexpected private projections.

Two test findings matter for R4B. A pooled socket loss can lead to a transport retransmission with the same nonce. The fixture denies it before dispatch. Body truncation exercises a distinct ambiguous outcome followed by deliberate fresh-nonce retry. A delayed revoke cookie can erase a later cookie. The affected tab loses access on its next request and must explicitly restart. In the extended test run the Playwright body completion observer timed out on an empty 204. Its successor checks status, removed cookie, browser resource completion and subsequent paint. Both the initial failure and the rerun concern the test observer.

## Measured performance

All 12 theme scripts equal the B12A11 Git bytes. Compression uses raw directory order, concatenation without separators and gzip level 9. The second row substitutes the generated fixture files in memory. It estimates the release impact if the profile were adopted by measuring the combined stream.

| Inventory | Aggregate | Change | Excess over 10,240 |
| --- | ---: | ---: | ---: |
| Current theme | 18,535 | 0 | 8,295 |
| Synthetic v1.2 substitution | 19,973 | +1,438 | 9,733 |

Gateway standalone gzip rises from 2,487 to 3,856. Evidence rises from 1,187 to 1,246. Profile standalone route sums before evidence are status 4,833, registration 6,936 and support or warranty 6,445 bytes. The historical route checks apply to the historical build only. Both aggregate validation findings remain open. The isolated K/J recommendation stays at fb2d0d562a7e139912a9fc49ce157240c9ae062e pending owner acceptance. No combined branch projection or merge.

## Proposed R4 pins and stop conditions

The [six profile file digests](epic-l-policy2-b12a12-inventory.json) were reproduced from the proposed storefront pin. The backend R4A parent and proposal are reference inputs. A complete execution tuple still needs a separately tested R4B transport revision, joint digest acceptance, authorized local scope, approved fixture and trust pins. Do not use the browser double as an R4 adapter. Keep both worktrees separate. Any changed byte requires renewed impact review.

1. Backend R4B must bind the exact private facade. Exercise trusted 127.0.0.1-only TLS at https://shop.rhino.test:4443 and https://api.rhino.test:4443 with no proxy authority, redirects, cache, referrer or external egress. Verify cookie flags and original Max-Age, CSRF derivation, preflight, duplicate header and encoding rejection, bounded malformed traffic, size limits and redaction. No employee or audit route.
2. Product Owner approved disposable synthetic identities and generated examples via explicit checkbox without durable recording. Independent privacy concurrence is still required. No consent endpoint or inference of real consent. Test owner must define isolated stores, proof and delivery sinks, clock, egress controls, stop and reconciliation authority.
3. Repeat browser negatives with actual transport and durable authority after joint authorization. Stop on unexpected disclosure, traffic, duplicate acceptance or unresolved custody. Remove fixture substitution to restore the historical disconnected profile. Recheck Contact. Backend owns reconciliation of any committed or partial writes.
4. Preserve all eight [operational blockers](../epic-l-policy2-production-roadmap.md), prior cross-theme gates and separate B12B authorization. No deployment or connection by inference. Resolve the documentation-only reporting revision with `git log -1 --format=%H -- docs/project/implementation-records/epic-l-policy2-b12a12-storefront.md`.
