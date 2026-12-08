# B09C-2 approved workers.dev origin and preflight

The Product Owner approved `https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev` for the isolated synthetic proof. The approval supersedes the custom hostname and permits this single `workers.dev` route. The prior authorization, migration 0007, staff permissions, two-tester enrollment procedure, and seed generator remain the basis of the proof. [Successor origin approval](../../../data/epic-l-policy2-b09c2-hosted-origin-approval.json) · [Original authorization and tester checklists](epic-l-policy2-b09c2.md)

## Single-identity acceptance scope

The Product Owner requested a single-identity synthetic proof and confirmed turning on MFA for the auth policy. Account inventory confirmed one accepted Cloudflare member, matching the current authorized Product Owner account. The operator uses that membership record privately to reserve a time-limited approval for one synthetic case. The approval and subsequent verified sign-in have separate durable evidence. The proof page shows the reference and status of the designated case. The binding has zero staff grants and no role entry in the ordinary workspace. It cannot approve another identity, modify a case, or access the normal workspace APIs.

Migration 0008 isolates the reservation and revocation evidence from reciprocal approvals. The Worker exposes only the protected proof page and its registration action in this mode. After the owner confirms seeing the approved case, revoke the reservation and verify that the same Access session loses proof access. Disable the proof mode and remove the temporary matching secret. Preserve approval, verification, and revocation evidence. Reciprocal administrator approval and Veronica's delegation exercise remain deferred for separate testers.

## Protected deployment before the single-identity exercise

The Product Owner explicitly approved existing Cloudflare account membership as the Access sign-in rule for this proof Worker and reported replacing the email-domain rule. The override applies to the edge only. Enrollment is still reserved for Avery and Veronica. A valid Access assertion requires an approved application binding and case grants for any staff operation. Account membership and account-wide Access settings stayed unchanged. Independent MFA remains required and unverified. [Cloudflare Worker Access policy options](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Independent MFA](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/)

The application remains inactive on deployment `ee6ef3ee-0a1d-4a9d-934c-c1f4b234dbd8`, version `daf6f85d-4fa8-4d4c-a96e-06435fa7618d`, serving 100% of traffic. The exact `workers.dev` route is enabled. Previews remain disabled and limits remain 100 ms CPU and 50 subrequests. Anonymous workspace, asset, staff API, enrollment, and intake-path requests each returned HTTP 302 to `https://wild-math-b79c.cloudflareaccess.com`. The route has a dedicated audience distinct from B08. Its redirect-derived audience matched the configured Worker audience, and the issuer’s signing keys were reachable. The CLI session still lacks visibility into the full application policy and its ID.

The Worker binds only `rhino-policy2-staff-proof-d1`, ID `6e0147a4-8a69-426a-ad61-a7918ecef357` in ENAM. Migrations 0001–0007 applied in order. Reconciliation verified `HOSTED_SYNTHETIC`, both policy revisions, five receipts, four support cases, two registrations, four routing intents, zero staff bindings, and zero enrollment slots. The seed import used 78 D1 reads, 389 writes, and 18.39 ms SQL time. The database occupies 495,616 bytes. Reconciliation read 16 rows and wrote zero. These figures cover setup. Hosted staff performance and real-provider enrollment are pending.

The remaining activation prerequisites are confirmation that independent MFA is enforced and access to the approved roster in a private location so the two slots can be reserved. Application mode and enrollment stay disabled until then. The infrastructure changes were the inactive Worker bootstrap, route enablement, new D1 database, migration batch, synthetic seed import, and protected inactive deployment. There were zero production activations or new subscriptions.

## Earlier capacity and Access checkpoint

The Product Owner confirmed active Workers Paid, 49 available Zero Trust seats, 1.57k of 10M Standard Worker requests, 5.3k of 30M CPU milliseconds, 724 of 50M D1 rows written, and 11.66k of 25B rows read. These dashboard readings clear the capacity gate. The earlier API measurements below have their own measurement windows.

The inactive deployment uses repository revision `069fdbb31d57382ec9828af24da7063165257be7`. Worker `rhino-policy2-staff-proof` has ID `f7f1e3a383f84f4bb7c32ccc8213c564`, deployment `516a707e-375e-42c3-993f-dd7d21d2e39e`, and version `fe9dbea5-3336-424c-ab04-e19c168c04be` at 100%. The 100 ms CPU and 50 subrequest limits are live. `workers.dev` and previews are disabled. The workspace, enrollment, staff API, and JavaScript paths returned HTTP 404. No D1 binding or enrollment exists.

Cloudflare rejected the CLI Access application create request with HTTP 403, code `1010`. The Product Owner then reported saving All traffic protection with an Allow rule for the `thegemshop.com` email domain. That rule was superseded by the account-membership rule above.

At that checkpoint, the inactive Worker was the only infrastructure change. A local rehearsal of the prepared seed into migrations 0001–0007 produced five receipts, four support cases, two registrations, four routing intents and zero staff bindings. B08 and quotation deployment identities remain as recorded below.

## Read-only results

| Check | Result |
| --- | --- |
| Account and hostname | Account `5730081da21c60a5171a41dc792371cd` reports `mayhemmojomeister` as its Worker subdomain. `rhino-policy2-staff-proof` is absent from the Worker inventory. The exact URL returned HTTP 404. Searches by the proposed Access application name and hostname found no exact matches. |
| Worker usage | Workers Overview GraphQL reported 2,362 requests and 7,786,650 standard CPU microseconds (7,786.65 ms) from December 1 through December 8, 2026 at 14:48:59 UTC. |
| D1 usage | D1 Analytics GraphQL reported 20,541 rows read and 2,829 rows written from December 1 through December 8, 2026 at 14:48:40 UTC. Account inventory showed three databases and 716,800 combined file bytes. `rhino-policy2-staff-proof-d1` is absent. |
| Entitlement and headroom | The prior Product Owner attestation records Workers Paid at US$5 per month with renewal January 1, 2027. The reported Analytics quantities are within the published allowances with ample room for the proposed proof. Direct subscription and Billable Usage requests returned Cloudflare code `10000` with the existing session. |
| Scoped authority and seats | Wrangler reported Worker and D1 write scopes. Account membership reported Access edit permission, and queries for Access applications and policies succeeded. The session did not show an explicit Access write scope. Access organization and user capacity reads returned `10000`. Included seat availability remains unverified. |
| Isolation | Intake Worker `be4aac37896249aab5ae7c52b9572746` remains on B08 deployment `f68f0f62-d92e-46fb-956f-84b4367b92ad`, version `0e600400-f1fb-4aec-a650-75f0c0227165` at 100%. An unauthenticated visit redirected to Access. Quotation Worker `c8567516f40d4ee38054ea05b1139864` serves deployment `8ff7b930-812e-4cb7-b22e-17a76dade08c`, version `9aadbca9-4711-46fc-8279-3be8051cf3e0` at 100%. Intake D1 `b9b9865d-d573-471e-9f6f-7a0ef3c57386` and quotation D1 `2a63307d-b07f-43f1-a6be-85418781fb6c` are separate existing resources. |

The Analytics totals describe shared account consumption. Hosted proof measurements and billing confirmation are pending. The proof envelope remains 10,000 monthly requests, 1 million CPU milliseconds, 10 million D1 reads, 100,000 D1 writes, 0.1 GB, one database and two seats. The projected incremental cost is US$0 within existing included capacity. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 billing](https://developers.cloudflare.com/d1/observability/billing/) · [Access seats](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/)

### Dashboard checks used for capacity confirmation

- **Billing → Subscriptions and Billable Usage.** Confirm the current Workers Paid entitlement and that the proof envelope fits the remaining included Workers and D1 usage in the current billing cycle.
- **Zero Trust → Overview → Seats.** Confirm Avery and Veronica fit within the existing included seat capacity. Use an existing Access administrator for the dedicated application if writes are unavailable through the existing Wrangler session. [Cloudflare One seat management](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/seat-management/)

## Rollout sequence

1. Create `rhino-policy2-staff-proof` with the top-level `wrangler.b09c2.jsonc` configuration, explicitly selecting `--env=""`. It has no D1 binding, `STAFF_MODE=inactive`, `workers.dev` disabled, and preview URLs disabled. Keep the 100 ms CPU and 50 subrequest ceilings and observability disabled.
2. Use **Workers & Pages → rhino-policy2-staff-proof → Access → Protect this Worker behind Access → All traffic**. Use a dedicated Worker policy and audience, the approved Cloudflare account-membership rule, and independent MFA. An exact-hostname self-hosted Access application is the fallback if individual Worker protection does not supply the JWT boundary the Worker verifies. Verify the expected header, issuer, and audience. [Worker Access configuration](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
3. Enable only the Worker’s approved `workers.dev` route with the application still inactive. Verify unauthenticated denial or an Access redirect on the workspace, assets, staff API, and enrollment paths. Confirm previews remain disabled. [workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
4. Create `rhino-policy2-staff-proof-d1`. Apply intake migrations 0001–0003 and staff migrations 0004–0007. Import the reviewed output from `scripts/prepare-epic-l-policy2-b09c2-seed.mjs`. Verify `HOSTED_SYNTHETIC`, both authorization revisions, five receipts, four support cases, two registrations, four routing intents and zero staff bindings.
5. Use the `hosted` environment for this exact Worker. Its tracked template stays inactive with empty Access settings and a placeholder D1 ID. In private deployment configuration, set the dedicated issuer and audience, the verified D1 ID and hosted synthetic mode. Require the approval’s exact origin and keep previews disabled. Smoke-test the active application boundary before creating the slots.
6. Reserve the two timed enrollment slots using the private roster procedure. Enable enrollment and provide the protected `/proof/enrollment` URL to Avery and Veronica after verifying the edge boundary. Reuse their approved checklist. After they both approve, disable enrollment and remove the temporary roster-matching secret. Keep approval history durable and collect sanitized performance and authorization results.

Wrong hostnames, the retired custom hostname, a preview hostname, HTTP, mismatched configured origins, cross-origin writes, wrong JWT audience, and mismatched D1 purpose or policy revision are denied in local regression. The original permission, concurrency, idempotency, and enrollment tests remain in place.

The established Policy 2.0 gates, the B09C-2 integration and browser checks, both Wrangler dry runs, register validation, scoped credential and diff checks, and Theme Check passed. The B08B-2 browser startup timed out in the parallel run and passed on the isolated rerun. The independent admin report retains its staged entry and its two preexisting whitespace findings.

If a material failure occurs, retain Access protection and disable the route or application. Preserve the proof database and its audit history. R3-006 remains operationally blocked, R3-007 remains externally blocked, and all eight readiness blockers remain active.
