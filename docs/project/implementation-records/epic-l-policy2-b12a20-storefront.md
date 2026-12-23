# B12A20 | Storefront review of RECON-04 fixture custody

23 December 2026 · Detached review only · 0 of 47 connected variants executed · 8 of 8 operational blockers remain

**Decision.** Accept the local fixture results as engineering evidence for G05 and G06. Keep both gates pending. C05 has incompatible expectations. There is no reviewed connected runner, independently enforced storage fence or durable signed destruction record.

The [B12A20 register](../../../data/epic-l-policy2-b12a20-entry.json) carries forward the [B12A19 decisions](epic-l-policy2-b12a19-storefront.md), updates only G05 and G06 within the eight gates and records each variant and method separately. All accepted evidence fields, the selected client, tuple and connected authorization remain empty.

## Revision chain

| Input or change | Git revision |
| --- | --- |
| Storefront start | `db0bf1537b4482a4f911e8392f59d7d4f75a168f` |
| Backend baseline | `309a39287e22c71eddecebb91f1e13855efd7f3a` |
| Backend RECON-04 in C:\rlcc | `01b84c546dc116818c94eb9d80b777b062bbdec8` |
| Local reproduction, independent tests and inert final review | `59fc87d074052fc575f048338e6e358fc92eb07a` |
| Local register and static checks | `41aadb6a29c4160f4990333187bdf20cabac4e96` |

The five reviewed additions are the complete backend delta. The register pins each path, SHA-256 and tree. The fixture source matches `d2e95c8019cbdc293c820ec5933fd012560a7c2b9f659395cd347b68124ff807` and the test matches `5513560cfb96448c94b9057ff274e9bd009b8846ded067926b103b1c1a485b36`. Gateway v1.2.0 remains `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e`. The original cases, runner and earlier controls remain unchanged and ineligible for launch.

## Independent results

Run from the storefront root with the pinned Windows Node 24.14.1 executable first on PATH, the local Git objects and installed dependencies. The [reproducer](../../../scripts/reproduce-epic-l-policy2-b12a20.mjs) extracts the specified Git revision into a private temporary directory under test-results, checks runtime identity, key dependency versions and source pins, and runs each suite separately. Both exports passed cleanup checks. This validates local resolution only. Final enclosed runtime and dependency attestation remain open.

```powershell
node scripts/reproduce-epic-l-policy2-b12a20.mjs
node scripts/reproduce-epic-l-policy2-b12a20.mjs --independent
node --test scripts/test-epic-l-policy2-b12a19-entry.mjs scripts/test-epic-l-policy2-b12a20-review.mjs
```

| Detached stage | Passed | TAP duration (ms) |
| --- | ---: | ---: |
| Custodian | 12/12 | 68.1047 |
| Settlement | 8/8 | 90.6138 |
| Durable settlement | 10/10 | 720.3846 |
| Actual fixture | 7/7 | 45497.2744 |
| Additional storefront probes | 2/2 | 15821.3267 |

**37/37 pinned checks** passed with zero failures, cancellations, skips or todos. The earlier layers exercise classification, signature and snapshot binding, stale revisions, independent Node process contention and persistent replay refusal. The seven fixture checks use a real disposable local Miniflare D1 database and R2 bucket with the private service. No remote resources were used.

- Read and hash schema, rows and actual object contents. Check guards, lineage, confirmation and authority. Reject invalid setup and mutations during observation. A held domain operation kept its slot across freeze. Sealing and new work failed until release and settlement. The completed receipt, admission, proof and domain effects matched.
- A stale reservation consumed one admission while preserving the checked custody, receipt, command and object digests. The renewed version created one confirmed quarantined object. Interrupted confirmation left an unresolved object. A live family separately prevented preparation even with clean custody.
- Stale inventory, wrong counts, forged, foreign, expired and wrong-key claims failed. Only one competing disposal succeeded. The test checked directory absence and refused replay after reopening the retained SQLite ledger. Node SQLite remains experimental.

**Two additional [independent checks](../../../scripts/fixtures/b12a20-independent.mjs)** addressed limits in the original evidence. Both used synthetic labels outside the 47 scheduled variants.

1. The original orphan test also had live authority. After revocation the additional test verified zero across all six authority counters, one intent, no confirmation and exactly one unresolved object. Preparation failed before ledger creation. After closing Miniflare in incident state, an independent filesystem read found the exact 2,068-byte payload by SHA-256. Successful test teardown removed only the disposable fixture.
2. The original successful disposal had no uploaded object. The new check independently reconstructed the expected object inventory digest, confirmed one stored object, revoked the session and redeemed a signed test receipt. It verified storage absence, reopened the separate ledger in a fresh Node process, confirmed redeemed status and required explicit refusal of the identical signed receipt. The test signer and witness are local. Neither provides organizational independence.

**Static checks passed 10/10** including four prior handoff checks and six [new comparisons](../../../scripts/test-epic-l-policy2-b12a20-review.mjs). The first pass was 8/10. A source scan matched the word “process” in a comment and one check expected owner decisions to change. The final scan excludes comment lines, pins source bytes and requires unchanged decisions alongside revised evidence. Static checks never import the runner.

## G05 | Transaction and case evidence

All 12 groups and 47 ordered identities match the backend matrix, including viewport order. This comparison establishes identity only. The register associates the backend expectation at each index with the case controls and the additional acceptance evidence. Each predicate still requires independent review and implementation.

**Material conflict in R4-C05/truncated.** RECON-04 expects a truncated request before admission with zero initial effects. The locked storefront schedule aborts the support **response** at `AFTER_PREFIX`. The prior backend test in `scripts/test-epic-l-policy2-b12a-r4c-transport-recon03.mjs` lines 238–247 also requires one receipt and one command with two linked commits after retry. Require a jointly corrected matrix before selection. Prove the first admission and receipt before loss, partial response and uncertainty, then one explicit manual retry with the same normalized payload and idempotency key, fresh proof and nonce. Keep one receipt and one domain effect. A request-loss witness cannot pass this case. Do not silently add a variant or send a second retry from a helper.

| Existing obligations | Permitted use in a future reviewed successor |
| --- | --- |
| 16 private corroboration methods | Compare initial inventory, drain, sealed reconciliation, clock, delivery, admission, recovery, authority and evidence deltas. Forward only case-bound allowlisted outcomes. |
| 8 custodian-only methods | Allocate, freeze and preserve scopes, manage barrier lifecycle and inject approved synthetic inputs through trusted helpers. Keep fixture paths, credentials, codes, bindings, tickets and invocation capabilities inside the trusted boundary. |
| 13 independent methods | Use external trust, enclosure, monitor and browser observations. Private state cannot establish network absence, cookie installation, focus, display, timing or revocation confirmation. |
| 2 external settlement methods | Require independently verified settlement and witnessed destruction. No direct delegation to the detached disposal API. |

The inherited runner constructs a service from raw database and bucket handles. Replace that boundary in a separately reviewed successor. The fixture confines bindings within its process but exposes privileged methods and paths to its caller. The runner should receive only an opaque scope. Restrict valid tuples to the approved matrix since the fixture accepts synthetic variant labels. Pin expected deltas before observation. Copying captured counts into preparation checks consistency only.

- **C01–C04** separate empty and preflight checkpoints from setup and private denial journals. Specify allowed admission, highwater and rate deltas per operation. Prove same-store restart and clock behavior independently. A new fixture creates fresh storage. Validate two registration targets and two commands, with the correct support and safety outcomes for other submissions.
- **C05–C08** require privileged observation of the original serialized browser request after cookie selection and before dispatch. Bind context, frame, initiator, exact envelope, connection and exclusive claim without customer selectors. Verify unchanged caching, pooling and retry behavior. Count the controlled pair separately and exclude a third send. Preserve independent family lineage across rotation because the frozen witness looks up the current credential digest. Require actual barrier arrival, commit order, cookie and peer evidence. Abort can also resolve a pause. Quiescent reads cannot sample a held operation.
- **C09** requires a reviewed private catalog hold and independent wire evidence. The fixture lacks that hold. Its private counter cannot prove seven active, seven wire and eight distinct slots, ninth denial, release and fresh admission. Keep browser revoke ahead of the separate incomplete-request freeze. Account for the independent probe family and every still-live family before settlement. Preserve uncertainty on any unconfirmed exit.
- **C10–C12** require registration target 1 and ordered JPEG, PNG and PDF purchase evidence beyond the single support photo tested here. Retain the orphan as an incident. Check related and unrelated family rights separately. Prove actual UI, exact localized notices, cold assets, route and focus behavior independently at every width.

## G06 | Custody and completion

The [locked source draft](../../../scripts/lib/epic-l-policy2/r4c-review/b12a20-custody.mjs) refines the final transition in B12A18. Preserve the earlier startup, incident, freshness and supervision checks. No adapter, unlock or listener is provided.

1. Require an independent non-extendable stop lease with authenticated monotonic progress. Exercise heartbeat loss, stalls, death and egress. Cut off new and established channels externally even during observation. Local freeze refuses an observation in progress. Demonstrate zero private, wire and distinct slots, no pending faults, closed listeners and drained writers. The detached snapshot supplies fixed wire and listener fields.
2. Prove exclusive storage fencing across processes, helpers, restarts and alternate writers through final readback. Independently recompute actual D1 and R2 deltas under the same fence. Validate trusted time, enrolled reviewer key and revocation status, immutable run binding, authority cessation and zero unresolved custody. Never advance a synthetic clock to clear a live family.
3. Require an atomic first redemption and read back the independently verified record. The detached ledger commits redemption **before** local removal. A positive `receiptPersisted` or a missing directory cannot prove durable completion. Require a separate fresh disposition permit and recheck the fence, snapshot, time, key and authority before action.
4. Independently witness absence, sign the exact disposition and persist and reopen the authenticated completion record outside disposable storage. Exercise crashes before and after redemption, during removal and before completion readback. Retain evidence and reconcile any unknown outcome from an independent durable journal without automatic retry. The fixture's in-memory incident phase cannot recover a dead process.

## Shortest path to authorization

- In parallel obtain G01 privacy concurrence, G02 final environment attestations, G03 verified OS containment, G04 trusted browser TLS and routing, and the owner decisions and engineering evidence for G05 and G06 above.
- EOF `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1` remains isolated. No Product Owner approval of proposal `ca97cc95ffba1cb01b02d45d3b569e7a9e8b75a02b2c56cb134a2c95d4384fb0` was supplied. Prior gzip bytes were gateway 3,856 → 3,879, customer group 8,023 → 8,047 and aggregate 19,973 → 19,996. No client changes or new performance claim. Only after explicit approval bind the exact sources and inventory, require 70/70 including all five exact confirmations, preserve negative EOF checks and enforce every unchanged RHINO-JS 2.0.0 file, group, route and aggregate control.
- Keep section remediation `15577f42e92a45fd42599b7c612b03dd8524803f` pending relevant owner concurrence and K/J `fb2d0d562a7e139912a9fc49ce157240c9ae062e` excluded.
- Once G01–G06 have actual independent evidence, both engineering owners sign one immutable expiring tuple for G07. G08 requires separate explicit Product Owner authorization for a bounded connected run. No connected activity, merge, push, deployment, Shopify mutation, production provisioning, customer activation or B12B work occurred.
