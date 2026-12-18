# B12A6.4 | Trade theme release gate remediation proposal

**Hold promotion.** This proposal uses the storefront tree at `7ab51eb413cbf293ef4f13772afcda7e3b1d0b1b`. No catalog or legacy intake edit, waiver, pattern registry change, budget exception or deployment is authorized here. These repository failures are separate from the eight operational blockers.

## Ownership and acceptance

| Gate and severity | Proposed owner and change | Evidence required before release |
| --- | --- | --- |
| Theme Check, low | Epic G catalog. Reconcile any parallel changes first. Remove only the unused `assign machines = collections['machines']` at `sections/rhino-g-catalog-navigation.liquid:10` if still unused. Preserve handle literals, link destinations and labels. | Current warning threshold fails on one UnusedAssign across 680 files. Require zero errors and warnings, rendered machine and non-machine navigation parity, keyboard and current-link checks. |
| Section pattern, medium | Epic G and theme architecture. Review the directory grid, controls and route-specific JS in `sections/rhino-g-catalog-directory.liquid`. | Approve the corresponding pattern, then add its marker. Verify responsive filtering, keyboard focus, empty catalog and design tokens. |
| Section pattern, medium | Epic G and theme architecture. Review the link list and active collection in `sections/rhino-g-catalog-navigation.liquid` independently of the directory. | Add the approved marker. Check list semantics, tab order, mobile wrapping and absence of unintended scripts. |
| Section pattern, medium | B08 intake and theme architecture. Trace references to `sections/rhino-policy2-private-intake.liquid`. Agree whether the legacy form is still required. | If retained, approve and mark its actual capabilities, including script policy. If retired, prove no consumers remain and remove dependencies in an owner-reviewed change. Preserve inactive Contact and synthetic coverage. |
| Aggregate JavaScript, high | Theme performance lead with storefront, quote, B08 and Epic G owners. Reduce actual shipped code under both existing caps. | Require both static and global chrome checks at or below 10,240 gzip bytes, plus all functional checks below. |

For each missing marker, review `data/rhino-section-patterns.json` against the rendered markup, schema, preset availability, asset loading and accessibility contract. Seek architecture approval for a new pattern if none fits. Recheck the existing customer-service pattern's `javascriptPolicy` of `none` before considering any interactive deployment. Current normal hosts load no interactive service client.

## JavaScript measurements and sequence

The validator concatenates the matching Rhino JS assets and uses gzip level 9. The two gates use the same aggregate. File sizes below describe this local checkout. Reproduce on the candidate with the same checkout settings.

| Scope | Files | Gzip bytes | Difference from cap |
| --- | ---: | ---: | ---: |
| Accepted B12A5 | 10 | 17,241 | +7,001 |
| B12A6 | 11 | 19,992 | +9,752 |
| Diagnostic subset excluding customer scripts | 6 | 12,473 | +2,233 |
| Customer scripts alone | 5 | 8,382 | −1,858 |

The increment is 2,751 bytes. The gateway alone compresses to 3,283 bytes. Compression across files means standalone sizes cannot be added to predict savings. The subset comparison is diagnostic only. Conditional loading affects actual requests but leaves the aggregate unchanged.

1. **Storefront** owns gateway, registration, support, status and evidence. Separate fixture-only behavior from any future release build. Consolidate duplicate request setup, form state transitions, retry and receipt presentation while preserving independent tests. Keep projection checks, no-storage behavior, submission locking, rotation and error handling. Measure the complete aggregate after each change.
2. **B08 and quote owners** should examine the private intake script (3,451 bytes standalone) and the two cart quote scripts (5,134 and 2,576 bytes). Reconcile superseded implementations, remove dead code and share validation or rendering only where behavior matches. Require regression evidence for quote draft restoration, cart submission, intake isolation and route assets.
3. **Theme performance and Epic G** should check the global storefront script and catalog/fit helpers for repeated code and evaluate deterministic production minification with reproducible sources and asset hashes. Keep security and accessibility assertions intact. Do not rename assets to avoid checks, hide files from the validator or change thresholds.
4. **Release owner** should rerun the following on a single pinned tree, attach before/after counts and hashes and retain the hold if any gate fails. Revert a failing revision in its own owner branch. Keep the prior inactive artifact pinned until a replacement is reviewed.

```powershell
npm run theme:check
npm run validate:rhino-section-patterns
npm run validate:brand-performance
npm run validate:theme-architecture
npm run validate:epic-l-policy2-storefront
npm run validate:epic-l-policy2-b12a
npm run validate:epic-l-policy2-b12a6
```

Include the affected owners' route tests and global navigation checks. Once separately authorized, follow the [unpublished preview procedure](implementation-records/epic-l-policy2-b12a-storefront.md#updated-b12d-unpublished-preview-procedure) with new asset digests, isolated preview identity, controls and rollback. Repeat desktop and mobile cold measurements on approved routes. No runtime Shopify measurements or hosted access occurred in B12A6.
