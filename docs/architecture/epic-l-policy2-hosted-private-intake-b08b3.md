# Epic L Policy 2.0 B08B-3 — hosted private intake proof

Status: hosted synthetic acceptance and recovery engineering proof; not production and not operational.

## Hosted boundary

The isolated Worker is `rhino-policy2-intake-proof` at `https://rhino-policy2-intake-proof.mayhemmojomeister.workers.dev`. Cloudflare Access protects the entire Worker, including static assets and APIs, and permits one authenticated Cloudflare account member. The Worker independently validates the `Cf-Access-Jwt-Assertion` signature against the team JWKS, issuer, audience, time window, and encrypted exact-tester binding. Preview URLs are disabled; a version-hostname probe returned 404.

The proof uses D1 `b9b9865d-d573-471e-9f6f-7a0ef3c57386`, Turnstile widget `Rhino Policy2 Intake Proof`, and three encrypted Worker bindings. The committed production environment remains disabled with its placeholder D1 identity. Local synthetic controls and failure headers cannot authorize hosted requests.

## Hardening and persistence

Request bodies are streamed under a 24,576-byte limit even when `Content-Length` is absent or false. Exact JSON content type, exact origin and hostname, Access, synthetic `.invalid` contact values, and Turnstile action/hostname are enforced at the Worker. Cloudflare's platform `CF-Connecting-IP` is hashed for bounded rate evidence; arbitrary forwarded headers are ignored.

D1 preserves separate contact and payload custody, durable receipt-before-acknowledgement, leased attempts, domain commands, registration/support projections, and append-only events. Receipt capability tokens are delivered only in the response body, expire after 24 hours, support versioning/revocation, and do not grant access to cases or existing registrations. Machine titles never become hardware-version evidence; the domain retains `UNKNOWN_REQUIRES_CLARIFICATION` while preserving exact Product and Variant GIDs.

The one five-minute scheduled trigger processes at most one recoverable receipt. Expired leases are closed as retry attempts; five failed attempts become an attention-required terminal recovery state; failures are isolated per receipt. No hosted HTTP recovery route or failure-injection authority exists.

## Measured evidence

The proof completed committed-receipt recovery, expired-lease recovery, private safety routing, failure isolation, Worker-redeploy survival, and an export/import round trip. A 39,497-byte SHA-256-identified export restored into a temporary isolated D1 database with exact receipt, contact, payload, attempt, command, registration, support, event, and guard counts; that database and export were then deleted. The proof database remains.

Free capacity is not yet proven. Official Workers Free limits are 100,000 requests/day and 10 ms CPU per HTTP or Cron invocation. Empty recovery measured 2 ms CPU; two records measured 20 ms before and 16 ms after reducing redundant D1 reads; a single safety-support receipt still measured 18 ms in the observed cold/worst run. The invocation completed, but it exceeds the documented Free CPU limit and cannot support an operational capacity claim. D1 remains far below its 500 MB database and daily row allowances. Seven-day D1 Time Travel and this synthetic export exercise do not satisfy seven-year retention or production backup approval.

## Access and shutdown

An authorized tester opens the Worker URL and completes Cloudflare Access using the sole approved account member. Real information is prohibited and the server accepts only controlled synthetic identities. To shut down while retaining evidence, set proof `SERVICE_ENABLED` to `false` and deploy the proof environment; to remove scheduling, remove the proof cron and deploy triggers. Do not delete the retained Worker, D1 database, widget, Access application, or encrypted bindings without a separate evidence-retention decision.

Official references: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/), [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/), [Turnstile server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), and [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).

All eight readiness blockers remain active. R3-006 remains operationally blocked. Attachments, production identity, notifications, warranty decisions, manufacturer actions, Shopify mutations, theme publication, and real customer intake remain unavailable.
