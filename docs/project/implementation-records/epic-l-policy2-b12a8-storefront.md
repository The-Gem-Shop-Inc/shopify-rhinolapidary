# B12A8 | Storefront reconciliation record

**Local preparation complete. Release and connected qualification remain blocked.**

| Checkpoint | Revision |
| --- | --- |
| Accepted storefront B12A7 | `4350f87fb1817406b2b618deb000c358fcfc8197` |
| B12A8 tested measurement and offline review code | `cac370258731d59b45283a88d7d8fec1e18fc53b` |
| Backend R2B record inspected read-only | `e870045361a135e93f31e0b4ce6c965f51675732` |

The storefront worktree remains `C:\rlcc-policy2-storefront` on `feat/epic-l-policy2-storefront`. Changes cover diagnostics and scenario evidence, the disconnected review harness and tests, npm commands and documentation. No theme assets, Trade source, generator, budget, wire contract or backend changed. No merge, push, Shopify operation, external delivery, production resource, connected R4 run or B12B activity.

## Decisions

- [Owner matrix and reduction priorities](../epic-l-policy2-b12a8-performance.md) and [scenario measurements](../../../data/epic-l-policy2-b12a8-scenarios.json) distinguish the actual **18,535** gzip bytes from simulations. The 10,240-byte cap leaves **8,295** excess. Delivered reduction is zero. All six non-customer scripts minified together would still leave 5,253 excess. Even assuming legacy B08 retirement and minification of the other five leaves 3,161 excess. No evidence supports further speculative changes to the already minified Trade client.
- [B12A-R4 execution checklist](../epic-l-policy2-b12a-r4-storefront-checklist.md) keeps all connection gates open pending joint review. R2B supplies an in-process initiating facade only. R3A recovery, R3B evidence, revocation semantics, transport trust, privacy decisions and a mutually reviewed successor with pinned revisions remain dependencies. Durable consent recording is unresolved. No profile, schema or new behavior has been assigned to the successor.
- The [impact map](../../../scripts/lib/epic-l-policy2/b12a8-impact.mjs) extends the B12A7 comparison. It returns named source components, generated files, markup and tests for affected operations. The [CLI](../../../scripts/review-epic-l-policy2-b12a8.mjs) defaults to no candidate. Synthetic mutations exercised the diff only. The provisional v1.0.0 proposal retains its original status.

## Local qualification

| Command or check | Outcome |
| --- | --- |
| `npm run measure:epic-l-policy2-b12a8` and historical replay | Verified accepted asset hashes and aggregate on the checkout and Git blobs |
| `npm run validate:epic-l-policy2-b12a8` | 6/6. All 12 route changes and removals, 14 definitions including indirect consumers, ten limits, timing and digest drift, unknowns, version review, pinned CLI and scenario reproduction |
| `npm run validate:epic-l-policy2-b12a7` | 2/2. Six generated scripts reproduced byte-for-byte, evidence deferred and no traffic before consent |
| `npm run validate:epic-l-policy2-b12a6` | 2/2. Twelve routes, 30 distinct nonces, two concurrent retries, one quarantined object, zero restored upload authority and 28 axe/layout checks clean |
| `npm run validate:epic-l-policy2-storefront` | 2/2. Six routes, five normal-host denials, two interrupted retries recovered, four receipts, 60 axe/layout checks clean and zero external browser requests |
| Theme architecture, registers, global navigation IA and repository hygiene | Passed. Two catalog no-preset advisories and ten unresolved navigation dependencies remain |
| `npm run validate:brand-performance` | Expected failure on both aggregate JS limits |
| `npm run validate:rhino-section-patterns` | Three inherited failures on catalog directory, catalog navigation and private intake |
| `npm run theme:check` | Warning threshold failed on the existing unused assignment in catalog navigation line 10 |

The browser runs used synthetic local fixtures, including the existing loopback gateway. They do not qualify a successor backend, live Shopify or hosted performance. Other owners' proposed regression suites remain their responsibility after coordination. All [eight operational blockers](../../../data/epic-l-policy2-b12a-storefront-progress.json) remain active. Next independent actions are B08 consumer inventory and Epic K/J quote design review while backend engineering completes its successor work.
