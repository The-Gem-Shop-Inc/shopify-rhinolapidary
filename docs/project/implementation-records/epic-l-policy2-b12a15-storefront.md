# B12A15 | Ratified performance policy and offline R4C reconciliation

2026-12-22 · feat/epic-l-policy2-storefront · **Local only**

## Decision

The Product Owner approved RHINO-JS 2.0.0 at SHA-256 `572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310`. The storefront now enforces this policy. The historical proposal retains its original bytes. See the [active QA procedure](../../qa/rhino-js-2.md). The active validator passed. Hosted performance remains unqualified.

Concur with the corrected Node attestation. **Connected entry remains blocked** by missing controls and approvals detailed in the [joint checklist](../epic-l-policy2-b12a15-joint-checklist.md) and [machine-readable review](../../../data/epic-l-policy2-b12a15-joint-review.json). All 12 groups and 47 connected variants remain unexecuted.

| Engineering input | Revision |
| --- | --- |
| Accepted B12A14 | `22dde7bc248dd9f70b139c4bd1e119e14f07157a` |
| Isolated validator used as reviewed source | `a09a2773849c3a2b6169846e606f9dbf8605dca7` |
| Active implementation and performance tests | `c2afdb3a749b014d35c1015ab6d297367e4f9331` |
| Tested joint reconciliation | `037f2b294443f9ae7cae667c2cc1000da1bf5e12` |
| Excluded K/J candidate | `fb2d0d562a7e139912a9fc49ce157240c9ae062e` |
| Backend offline review | `67a56d4acb949e8b1104f91e0031003b5696feb2` |
| Locked Trade runner | `c444af279cec3a987ca8f9ee363383b1e93c7d8f` |
| Unchanged R4B processing | `0b6b8f12e7de838b53f668d98c3c32a3291d9bea` |

Runtime proposal uses Node 24.14.1 SHA-256 `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` with valid Authenticode, Chromium 149.0.7827.55 headless shell SHA-256 `28016df6864d302434c9231e1f9f1a8a7ecc512cb2fe3faabb2a36130b96bcf1` and the two pinned dependency sets. Contract v1.2.0 remains `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e`. No new execution pin is approved. Backend 134/134 and 12 pure custodian results are backend evidence. Storefront verified the receipt against the local binary, Git objects and prior counts without invoking the backend.

## Reproduced performance

| Selection | Level 9 aggregate | Customer stream | Other stream | Spare at 20,480 |
| --- | ---: | ---: | ---: | ---: |
| Active storefront | 18,535 | 6,606 | 12,473 | 1,945 |
| Isolated K/J | 17,702 | 6,606 | 11,791 | 2,778 |
| Disconnected v1.2 | 19,973 | 8,023 | 12,473 | 507 |
| K/J plus v1.2 | 19,129 | 8,023 | 11,791 | 1,351 |

Each comparison compresses the actual ordered buffers together. No savings were added or credited to the current branch. No changes to shipped JS or customer code. The current stream remains 8,295 bytes over the prior ceiling. The original budget and v1 snapshot share Git blob `cef706d219236468b4ce2122f31e01e69d4b68cb`. Historical tools now read that snapshot and retain their 10,240-byte assertions. Epic F tests verify the original policy hash, the exact approved transition and unchanged machine limits. SF05 uses the independent route limit. The two new aggregate assertions and each route, group, deferred load, per-file and positive-growth check remain independent.

| Standalone Rhino route sums | Current initial / complete | Successor initial / complete |
| --- | ---: | ---: |
| Support hub and Contact each | 1,649 / 1,649 | 1,649 / 1,649 |
| Status | 5,113 / 5,113 | 6,482 / 6,482 |
| Registration | 7,216 / 8,403 | 8,585 / 9,831 |
| Support and warranty each | 6,725 / 7,912 | 8,094 / 9,340 |

Cold route checks cover current entry and form review plus the disconnected successor through completion. Shared 1,649 B, local native external 22,455 B and deferred evidence 1,187 / 1,246 B. Current cart 9,359 B, consolidated cart 8,440 B, directory 2,302 B, eligible fit 2,147 B and configured B08 5,100 B are source combinations including shared. No claim about saved Shopify placements. The loader fingerprint detects changed scripts and loading references and needs reviewed updates for legitimate changes. It cannot establish all dynamic behavior. The ordinary CI validator uses current files only. The four-stream diagnostic also requires local K/J objects.

## Qualification and adverse results

- The final serial run at the active policy revision passed **108/108** in 364.126 s with no skips or cancellations. This includes 100 regression and source checks plus eight RHINO-JS tests. B12A recorded 81 checks and 53 denials. B12A6 covered 12 routes, 30 distinct nonces and 28 audits. F6 ran 45 accessibility checks. SF05 covered six routes and 15 states across 1140, 768, 390 and 320 px (60 checks), five inactive host denials, two committed retry recoveries and three generated objects. Zero SF05 axe violations, overflow, external requests, restored evidence authority or production activations.
- Six independent offline reconciliation checks passed. The initial method scan also counted the entry list's built-in Array.map. The final scan excludes that local iteration and accounts for 39 adapter method references. Five private hook positions, the immutable trace and every pending gate were checked directly from source. No runner import or fixture startup.
- Both reproducible builds passed (6 current and 2 isolated outputs). The historical B12A7, A8, A10 and A12 diagnostics and paired A13 comparison passed. F1, F4a and F4 lifecycle static checks passed. The Epic L artifact suite rejected 20/20 invalid configurations and retained the four safety interrupts and authorized hold exit. Epic F passed 34 performance checks.
- Navigation (32 routes), design tokens (102), CSS architecture, storefront JS, Rhino sections, style contract, theme settings and static homepage and brand performance passed. Two existing no-preset advisories remain for G catalog directory and navigation.
- **Inherited failures remain.** Section patterns reject missing markers in `sections/rhino-g-catalog-directory.liquid`, `sections/rhino-g-catalog-navigation.liquid` and `sections/rhino-policy2-private-intake.liquid`. Theme Check initially inspected only two files with implicit defaults. Explicit storefront root and configuration inspected 687 files and failed at warning level for unused `machines` in G catalog navigation line 10. No markers added or warnings waived. Retain separate G, B08 and architecture review.
- No hosted measurements. Browser recorder source was exercised on a disconnected local hub against real downloaded script bytes. It does not establish trusted connected TLS, real backend processing or external containment.

### Reproduction in a fresh PowerShell process

```powershell
$nodeHome=Join-Path $env:NVM_HOME 'v24.14.1'
$node=Join-Path $nodeHome 'node.exe'
if((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash -ne '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f'){throw "runtime drift"}
$env:PATH=$nodeHome+';'+$env:PATH
$env:WRANGLER_SEND_METRICS='false'
if((Get-Command node.exe).Source -ne $node){throw "wrong resolution"}
& $node scripts/build-epic-l-policy2-trade.mjs --check
& $node scripts/build-epic-l-policy2-trade.mjs --successor --check
& $node scripts/validate-brand-performance-budget.js "--report-dir=$(Join-Path $env:TEMP ('rhino15-'+[guid]::NewGuid()))"
& $node scripts/test-epic-f-performance.js
$ErrorActionPreference='Stop'
& $node -p "process.execPath+' '+process.version+' zlib '+process.versions.zlib"
foreach ($check in 'b11f1','b11f4a','b11f4-lifecycle') {
 & $node "scripts/validate-epic-l-policy2-$check.mjs"; Write-Output "$check static EXIT $LASTEXITCODE"
}
$files=foreach ($name in 'b12a','b12a6','b12a7','b12a8','b11f1','b11f2','b11f3','b11f4','b11f5','b11f6','storefront','b12a10-compatibility','b12a10-intake','b12a11-review','b12a12-review','b12a12','b12a13-headers','b12a13-policy','b12a13-routes','b12a14-runtime','b12a14-source') {"scripts/test-epic-l-policy2-$name.mjs"}
$files += 'scripts/test-rhino-js-2.mjs'
& $node --test --test-concurrency=1 --test-timeout=360000 @files
& $node --test scripts/test-epic-l-policy2-b12a15-reconciliation.mjs
```

### Next batch

B12A16 / R4C-RECON-02 should review a bounded test-only transport fault design, independent immediate stop, custodian-only authority and disposal proof, synchronized clocks and actual synthetic intake seeding. The backend hooks cannot prove response ordering or browser cookie installation. Name privacy, test, custody and stop owners and obtain independent concurrence. Retain the locked sources and require a new joint tuple. All eight entry gates and the separate eight operational readiness blockers remain outstanding. No merge, push, preview, deployment, production action or B12B.
