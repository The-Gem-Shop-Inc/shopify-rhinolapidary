# B12A13 | Independent transport review and performance reconciliation

2026-12-22 · feat/epic-l-policy2-storefront · Local synthetic scope

**Concur with R4B as the candidate private transport for a separately approved local trial.** No material mismatch found against the pinned v1.2.0 interface in this review. Accept the perimeter limits only for the isolated single-source fixture. Connected browser acceptance, independent privacy concurrence, external network containment and execution authority remain open.

## Evidence chain

| Checkpoint | Exact revision |
| --- | --- |
| Accepted storefront | 127765cac4e266ba020635c2a384fc448fc02971 |
| Reproduction and independent Chromium header comparison | cf2419a38c0e19d347c6e07227d65edde8212bb3 |
| Tested storefront tooling, inventories and policy proposal | 19d08ad9966741a6858dc7462f9e55a70dac4162 |
| Preserved B12A12 client | e2c2f0af8a60f1b36efea35dc518dd593ba1b519 |
| Backend tested transport | 0b6b8f12e7de838b53f668d98c3c32a3291d9bea |
| Backend record | e17b21fad9091e872eb548f96e13bcc2d6a298f5 |
| K/J recommendation, isolated | fb2d0d562a7e139912a9fc49ce157240c9ae062e |

The backend record is a direct child of the transport commit. Compared raw Git blobs at both revisions against an isolated export. Contract v1.2.0 is 35,548 bytes, Git blob 0dfb6d05ebcf9a8fe015dce716d714a9f3e49f0a. Its SHA-256 is b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e. Independently reproduced prior generator and header checks. No changes to the backend worktree, historical tests, theme files, manifests, dependency versions or live validators.

| Pinned backend path | SHA-256 |
| --- | --- |
| server/epic-l-policy2-lifecycle/gateway-r4b-transport.mjs | 08d33f82e766aca35327b74a9540ffbee421bbfb365b44160e6e94aa85dcef77 |
| scripts/test-epic-l-policy2-b12a-r4b.mjs | bf148628f579a2611e50dad7044b7bc119dc0b86cca4631023357ae87f592d5c |

## Independent execution

From the storefront root run these in order. The first command requires port 4443 free. It exports only pinned inputs under a fresh ignored test-results directory, checks dependency versions against the backend lock and invokes the original Node test on disposable Miniflare D1/R2. No Trade code runs against that listener. On failure inspect and reconcile the isolated directory before disposal. Never run a browser test against that listener in this batch.

```powershell
node scripts/reproduce-epic-l-policy2-b12a13.mjs
node scripts/measure-epic-l-policy2-b12a13.mjs --check
node scripts/build-epic-l-policy2-trade.mjs --check
node scripts/build-epic-l-policy2-trade.mjs --successor --check
node --test --test-concurrency=1 scripts/test-epic-l-policy2-b12a13-headers.mjs scripts/test-epic-l-policy2-b12a13-policy.mjs scripts/test-epic-l-policy2-b12a13-routes.mjs scripts/test-epic-l-policy2-b12a12-review.mjs
node scripts/validate-brand-performance-budget.js
```

- Two independent focused runs passed **13/13 each**, including the parent result. Final parent 35.048 s, process 41.150 s. Node 24.13.0, Wrangler 4.173.1, Miniflare 5.20261208.1, sharp 0.35.5, Ajv 8.20.0. Node trusted the ephemeral leaf directly. All twelve operations and preflights exercised. Fixture removed and 127.0.0.1:4443 available after both runs. The full 120/120 remains backend-reported.
- Both runs reproduced overlapping redacted counters. Accepted 106, preflight 12, private calls 122, denied 70, malformed 56, perimeter denied 3, adapter failures 2, parser denied 2, active 0, invalid in window 0.
- Separate local tests **20/20** including 14 proposal checks, one neutral Chromium header test covering 24 envelopes, three proposal arithmetic tests and two routing checks. Both builds reproduced. No combined K/J execution. The last command fails as intended under both unchanged 10,240-byte inventory assertions at 18,535. See [performance decision](../epic-l-policy2-b12a13-performance.md).
- The neutral Chromium 149.0.7827.55 probe used a static CSS document with no script and an unrelated loopback echo on an ephemeral port after R4B stopped. All 12 OPTIONS and 12 actual requests matched the header matrix, method, origin, Host, SNI, cookie presence, no duplicate names and absent Referer. A first attempt using a Playwright-fulfilled top-level document was blocked by Chromium loopback address-space policy before reaching the echo. A real local navigation passed without a permission override. The echo reused historical test certificate-error handling. This does not establish trusted Chromium TLS or connected CORS. The native route measurements used the separate B12A12 browser double only.

## Transport adjudication

| Area | Judgment and limits |
| --- | --- |
| Peer identity and certificate | Concur. Explicit LOCAL_SYNTHETIC_R4B, production rejection, TLS ≥1.2, exact IPv4 peer, listener and port, exact api.rhino.test SNI, Host api.rhino.test:4443 and Origin https://shop.rhino.test:4443. Pinned trusted leaf success, untrusted chain rejection and separate wrong-SNI, Host and origin denials. Browser trust remains untested. |
| Header and preflight matrix | Concur. Exact security set, full matched preflight, no private invocation. Browser-managed ordinary headers are distinct from required custom headers. No CSRF on either bootstrap mode, required otherwise. Only PUT carries one-digit version. No proxy assertion, duplicate header, query, arbitrary source, encoding, redirect or credentialed preflight. Preserve a blocking outcome if a browser requires a different matrix. |
| Canonical data | Concur. Fatal UTF-8, parse then byte-equivalent JSON.stringify text, closed Ajv validation and duplicate-key rejection. No independent key sorting. GET body zero, ordinary JSON 4,096, intake 16,384 and binary 10,485,760 byte ceilings. Both framing and collected length checked. Generated sample lengths and digests independently bound. The binary ceiling grants no arbitrary evidence access. |
| Private authority | Concur. Server derives fixture-loopback, passes binding by identity, rejects legacy facade. Distinct 32-byte fixture secret, domain-separated HMAC-SHA-256 and timing-safe token comparison. Only credential in host-only Secure HttpOnly SameSite Strict Path=/ cookie. Remaining Max-Age floored from original expiry. Bootstrap projects CSRF and expiry, verify projects only receipt and sets rotated cookie. Resume and confirm do not rewrite it. D1 expiry stays authoritative even if cookie arrival is late. |
| Nonces and duplicate delivery | Concur. Source bootstrap journal and shared durable family admission. Two independent TLS connections using one nonce produced one 200 and one 403, one receipt. New proof and nonce with same key and immutable payload converged. Changed payload denied. Automatic browser retransmission still needs connected observation. |
| Timeouts and sequencing | Concur with conservative handling. Delayed post-commit processing produced generic 503 after 15 s, no Set-Cookie, one durable receipt and active work until settlement. Immutable retry returned the completed original. A client timeout cannot prove cancellation. The 60 s intake commit bound is independent. Prior private ordering and simulated browser tests must be repeated together. Delayed cookie overwrite remains possible. |
| Rate and revocation | Concur for disposable fixtures. After 60 ordinary attempts an explicit revoke with valid authority and fresh proof of request succeeded with empty 204 and expired cookie. Bootstrap ten per rolling minute is separate. At 30 malformed inputs in a rolling minute the perimeter denied catalog and revoke without private dispatch. After reset, catalog and explicit revoke succeeded. Never promise logout based on local clearance. |
| Perimeter trade-off | A single source can lock out unrelated test tabs, including the revoke-only action. Accept a bounded fail-closed interval for a controlled single-user trial. No public availability or abuse-resilience claim. Do not bypass the perimeter. Record unresolved authority, wait for window reset under test-owner control and reconcile via an explicitly authorized fresh interaction or original expiry. Saturation limits are process-local. Eight dispatches, 16 connections, 8 KiB headers, 10 s header and handshake settings, 15 s request deadline. The ninth dispatch was denied. The entire parser, handshake and concurrency space was not load tested. |
| Projection and isolation | Concur. Closed response schemas after serialization, receipt state checks, contiguous targets, unique purposes, unique catalog keys, quarantine-only result and no staff route. Fault-injected extra catalog field produced generic 503 without marker, stale session and unrelated receipt denied, recovered grant lacked upload access. Output schemas alone cannot verify the correctness of every allowed field value. |
| Containment | The adapter listens and invokes the private object in process. The test uses an in-memory proof sink. No OS-level outbound blockade was established by the suite. Treat verified containment and cleanup as prerequisites. Diagnostic counts do not establish absence of network traffic. |

## Next decision

Use the [joint execution plan](../epic-l-policy2-b12a13-connected-plan.md) after privacy and test-owner review. The [entry checklist](../epic-l-policy2-b12a-r4-storefront-checklist.md) remains blocked. The Product Owner must separately decide on the proposed policy, its adoption owners and any later connected scope. Preserve the eight [operational blockers](../epic-l-policy2-production-roadmap.md) and inherited theme gates. The final documentation-only revision is available with `git log -1 --format=%H -- docs/project/implementation-records/epic-l-policy2-b12a13-storefront.md`.
