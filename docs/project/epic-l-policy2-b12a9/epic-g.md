# Epic G | Catalog navigation and product fit

**Proposed owners** G4 catalog for directory behavior, G product for fit, G3A for machine-entry review. Keep the two JS investigations independent. No authority to change the global script, approved relationship data, shared grids or checkout.

## Paths and responsibilities

| Existing paths | Scope and constraints |
| --- | --- |
| `assets/rhino-g-catalog.js`, `assets/rhino-g-catalog.css` | Catalog owner may prototype JS simplification after protected-file approval. CSS remains a dependency. Current standalone JS 653 bytes. Simulated 511 and 119 saved in aggregate alone. |
| `templates/collection.directory.json`, `sections/rhino-g-catalog-directory.liquid`, `snippets/rhino-g-catalog-index.liquid`, `snippets/rhino-g-catalog-authority.liquid` | Directory loads the deferred script, paginates at 150 and supplies governed anchors. Preserve native navigation, approved data and no-JS paths. |
| `templates/collection.json`, `sections/rhino-g-catalog-navigation.liquid`, `assets/rhino-g-catalog-navigation.css`, `sections/main-collection-product-grid.liquid` | Preserve the default photographic collection and optional directory. The shared grid is a J2/G4 integration dependency. No grid or template edit proposed. |
| `assets/rhino-g-fit.js`, `templates/product.json`, `snippets/rhino-g-product-detail.liquid`, `snippets/rhino-g-product-fit.liquid`, `assets/rhino-g-product.css` | G product owns the custom element. Product detail loads the script for replacement parts, consumables and accessories. The separate Liquid projection supplies eligible markup. JS standalone 498 bytes. Simulated 382 and 94 saved in aggregate alone. Keep SKU fragment behavior in `assets/product-info.js` unchanged. |
| `assets/rhino-storefront.js`, `scripts/lib/epic-g-machine-routes.js`, `scripts/lib/epic-g-catalog.js`, `scripts/lib/epic-g-integrated.js` | Read-only integration dependencies. Architecture owns any global edit. G3A reconciles historical compatibility evidence with F and architecture first. |

The pair compresses to 1,053 bytes. Simulated minification of both yields **18,307 total**, a 228-byte reduction. No net reduction is established for shared helpers or conditional loading.

## Execution and approvals

1. **Preflight.** `scripts/validate-epic-g-g4-catalog-navigation.js` protects catalog JS against a named historical base. `scripts/validate-epic-g-products.js` checks a historical theme inventory and G3A bindings. Record exact baseline and branch prerequisites. Obtain an approved successor evidence plan before any protected changes. Preserve the old evidence. No blanket path exceptions.
2. **Catalog.** Consider one calculation for the sticky header height plus 24 px in offset and focusin. Retain rounding, resizing, focus-visible behavior, within-directory tabindex guard, repeated hash clicks, initial fragment, history navigation and scrolling. Verify paging, grouping, invalid or empty collections, filters, product links and keyboard behavior without JS. Wait for [architecture](architecture.md) before consuming any shared helper. Keep the 16 px machine offset separate.
3. **Fit.** Retain hidden-by-default markup, server-approved published targets, matching enclosing product identity, finite validity bounds and exclusive expiry. Test before/at/after boundaries, invalid clocks, slow and restored pages, stale IDs, disconnected/reconnected elements and variant updates. Never derive relationships in JS. The pinned forward projection includes an October 2026 expiry. Do not renew it, infer current eligibility or transfer the reverse machine entry exception. Avoiding an unnecessary request where no fit element exists is a loading hypothesis with zero credited aggregate savings.
4. **Separate section remediation.** Reconcile the B06 protected path with [B08](b08.md) before touching catalog navigation. With G and architecture approval, remove only the unused machines assignment at line 10 if still unused. Match directory and navigation to reviewed patterns in `data/rhino-section-patterns.json` before adding missing markers. Resolve the no-preset advisories deliberately. No byte credit for these Liquid changes.

## Acceptance and tests

- Catalog owner runs `validate:epic-g-catalog`, `test:epic-g-catalog`, `test:epic-g-catalog:entry`, `scripts/test-epic-g-g4-catalog-navigation.js` and its validator on their appropriate bases. Review `tests/catalog-directory-groupings.spec.js`, `tests/catalog-navigation-styling.spec.js` and `tests/epic-g-g4-catalog-navigation.spec.js`. Verify header, drawer, mobile, keyboard and 200% text.
- Product owner runs `validate:epic-g-products`, `test:epic-g-products`, `validate:epic-g-integrated`, `test:epic-g-integrated` and the approved G3A successor cases. Check unchanged SKU handling, exact publication scope and no exposure of expired or draft-only relationships. Treat preview, account or store-dependent cases as pending separate authorization.
- For section changes repeat `theme:check`, `validate:rhino-section-patterns`, `validate:theme-architecture` and `validate:global-navigation-ia`. Record B08's marker separately. Include J2/G4 regression if shared loading changes. Pass the [common gates](../implementation-records/epic-l-policy2-b12a9-storefront.md). Require a measured net reduction before accepting a JS optimization. Roll back the affected G consumer before a shared provider.

## Copyable owner prompt

```text
Epic G lead, follow docs/project/epic-l-policy2-b12a9/epic-g.md. Establish an isolated owner baseline against 7e603650af062412592727edf698541519e4abe9 and reconcile protected-file checks before edits. Separate catalog and product fit work. Preserve native directory links, sticky-header keyboard focus, product identity and time-limited forward fit. Coordinate global focus work with architecture and wait for B08 evidence reconciliation before navigation Liquid changes. Keep the shared grid, approved data, global script and all Epic L files untouched. Report owner approvals, regression evidence, aggregate gzip and rollback. Synthetic local only. No waived validators, live access, merges, pushes, deployment or projection renewal.
```
