# Epic L Policy 2.0 B08B-3D Queue recovery proof

The proof uses the existing Access-protected Worker and D1, with one Queue that carries only a version, an opaque receipt reference, and a dispatch timestamp. The D1 migration adds dispatch leases, an indexed eligibility expression, and a cap of 64 immediate HTTP dispatch reservations per UTC day. The five-minute dispatcher can lease up to three eligible receipts. The consumer processes one message per invocation with concurrency one, two platform retries, and a 30-second retry delay.

The dispatcher atomically leases eligible rows in D1. Enqueue and the later diagnostic acknowledgement write are separate operations. The dispatch lease expires after five minutes even if enqueue succeeds. If the process stops before enqueue, or the message expires or runs out of retries, D1 can select the receipt again after both dispatch and processing or retry eligibility permit it. The acknowledgement write checks the lease it belonged to.

The consumer consults the authoritative receipt before loading its payload. A terminal state, staff attention, an active processing lease, or a durable domain retry allows acknowledgement. Otherwise it retries delivery. An invalid message is discarded without treating it as a receipt. The domain attempt ceiling is five, including an expired final processing lease. One command and one guarded finalization still control each domain outcome. The local test uses SQLite with the real migrations, D1 store and domain adapter, and simulated Queue delivery and faults.

The measured prior authenticated HTTP submission took 26.102 ms CPU. Queue mode now responds after the durable receipt transaction and a best-effort enqueue. The response explicitly says pending while processing is outstanding and uses the existing receipt capability. If enqueue fails or the dispatch budget is exhausted, Cron can discover the receipt. The legacy configuration retains synchronous intake behavior and serves as the rollback configuration.

The new proof configuration is `server/epic-l-policy2-intake/wrangler.b08b3d.jsonc`. The historical configuration and validators stay available without modifications. Run `npm run validate:epic-l-policy2-b08b3d` to verify the proof configuration and simulate interruption, failure, exhaustion, duplicate delivery, lease expiry, and backlog. The fixture generator prints synthetic SQL only. When using it, explicitly verify the destination is D1 `b9b9865d-d573-471e-9f6f-7a0ef3c57386`.

## Measurement and cost boundaries

The Queue guide describes a 30-second default consumer CPU limit. General Workers Free documentation lists 10 ms per invocation and explicitly permits occasional excursions. The proof Worker has no custom CPU limit configured. Until the account's effective consumer entitlement can be established independently, compare samples against 10 ms and report terminations separately. D1 query service time, queue lag, total receipt age, and Worker CPU measure different things.

At a sustained three scheduled references per five minutes and 64 immediate references per UTC day, the proof offers up to 928 messages per UTC day at the configured cadence. An ordinary successful message costs about three operations. Two Queue retries can raise this to five. D1 redispatch is already part of the scheduled cap. Shared usage, backlog crossing a quota window, and unobserved delivery behavior can affect capacity. The configured retention is 24 hours. The five-minute objective is experimental.

## Hosted outcome

The Queue proof completed eight of nine synthetic receipts and moved the permanent failure to staff attention on its fifth domain attempt. D1 shows 12 unique commands, two private safety holds, and one expired-lease replacement. A deliberate duplicate delivery left its receipt at one attempt. After deployment, a single scheduled invocation dispatched three pending references. All three reached durable outcomes about six seconds after the tick.

The 10 consumer invocations had a 7.159 ms median and 18.947 ms maximum. The safety and five-machine samples exceeded 10 ms. Cloudflare recorded zero CPU terminations. Two non-empty dispatch invocations met the 7 ms target, with 6.485 and 6.804 ms CPU. Empty discovery took 2.877 ms CPU. Median Queue lag was 3.9 seconds, maximum 6.026 seconds. The consumer result did not establish reliable Free allowance compliance. Queue delivery was paused and the previous Worker version was restored at 100% of traffic under deployment `b1412446-9e36-4a09-b7f3-afda0445f01b`.

The hosted experiment observed 30 Queue operations by message lifecycle accounting. Cloudflare Analytics reported 30 aggregate operations with different per-action counts. The proof ran 13 Worker invocations and the D1 window recorded 282 rows read and 448 rows written, including fixture insertion and verification. The UTC-day account snapshot recorded 293 Worker invocations and 4,814 D1 rows read and 1,250 written. Billing Read was unavailable to the current credentials. The Worker had no CPU override and no paid service or subscription was added.

The Product Owner's prior inline registration correlated with a real Siteverify redemption for the expected action and hostname and a completed one-target domain command. That invocation measured 26.102 ms CPU and 1,354.009 ms wall time. The updated HTTP pending path needs its own authenticated sample. Provider rejection, replay, expiry, replacement, and retry are covered by local simulation and need separate real-provider evidence.

## Smallest alternatives

| Option | Estimated engineering effort | Cost and custody |
| --- | --- | --- |
| D1 continuation stages | 2–4 engineering days plus an acceptance run | No new subscription within existing quotas. Stage and version each durable transition in D1, with opaque references between invocations. Adds reconciliation and a versioned stage cursor. |
| Cloudflare Workflows Free | 1–2 engineering days to prove compatibility, plus any stage decomposition | Free quotas apply and each step still has a documented 10 ms CPU limit. Store private data only in D1 and use opaque Workflow inputs and checkpoint results. Adds another provisioned service and retry model. |
| Workers Paid | Under one engineering day for proof configuration and remeasurement, subject to authorization | Starts at US$5/month per account, with usage overages beyond included allowances. Keeps current D1 and Queue custody. An account-level paid plan would require a separate Product Owner decision. |

## Rollback

1. Confirm the existing proof Worker name, exact D1 identity, current deployment, and current consumer ID.
2. Pause only the proof Queue's delivery with `wrangler queues pause-delivery rhino-policy2-intake-recovery-proof --env proof --config server/epic-l-policy2-intake/wrangler.b08b3d.jsonc`. Leave queued messages and durable receipt data intact.
3. Deploy the proof environment from the original `server/epic-l-policy2-intake/wrangler.jsonc` using project-local Wrangler. This reactivates inline recovery on the existing proof Worker and restores the five-minute schedule. Alternatively, if the saved version remains available, roll back to `cc888e6c-51db-4ac0-b51c-18cbb2c87bd7` and independently verify schedule and consumer state.
4. Verify 100% of traffic is on the intended inline version, Access is still enforced, and preview URLs are disabled. Leave migration 0003 in place because its changes are additive. The inline recovery query does not depend on the Queue or dispatch lease.

All eight readiness blockers remain active. R3-006 remains operationally blocked. Production activations and production customer intake, staff authority, notifications, attachments, manufacturer referrals, refunds, warranty decisions, shipping insurance, Discord integration, and resource publications are zero.

Sources

- <https://developers.cloudflare.com/queues/platform/limits/>
- <https://developers.cloudflare.com/queues/platform/pricing/>
- <https://developers.cloudflare.com/queues/reference/delivery-guarantees/>
- <https://developers.cloudflare.com/queues/configuration/batching-retries/>
- <https://developers.cloudflare.com/workers/platform/limits/>
- <https://developers.cloudflare.com/workers/platform/pricing/>
- <https://developers.cloudflare.com/workflows/reference/limits/>
