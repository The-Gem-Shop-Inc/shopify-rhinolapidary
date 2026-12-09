# B10D notification deployment preparation and recovery

The Product Owner approved the three-role notification roster, Warehouse emergency fallback, Chicago business hours for ordinary staff alerts, the Rhino Lapidary Support sender display name, and two forms of customer warning evidence. The underlying case ownership and staff authorization contracts remain independent of Discord configuration.

## Local behavior and evidence

- The restricted routing schema maps the existing roles to one verified guild, channel and webhook. The decision artifact records the primary and backup audiences. A categorized intake review uses its approved responsibility, while a separate assignment event uses the assignee's configured audience. General coordination work uses the Delegator route. One routing decision produces one role mention. Unavailable or unverified roles are skipped, and every live candidate requires exact message, role, guild, channel and webhook evidence. Live role notifications remain untested. [Routing schema](../../../schemas/epic-l-policy2-b10d-routing.schema.json) · [Decision artifact](../../../data/epic-l-policy2-b10d-notification-decisions.json)
- Create obligations immediately. Ordinary staff alerts are eligible Monday through Friday from 09:00 to 17:00 America/Chicago. Serious safety alerts and required customer warning recovery bypass business hours. The calendar uses Chicago time through daylight saving changes. The holiday list is empty. Immediate eligibility carries no continuous monitoring or response-time promise.
- A confirmed Discord rejection or unavailability can produce one Warehouse emergency fallback. After five minutes, an uncertain serious alert may produce one separately recorded urgent escalation under the proposed timing. The original alert stays uncertain. Fallbacks and recovery alerts cannot recurse. The Warehouse proof uses a local fixture and opaque destination.
- Notification history separates occurrence from observation, orders ties by attempt and causal phase, folds equivalent acceptance observations in the display, and preserves the underlying evidence. Adverse evidence after closure creates a durable review referral while the case remains closed. Existing authorized reopening remains available to Kevin through the established workflow.
- Customer acknowledgement is a private synthetic operation tied to a verified receipt capability, attributable customer reference, exact case and warning revision. Staff contact records require the employee's active recovery grant, restricted case visibility, contact time and method, outcome, and a supporting case evidence reference. An unsuccessful contact remains in the audit and leaves the warning outstanding. Successful evidence fulfills the warning only. Release still requires Kevin's independently verified disposition and case evidence. No public acknowledgement route exists.

See [ordinary delivery](../../qa/evidence/epic-l/b10d-notifications/ordinary-delivery.png) and [failed safety delivery](../../qa/evidence/epic-l/b10d-notifications/failed-safety-delivery.png) from the isolated browser fixture.

## Inactive Worker and future proof

The [Worker configuration](../../../server/epic-l-policy2-staff/wrangler.b10d.jsonc) ships inactive with no D1 binding, workers.dev route, schedule, or preview URL. The proposed proof origin is `https://rhino-policy2-notifications.mayhemmojomeister.workers.dev`. Use a fresh, explicitly isolated synthetic dataset named `rhino-policy2-notifications-proof-d1` unless a separately authorized synthetic dataset can provide the same case and ledger boundary and a clean proof history. The retired B09 proof, B08 and quotation data are outside this plan.

Apply migrations 0001–0012 in order to the chosen synthetic dataset. The future case authoring service and notification processor must use that same authoritative D1 database to keep the case event and notification obligation atomic. Seed only approved synthetic cases and their obligations. Verify the hosted synthetic staff guard, dedicated notification purpose, policy revision, approved configuration revision and SHA-256, expiry, and exact per-notification permits. The permit foreign key requires B10D provenance written with the originating notification. Earlier obligations retain their original behavior.

Dispatch is a private Cloudflare scheduled invocation. The sole candidate public route is `POST /provider/resend/events` on the exact approved origin. Its original bounded body is verified with the provider signature, independently of staff Access. The database guard permits at most one Discord incident alert and one email operation per approved provider test outcome. A hosted operation gets one attempt. Set the provisional Worker limit to 100 ms CPU and 20 subrequests. The proposed short proof has an estimated incremental provider cost of US$0 if account headroom covers the scheduled invocations, callbacks, D1 operations and three test emails. Recheck shared usage before deployment. The existing Workers Paid subscription remains a separate baseline cost. [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [Resend pricing](https://resend.com/pricing)

Place `RHINO_DISCORD_WEBHOOK_URL`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, and `RESEND_CORRELATION_KEY` only on the separately approved notification Worker. Supply the restricted routing JSON in `NOTIFICATION_ROUTING_CONFIG` and bind its exact bytes to the approved digest. Record guild, channel, webhook and the three existing role IDs using Discord's Developer Mode or the verified approved configuration, then confirm their membership, restricted channel permissions and mentionability. The previous HRDE channel was `1506684202706403510`. Confirm its continued suitability before use. The fixture-only sender address is supplied via `RESEND_PROOF_SENDER`. Production sending address and reply destination remain open.

For emergency suspension, set the D1 scope to suspended first. The provider callback continues to verify and record evidence, including evidence arriving after the dispatch permit expires. Remove the schedule or restore the inactive Worker if additional containment is required. Preserve the synthetic database and immutable delivery history. To restore service, reconcile pending attempts, verify the scoped configuration, and obtain authorization for any new sends.

## Resend test feasibility

Resend documents `onboarding@resend.dev` sending to its test recipient for delivery, plus the dedicated bounce and complaint test recipients. This supports a proposed three-operation proof using test addresses only, without changing Nexcess DNS. Test API acceptance and signed callback correlation in D1, with the single-attempt permits matching the test recipients. Treat the resulting delivery, bounce and complaint as provider-generated test evidence. They do not prove delivery to a customer mailbox or fulfil warning evidence. Confirm current account eligibility before provisioning. [Resend test events](https://resend.com/changelog/sending-test-emails) · [Resend test sender example](https://resend.com/features/email-api) · [Webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests)

## Customer copy for later review

**Acknowledgement draft**

Rhino Lapidary Support has recorded your support request. Please reply with any additional information about the request.

**Safety warning draft**

Please stop using the machine. Contact Rhino Lapidary Support and confirm that you received this warning.

Both drafts require human content approval. Confirm the sending and reply addresses, assignment audiences, live role mentionability, holiday calendar, and proposed fallback timing before seeking hosted approval. The five confirmed business decisions are recorded and require no repeat approval.

B10D sent zero external messages and made zero external mutations or production activations. R3-006 and R3-007 remain blocked in their existing scopes. R3-008 retains actual HRDE connectivity evidence. Hosted dispatch, role notification, and authenticated case links remain deferred. All eight readiness blockers remain active.
