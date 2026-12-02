# Epic L Policy 2.0 B08B-3E hosted acceptance

## Subscription and isolation

The Product Owner attested that the Workers Paid subscription is Active in Cloudflare account `5730081da21c60a5171a41dc792371cd`, at US$5/month with a January 1, 2027 renewal date. Finance approved the subscription. This attestation is the entitlement evidence. The preflight subscriptions API returned HTTP 403, and no billing permissions were expanded.

The prior proof Worker `rhino-policy2-intake-proof` ran version `cc888e6c-51db-4ac0-b51c-18cbb2c87bd7`, deployment `b1412446-9e36-4a09-b7f3-afda0445f01b`. Access redirected to the configured team and preview URLs were disabled. D1 `b9b9865d-d573-471e-9f6f-7a0ef3c57386` had migration 0003, 495,616 bytes at preflight, and zero outstanding recoverable receipts before deployment.

The approved configuration deployed at 22:55:17 UTC on December 2, 2026 as version `f3f1af00-7812-4129-87a6-715821ede37f`, deployment `c101b108-5383-47e6-af1f-097cbe1c978c`, at 100%. The Settings API confirmed the configured limits and sampling. The existing Queue `73a54b6c7edd474087b19d5d0345f5e0` resumed delivery with consumer `75c885d2563845d0bad01828529d1b9a`, batch size one, concurrency one, two retries, 30-second retry delay, and 24-hour retention.

## Candidate controls

The B08B-3E configuration reuses the existing proof Worker, D1 and Queue bindings, Access audience, and Turnstile widget. The HTTP handler verifies Access and Turnstile and validates synthetic input before committing the durable receipt. It attempts immediate dispatch and returns a pending receipt. Scheduled discovery and the Queue consumer retain the existing D1 claim, leases, retries, and guarded finalization.

The proof Worker has a 100 ms CPU ceiling per invocation and 50 subrequests. The CPU setting is the documented per-invocation Worker limit for HTTP, the five-minute Cron, and the Queue consumer. The platform can tolerate occasional excursions, so measure both exceedances and terminations. The previously observed 26.102 ms HTTP and 18.947 ms consumer maxima justify an initial 40 ms ordinary engineering target, with the configured 100 ms limit allowing room for cold authentication and five-machine recovery.

Retain existing request body, origin and rate limits, 64 daily immediate dispatch reservations, three scheduled references per tick, one consumer at a time, and the separate Queue and domain retry ceilings. Keep invocation logs for the acceptance window and sample traces at 5%. The deployable configuration leaves the default environment inactive and does not change any other service.

## Usage and cost

December 2 UTC preflight Analytics snapshot at approximately 22:45 UTC across the account: 317 Worker invocations, 5,620 D1 rows read, 1,250 D1 rows written, and 30 Queue operations. The Queue operations come from B08B-3D. These are usage snapshots, with billing-cycle totals and unrelated metered products visible in the account's Billable Usage dashboard.

Published Workers Paid minimum is US$5/month per account. Included usage is 10 million Worker requests and 30 million CPU-ms, 1 million Queue operations, 25 billion D1 rows read, 50 million D1 rows written, and 5 GB D1 storage. Observability pricing effective December 1, 2026 includes 50 GB ingestion and 10 GB-month storage per billing cycle. Remaining shared allowance depends on quotation and other account traffic.

Illustrative 30-day intake-only planning counts, excluding existing shared usage:

| Submissions | Worker invocations | CPU-ms | Queue ops | D1 rows read / written | Added D1 GB | Logs and traces GB ingested |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 9,056 | 97,000 | 325 | 192,800 / 18,640 | 0.0016 | 0.036 |
| 1,000 | 12,790 | 192,400 | 3,250 | 372,800 / 108,640 | 0.016 | 0.051 |
| 10,000 | 50,140 | 1,146,400 | 32,500 | 2,172,800 / 1,008,640 | 0.160 | 0.201 |

Assumptions include 8,640 scheduled invocations, three HTTP requests per submission, 5% redispatch and 10% additional deliveries, 200 D1 reads and 100 writes per submission, 20 reads and one write per tick, 16 KB stored per new receipt, and an estimated 4 KB combined observability ingestion per invocation. At seven-day retention, projected observability storage ranges from approximately 0.008 to 0.047 GB-month. These are planning assumptions pending fresh measurements. All scenarios fit the published allowances in isolation. If account usage already exhausts all included allowances, published incremental rates imply approximately US$0.03, $0.13, and $1.12 in marginal modeled usage before D1 storage, tax, and unrelated costs. Workloads must also fit the existing dispatch cadence.

Recommend an informational Workers usage-spend email alert at US$5 of overage, with early notice around US$4 where supported, and a US$10 account usage-based budget alert if Finance wants cross-product visibility. Review at 70% and 90% of shared included usage, including D1 writes and observability storage. Start the proof with a 40 ms CPU warning and review any termination, sustained retry spike, or backlog older than two cron intervals. An account-wide Workers blocking limit can interrupt quotation HTTP, scheduled, and Queue activity, and it does not cap D1, Queue, or observability charges. No billing or alert policy was modified.

## Hosted recovery results

The pre-seed cron invocation at 22:55:55 UTC used 2.797 ms CPU and 343.497 ms wall time. Two scheduled runs dispatched three references each. Five seeded receipts completed and one permanent failure reached staff attention at attempt five. D1 recorded nine distinct commands, a private safety hold, and an expired processing lease replacement. The five-machine fixture produced five targets. One deliberate delivery of a historical completed receipt retained its single attempt. The dispatch lease fixtures modelled the durable state after an unconfirmed or failed enqueue, while the processing lease fixture modelled the state after interruption before finalization. Hosted live fault injection and a redeployment during an active claim were outside this run.

Observed Queue delivery lag across seven consumer invocations had a median of 3.137 seconds and a maximum of 4.852 seconds. Scheduled dispatch work took 412 ms and 1,187 ms wall time. The first batch reached a durable outcome roughly five minutes after fixture insertion. The backlog remainder finished at the next cron tick, about ten minutes after insertion. No sampled recovery invocation exceeded 40 ms CPU or terminated for CPU or subrequest limits.

The sample window ran from deployment at 22:55:17 UTC through 23:07 UTC. Cloudflare tail and Workers Analytics were correlated by UTC second. All ten invocations succeeded.

| Path | Samples | Median CPU ms | Max CPU ms | Median wall ms | Max wall ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty scheduled discovery | 1 | 2.797 | 2.797 | 343.497 | 343.497 |
| Three-reference scheduled dispatch | 2 | 3.814 | 3.927 | 1,178.793 | 1,667.905 |
| Queue consumer including duplicate | 7 | 6.875 | 20.092 | 502.582 | 806.152 |

The seven accepted sends, seven first deliveries, and seven acknowledgements imply 21 Queue operations at one operation per action. The 23:09 UTC aggregate query had returned 12 Queue operations, 138 D1 rows read, and 167 rows written since deployment. Queue analytics had yet to account for all seven confirmed deliveries, so the aggregate counts are a collection-time snapshot. D1 storage after processing the fixtures was 544,768 bytes.

The unauthenticated request for an existing synthetic receipt redirected to Access. No newly authenticated browser receipt had arrived by the end of the infrastructure run. Authorized receipt-capability checks, fresh Siteverify lifecycle evidence, durable pending response observation, immediate HTTP dispatch, and HTTP performance therefore remain pending. The proof stays available for the single authorized tester session.

## Hosted acceptance checklist

1. Entitlement attestation, proof deployment, Queue resumption, and synthetic fixture recovery are recorded above.
2. In one authorized browser session, submit a single-machine registration, a multiple-machine registration, ordinary support, and safety support using synthetic data. Confirm pending receipt wording. For a capability check in that same browser, request `GET /v1/receipts/<id>` first without an Authorization header and then with the matching `Authorization: Receipt <capability>` header from the submission response. Keep the capability in the browser and retain only UTC times, receipt IDs, and status or visible results.
3. In the same session, exercise invalid, expired, and previously consumed Turnstile tokens, action mismatch, widget reset, and a fresh-token retry for an unchanged submission. Keep tokens entirely inside the authorized browser. Record only sanitized status, action or hostname outcome, and receipt identity correlation. Use Siteverify-backed evidence for each claimed provider result.
4. Compare fresh HTTP measurements against the target and configured limits. If the candidate fails, pause only this Queue, restore the prior inline Worker, and verify the restored traffic split and Access settings. Leave D1 data and leases intact.

All eight readiness blockers remain active. R3-006 remains operationally blocked. The B08B-3D authenticated success is historical evidence. B08B-3E acceptance requires a fresh hosted session on its verified deployment.

Sources

- <https://developers.cloudflare.com/billing/understand/how-billing-works/>
- <https://developers.cloudflare.com/billing/manage/budget-alerts/>
- <https://developers.cloudflare.com/billing/manage/spend-management/>
- <https://developers.cloudflare.com/workers/platform/pricing/>
- <https://developers.cloudflare.com/workers/platform/spend-management/>
- <https://developers.cloudflare.com/queues/platform/pricing/>
- <https://developers.cloudflare.com/d1/platform/pricing/>
- <https://developers.cloudflare.com/observability/pricing/>
