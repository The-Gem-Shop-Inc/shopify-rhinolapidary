# Epic L Policy 2.0 | B12A10 local synthetic implementation record

**Disposition** B08 retained and guarded. Quote consolidation isolated for owner review. Both trees exceed the unchanged budget. No release, connected qualification or waiver.

## Revision ledger

Starting storefront `C:\rlcc-policy2-storefront`, branch `feat/epic-l-policy2-storefront`. B08 is the common parent of the subsequent storefront evidence and the isolated K/J candidate. `C:\rlcc-b12a10-kj`, branch `feat/b12a10-quote-cart`, uses the existing storefront dependencies via an untracked-by-design node_modules junction. No install or merge. Both branches are needed for local historical replay.

| Change | Exact commit | All JS gzip | Saved vs prior | Excess | K/J pair |
| --- | --- | ---: | ---: | ---: | ---: |
| B12A9 | f8f01e99f3b096b751490699463512a0e3008164 | 18535 | 0 | 8295 | 7280 |
| B08 predicate and tests | 84108804d4e9db01f5536041437c33918bcdf284 | 18535 | 0 | 8295 | 7280 |
| K/J baseline comparisons | ce765afe757a43f457dcc9c630d30a6ed33f5f74 | 18535 | 0 | 8295 | 7280 |
| Reproducible build | c04ce1a1cf159d081400bbb1c998572be0bb2241 | 17813 | 722 | 7573 | 6520 |
| Normalization and serialization | baec1c527a2febb7a60e9601e9826e646e01edd7 | 17952 | -139 | 7712 | 6653 |
| Restoration and identity | c97a5b9b1a6a32347621f7dbb369af86a35807ab | 18016 | -64 | 7776 | 6716 |
| Shared presentation | 85dfe7cf9d5f38dd85312721f7ca1c45ac115925 | 18012 | 4 | 7772 | 6716 |
| Cached client lock | 4e4837ccedd87b2172fa2b2a545b907f1462d4f8 | 18013 | -1 | 7773 | 6714 |
| K/J candidate build | fb2d0d562a7e139912a9fc49ce157240c9ae062e | 17702 | 311 | 7462 | 6428 |
| Storefront compatibility evidence, relative to B08 | 0623717e9b23011b81acb10afc9971b065fdab79 | 18535 | 0 | 8295 | 7280 |

The final storefront reporting commit adds this record, `scripts/measure-epic-l-policy2-b12a10.mjs` and an update to `docs/project/epic-l-policy2-b12a-r4-storefront-checklist.md`. No JS inventory change. Resolve that commit with `git log -1 --format=%H -- docs/project/implementation-records/epic-l-policy2-b12a10-storefront.md`.

## B12A10.1 | Retention

`sections/rhino-policy2-private-intake.liquid` now derives one flag from checkbox, nonblank service URL and nonblank Turnstile site key. It gates both assets, data-enabled and both forms. The preset, inactive notice, default off, inputs and F1 consumer remain. No merchant placement assumptions. This is a completeness check only. A configured URL and key still require separate origin, provider, privacy and activation review.

`node --test scripts/test-epic-l-policy2-b12a10-intake.mjs` passed all eight combinations. Seven inactive states had a visible status, zero forms, asset loads or catalog attempts, including an injected script simulating a separate section. B12A9 recorded three incomplete states attempting catalog access. Complete settings rendered two forms, loaded JS and CSS once each, made one intercepted GET to the fixture catalog and allowed a second machine. No submission or provider request. Exact byte parity with `server/epic-l-policy2-intake/public/intake.{js,css}` holds for both `assets/rhino-policy2-private-intake.{js,css}`.

- B08B2 local synthetic unit run passed 15 positives and 23 rejections. Loopback browser passed 6/6. B08B3 passed 5 positives, 14 rejections and 3/3 loopback browser tests. Commands were the independent test and UI scripts for B08B2 and B08B3 using their local Playwright configs and temporary output paths. B11F1 through B11F6 ran as sequential Node tests, 9/9. F6 reported 45 accessibility checks, zero violations, overflow or external requests.
- Both standalone static validators failed before and after the correction at `scripts/validate-epic-l-policy2-b08b2.js:83` and `scripts/validate-epic-l-policy2-b08b3.js:76`. Earlier section and parity assertions passed. No aggregate B08 pass. The 2026-11-25 `data/epic-l-policy2-b06-preserved-paths.json` records 37 originally untracked paths absent here (4 F, 32 J, plan) and two modified paths with different SHA-256 values, `docs/qa/evidence/epic-g/g3b-2026-10-19/unit-tests.json` and `sections/rhino-g-catalog-navigation.liquid`. No B12A10 path intersects that list. B06/B08 assurance must reproduce the original workspace or approve a separate successor preservation proof. Do not synthesize missing files, replace historical hashes or reclassify these failures as passes.

## B12A10.2 | Isolated K/J implementation

Editable `scripts/lib/epic-k-quote-client/rhino-quote-draft-client.js` and `scripts/lib/epic-k-quote-client/rhino-quote-mode.js` generate only `assets/rhino-quote-draft-client.js` and `assets/rhino-quote-mode.js`. In the K/J worktree run `node scripts/build-epic-k-quote-client.mjs` and repeat with `--check`. Pinned esbuild 0.28.2 preserves the two deferred classic scripts and CommonJS client. The build retains the class name, checkout method variable names and executable guard formatting required by the unchanged validators. The class boundary check and reparsing must continue to pass when changing the source or printer. No added asset, runtime dependency, checkout markup, configuration, storage key, route or translation change.

- One fresh attempt binds normalized lines, discounts, note and form to canonical comparison, eligibility, quantity, fingerprint and ordered request bytes. Fresh no-store baseline and submit reads remain separate. A getter probe measured one properties read per tested line in the new preparation path. This is a work-count observation with no wall-time claim. The older happy path normalized items four times for comparison, eligibility, fingerprint and payload.
- Confirmed reload uses exact cart material. Submit reuse requires the cart-and-form fingerprint. One request identity feeds submission, confirmation and rejection records. Both draft and email remain locked after uncertain mutation or reload. A cached earlier client still protects a pending request. Ship and roll back the pair together. Mixed versions are only tested for that lock. The new draft path requires the new preparation API.
- Shared shipping selection, reference display, control state, failures and alerts preserve explicit email fallback, native contact verification, challenge recovery, confirmation focus, no automatic emails and all-variant pickup. The Liquid signature remains separate. No ordinary or accelerated bypass, price override, raw cart token, invoice authority or customer order introduced.

### Qualification

- `node --test scripts/test-b12a10-quote-parity.mjs` passed 18/18 including suite wrappers. The two data tests use 12 synthetic carts and the differential browser group covers 15 scenarios. Original scripts come from B12A9 Git blobs. Fixed entropy and time permit byte comparisons of requests, state and restored UI. Confirmed/reused/stale, rate retry, rejection, loss, cached lock, reference mismatch, storage denial, changed cart, invalid quantity, plan, discount, pending email and native success were exercised. Network calls were intercepted. No cart, proxy, contact or checkout traffic left the browser. Each reversible implementation stage passed the then-current comparisons and K static and unit checks.
- Both baseline and final `validate:epic-k-quote-mode` and `validate:epic-k-k1d03` passed. `test:epic-k-quote-mode` passed 40/40 units and 20/20 Chromium. `test:epic-k-k1d03` passed 20/20 units and 13/13 Chromium. Geometry covered 1440, 1024, 768, 390, 320 and 720 px (200% equivalent). One parallel candidate run missed the 60 ms disabled-state window at `scripts/test-epic-k-quote-mode-browser.js:314`. Two isolated reruns passed 20/20 each without changes. Treat the timing check as load-sensitive. Always use fresh EPIC_K_LAYOUT_EVIDENCE_DIR and EPIC_K_K1D03_EVIDENCE_DIR outside historical evidence.
- K1D01 static passed. Local draft, D1 adapter and router units passed 18/18, 8/8 and 15/15. `scripts/validate-epic-k-k1d02.js:56` fails before and after because 4.155.0 is pinned while package.json declares Wrangler 4.173.1. No dependency edits.
- `tests/j2-g4-catalog-cart-integration.spec.js` passed 6/6 on both inputs with `playwright.j2-g4-integration.config.js`. The separate static integration validator requires branch integration/catalog-cart-preview and rejects the K/J branch. `tests/epic-j-cart.spec.js` ran only the 11 offline tests in a temporary Chromium config with RHINO_J_LOCAL_ONLY=1, one worker and a fresh RHINO_J_EVIDENCE_DIR under docs/qa/evidence/epic-j, moved to temp afterward. Both runs passed 3 and failed the same 8. Lines 11 and 14 expect drawer checkout (seven cases). Line 24 expects enabled mixed-cart checkout. These expectations conflict with quote suppression and pickup verification. J/K must approve new mode-specific tests, preserving the historic suite and current checkout protections. No preview or real order acceptance.

## B12A10.3 | Compatibility

See [compatibility evidence and owner proposal](../epic-l-policy2-b12a10-compatibility.md) and `scripts/test-epic-l-policy2-b12a10-compatibility.mjs`. Local probes passed 4/4. Reverse display lost its temporal gate at 48a1332. Forward fit, facts and authority still expire. G3A units passed 24/26. Historical runtime, provenance and extension checks remain red. G2 passed 26/27 with both expiry tests green. No unrelated file or receipt was repaired by this batch.

## B12A10.4 | Integration checkpoint

Run `node scripts/measure-epic-l-policy2-b12a10.mjs` on the storefront branch with both sets of Git objects present. It reads exact blobs, verifies unchanged budget and other assets and uses the repository file enumeration order and level-9 gzip of concatenated bytes. Runtime was Node 24.13.0 and zlib 1.3.1-470d3a2. Run `npm run validate:brand-performance` separately in each tree. Both static and global chrome thresholds remain 10,240 bytes. Neither branch passes.

| Asset under assets/ in measurement order | B12A9 standalone gzip | K/J standalone gzip |
| --- | ---: | ---: |
| rhino-customer-evidence.js | 1187 | 1187 |
| rhino-customer-gateway.js | 2487 | 2487 |
| rhino-customer-intake.js | 1889 | 1889 |
| rhino-customer-registration.js | 1191 | 1191 |
| rhino-customer-status.js | 977 | 977 |
| rhino-customer-support.js | 700 | 700 |
| rhino-g-catalog.js | 653 | 653 |
| rhino-g-fit.js | 498 | 498 |
| rhino-policy2-private-intake.js | 3451 | 3451 |
| rhino-quote-draft-client.js | 2576 | 2323 |
| rhino-quote-mode.js | 5134 | 4468 |
| rhino-storefront.js | 1649 | 1649 |

The two generated assets saved 253 and 666 bytes separately, 852 as a pair and **833 across the full inventory**. Final SHA-256 digests in client then mode order are `aa45427521346a844d6d0bc8c3bae032f05e0610a5466c96f13bb54b6af1b58a` and `bd7732637cc6ab4babe4e6383056bc8091038985f6c5ae33033bdfb7f282ff8f`. The 1,216-byte B12A8 simulation overestimated this result by 383. A separate byte-only control used a temporary directory with the original 12 assets, copied both original K scripts to the editable source paths there and ran the candidate build by absolute path with that directory as cwd. It measured 17,528 aggregate and 6,260 for the pair. **Consolidation costs 174 bytes versus the same build on original sources.** The control has no functional qualification. The reason to accept the candidate is one projection per attempt and shared recovery behavior alongside a net reduction. If bytes alone determine the next proposal, qualify a build-only alternative before selecting it.

- On the combined local candidate both reproducible builds passed --check. B12A8 offline impact tests passed 6/6, B12A7 2/2, B12A6 2/2 and SF05 2/2. B12A6 used synthetic loopback only, 12 routes, 30 distinct nonces, 28 audits, four widths, zero axe violations, overflow and restored evidence authority. The no-input review CLI returned no candidate, disconnected, unhosted, awaiting mutual review and unresolved durable consent.
- Theme architecture passed with two G no-preset advisories. Global navigation IA passed for 8 menus and 89 items with 10 unresolved dependencies. Theme Check failed at warning level across 682 files with the one unused machines assignment in `sections/rhino-g-catalog-navigation.liquid:10`. Section patterns failed for that file, `sections/rhino-g-catalog-directory.liquid` and `sections/rhino-policy2-private-intake.liquid`. G, B08 and architecture must approve the relevant patterns. Preserve B06 evidence and existing thresholds.

## Decision and next batch

**Proposed B12A11** is a local owner review and successor evidence batch. K and J should review the 174-byte tradeoff, authorize the release bindings in `scripts/lib/j2-g4-production-release.js` and `scripts/lib/j2-g4-phase-c-remediation.js` and agree with architecture on the source/build convention. Reconcile J0, branch-specific and toolchain gates before integration. The complete candidate is on its own branch. Keep the storefront at its own checkpoint pending approval. For a local rollback use the common B08 parent as the known K/J baseline, or reverse candidate commits newest first with sources and outputs together. Retain B08. A return to B12A9 Liquid would reintroduce inactive requests.

In parallel, B06 assurance must recover the original evidence context. F/G and architecture must approve versioned compatibility provenance before global or catalog optimization. Product Owner and architecture must identify further genuine reductions covering at least 7,462 bytes if the candidate is adopted. No savings are credited for conditional loading, omitted files, an unapproved shared dependency or threshold changes.

[Connected qualification checklist](../epic-l-policy2-b12a-r4-storefront-checklist.md) remains gated. Backend `c7d405371d22ec38fc79a4c34301e1f9c454bf69` reports R3B synthetic custody. Review the successor contract with the backend and privacy owners, resolve or explicitly bound consent recording, pin both revisions and the independently verified contract digest, and agree on offline impact and local test scope before R4. No private service connection, B12B, live Shopify operations, merge, push, publication, production provisioning, real input or employee access.

All eight remain active under `data/epic-l-policy2-b12a-storefront-progress.json` — DECISION_PROVENANCE_UNRESOLVED, POLICY_CUSTOMER_COPY_NOT_APPROVED, COVERAGE_APPROVAL_PENDING, RESOURCE_APPROVAL_PENDING, SUPPORT_OPERATIONS_UNRESOLVED, MANUFACTURER_HANDOFF_UNRESOLVED, PRIVACY_RETENTION_UNRESOLVED and M1_ACTIVATION_BLOCKED.
