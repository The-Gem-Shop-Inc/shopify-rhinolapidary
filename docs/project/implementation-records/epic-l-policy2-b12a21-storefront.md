# B12A21 | Independent RECON-05 qualification

23 December 2026 · Storefront engineering review · Detached only

**Concur with the corrected C05/truncated predicate.** This resolves the matrix objection raised in [B12A20](epic-l-policy2-b12a20-storefront.md). The connected witness remains unimplemented and unverified. All 47 connected variants are unexecuted. All eight entry gates and operational blockers remain open.

[Product Owner decision packet](../epic-l-policy2-b12a21-sterile-decision.md) · [Evidence register](../../../data/epic-l-policy2-b12a21-entry.json) · [Static reconciliation](../../../scripts/test-epic-l-policy2-b12a21-review.mjs)

| Revision | Commit |
| --- | --- |
| Storefront baseline | `60126338080cea861cfb88218a7a0e4acebd7507` |
| Backend RECON-05 | `1fc059622f2878c6a99e4f70fbfe42a2a6605a07` |
| Independent reproducer and two additional probes | `b172d4561a3f8cea9a37d8cf2458fa2815b3308b` |
| Concurrence, evidence, decision packet and checks | `59fb489811c1f8dcb0be4bdb6a70b7fa71517bb3` |

Reviewed the eleven backend additions against RECON-04 `01b84c546dc116818c94eb9d80b777b062bbdec8`. The [reproducer](../../../scripts/reproduce-epic-l-policy2-b12a21.mjs) used Git objects from C:\rlcc in disposable private exports. It verified the pinned tree, Node executable, selected installed versions and all nine source hashes bound by the backend record. Both exports passed the generator check, recreated both missing outputs byte-for-byte and passed the check again. Both were removed after successful tests.

| SHA-256 | Artifact |
| --- | --- |
| `81988eda483ed01659c309dc4f295d8a05fdcec71c8b16e7c52a545e78f29891` | Successor matrix |
| `11950192a68b872d34e54ddaeaec208ed0c6a442d2fb667d84ad614cbe99e71d` | Disposition journal |
| `324ede00f98b5845090b4f9be352e4afe848814c0c17c63ee8899e372fabf9bb` | Generated fixture |
| `4781e58000d9b169a221fe5e1d02844cf6b9041bb88d0b81397f7bf01c1d2523` | Backend external assurance proposal |
| `78d7058422d4b2b179bdbbca4712497e2818f33dbb6d8195a53be51957abea4b` | Storefront decision packet |

## Results and reproduction

| Local run | Passed | TAP duration (ms) |
| --- | ---: | ---: |
| Pinned disposition | 9/9 | 20824.6591 |
| Pinned fixed worker supervision | 7/7 | 3821.4492 |
| Additional storage identity checks | 2/2 | 270.3565 |
| Static review across B12A19–21 | 15/15 | 2208.3849 |

Exit zero throughout. No skipped, cancelled, failed or todo tests. The backend combined 75-test run remains historical. Only the two new backend suites were reproduced. The first ten static checks preserve earlier records, including the old C05 conflict. The final five verify the successor without importing a runner.

Use the pinned Node 24.14.1 on the process PATH with existing dependencies in the storefront root.

```powershell
node scripts/reproduce-epic-l-policy2-b12a21.mjs
node scripts/reproduce-epic-l-policy2-b12a21.mjs --independent
node --test scripts/test-epic-l-policy2-b12a19-entry.mjs scripts/test-epic-l-policy2-b12a20-review.mjs scripts/test-epic-l-policy2-b12a21-review.mjs
```

## C05 acceptance boundary

The predecessor digest, common controls, 12 groups, 47 ordered identities, execution flags and pending witness states match. The 46 other rows match completely. Changes outside the corrected expectation are proposal metadata and provenance. Preserve the backend draft status and B12A20 record. This concurrence applies only to the pinned successor semantics.

Require exactly one original nonce admission, one completed support receipt and one domain effect **before** response loss. Independently witness the prefix at `AFTER_PREFIX`, interrupted delivery, uncertainty and absence of premature success. Require exactly one manual Retry using the original submission identity, normalized payload and idempotency key with a fresh distinct proof and nonce. Each nonce has one admission. Require two linked commits, one receipt and one domain effect. Reject a third send or inferred browser success.

The historical transport test includes a deliberate duplicate-nonce denial. The new nonempty fixture checks one receipt, one commit and one command before a second private submission, then two commits and one command with the same receipt. Neither demonstrates the required browser sequence. In particular the historical transport assertion counts the command after retry. Require a pre-loss command witness tied to the original browser transaction. Keep a single retry driver across the case and control drafts.

## Disposition decision

Accept the detached sequence for synthetic testing. Three distinct Ed25519 public keys serve settlement, permit and witness roles. Canonical encodings bind run, case, variant, tuple, snapshot, receipt, target and attempt. Readback verifies the historical signed redemption and permit and the witness signature. The SQLite journal records one durable attempt before the action. Only the opening instance that created it can successfully claim the action once. Reopening cannot recreate permission. The fixture recomputes inventory, checks the permit and rechecks time and target identity after Miniflare shutdown. One competing action succeeded on nonempty local D1/R2. Storage absence still required a separate witness and fresh-process readback.

**Material limitation.** The [additional identity checks](../../../scripts/fixtures/b12a21-independent.mjs) used synthetic directories and a marker. Replacement after the attempt blocked final action and favorable status. In a separate check the original was renamed and remained intact. With no successful action claim, a reopened journal reported unknown absence, accepted a valid signature for the absent original pathname, and returned `COMPLETE_VERIFIED_ABSENT` on readback. The marker was still readable at its retained location. This is valid evidence about a path. It proves neither who acted nor physical destruction. Test teardown occurred separately.

Retain an incident whenever actor, object continuity, permit or outcome is uncertain, even with a signed absence. Preserve unknown-present and unknown-absent states across process loss. Never automatically retry. Require independent key enrollment and revocation, trusted time, external writer and namespace exclusion across all processes and handles, action evidence, and witnessed completion outside disposable storage. Test crash recovery during actual removal. The pinned child exit after attempt commit stops before action. SQLite is experimental here and the test parent supplies the witness key.

## Supervision and external assurance

The fixed inert worker completed after three pulses and an orderly exit. Silence and a busy event loop each triggered the parent's 350 ms heartbeat limit after the first pulse. Unexpected exit 23 failed, duplicate progress triggered termination and continued valid pulses could not extend the 2,200 ms absolute lease. Wrong mode and arbitrary behavior were refused. The parent checks every 20 ms and requires observed close. Its two-second post-stop timer reports unconfirmed exit as failure. These are design settings, not measured worst-case cutoff guarantees.

Before the first pulse only the absolute deadline applies. The parent is a separate process with a local IPC token. There is no independent work attestation, parent-failure protection, tested descendant exclusion, network cutoff or organizational stop authority. Require an externally enforced deadline and independent evidence for all of these.

The packet maps the backend proposal to G01–G06. All proposed limits and the disposable Windows VM are planning choices pending written approval. No people, trust roots, environment, keys or trial are appointed or authorized. The browser version and full executable digest are local candidate measurements only. The storefront lock declares esbuild 0.28.2 directly while the backend lock omits that root declaration. Preserve both hashes and verify full dependency resolution and runtime identity in the final environment.

## Remaining sequence

1. Name the roles, approve the privacy and incident plan and bind the exact preliminary manifest, limits, controls and rollback in a separate sterile-only authorization. Qualify containment, TLS, supervision and custody with inert probes only.
2. In parallel resolve client selection and review all 39 methods and 47 predicates, including original transaction attribution and C10 orphan retention. Complete independent evidence and owner decisions for G01–G06.
3. Obtain both engineering signatures on the same expiring G07 tuple, then separate explicit G08 Product Owner authorization.

EOF `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1` remains isolated. No approval of proposal `ca97cc95ffba1cb01b02d45d3b569e7a9e8b75a02b2c56cb134a2c95d4384fb0` was supplied. The prior gateway growth of 23 gzip bytes remains pending. After explicit approval require 70/70, all five exact confirmations, uncertainty for unconfirmed outcomes and unchanged RHINO-JS 2.0.0 file, group, route and aggregate controls. No new performance or client acceptance claim.

Section `15577f42e92a45fd42599b7c612b03dd8524803f` and K/J `fb2d0d562a7e139912a9fc49ce157240c9ae062e` remain isolated. Gateway v1.2.0 remains `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e`. No host settings, trust, backend or customer sources changed. No connected execution, merge, push, deployment, Shopify mutation, production provisioning, customer activation or B12B activity.
