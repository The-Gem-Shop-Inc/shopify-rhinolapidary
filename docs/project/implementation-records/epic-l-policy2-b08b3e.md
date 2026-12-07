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

An unauthenticated request for an existing synthetic receipt redirected to Access during the December 2 infrastructure run.

## December 7 authenticated browser results

The Product Owner supplied four receipt IDs and local times. The active version and deployment matched the December 2 proof identities at 100% traffic. Read-only checks reconfirmed 100 ms CPU, 50 subrequests, 5% trace sampling, and active delivery on the existing Queue. Requests to the proof homepage and an existing receipt without an Access session each returned HTTP 302 to Access sign-in. No external configuration changed during closure.

The authenticated Worker route verifies Access and then validates actual Siteverify success, action, and hostname before writing a D1 redemption and creating a receipt. In each submission window, D1 recorded a successful redemption for the proof hostname and the expected `private_registration` or `private_support` action 42–45 ms before the receipt. The redemption rows have a null receipt reference. Timestamp and action provide the correlation. Each receipt has a dispatch acknowledgement before its single processing attempt and completed outside the scheduled dispatch windows.

| Receipt | Created UTC | D1 result | Receipt to dispatch acknowledgement | Dispatch acknowledgement to claim | Receipt to completion |
| --- | --- | --- | ---: | ---: | ---: |
| `rcpt_fb500024c1444183996a351edccdec7a` | 14:28:48.162 | 1 registration, `RECEIVED_FOR_VERIFICATION` | 1,408 ms | 902 ms | 2,433 ms |
| `rcpt_0997dec7159b4cd083ad41c07062d6e3` | 14:34:03.216 | 2 registrations, `RECEIVED_FOR_VERIFICATION` | 354 ms | 2,628 ms | 3,089 ms |
| `rcpt_4d8e32b8f4d34d76b81ab863498eebd4` | 14:35:40.135 | 1 support case, `RECEIVED` | 285 ms | 1,587 ms | 2,073 ms |
| `rcpt_bdaeee06a3844be1b29d120c9546c729` | 14:36:26.756 | 1 support case, `SAFETY_HOLD` and `PRIVATE_SAFETY_HOLD` | 287 ms | 5,408 ms | 5,914 ms |

D1 recorded exactly five distinct target commands and the expected counts for these receipts. The immediate-dispatch path persisted all four receipts before recording enqueue acknowledgement. Four sends, first deliveries, and acknowledgements imply 12 Queue operations at one operation per action. This is an operation count inferred from the receipt sequence, with no per-receipt billing measurement. The [progress record](../../../data/epic-l-policy2-b08b3e-progress.json) lists exact command IDs, UTC timestamps, and invocation measurements.

Workers Analytics returned single-invocation UTC-second buckets matched by time to the receipt and processing phases. All ten matched invocations had a successful runtime outcome, zero samples above 40 ms or 100 ms CPU, and zero CPU or subrequest terminations. HTTP response codes and rendered receipt wording are still unobserved. The cron rows are surrounding discovery samples and did not dispatch these receipts. The scheduled non-empty dispatch samples are in the December 2 evidence above.

| December 7 path | Samples | Median CPU ms | Max CPU ms | Median wall ms | Max wall ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Authenticated Queue-mode HTTP | 4 | 11.629 | 13.752 | 858.092 | 2,100.837 |
| Queue consumer | 4 | 10.158 | 20.383 | 520.568 | 719.555 |
| Scheduled discovery | 2 | 4.046 | 5.259 | 219.896 | 364.607 |

## Corrected proof deployment

On December 7 at 15:27:24.771 UTC, version `0e600400-f1fb-4aec-a650-75f0c0227165` received 100% of proof traffic in deployment `f68f0f62-d92e-46fb-956f-84b4367b92ad`. Wrangler uploaded `/intake.js` as the only changed static asset from commit `fad65abe723bb2607a629cd90c700114232f054b`. Its upload source SHA-256 was `64310c2f5e26506e0694e33699373da8dda812cc2356dd35c636687f02f71cd3`. The source contains the manual retry, expiry and timeout handling, and stable submission identity. The checklist verifies those exact served bytes inside the authorized tab before enabling form tests.

Cloudflare identified the proof Worker as `be4aac37896249aab5ae7c52b9572746`. The two versions' downloaded Worker modules were byte-identical, with SHA-256 `bd95e028aa546a636a510460b797deb3f7b338f703e18a076fb90185072d5cde`. All 30 bindings and the runtime settings matched. The effective settings remained 100 ms CPU, 50 subrequests, 5% trace sampling, and one five-minute recovery trigger. Preview URLs were disabled. The existing D1 and Queue IDs and the D1 proof-only deployment guard were confirmed. The Queue consumer remained active at its prior limits, and the corrected version completed an empty scheduled dispatch at 15:30:55.349 UTC. The Worker retained hosted synthetic mode, the exact synthetic contact allowlist, disabled attachments, and the real managed widget `0x4AAAAAAGbUhynbH5hFODbA` restricted to the proof hostname. The homepage, asset, catalog, and known receipt redirected unauthenticated requests with HTTP 302 to the expected Access team and audience. The account Access listing returned no app record. The matched Worker binding and edge redirects supplied the Access identity evidence.

The two proof mutations were the corrected version upload and the traffic switch. To roll back this asset change, restore 100% traffic to the previously verified Queue-mode version `f3f1af00-7812-4129-87a6-715821ede37f` and recheck the Access redirects and Queue settings. Both versions use the same D1 schema and Queue consumer.

## Final hosted synthetic acceptance

The Product Owner completed the [manual checklist](../../../scripts/accept-epic-l-policy2-b08b3e-browser.js) in an ordinary browser on December 7. Management independently matched the authenticated `/intake.js` digest to the committed asset and checklist. Read-only verification reconfirmed the corrected deployment at 100% traffic with the same proof bindings, active Queue delivery, Access enforcement, disabled previews, and approved resource limits. The earlier four authenticated journeys and hosted recovery measurements remain associated with their recorded versions.

| Check | Browser UTC on December 7 | Observed result |
| --- | --- | --- |
| Invalid verification | 15:41:56.449 | HTTP 403 `TURNSTILE_REJECTED` |
| Widget reset | After invalid verification | Observed |
| Fresh registration | 15:42:36.914 | HTTP 202, pending, unchanged identity, replacement token |
| Durable retry | 15:42:56.095 | HTTP 202, same receipt, processing complete, unchanged identity, replacement token |
| Consumed token | 15:45:32.223 | HTTP 403 `TURNSTILE_EXPIRED_OR_REPLAYED` |
| Missing capability | 15:45:32.545 | HTTP 404 `RECEIPT_NOT_FOUND` |
| Correct capability | 15:45:32.789 | HTTP 200, same receipt |
| Foreign receipt access | 15:45:33.071 | HTTP 404 `RECEIPT_NOT_FOUND` |
| Wrong action | 15:46:40.012 | HTTP 403 `TURNSTILE_ACTION_MISMATCH` |
| Expired token | 15:47:13.319 | HTTP 403 `TURNSTILE_EXPIRED_OR_REPLAYED` |

D1 recorded one receipt for the unchanged submission identity, `rcpt_952ebf4a64f5452cb3c2fdfa8e6aad91`. It recorded one registration command, `cmd_15a99ee8fe8e46cf82360b35407c219f:registration:1`, one machine registration in `IDENTITY_VERIFICATION_REQUIRED`, one completed processing attempt, and one guarded finalization. The append-only audit contains one event of each type `DURABLE_RECEIPT_COMMITTED`, `RECORD_CREATED`, `REGISTRATION_IDENTITY_VERIFICATION_REQUIRED`, and `DOMAIN_PROCESSING_COMMITTED`. The update and delete guards were present. From the corrected deployment through the final negative case, the proof database contained exactly one newly created receipt and domain command. All rejected submission responses omitted receipts. The foreign target existed, and its capability was unexpired and unrevoked at the time of the test. [Sanitized evidence](../../../data/epic-l-policy2-b08b3e-progress.json)

The real hosted verifier recorded successful `private_registration` redemptions on the expected hostname at 15:42:28.457 and 15:42:48.414 UTC. The first redemption preceded durable receipt creation by 48 ms. The second preceded same-receipt recovery. The browser's rejection codes came from the deployed Worker while it was using the real Siteverify endpoint. The invalid and consumed or expired cases map to unsuccessful Siteverify outcomes, and the wrong-action case reflects a successful provider verification followed by the Worker's action check. The browser sequence distinguishes the consumed and expired cases, which share one provider error category. The Worker retains successful redemption evidence. Raw negative Siteverify payloads are unavailable, and the available credentials returned HTTP 403 for detailed invocation logs. The read-only D1 counts and Workers Analytics therefore corroborate the browser results without exposing verification or receipt tokens.

The Queue dispatch acknowledgement followed receipt creation by 821 ms, and the consumer claimed the receipt 611 ms later. The database finalized it 1,550 ms after receipt creation. Cloudflare Analytics reported 11 invocations in the bounded acceptance window, with maximum reported CPU of 15.175 ms, maximum elapsed time of 1,384.551 ms, and zero CPU-limit terminations. The table attributes the single-invocation accepted paths from the D1 timestamps. Individual receipt checks share UTC-second telemetry buckets and retain their browser HTTP results separately. [Cloudflare Workers metric definitions](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)

| Accepted path | CPU ms | Elapsed ms |
| --- | ---: | ---: |
| Fresh registration HTTP | 15.175 | 1,384.551 |
| Queue consumer | 11.235 | 393.656 |
| Unchanged retry HTTP | 8.213 | 556.207 |

### Isolated regression and widget recovery

The earlier Playwright-launched hosted checklist was retired. Run `npm run test:epic-l-policy2-b08b3e-turnstile-dummy` for the separate networked test-key regression. Widget runs are limited to the loopback test page. The Siteverify regression sends only public dummy credentials and dummy input, and checks rejection, a spent response, and fail-closed action binding. The public pass fixture reports `example.com` and omits the action, so it cannot establish hosted acceptance. No test credentials enter either deployable configuration. [Cloudflare testing guidance](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) · [Supported browsers](https://developers.cloudflare.com/turnstile/reference/supported-browsers/)

The hosted and theme scripts previously called `reset` directly inside expiry, timeout, and error callbacks while Cloudflare retry was enabled. Both now clear stale tokens, show a verification message and restricted diagnostic code, and wait for an explicit retry. Each click triggers one reset. A completed submission attempt still resets its own widget once. Fields and the unchanged submission identity survive verification rejection. [Cloudflare client-side error guidance](https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/) · [Widget retry and refresh options](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/)

B08B-3E hosted synthetic acceptance and B08 engineering are complete within the authorized scope. The five-minute reconciliation objective remains experimental. All eight readiness blockers remain active and R3-006 remains operationally blocked. The final reconciliation made zero hosted changes and observed zero production-authority or customer-activation receipts. The [B09 handoff](../epic-l-policy2-b09-handoff.md) records the open operational requirements and staff identity dependencies.

Sources

- <https://developers.cloudflare.com/billing/understand/how-billing-works/>
- <https://developers.cloudflare.com/billing/manage/budget-alerts/>
- <https://developers.cloudflare.com/billing/manage/spend-management/>
- <https://developers.cloudflare.com/workers/platform/pricing/>
- <https://developers.cloudflare.com/workers/platform/spend-management/>
- <https://developers.cloudflare.com/queues/platform/pricing/>
- <https://developers.cloudflare.com/d1/platform/pricing/>
- <https://developers.cloudflare.com/observability/pricing/>
