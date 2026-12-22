# B12A17 | Independent detached review and joint entry preparation

**Accept the detached candidate evidence. Withhold connected concurrence.** The [joint checklist](../epic-l-policy2-b12a17-joint-checklist.md) records the accounting objection, browser observation methods, custody disposition and eight pending entry gates. The [review packet](../../../data/epic-l-policy2-b12a17-joint-review.json) SHA-256 is `7104c2b76413aafa6bd0a877136ba7715b2d0cc33b4fce748b90b5d2dba81eea`. All 39 previous method references have explicit owners and review notes. All 47 connected variants remain unexecuted.

## Source evidence

| Input | Revision or raw SHA-256 |
| --- | --- |
| Storefront baseline | `835882335155224048b9bb4e8b41044f0a72d011` |
| Backend reconciliation | `1139be6490d7c95e189e81549825301e349b0e27` |
| Backend qualification JSON | `edff1e8094d6811cb9a564791bff0d9a6b823b7efbd4934aaa10800396cb51b8` |
| Node 24.14.1 | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| v1.2.0 contract, 35,548 bytes | `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e` |
| Original R4B | `08d33f82e766aca35327b74a9540ffbee421bbfb365b44160e6e94aa85dcef77` |
| Generator | `8335ef45de733290f4ac1498b9b9d1c8fe94c2daef18013138f3e1709b576003` |
| Generated transport | `366c3ce9f1f21976c03b38bd0ee531fce35c44b19ead91f364689d591c43577e` |
| Reproducer | `2cdf1e1156731a7d0e20e6d8325374af42861e23` |
| Locked source drafts | `c52df10d398064f01be9ebc1932d63c0f8797c81` |
| Disconnected notice assertion | `49c614ac1426d834b1e568e4e193127c8e75effc` |
| Tested packet and review checks | `7fb042391711fb80dbcb3523720942a077a1834c` |

Read the implementation record, generator, qualification JSON, private transport and settlement source directly from Git. Verified exact raw bytes, original transport and contract identity, dependency versions, explicit Node path and digest before and after, and local Authenticode status Valid. Ran generator check and independent fresh-target generation from pinned source. The output matched the candidate byte for byte. No backend checkout change, global runtime switch or trust enrollment.

## Reproduction and adverse history

The backend's original candidate `8c23367552f727ce46153c70b17363d03c2d23c872ae74fd4d6e12eadf0e5a70` remains a **failed** run. Of 18 tests, 14 passed, two failed and two were cancelled. The partial-response case reused a revoked owner, then a barrier wait and parent timeout left a listener. The backend identified and stopped the specific child and checked cleanup. This was not graceful settlement. The corrected fixture uses a new synthetic family, bounded entry and response waits, tracks all instances and tightens accounting. Historical evidence and the original R4B remain unchanged.

| Independent run | Detached HTTPS | Offline custody and settlement | Control isolation | Disposal |
| --- | --- | --- | --- | --- |
| First pass | 18/18 in 97.800 s | 20/20 in 0.175 s | 1/1 in 4.287 s | Verified |
| Committed replay after failure-only diagnostics | 18/18 in 57.005 s | 20/20 in 0.120 s | 1/1 in 6.998 s | Verified |

The test runner uses a bounded process with Node test isolation disabled per child, a fresh Git export, disposable TLS trusted only by its Node client and actual synthetic Miniflare D1/R2. These are repeat runs of the same tests. No connected browser. Each 18 includes twelve historical subtests, five new subtests and the parent. The 20 include 12 custody and eight settlement tests. Port 4443 was independently bindable after each suite and the scoped directories were removed.

The unarmed baseline matched all prior counters. Accepted 106, preflight 12, private calls 122, denied 70, malformed 56, perimeter denied 3, adapter failures 2, parser denied 2, final active and invalid window zero. Counts overlap. The watchdog reached one held response, expired once, aborted once and stopped frozen with zero active and wire work.

An additional detached test file reused only the pinned setup, real service and local HTTPS client. In both unarmed and privately armed states, header, query, body and cookie control attempts produced eight generic denials, zero added private calls and zero unintended holds. Accepted traffic with inert metadata left control state unchanged. Only the privileged handle armed or cancelled the hold. The candidate selects the next successful matching route after a private arm, so an unrelated same-route completion must be excluded independently.

## Regression evidence

The first disconnected run returned 61/62. At the first B12A12 cookie absence assertion the browser still reported a cookie. The unchanged repeat passed 62/62. The old case-insensitive substring selector matched both the uncertain and confirmed localized sentences. This permits an early assertion and explains the timing dependence, though those runs did not independently capture the precise cookie transition. Preserved both outcomes. Strengthened the wait to the exact localized confirmation, checked rejection of the uncertainty notice, and made absence failures report only a boolean. No product code, locale, original connected runner or time limit changed.


**Pinned client regression stays open.** At `7fb042391711fb80dbcb3523720942a077a1834c`, the strengthened run passed **65/70** in 166.123 s. All eight new review checks passed. B12A12 passed 14/19. The five confirmation waits timed out in the opt-in/resume and rotation case, revoke-first, delayed revoke, frozen tab without BroadcastChannel and explicit revoke after rate denial. Chromium 149.0.7827.55 also sent the 12 expected preflights and 12 actual header sets to the disconnected echo. This provides no private processing or trusted TLS evidence.

In a separate disposable B12A12 observation, a successful double returned HTTP 204 with no Content-Type. Fetch exposed a non-null body. The client requires a null body and retained the focused uncertainty notice. Serving the same successor scripts directly from the synthetic listener without Playwright asset interception reproduced that result. Reading a clone to completion gave **zero bytes**. The temporary fixture edits were removed. An earlier diagnostic waiting on Playwright response completion stalled. The specific diagnostic browser child was stopped, its parent exited and no disposable Trade directory remained. Do not use a response event, missing cookie, zero-byte stream or UI alone to infer private revocation.

### Disconnected experiment, excluded from the proposed tuple

Export the above tested tree into a disposable directory under ignored test-results with the same dependencies. In that copy alone replace the single revoke demand in `scripts/lib/epic-l-policy2/trade-client/gateway-v12.js` as shown. Retain the existing fetch abort timer and post-read revoking guard. Run the pinned Node on `scripts/build-epic-l-policy2-trade.mjs --successor`, repeat with `--check`, then run `--test scripts/test-epic-l-policy2-b12a12.mjs`. The following experiment accepts a null body or immediate end of stream. A chunk or read failure cannot confirm.

```js
      demand(response.status === 204 && !response.headers.has('Content-Type'));
      if (response.body) demand((await response.body.getReader().read()).done === true);
```

The isolated experiment passed **19/19** in 60.109 s, including lost reply and late confirmation after clearance. Temporary export removed. Experimental editable source SHA-256 `f52ba11ed7f41cedb512dcf66fbabe9c23d5491141c578223b0365ea8bec009b`, generated gateway `d09fb9420c4dafdfa9ffdccd2f68eb223d42900e6d09dc3bb1a60a5c3615eea3`. No application source, generated asset, pinned inventory or release threshold was changed. This narrower test does not supersede the 65/70 result.

Using the approved inventory order, substitute only the experimental gateway in memory and gzip each full stream once at level 9. The successor aggregate moves from 19,973 to 19,996 B, customer group from 8,023 to 8,047 B of 8,064, combined with the isolated K/J blobs from 19,129 to 19,151 B. Standalone gateway changes from 3,856 to 3,879 B under the 3,904 B rounded cap. **The validator rejects the positive 23 B file growth** as required. The actual pinned selection remains in force. Static customer-only initial/completed sums would be 4,856/4,856 B for status, 6,959/8,205 for registration and 6,468/7,714 for support or warranty. Status has eight bytes of headroom. Maximum modeled Rhino total is 9,854 B. Before adoption require owner review of identity and growth, independent invalid stream, timeout, media type and stale response negatives, full disconnected regression and cold-route remeasurement. No proposed expansion of the ceilings.

Both governed builds matched six current and two successor files. RHINO-JS 2.0.0 passed at 18,535 B of 20,480 B with the independent 10,240 B route maximum. Rechecked navigation (32 routes), storefront JS, section validation, homepage performance, 34 Epic F checks and 20 invalid Epic L configurations. Section-pattern validation still fails on G directory, G navigation and B08 private intake markers. Retain the inherited Theme Check unused assignment warning from B12A15. No hosted performance qualification. K/J remains isolated at `fb2d0d562a7e139912a9fc49ce157240c9ae062e`.

## Reproduction

From the storefront checkout with the local Git objects available, in a fresh PowerShell process, run the following disconnected checks. The harness does not invoke the original runner or the locked drafts.

```powershell
$nodeHome=Join-Path $env:NVM_HOME 'v24.14.1'
$node=Join-Path $nodeHome 'node.exe'
if((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash -ne '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f'){throw "runtime drift"}
$env:PATH=$nodeHome+';'+$env:PATH
$env:WRANGLER_SEND_METRICS='false'
if((Get-Command node.exe).Source -ne $node){throw "wrong resolution"}
& $node scripts/reproduce-epic-l-policy2-b12a17.mjs
$files=foreach($name in 'b12a12-review','b12a12','b12a13-policy','b12a13-headers','b12a13-routes','b12a14-runtime','b12a14-source','b12a15-reconciliation'){"scripts/test-epic-l-policy2-$name.mjs"}
& $node --test --test-concurrency=1 --test-timeout=360000 @files scripts/test-rhino-js-2.mjs scripts/test-epic-l-policy2-b12a17-review.mjs
& $node scripts/build-epic-l-policy2-trade.mjs --check
& $node scripts/build-epic-l-policy2-trade.mjs --successor --check
& $node scripts/validate-brand-performance-budget.js "--report-dir=$(Join-Path $env:TEMP ('rhino17-'+[guid]::NewGuid()))"
```

## Handoff

Next proposed batch is **B12A18 / R4C-RECON-03**, detached and source-only. Backend engineering should resolve distinct-request admission accounting, exclusive hold correlation and authenticated settlement integration. The test owner should review the independent watchdog, trusted transport observations, enclosure and corrected notice predicate. Custody and independent review owners must specify exact negative and positive authority witnesses, durable ledger and final snapshot fence. Product Owner must designate accountable individuals and later authorize any trial separately after G01–G07. No disclosure, connected execution, production resources, Shopify mutation, B12B, merge, push or deployment authorized. All eight operational blockers remain active.
