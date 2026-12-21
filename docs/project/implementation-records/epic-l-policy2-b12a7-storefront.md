# B12A7 | Trade storefront performance and successor preparation

**Local synthetic scope. Hold release.** The approved limit stays at 10,240 gzip bytes for both Rhino aggregate checks. Neither connected B12A-R4 qualification nor B12B has begun. No merge, push, provisioning, Shopify writes, real intake, delivery, policy publication or new employee authority.

## Pinned checkpoints

| Revision | Scope |
| --- | --- |
| `6de623ea075d0fe43276e297fe10813ad440fc02` | Accepted B12A6 baseline on feat/epic-l-policy2-storefront |
| `8cd430d7f10245f486833f456eb5c5dfb96b72a8` | Shared intake controller and delayed evidence assets |
| `e792f61fafd29f58c522361aa27a4bc29f013ddd` | Tested asset build, diagnostic and disconnected harness |
| `102b451f95de9e5d7faa393045cb12c96eadfb41` | Employee B12A-R2A record reviewed read-only. No execution or integration |

## Changes and limits

Registration and support each initialized transport, fetched the catalog, checked shape and unique machine keys, tracked review and edit state, generated proof and idempotency keys, locked uncertain submissions, interpreted receipts and restored focus. One shared controller now owns these steps. It retains the original key and captured data for retries, with fresh verification proof on each attempt. A first definitive validation rejection permits correction. A later rejection after uncertainty keeps editing locked. Registration still requires a valid catalog and maximum. Support can proceed without a machine. Safety and warranty presentation remain task-specific.

Evidence reuses intake transport. The gated gateway alone constructs credentialed headers and verifies its projected responses. Legacy loopback has separate request defaults. Independent receipt, kind, target count and activation checks remain at the UI boundary for both paths. Status retains its isolated initialization to avoid loading the intake controller. The earlier gateway and status sources are preserved apart from line ending normalization. No code was moved into uncounted inline scripts.

The native Liquid panel now keeps evidence JS and CSS inert in a template until first successful review. The receipt event replaces continuous subtree observation. Late script arrival also handles an already visible receipt. Correction and re-review do not fetch these files twice. This adds one cacheable intake script shared across registration and support. Review fetches one more JS file in total than the earlier full journey, with fewer bytes overall. Network latency and cache effects require separate hosted measurement. The B11F1 local fixture only adds the controller script and its exact asset route. It continues to load evidence eagerly for legacy tests. No processor or shared theme code changed.

Editable sources are in `scripts/lib/epic-l-policy2/trade-client/`. The generator uses esbuild 0.28.2 already in the lockfile, now pinned as a direct dev dependency. It writes exactly six classic script files and preserves top-level bindings across deferred scripts. No new npm package versions, source maps or external script loads. Use the build command after editing sources and commit the outputs with them.

## Measurements

[Reproducible inventory](../../../data/epic-l-policy2-b12a7-gzip.json) includes SHA-256, raw sizes, standalone gzip and marginal contribution for each asset. Node 24.13.0 and zlib 1.3.1-470d3a2 compressed the concatenation of all Rhino JS files at level 9 in validator order. The diagnostic reads the accepted Git blobs and the current checkout. The unchanged repository validator remains authoritative.

| Scope | Accepted | Result | Reduction |
| --- | ---: | ---: | ---: |
| All Rhino JS, raw | 84,616 | 71,799 | 12,817 |
| All Rhino JS, gzip | 19,992 | 18,535 | 1,457 (7.3%) |
| Excess above 10,240 | 9,752 | 8,295 | 1,457 |
| Customer subset, gzip | 8,382 | 6,606 | 1,776 (21.2%) |
| Other Rhino JS, gzip | 12,473 | 12,473 | 0 |

The first change alone grew aggregate gzip to 20,121 (+129). Gzip already compressed repeated text across files. The final build removed 1,586 bytes from that intermediate result. The following standalone sizes cannot be summed to predict the aggregate. Marginal contribution measures how much smaller the final concatenation becomes when only that file is omitted in memory.

| Asset in assets/ | Before | After | Standalone saving | Final marginal |
| --- | ---: | ---: | ---: | ---: |
| rhino-customer-evidence.js | 1,712 | 1,187 | 525 | 706 |
| rhino-customer-gateway.js | 3,283 | 2,487 | 796 | 1,832 |
| rhino-customer-intake.js | 0 | 1,889 | −1,889 | 1,196 |
| rhino-customer-registration.js | 3,005 | 1,191 | 1,814 | 820 |
| rhino-customer-status.js | 1,220 | 977 | 243 | 535 |
| rhino-customer-support.js | 2,357 | 700 | 1,657 | 430 |
| rhino-g-catalog.js | 653 | 653 | 0 | 463 |
| rhino-g-fit.js | 498 | 498 | 0 | 307 |
| rhino-policy2-private-intake.js | 3,451 | 3,451 | 0 | 2,773 |
| rhino-quote-draft-client.js | 2,576 | 2,576 | 0 | 2,068 |
| rhino-quote-mode.js | 5,134 | 5,134 | 0 | 4,477 |
| rhino-storefront.js | 1,649 | 1,649 | 0 | 1,400 |

### Route costs

Sum of standalone level-9 customer JS sizes. Baseline from the previous Liquid tags. Final files observed by Chromium on loopback HTTPS. The figures exclude headers, HTML, CSS, shared scripts and caches. They do not measure Shopify or CDN transfer.

| Task | Before | Initial | Initial reduction | Through review |
| --- | ---: | ---: | ---: | ---: |
| Support hub and Contact | 0 | 0 | 0 | 0 |
| Registration | 8,000 | 5,567 | 2,433 | 6,754 |
| Support and warranty, each | 7,352 | 5,076 | 2,276 | 6,263 |
| Request status | 4,503 | 3,464 | 1,039 | 3,464 |

All six local Trade renders also reference the same twelve shared scripts, totaling 24,104 bytes as individual gzip files. Only rhino-storefront.js also counts toward the Rhino aggregate. These shared dependencies are unchanged.

| Shared asset | Gzip | Shared asset | Gzip |
| --- | ---: | --- | ---: |
| constants.js | 184 | pubsub.js | 247 |
| global.js | 11,741 | cart-disclosure-modal.js | 1,462 |
| cart-disclosure-tooltip.js | 649 | details-disclosure.js | 592 |
| details-modal.js | 591 | search-form.js | 566 |
| standard-actions-override.js | 2,417 | rhino-storefront.js | 1,649 |
| cart-notification.js | 1,314 | predictive-search.js | 2,692 |

## Qualification

| Check | Shared controller | Final build |
| --- | --- | --- |
| B12A6 | 2/2 in 76,674 ms | 2/2 in 52,006 ms |
| SF05 | 2/2 in 97,617 ms | 2/2 in 88,459 ms |
| Theme architecture | Passed | Passed |
| Theme Check at warning threshold | 1 inherited warning | 1 inherited warning |
| Section pattern validator | 3 missing markers | 3 missing markers |
| Both aggregate budget checks | Failed at 20,121 | Failed at 18,535 |

Both runs covered 12 gateway routes, 30 distinct authenticated nonces, original deadline rotation, revocation, old credential denial, isolated status recovery, concurrent submission convergence, immutable retry and interrupted quarantine. B12A6 ran 28 axe and overflow checks, SF05 ran 60. Zero violations or overflow at 1140, 768, 390 and 320 px on each run. SF05 retained Contact, keyboard navigation and five normal-host denials. Suite durations include test execution overhead and cannot establish a speedup.

Final build also passed B12A7 2/2 with byte-for-byte regeneration, offline drift and suppression tests, route loading, no gateway activity before consent, single evidence load and edit locks. B11F1–6 passed 9/9 including 45 F6 accessibility checks. B12A passed 81 checks including 53 expected failures or denials. Registers, repository hygiene, static homepage performance and global navigation IA passed. Navigation still reports 10 unresolved dependencies across 8 menus and 89 items. Theme architecture retains the two Epic G no-preset advisories.

```powershell
npm run build:epic-l-policy2-trade
npm run measure:epic-l-policy2-b12a7
npm run validate:epic-l-policy2-b12a7
npm run validate:epic-l-policy2-b12a6
npm run validate:epic-l-policy2-storefront
npm run validate:epic-l-policy2-b12a
npm run validate:theme-architecture
npm run theme:check
npm run validate:rhino-section-patterns
npm run validate:brand-performance
```

## Remaining coordination

The six non-customer scripts alone exceed the limit by 2,233. Even removing the quote pair in a diagnostic calculation leaves 11,767. No single owner can close this gap by dropping one file. The following independent diagnostics overlap and do not authorize removing functionality.

| Owner | Diagnostic aggregate without that group | Required review |
| --- | ---: | --- |
| Quote and cart | 11,767 | Review duplicate serialization, form handling, draft restoration and validation across both cart assets. Retest submission and restoration before consolidation. |
| Legacy B08 | 15,762 | Trace uses of private intake and agree on retained functions or retirement. Resolve its missing section marker against actual capabilities. |
| Epic G | 17,726 | Review shared catalog and fit helpers. Resolve both missing markers and the unused machines assignment at rhino-g-catalog-navigation.liquid line 10. |
| Shared theme architecture | 17,135 | Review global helper duplication and unnecessary cart scripts on service pages. Preserve navigation, search and cart behavior. Revisit the customer-service pattern's JS policy before interactive release. |

Retain both existing thresholds and owner-specific release tests from the [remediation proposal](../epic-l-policy2-b12a6-theme-remediation.md). Conditional loading alone does not lower the repository aggregate. Recompute the full tree on every coordinated change.

## Disconnected handoff

The [offline harness](../../../scripts/lib/epic-l-policy2/b12a7-successor.mjs) has no network connector, candidate execution or activation flag. With no candidate it reports pending mutual review. After owner review, supply exact 40-hex storefront and backend revisions, JSON bytes and an independently supplied SHA-256 to `prepareSuccessor`. The tool checks pin format and byte digest. Reviewers must independently verify Git provenance and contract ownership. It compares all twelve route definitions, top-level schemas, limits and additional fields. Its accepted input envelope is restricted to the existing synthetic profile. Changed envelopes require explicit review.

Use `compareObservedRoutes(plan)` on synthetic method/path pairs to identify affected scenarios. Only known proposal IDs, counts and scenario names are recorded. Candidate regexes and schemas never execute. Tests use invented revisions and synthetic drift. A matching report does not confer authorization or prove connected interoperability.

Keep gateway v1.0.0 provisional. Consent remains a local opt-in with durable recording unresolved pending backend and privacy decisions. R2A is a private synthetic intake milestone. Await the backend successor covering trusted binding, atomic revocation, durable replay protection, original-deadline recovery rotation, delivery and evidence custody. Require mutual review before B12A-R4 on pinned local revisions. B12B needs independent authorization. All [eight operational readiness blockers](../../../data/epic-l-policy2-b12a-storefront-progress.json) remain active.
