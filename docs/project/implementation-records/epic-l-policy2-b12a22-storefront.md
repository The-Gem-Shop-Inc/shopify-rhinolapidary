# B12A22 | Independent RECON-06 preparation review

**Decision — retain the hold.** The documentary projection correctly treats a signed observation of pathname absence as incident evidence. No laboratory host, independent assurance, client selection or execution permission has been accepted. All 47 connected variants remain unexecuted and all eight operational blockers remain open.

[Environment acceptance checklist](../epic-l-policy2-b12a22-environment-checklist.md) · [Field and gate register](../../../data/epic-l-policy2-b12a22-entry.json) · [Prior C05 concurrence](epic-l-policy2-b12a21-storefront.md)

## Evidence chain

| Revision | Git commit |
| --- | --- |
| Accepted storefront | `98b1b6abd5081127379aaf224e92d34741d0c837` |
| Backend baseline inside the draft | `1fc059622f2878c6a99e4f70fbfe42a2a6605a07` |
| Reviewed RECON-06 | `5dfb4b64e3ebc369301c10c8095fcc48be2c4726` |
| Storefront reproducer and environment checklist | `54b0848c0a4f79ee5e65c7fedc8a7c23de6972bf` |
| Storefront register and tests | `3b31374a588077fab0f3aee48f1f3d6962113050` |

The four additions are the complete backend delta. The files read from C:\rlcc matched the pinned Git bytes. The first three digests matched the backend record. The record's digest was measured independently. The draft deliberately retains its RECON-05 baseline. Bind the separate RECON-06 review and exact future executable inputs in the source inventory.

| Backend artifact | SHA-256 |
| --- | --- |
| Draft manifest | `86b090c4b36ba79d42bf24bc338e062fcb30cccb060779e4689d7885e7286723` |
| Preparation reviewer | `6a9fbd9f54a454376db1cd7dfa88a409013fc54a6c24b9bcc02bf6e2da95f67d` |
| Preparation tests | `bbdf924effaabb832146d30f39ee1ea46ebe0119c20dbe5ef67b49702187c06e` |
| Implementation record | `c44c0155ac22268dc95dd3a878114c8a6642ed4e561b428c126b68dc0ecd5cd0` |

## Independent reproduction

The [reproducer](../../../scripts/reproduce-epic-l-policy2-b12a22.mjs) verified Node 24.14.1 SHA-256 `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f`, the backend tree, lockfile, source hashes, historical suite and selected dependency versions. It ran the suites separately in one disposable Git export beneath the storefront test-results directory. The local Miniflare test used synthetic D1/R2. The scratch and export cleanup checks passed. No host configuration, VM, TLS trust, connected runner or backend file was changed.

| Run | Passed | TAP duration (ms) |
| --- | ---: | ---: |
| RECON-06 preparation and rename | 12/12 | 292.1435 |
| RECON-05 disposition journal | 9/9 | 22411.5777 |
| Separate storefront review across B12A19–22 | 21/21 | 7611.3235 |

The requested qualification was **21/21**. The separate review comprised 15 inherited checks and six [B12A22 checks](../../../scripts/test-epic-l-policy2-b12a22-review.mjs). All runs exited zero with zero failures, skipped, cancelled or todo tests. These durations measure local test execution only.

From the storefront root with the verified executable first on the process PATH and existing dependencies, run the following.

```powershell
node scripts/reproduce-epic-l-policy2-b12a22.mjs
node --test scripts/test-epic-l-policy2-b12a19-entry.mjs scripts/test-epic-l-policy2-b12a20-review.mjs scripts/test-epic-l-policy2-b12a21-review.mjs scripts/test-epic-l-policy2-b12a22-review.mjs
```

## Findings and objections

1. **Signed absence reproduced.** After redemption and a durable attempt, the test renamed the original storage. The old path was absent and the journal initially returned `ATTEMPT_UNKNOWN_ABSENT`. After signing absence and reopening the journal it returned `COMPLETE_VERIFIED_ABSENT`. The marker in the renamed original still contained the original bytes before test teardown. The projection returned `PATH_ABSENCE_ATTESTED_INCIDENT`. Across all seven phases it withheld destruction verification, automatic retry and execution. Preserve uncertain storage in real incident custody. Test teardown supplies no disposition authority.
2. **The projection classifies supplied fields.** It does not authenticate a journal or verify a signature. Independent synthetic checks found that a one-element array containing the phase name and a non-UUID attempt label were accepted separately. Both still required an incident and denied authority. Require exact string phase and canonical attempt identity plus independent signed-chain validation before treating the observation itself as verified. This is a successor review requirement. The pinned backend is unchanged.
3. **A complete shape carries no assurance.** The draft has 11 environment, two session, five network, four trust, seven plan and 36 role inputs. The register maps all 65 once by path, with multiple relevant gates where necessary. Both authorization fields must stay null. Removing each field in turn from an in-memory synthetic sample produced exactly that pending path. Even an expired, syntactically valid window with synthetic names and hashes returned `STRUCTURE_COMPLETE_UNVERIFIED`. Require independent verification of current authority, role separation, key custody, artifact content, signatures, dates and actual controls. No owner was appointed.
4. **Host capacity and isolation remain unproven.** The supplied MottleShim observation falls about 6.59 GiB short of the proposed 8 GiB guest alone. Hypervisor presence and an executable do not demonstrate management capability or a working external stop. No new host measurement was taken. Require fresh, signed capacity and control evidence with all proposed limits intact.

## Gate dispositions and next decisions

| Gate | Disposition | Required evidence |
| --- | --- | --- |
| G01 | Pending | Independent privacy concurrence, minimization, access, retention and incident rules |
| G02 | Pending | Capable approved device, exact managed image, independently attested source, runtime and dependencies |
| G03 | Pending | External default denial, canary results and complete descendant and connection cutoff |
| G04 | Pending | Normal browser TLS, exact three-host routing, negative checks and verified rollback |
| G05 | Pending | Client decision, 39 reviewed methods, 47 predicates and exclusive original transaction attribution before dispatch with independent wire and browser outcomes |
| G06 | Pending | Trusted time, external stop, continuous D1/R2 writer and namespace fencing, authenticated action, independent completion and crash recovery |
| G07 | Pending | Both engineering owners sign one immutable expiring tuple after G01–G06 |
| G08 | Pending | Separate explicit Product Owner permission for that bounded connected tuple |

Preserve the exact RECON-05 C05 predicate. Verify a completed receipt and one support effect before response-prefix loss, independent uncertainty, then one manual retry with fresh proof and nonce and unchanged normalized payload, submission identity and idempotency key. Require two linked commits, one receipt, one effect and no third send. Preserve C10 orphan retention. All methods and original boundaries remain referenced through the pinned B12A20 register. The B12A21 concurrence supersedes only the earlier C05 objection.

**Shortest sequence.** Confirm capacity and management on a proposed device, obtain the role, privacy and evidence records and decide the client proposal in parallel. Bind a verified preliminary manifest to separate sterile-only approval. Under that future approval collect the inert evidence listed in the checklist, including rollback. Resolve remaining G01–G06 gaps and joint runner review. Then obtain G07 signatures and G08 authorization.

## Isolated candidates and controls

- EOF `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1` remains unselected. No explicit approval of proposal `ca97cc95ffba1cb01b02d45d3b569e7a9e8b75a02b2c56cb134a2c95d4384fb0` was supplied. The prior 23 gzip byte gateway growth remains pending. No baseline changed or conditional 70-test run occurred. After approval require 70/70, all five exact confirmations, uncertainty for unconfirmed outcomes and every unchanged RHINO-JS 2.0.0 file, group, route and aggregate control.
- Section `15577f42e92a45fd42599b7c612b03dd8524803f` and consolidated K/J `fb2d0d562a7e139912a9fc49ce157240c9ae062e` remain isolated.
- Gateway v1.2.0 remains `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e`. No connected execution, laboratory activation, trust installation, merge, push, deployment, Shopify mutation, production provisioning, customer activation or B12B activity occurred.
