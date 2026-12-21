# B12A11 | Quote comparison, validation and preservation

Local observations against storefront af3ee5df5944b200a707519c9b355f98b1852cca. The two candidates remain on separate branches. No deployment decision or change to historical gates.

## 1. Comparative qualification

| Measurement | Consolidation | Build only |
| --- | ---: | ---: |
| Revision | fb2d0d562a7e139912a9fc49ce157240c9ae062e | fd0a40ca53e0a7a0a75ea155bcc101117a7b28bb |
| Branch | feat/b12a10-quote-cart | feat/b12a11-quote-build-only |
| Client gzip | 2323 | 2115 |
| Mode gzip | 4468 | 4512 |
| Pair gzip | 6428 | 6260 |
| All 12 JS files | 17702 | 17528 |
| Saved against 18535 | 833 | 1007 |
| Excess over 10240 | 7462 | 7288 |
| Observed properties reads per one-line happy path in the comparison | 1 | 4 |
| Historical differential | 18/18 | 17/18 |
| Additional drawer and pickup scenarios | 10/10 | 10/10 |

**Recommend consolidation** for owner acceptance. It costs 174 aggregate bytes over build only. It is the sole candidate meeting the one-snapshot requirement and centralizes cart, restoration, identity and submission behavior. Both remain substantially over budget. Build only retains the original duplicated normalization and state handling, reduces new runtime coupling and is simpler to revert. Its client is byte-compatible at the editable source level. Its smaller size alone does not resolve the budget or the differential failure. No latency claim follows from the read counts.

The build-only branch at C:\rlcc-b12a11-build copies the two original scripts byte-for-byte to `scripts/lib/epic-k-quote-client/rhino-quote-draft-client.js` and `rhino-quote-mode.js` in that directory. The same `scripts/build-epic-k-quote-client.mjs` as consolidation generates `assets/rhino-quote-draft-client.js` and `assets/rhino-quote-mode.js`. Both use esbuild 0.28.2, a guarded method boundary and formatting of executable safety expressions. Keep the build checks and actual browser tests together. Revert the one alternative commit to restore af3ee5d. Consolidation rolls back as a coordinated pair with its sources and builder to 84108804d4e9db01f5536041437c33918bcdf284. Avoid partial promotion. Shared dependencies are provided by a local node_modules junction to the storefront.

Build-only SHA-256 values in client then mode order are `6c437c88f5f9df2992f10c1dce6d5a9cb66baf73843d5f2bf90f3c069cc06c94` and `f0ed49ac877d65a54eb55c6f06e5c48549d09fc143f067ac218a1e2d2d2389ba`. Both budget gates remain red. Measurement uses Node 24.13.0, raw fs.readdirSync order, all rhino-*.js concatenated without separators and gzip level 9.

### Reproduction

Run from the selected candidate root with the linked branches present. Use separate temporary EPIC_K_LAYOUT_EVIDENCE_DIR and EPIC_K_K1D03_EVIDENCE_DIR for browser suites. Keep the original assertions intact. The [B12A10 record](implementation-records/epic-l-policy2-b12a10-storefront.md) supplies the original consolidation results.

- Both candidates passed `node scripts/build-epic-k-quote-client.mjs --check`, both quote-mode and K1D03 static gates, unit 40/40 and 20/20, browser 20/20 and 13/13, K1D01 static, draft 18/18, D1 8/8 and router 15/15. The scripts are `scripts/{validate,test}-epic-k-{quote-mode,k1d03}.js`, their test -browser variants, `scripts/{validate,test}-epic-k-draft-order.js`, `scripts/test-epic-k-d1-adapters.js` and `scripts/test-epic-k-k1d02-worker-router.js`. Local mocks only.
- `node --test C:/rlcc-b12a10-kj/scripts/test-b12a10-quote-parity.mjs` loads assets from cwd. On build only, exact 12-cart canonical comparisons and all 15 Chromium scenarios passed including unchanged retry bytes, reload, reuse, stale cart, storage failure, uncertain lock and old-client lock. The one-snapshot test fails because prepareSubmission is absent. No shim, skip or waiver. `node --test scripts/test-b12a11-quote-build.mjs` on build only passed 3/3, including byte provenance and independent comparisons against both Git inputs.
- `node --test C:/rlcc-policy2-storefront/scripts/test-b12a11-quote-checkout.mjs` passed on both candidates. It exercises native Liquid plus the working tree scripts, drawer keyboard focus, 360/390/1440 widths at normal and doubled text, delivery routing, two exact variant lookups, missing, partial, failed and complete pickup results and shipping reset. No checkout is submitted.
- The build-only J0 run used the B12A10 temporary offline-only config with one Chromium worker, RHINO_J_LOCAL_ONLY=1, a new RHINO_J_EVIDENCE_DIR under docs/qa/evidence/epic-j and grep offline. Three passed and the same eight failed. J2/G4 offline integration passed 6/6 via `playwright.j2-g4-integration.config.js`. Both results match the consolidated baseline.

## 2. Proposed validation profile QUOTE-TRADE-1

1. **J and K** retain J0 at its historical inputs. `tests/epic-j-cart.spec.js` lines 11, 14 and 24 expect drawer checkout or unconditional enabled mixed-cart checkout. Shipping quotation changed at 68a583d17483112f2c90bf4a47fcedd1c6f3884c. The later 5b786d2d1ab7603817c8cab578bf4a3339d06bfa aligned `tests/cart.spec.js` and `tests/epic-j-j1.spec.js` with explicit fulfillment selection. Adopt the additive cases above only after J/K review. Retain quantity identity, live errors, notes, modal focus, keyboard return, complete-cart quotation, no accelerated checkout, deliberate email and exact all-variant location gating. A disabled button cannot receive focus. Preserve server enforcement as a separate unverified dependency.
2. **K and dependency assurance** preserve `scripts/validate-epic-k-k1d02.js:56` with 4.155.0 for original K1D02 evidence. Revision e7ca4a3dcca3ebca4ee4fd2e2c3bf88f696efb05 moved to 4.173.1. The historical `data/epic-l-policy2-b11s-dependency-review.json` records advisory GHSA-37g9-w4hg-h9qr. Manifest, lock and installed version all read 4.173.1. The old validator still fails. Before a separate successor pin, qualify the exact clean locked install, transitive runtime, current advisory review, isolated bundle, migrations, local router and durable mutation/retry semantics under K ownership. Keep exact version checks. No downgrade, range substitution or new installation.
3. **J2/G4 release owner** retain the branch gate in `scripts/validate-j2-g4-catalog-cart-integration.js:88`. It correctly rejects both feature branches. Local integration/catalog-cart-preview points to 5b786d2 above. Both descend from integration 64ddfaadbcea98175940fd54d9cf198c443e39c3. core.longpaths was unset here. The approved 533 locale leaves remain unchanged against 5b786d2 and 149 rhino.customer_service leaves were added. The static manifest separately has 10/17 raw file digest mismatches and 1/5 dependency mismatches against the B12A10 checkout. A branch switch alone cannot prove release integrity. Require a new reviewed manifest and exact dependencies, locale delta and ancestry pins, clean runtime paths, genuine designated branch and configuration, shared-grid overlap, toast initialization, translation, photo/directory, accessibility and rollback checks. Preserve all denied operations and the original manifest. Do not spoof repository identity or normalize away raw-byte drift.

## 3. B06/B08 independent preservation

Run `node scripts/review-b12a11-preservation.mjs C:/rlcc` from the storefront. It pins the manifest blob, reads only enumerated working files, checks status with optional Git locks disabled, verifies committed trees, prints per-path digest observations and fails on missing evidence or status drift. No files are restored or copied. Original checks can be independently repeated with `node C:/rlcc/scripts/validate-epic-l-policy2-b08b2.js` and `node C:/rlcc/scripts/validate-epic-l-policy2-b08b3.js`. Run the same relative scripts on the storefront to observe the difference.

- B06 capture 2026-11-25, commit c15bca170e5bd3719ddf800a6e86699455ae5d27, manifest blob a7c817ebe50b122b81022c74036c2c9a077049d1, SHA-256 612db1725fd9b6532add3652e5dced372754ecc954449de9729ceed15cabe030. Original working directory at 0ef5a41abfaca9fe4c3afba72ea9d491307ff152 matched 39/39 bytes and statuses. This establishes correspondence to the manifest, without dating the untracked bytes independently.
- 37 entries were untracked in the original workspace and absent from capture, storefront and backend Git trees. They comprise four Epic F 006b worksheet files, 14 Epic J j4-final-20261123-092450 files, 18 j4-layout-20261123-094415 files and the empty plan file. Local all-ref path history returned no entries for those exact names. A checkout cannot reproduce their original presence.
- The two modified files are `docs/qa/evidence/epic-g/g3b-2026-10-19/unit-tests.json` and `sections/rhino-g-catalog-navigation.liquid`. Original working bytes match the manifest. Committed bytes agree with each other across all three revisions and differ from the manifest. The navigation difference is exactly one unused assignment. No G3B evidence edits.
- Original workspace validators passed 48/48 and 46/46. Storefront validators fail the preservation assertions unchanged. The original workspace lacks the storefront predicate correction and its result cannot qualify that correction. The corrected storefront passed 8/8 independently with script and stylesheet parity. B06/B08 owners should preserve the original evidence under controlled custody, bind a separate read-only preservation receipt to both contexts and approve a portable successor only after review. No historical pass is transferred.
