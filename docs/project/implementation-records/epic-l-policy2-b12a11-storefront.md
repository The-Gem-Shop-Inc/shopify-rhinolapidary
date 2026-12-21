# Epic L Policy 2.0 | B12A11 local engineering record

**Decision requested** — prefer consolidated K/J for further owner qualification. Keep both alternatives isolated. Retain B08 and the inactive Trade client. Concur with the v1.1.0 proposal's byte identity and intended confidentiality boundary. Joint contract acceptance and connected R4 remain pending.

## Local revisions and measured inventory

| Tree or artifact | Commit | Aggregate gzip bytes | Excess over 10,240 |
| --- | --- | ---: | ---: |
| Storefront baseline | af3ee5df5944b200a707519c9b355f98b1852cca | 18,535 | 8,295 |
| Preserved consolidation | fb2d0d562a7e139912a9fc49ce157240c9ae062e | 17,702 | 7,462 |
| Build-only alternative | fd0a40ca53e0a7a0a75ea155bcc101117a7b28bb | 17,528 | 7,288 |
| Isolated unused assignment | e4f2c413e6f4886d9abc30af8bf517f6272f17a1 | 18,535 | 8,295 |
| Storefront assurance and quote controls | bdf0dbec3cff6a431f58bc6737bfed671bfdd62e | 18,535 | 8,295 |
| Storefront compatibility and marker review | 43decd9f1522fa2b1dcdec5266ba44097945820a | 18,535 | 8,295 |

The reporting commit on `feat/epic-l-policy2-storefront` adds only offline checks and documentation. Resolve it using `git log -1 --format=%H -- docs/project/implementation-records/epic-l-policy2-b12a11-storefront.md`. To reproduce each 12-file measurement from its clean tree under Node 24.13.0 run the following in PowerShell. No shared budget change. The pair is measured as one stream.

```powershell
node -e "const fs=require('node:fs'), gzip=b=>require('node:zlib').gzipSync(b,{level:9}).length, names=fs.readdirSync('assets').filter(n=>/^rhino-.*\.js$/i.test(n)), load=n=>fs.readFileSync('assets/'+n), pair=names.filter(n=>n.startsWith('rhino-quote-')), total=a=>gzip(Buffer.concat(a.map(load)));console.log(names.length,total(names),total(pair),pair.map(n=>[n,gzip(load(n))]))"
```

## Evidence and remaining decisions

- [B12A11.1–3 | Quote comparison, validation and preservation](../epic-l-policy2-b12a11-validation.md). Consolidation passed 18/18 differential checks. Build only passed 17/18, including all 15 browser scenarios. It saves another 174 bytes while retaining four observed properties reads and missing the single snapshot. Both passed 60 K unit, 33 K browser, 41 draft/adapter/router and 10 additional checkout scenarios each. J/K must resolve the eight historical checkout failures, dependency assurance must qualify a successor Wrangler pin, and J2/G4 must approve integration evidence on its designated branch. No protection, version or assertion changed.
- The original workspace matched 39/39 B06 entries. Reproduction requires the preserved working files. The two B08 validators continue to fail on the storefront checkout. Keep both results and obtain B06/B08 approval for portable custody. All eight corrected configuration probes remain green.
- [B12A11.4 | Compatibility profile and section evidence](../epic-l-policy2-b12a11-sections.md). Four compatibility probes and 810 identical navigation renders do not close historical, source or publication gates. The isolated Theme Check warning fix awaits G approval. Three marker proposals reveal 16 findings. G, B08 and architecture must approve actual patterns and acceptance criteria.
- [B12A11.5 | Independent contract assessment](../epic-l-policy2-b12a11-contract-review.md). R3B c7d405371d22ec38fc79a4c34301e1f9c454bf69 and entry review 0ef5a41abfaca9fe4c3afba72ea9d491307ff152 remain read-only inputs. All 17 new offline checks passed. The combined Node run below passed 36/36 including the intake group wrapper. Six Trade assets reproduced. No connected test or successor runtime claim.

```powershell
node --test scripts/test-epic-l-policy2-b12a11-review.mjs scripts/test-epic-l-policy2-b12a8.mjs scripts/test-epic-l-policy2-b12a10-intake.mjs scripts/test-epic-l-policy2-b12a10-compatibility.mjs
node scripts/build-epic-l-policy2-trade.mjs --check
node scripts/review-b12a11-preservation.mjs C:/rlcc
node scripts/review-epic-l-policy2-b12a8.mjs
```

**Proposed next batch** — B12A12 disconnected owner decisions and contract reconciliation. Record backend and storefront agreement or a revised proposal, independent digest checks, synthetic consent decision and the exact negative test matrix. Resolve the release owner decisions separately. Keep [R4 entry](../epic-l-policy2-b12a-r4-storefront-checklist.md) blocked pending implementation, mutual review, execution pins and authorized local scope. All eight operational blockers remain active. No merge, push, release, production resources, customer activation or B12B.
