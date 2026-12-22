# RHINO-JS 2.0.0

Product Owner ratified on 2026-12-22. The active [budget](../../data/brand-performance-budget.json) binds [the approved bytes](../../data/epic-l-policy2-b12a13-js-policy-proposed.json) by SHA-256 `572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310`. The original proposal retains its pre-approval metadata for reproducibility. The [v1 snapshot](../../data/brand-performance-budget-v1.json) is historical. The two inventory ceilings change together. Epic A, [incremental B-030](rhino-brand-media-performance-budget.md), global chrome, homepage, media, machine and third-party controls continue independently.

## Required local gates

1. Run `node scripts/validate-brand-performance-budget.js`. Use the checked-in [asset order and identities](../../data/epic-l-policy2-b12a13-js-inventory.json). Compress concatenated raw Rhino buffers once at gzip level 9. Reject over 20,480 B in either assertion. Do the same separately for customer (6,656 current or 8,064 successor) and other scripts (12,544 current or 11,904 consolidated). A file's standalone ceiling rounds its frozen size up to 64 B. Positive growth still needs review. Both sets of proposed replacements remain outside the active selection.
2. Run `node --test scripts/test-rhino-js-2.mjs scripts/test-epic-f-performance.js` with local K/J objects. The diagnostic measures four whole streams. Normal static validation needs only the current checkout. The tests also guard the previous policy digest and every unchanged budget field.
3. Run `node --test --test-concurrency=1 scripts/test-epic-l-policy2-b12a7.mjs scripts/test-epic-l-policy2-b12a13-routes.mjs` and repeat applicable behavioral acceptance. Count requests from cold navigation through opt-in and entry, then through review, correction, retry and completion. Sum individual gzip bytes. Enforce exact script membership, one request per file and a further 10,240 B all-Rhino ceiling even for overlaps. Recorded route models alone cannot establish timing. The initial and completed customer limits below exclude the separately capped 1,664 B shared asset and 22,528 B local native external JS.

| Customer route | Current initial / complete | Successor initial / complete |
| --- | ---: | ---: |
| Status | 3,584 / 3,584 | 4,864 / 4,864 |
| Registration | 5,632 / 6,912 | 7,040 / 8,320 |
| Support request and warranty each | 5,120 / 6,400 | 6,528 / 7,808 |
| Hub, Contact, inactive and unrelated | 0 / 0 | 0 / 0 |

No evidence preload, initial fetch or duplicate. Only the three intake forms may request evidence JS once after deliberate review, up to 1,280 B. Keep registration and support exclusive. Cart including shared is capped at 9,472 B (8,512 with separately approved consolidation), directory 2,368 B, product fit 2,176 B, separately configured B08 5,120 B. Unreviewed combinations fail closed.

The loader fingerprint covers JS assets, script markup, selected loading and placement references, inline code and preloads. It is a change detector. Review saved placements and dynamically injected resources separately. Changes require owner attribution, before and after measurements, benefit, regression evidence, and reduction or deferral analysis. No moving code outside the inventory for credit. No automatic manifest refresh. Requalify compression changes in pairs. A budget revision requires a new explicit decision and reviewed version.

## Hosted gate remains separate

After separate authorization use the [hosted protocol](../project/epic-l-policy2-b12a13-performance.md#hosted-qualification-after-separate-authorization). Require verified asset and unpublished theme identity, all representative routes, saved placements, inactive fallbacks and approved journeys. The runtime recorder checks completed Rhino responses against repository bytes, rejects unexpected placements and reports initial standalone sizes. It cannot certify complete journeys. Keep synthetic profiles off public themes.

Require paired cold and warm baseline and candidate on mobile and desktop with recorded CPU, network, browser and cache state. At least three valid runs per condition, compare medians. Reject redirects, editor overlays, 429s, missing observations or changed identities. Account separately for inline, platform and injected code, resource counts, transferred, encoded and decoded bytes, execution time and deferred loads. Require zero new third-party JS hosts and synchronous third-party scripts. Retain LCP ≤2,500 ms, CLS ≤0.10, TBT ≤200 ms, Lighthouse mobile ≥85 and accessibility ≥95. Field INP ≤200 ms needs authorized field data. Investigate regressions over 10 percent. Missing evidence or unresolved regressions block release, even after static success.
