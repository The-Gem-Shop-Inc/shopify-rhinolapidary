# Shared architecture | Global script and build ownership

**Proposed lead** theme architecture, with G3A machine-entry and Epic F relationship owners. Architecture is the sole proposed writer of `assets/rhino-storefront.js`. G must review the interface before either team attempts to share focus logic. Keep the global script unchanged until the historical compatibility conflict is resolved.

## Scope and baseline

| Exact paths | Dependency and disposition |
| --- | --- |
| `layout/theme.liquid`, `assets/rhino-storefront.js` | Global deferred include at line 73. Preserve window.RhinoLapidary, version, normalizePolicyInlineColors, policyColorObservers and enhanceMachineProductEntry. No layout edit proposed. |
| `scripts/lib/epic-g-machine-routes.js`, `data/epic-g-machine-routes.json`, `docs/qa/evidence/epic-g/g3a-2026-10-19/rhino-storefront-before.js` | G3A owner. verifyAsset checks the exact prefix and extension digest. Do not silently replace the receipts or contract. |
| `scripts/prepare-machine-compatibility-successor.js`, `scripts/lib/epic-f-customer-release.js`, `snippets/rhino-owner-approved-context.liquid`, `tests/machine-compatibility-acceptance.spec.js` | Successor behavior and historical authority. Read only. The preparation script references another worktree. Do not run it as a performance build. |
| `assets/rhino-g-catalog.js`, `assets/rhino-g-fit.js` | Epic G owns these. Review shared requirements here. No architecture edits to either file. |
| `scripts/build-epic-l-policy2-trade.mjs`, `scripts/validate-brand-performance-budget.js`, `data/brand-performance-budget.json`, `package.json`, `package-lock.json` | Protected. Architecture may propose an independent deterministic build convention. No changes to Epic L's six outputs, dependencies, budget scope, order or thresholds. |

**Observed conflict.** The original verifyAsset check passes on the asset at `48f0e613b8e677508d7bbd4cced988ae837653c0`. The later compatibility change `48a13320d3f52a684e34c3674e3933cf87e3634a` removed temporal expiry for approved machine entry. The accepted B12A8 asset matches that change. The old extension hash check now fails. The synthetic `scripts/test-epic-g-machine-entry-runtime.js` also expects the link to vanish after the earlier expiry and fails with one remaining link. These baseline failures occurred before any proposed optimization. The reverse machine entry and the separate, time-limited forward fit component have distinct rules.

## Proposed sequence

1. Architecture, G3A, F and Product Owner identify the governing compatibility revision. Preserve the old validator against its original input. Require a named successor check and approved bindings for current behavior. Do not restore expiry to meet a historical test or remove expiry from forward fit.
2. Prototype a single readiness dispatch for the two existing initializers. Keep independent predicates and do not start observers outside policy bodies. Preserve initial and dynamically added policy content, style attribute changes, removal of inline color alone, remaining styles and absence of observer loops.
3. Compare local simplification with a shared fragment helper. Only share header measurement, focus or scheduling if the actual consumers remain equivalent. Preserve G3A's unique connected target, eligible cards, Contact placement, 16 px offset, modified clicks, native history and handling of pageshow, visibility and section loads. G catalog retains its own 24 px offset and focus-visible correction. No cross-epic event bus or new global dependency without owner approval.
4. If sharing is approved, publish an owner-reviewed interface description and a local provider candidate before G switches its consumer. Retain a safe existing path through transition. Architecture and G verify both revisions together on an authorized local integration tree. Roll back G's consumer before withdrawing a provider. If the interface saves no bytes, prefer independent components.

## Measurements and acceptance

Current standalone gzip 1,649 bytes. The B12A8 simulated full-file minification was 1,153 standalone and **18,125 aggregate**, a 410-byte estimate. That exact transform is incompatible with the historical byte pins. Readiness consolidation, shared helpers and route-specific loading have **zero credited savings** until measured. Splitting scripts may increase aggregate size. Require both a smaller total and no increase to unrelated initial paths unless separately approved.

Run `validate:theme-architecture`, `validate:storefront-js`, `validate:global-navigation-ia`, `validate:homepage-performance`, `validate:epic-g-machine-routes` and `test:epic-g-machine-entry:fixtures` in the corresponding owner contexts. Use a fresh RHINO_G3A_EVIDENCE_DIR for the standalone runtime fixture so it cannot replace historical evidence. Preserve the normal validator inputs for provenance checks. Add isolated regression cases for policy mutations, duplicate section loads, missing or duplicate headings, empty or draft-only relationships, keyboard focus and restored tabs. Verify 320/390/768/1140 px and enlarged text. Review `tests/global-chrome-accessibility.spec.js`, `tests/global-chrome-links.spec.js`, `tests/header-desktop.spec.js`, `tests/mobile-drawer.spec.js` and machine compatibility coverage. Defer any store-dependent runs until authorized.

Pass the [common gates](../implementation-records/epic-l-policy2-b12a9-storefront.md) and supply before/after digests, owner disposition of the two inherited failures, isolated test results and an exact rollback revision.

## Copyable owner prompt

```text
Shared theme architecture lead, use docs/project/epic-l-policy2-b12a9/architecture.md in a separate owner worktree against storefront reference 7e603650af062412592727edf698541519e4abe9. First resolve the legacy G3A digest and expiry conflict with Epic F, G3A and the Product Owner. Preserve historical checks. Once approved, prototype readiness consolidation in assets/rhino-storefront.js only, with owner-local tests. Define a focus helper boundary before any Epic G adoption. Preserve policy styles, relationship authority, navigation, keyboard and editor behavior. Measure total gzip and per-route impact and return pinned evidence and rollback. Do not edit Epic L, Epic G assets, shared layout, budgets, validators or existing evidence. No live access, merges, pushes or deployment.
```
