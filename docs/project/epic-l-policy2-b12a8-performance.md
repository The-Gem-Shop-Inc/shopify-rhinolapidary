# B12A8 | Cross-theme performance decisions

**Hold promotion.** The accepted storefront tree `4350f87fb1817406b2b618deb000c358fcfc8197` measures **18,535 gzip bytes**, 8,295 over both 10,240-byte limits. B12A8 delivers **zero runtime byte changes**. Proposed owners have not approved changes. Start with a lifecycle decision on B08 and an Epic K/J review of quote/cart. Minification alone cannot meet the limit.

## Evidence and estimates

The [read-only diagnostic](../../scripts/measure-epic-l-policy2-b12a8.mjs) checks all twelve source digests against [B12A7](../../data/epic-l-policy2-b12a7-gzip.json). It preserves the repository validator's order and concatenates raw bytes before level-9 gzip. Both current files and accepted Git blobs reproduced 18,535. The customer subset is 6,606 and the other six scripts together are 12,473. Even omitting all customer scripts leaves a 2,233-byte excess. Keep the six generated Trade assets and their readable sources intact. There is no measured case for another Epic L rewrite here.

[Recorded scenarios](../../data/epic-l-policy2-b12a8-scenarios.json) use Node 24.13.0, zlib 1.3.1-470d3a2 and esbuild 0.28.2 targeting ES2022. Only memory buffers were transformed. No other owner's script was executed by the size experiment. These are reproducible estimates of candidate sizes, with no compatibility qualification. Each row starts at the same baseline. Individual differences are **not additive**.

| Proposed owner | Current group gzip | Aggregate if group minified | Estimated reduction | Aggregate if group absent |
| --- | ---: | ---: | ---: | ---: |
| Epic K quote with Epic J cart | 7,280 | 17,319 | 1,216 | 11,767 |
| B08 private intake with Epic L | 3,451 | 17,909 | 626 | 15,762 |
| Shared theme architecture with Epic G3A | 1,649 | 18,125 | 410 | 17,135 |
| Epic G catalog and fit | 1,053 | 18,307 | 228 | 17,726 |

| Cumulative experiment | Estimated aggregate | Reduction | Still over |
| --- | ---: | ---: | ---: |
| Minify all six other scripts | 15,493 | 3,042 | 5,253 |
| Omit B08 only, assuming its owners can retire it without replacement bytes | 15,762 | 2,773 | 5,522 |
| Omit B08 and minify quote/cart | 14,264 | 4,271 | 4,024 |
| Also minify shared storefront | 13,759 | 4,776 | 3,519 |
| Also minify both Epic G files | 13,401 | 5,134 | **3,161** |

The final row is optimistic. It excludes any migration or replacement code. Removing quote/cart breaks required functionality. Its omission is a sensitivity check only. The two omission combinations below the cap in the JSON lose quote functionality and are rejected. Shared code experiments have no credited savings until complete replacement code is measured. Loading a script later, changing file names, moving script bodies into Liquid or excluding files from measurement does not satisfy this gate.

## Proposed owner matrix

### 1. B08 private intake with Epic L storefront and backend

| Asset and dependency | Overlap and proposed review | Approval and required regression |
| --- | --- | --- |
| `assets/rhino-policy2-private-intake.js` (3,451 standalone, 2,879 simulated). Deferred by `sections/rhino-policy2-private-intake.liquid:83` even when init exits on the disabled setting. The B11F1 fixture also serves this path. | Inventory saved theme assignments and local consumers before deciding retirement. No direct template/config binding was found in this checkout. Compare fillSelect, addMachine, renumber, catalog, pending receipts and retry presentation with Trade intake and registration. Share only compatible presentation. B08 has its own v1.0.0 registration shape, form fingerprint, provider widget/reset, contact and endpoint lifecycle. Trade uses reviewed submissions, explicit consent and a distinct credential boundary. | B08 and backend must approve any retirement, parity strategy or replacement of the legacy proof. B08B2 and B08B3 check equality with `server/epic-l-policy2-intake/public/intake.js`. Theme-only minification breaks this contract. Require `validate:epic-l-policy2-b08b2`, `validate:epic-l-policy2-b08b3`, B11F1–6 and Trade suites. Verify disabled/no network, generated-only intake, timeout/reset, same-key retry, machine bounds, safety and generic errors. Resolve the missing marker with architecture. |

### 2. Epic K quote and Epic J cart

| Asset and dependency | Overlap and proposed review | Approval and required regression |
| --- | --- | --- |
| `assets/rhino-quote-draft-client.js` (2,576 → 2,107) loads first in `sections/main-cart-footer.liquid:6`. Exposes RhinoQuoteDraftClient to the mode element and CommonJS tests. | cartMaterial, fingerprint and buildPayload revisit item, form and discount normalization. Prototype one immutable normalized representation per fresh submit attempt. Keep the original cart baseline separate, refetch before submission and retain exact canonicalization, property filtering, token hashing and response classification. Repeated computation alone does not prove a byte saving. | Epic K owns payload and identity equivalence. Require `validate:epic-k-k1d03` and `test:epic-k-k1d03`. Verify changed cart, invalid variants, discounts, selling plans, duplicate reference reuse, protected fields, confirmed reference validation and uncertain state. |
| `assets/rhino-quote-mode.js` (5,134 → 4,311) loads second at line 7. `snippets/rhino-quote-checkout.liquid` supplies markup, strings and state. | Review repeated fulfillment selection, status rendering and pending-state transitions. Consider a single transition renderer shared by draft and email paths while preserving separate confirmation semantics. The draft client can create a reference even when automation is off. Conditional loading needs a proven fallback. Keep pickup availability and email challenge behavior. Never share quote storage with Trade sessions. | K/J approval required for load order, boundaries, storage or checkout changes. K1D03 verifies literal state and safety signals. Preserve source validation plus generated-output and integration tests. Run `validate:epic-k-quote-mode`, `test:epic-k-quote-mode`, K1D03, J cart and J2/G4 catalog-cart regressions. Check empty and changed carts, pickup, shipping, checkout suppression, navigation restoration, captcha failures, email fallback and interrupted submissions. |

### 3. Shared theme architecture with Epic G3A

| Asset and dependency | Overlap and proposed review | Approval and required regression |
| --- | --- | --- |
| `assets/rhino-storefront.js` (1,649 → 1,153) deferred globally by `layout/theme.liquid:73`. | Policy color normalization and machine entry run separate readiness handlers. Consider one initializer with independent page predicates. Compare the machine anchor's header offset, animation-frame focus, hash navigation and scroll with G catalog. Preserve distinct 16/24 px margins, modified clicks, target uniqueness, editor reload and approved product relationships. Keep policy style observation scoped. | Architecture and G3A own the global namespace, route behavior and release bindings. Require `validate:theme-architecture`, `validate:global-navigation-ia`, `test:epic-g-machine-entry:fixtures`, global chrome keyboard, policy mutation, mobile drawer, search, Contact and product fragment regressions. Refresh affected manifests only after owner review. |

### 4. Epic G catalog and fit

| Asset and dependency | Overlap and proposed review | Approval and required regression |
| --- | --- | --- |
| `assets/rhino-g-catalog.js` (653 → 511), deferred by `sections/rhino-g-catalog-directory.liquid:2` via `templates/collection.directory.json`. | First deduplicate header height calculation in offset and focusin. Prototype shared focus code with G3A only if one implementation saves total bytes without adding global work. Preserve resize, initial and repeated fragments, paging and no-JS anchors. | G catalog and architecture approve shared code and pattern markers for directory and navigation. Reconcile `sections/rhino-g-catalog-navigation.liquid:10` unused machines and both no-preset advisories. Require `validate:epic-g-catalog`, `test:epic-g-catalog`, `test:epic-g-catalog:entry`, keyboard/sticky header, filtered collections and native pagination. |
| `assets/rhino-g-fit.js` (498 → 382), deferred for selected roles by `snippets/rhino-g-product-detail.liquid:10`. `templates/product.json` also renders `snippets/rhino-g-product-fit.liquid`. | Fit markup starts hidden. Keep validity window, product identity, timer cleanup and visibility/pageshow checks intact. Shared page events with G3A do not establish equivalent lifecycle or authority. Consider avoiding the request only where Liquid can establish absence of a fit element. Credit zero aggregate bytes for that change. | G product and architecture approve load predicates and fresh release evidence. Require `validate:epic-g-products`, `test:epic-g-products`, `test:epic-g-integrated` and browser cases for mismatched IDs, expiry, variant fragments, disconnection, restored tabs and absent relationships. |

## Decision and closure

1. Owners first confirm consumers, current release bindings and functional invariants. Identify a versioned replacement for any retired path. Use separate owner branches. No approvals are implied by this matrix.
2. Architecture can propose deterministic source-to-output builds for the exact reviewed files. Existing source-string checks, parity checks, hashes and protected-file inventories require owner-compatible validation before generated files can ship. Keep every safety assertion. Do not apply the byte experiment directly.
3. Re-measure one integrated tree using `npm run validate:brand-performance` after every candidate. Require both caps, zero Theme Check warnings, approved section markers and the applicable owner suites above. Re-run B12A7, B12A6 and SF05 for any shared impact. Roll back a regression within its owning branch. A new feature or shared abstraction must include its cost.
4. Coordinate a second design pass on quote rendering and legacy presentation if the remaining 3,161-byte optimistic gap persists. No evidence supports promising that reduction today. Preserve existing functionality and keep promotion blocked. Hosted, preview or account-dependent tests require separate authority.

Reproduce the baseline with `npm run measure:epic-l-policy2-b12a8`. Use `npm run measure:epic-l-policy2-b12a8 -- --accepted` for the historical Git blobs after assets change. The diagnostic checks accepted digests. Use the normal repository validator for future candidates.
