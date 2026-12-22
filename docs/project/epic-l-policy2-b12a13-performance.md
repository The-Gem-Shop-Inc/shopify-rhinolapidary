# RHINO-JS 2.0.0 | Proposed performance policy

**Awaiting Product Owner and architecture approval.** Recommend a 20 KiB (20,480-byte) aggregate limit plus independent route, deferred-load, script and hosted performance checks. The current two 10,240-byte inventory assertions remain binding. This document and the [machine-readable proposal](../../data/epic-l-policy2-b12a13-js-policy-proposed.json) grant no exception.

## Why change the measurement policy?

[Approved B-030](../qa/rhino-brand-media-performance-budget.md) set 10 KB compressed for incremental branding. At c9351f66dc0e7fa8ae95c196d0d1b30b1687c3ad the validator already concatenated every rhino-*.js file. Only rhino-storefront.js existed, 90 gzip bytes. At 22d15533ace87eb17a7cd0c64c63ebbb6912bb4f the same single script measured 90 bytes. [C-PBI-023](implementation-records/c-pbi-023-global-chrome-performance-budget.md) added global chrome controls. Today's validator reuses the same aggregate for both static assertions, independently of its header/footer-specific and runtime limits. Two failures reflect the same inventory. The approved rules still apply even though the inventory now spans 12 files and multiple mutually exclusive routes.

[Measured Git streams, digests and components](../../data/epic-l-policy2-b12a13-js-inventory.json) use Node 24.13.0, zlib 1.3.1-470d3a2, current fs.readdirSync order, all rhino-*.js, raw concatenation without separators, gzip level 9. Each row compresses all twelve selected buffers together. K/J replaces exactly the quote draft client and mode. The successor replaces exactly the gateway and evidence from the isolated build. No merge, file removal or subtraction model.

| Selection | Aggregate | Excess at 10 KiB | Spare at 20 KiB | Spare at 24 KiB | Customer stream | Other stream |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B12A12 storefront | 18,535 | 8,295 | 1,945 | 6,041 | 6,606 | 12,473 |
| Consolidated K/J | 17,702 | 7,462 | 2,778 | 6,874 | 6,606 | 11,791 |
| v1.2 with current cart | 19,973 | 9,733 | 507 | 4,603 | 8,023 | 12,473 |
| Consolidated K/J and v1.2 | 19,129 | 8,889 | 1,351 | 5,447 | 8,023 | 11,791 |

**24 KiB is excessive as the next working limit.** It covers every case but allows 4,603 bytes beyond the heaviest measured selection (23.0% growth) or 5,447 beyond the combined case (28.5%). No approved work accounts for that space. 20 KiB is the smallest whole-KiB ceiling covering the largest measured case. It allows 2.5% growth there and 7.1% after K/J acceptance. Even the consolidated other stream alone exceeds 10 KiB. [B12A8 reduction experiments](epic-l-policy2-b12a8-performance.md) do not justify removing customer inputs or authority checks. The measured K/J saving changes from 833 to 844 bytes under v1.2. Individual savings and independent streams are nonadditive.

## Proposed route limits

Use the sum of separately gzip-compressed files, once per requested asset, with independent rejection of duplicate requests. Initial means cold page load through opt-in and entry before deliberate review. Complete means cumulative through the applicable result, correction, retry, recovery or optional evidence completion within the route. Record subsequent navigations separately. Never apply a warm-cache discount to the cold gates.

Each pair is initial / complete in bytes. Customer columns include only the six customer scripts as applicable. The last two columns include the 1,649-byte shared Rhino script. Cart consolidation changes none of these routes.

| /pages/ handle | Current customer | Current customer cap | v1.2 customer | v1.2 customer cap | v1.2 all Rhino | v1.2 all Rhino cap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| support | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1,649 / 1,649 | 1,664 / 1,664 |
| contact | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1,649 / 1,649 | 1,664 / 1,664 |
| request-status | 3,464 / 3,464 | 3,584 / 3,584 | 4,833 / 4,833 | 4,864 / 4,864 | 6,482 / 6,482 | 6,528 / 6,528 |
| machine-registration | 5,567 / 6,754 | 5,632 / 6,912 | 6,936 / 8,182 | 7,040 / 8,320 | 8,585 / 9,831 | 8,704 / 9,984 |
| support-request | 5,076 / 6,263 | 5,120 / 6,400 | 6,445 / 7,691 | 6,528 / 7,808 | 8,094 / 9,340 | 8,192 / 9,472 |
| warranty-inquiry | 5,076 / 6,263 | 5,120 / 6,400 | 6,445 / 7,691 | 6,528 / 7,808 | 8,094 / 9,340 | 8,192 / 9,472 |

The initial customer caps round each selected baseline up to 128 bytes. Form completion adds at most 1,280 bytes. Shared allowance is 1,664. Apply a further 10,240-byte maximum for all Rhino JS on any route, including combined section placements. Require both checks. Current customer caps stay in force for that selection until an approved migration.

[Cold Chromium observations](../../data/epic-l-policy2-b12a13-routes.json) independently measured actual script response bodies on the disconnected v1.2 fixture. Including 22,455 bytes of native local external JS, standalone sums are 24,104 on hub and Contact, 28,937 on status, 31,040 / 32,286 on registration and 30,549 / 31,795 on support and warranty. Proposed native local external JS cap is 22,528, independently added to the applicable Rhino route caps. These figures exclude inline code, injected Shopify services, provider traffic, example files, HTML and styles. The local renderer substitutes Shopify drops and removes an external module. None are hosted wire measurements. Current customer totals are file calculations corroborated by B12A7 route observations.

- Evidence JS is 1,187 current or 1,246 successor. Require zero requests or preloads before review, at most one after deliberate review, and no duplicate on edit, retry or renewal. Evidence JS and CSS are confined to the three intake journeys.
- Require zero customer scripts on hub, Contact, inactive hosts, home, collection, search, product, cart, policy and all unrelated routes. Keep registration and support mutually exclusive. Status cannot load intake or evidence. No gateway request before opt-in. Static references plus six local routes do not prove all merchant placements or hosted loading.
- Other standalone Rhino route totals including shared are 9,359 cart (cap 9,472), 8,440 consolidated cart (8,512), 2,302 directory (2,368), 2,147 eligible product fit (2,176), 5,100 separately configured B08 (5,120), and 1,649 shared alone (1,664). These are source-based combinations. Preserve B08 as a distinct retained feature with zero inactive requests. Audit saved placements before promotion. Any overlap must meet the overall route maximum and receive a reviewed route manifest.

## Regression and governance

1. Select exactly one reviewed inventory. For the customer stream use 6,656 current or 8,064 successor. For the other stream including retained B08 use 12,544 current or 11,904 consolidated. These ceilings round measured group streams up to 128 bytes. No transfer between groups. Under the approved variant cap each file at its separately measured size rounded up to 64 bytes. Any positive delta still needs cause, measured benefit, reviewed owner and compensating reduction or deferral analysis.
2. Freeze the selected per-file SHA-256 manifest, order, toolchain, routes, source and build evidence. No automatic rebasing on the latest PR. Require inventory and dependency review for added scripts, inline code, lazy chunks, renamed files, external hosting and injected tags. No migration outside the filename pattern to obtain credit. Preserve the stricter Epic A baseline, B-030 branding limit, C header/footer, CSS, media and third-party rules.
3. Only after explicit approval should a successor validator apply the new aggregate consistently to both references, separately enforce branding and route limits, and test the new negative cases. Keep the historical validator and receipts reproducible. A threshold revision requires a separate versioned decision, before/after artifacts, size and behavior rationale, hosted evidence, QA, architecture, affected owners and Product Owner sign-off. A change in compression toolchain also requires paired measurement. Prefer a lower ratified baseline after sustained savings.
4. Reject unapproved growth, unexpected or duplicate scripts, premature evidence fetch, missing features, unauthorized traffic, privacy regression or unqualified routes even under the aggregate. The arithmetic tests here only evaluate the proposal and negative examples. No gate has been installed or waived.

## Hosted qualification after separate authorization

Use exact authorized unpublished theme and asset identity, representative home, collection/directory, search, product roles, cart, Contact, policy, saved B08 states, inactive fallbacks and each permitted synthetic journey. Reject password redirects, editor overlays, 429s, mismatched content or unverified resources as evidence. Never enable the synthetic profile on a public theme to collect measurements.

Run paired baseline/candidate cold and warm mobile and desktop tests, at least three valid runs per condition, median, with recorded browser, CPU, Slow 4G or approved profile and cache state. Preserve existing settle and inter-run delays. Capture redacted resource counts, transferred, encoded and decoded JS sizes by owner, redirects, blocking/execution cost and deferred timing. Include inline, platform and third-party totals separately. Require zero new third-party JS hosts, synchronous third-party scripts or unexpected services. Apply all existing stricter route and global chrome limits. Keep LCP ≤2,500 ms, CLS ≤0.10, TBT ≤200 ms, Lighthouse mobile performance ≥85 and accessibility ≥95. Track field INP ≤200 ms only with authorized field evidence. Investigate any regression over 10% even under caps. Stop release on missing evidence or unresolved regression. Repeat accessibility, receipt privacy, recovery and checkout acceptance against the same revision.
