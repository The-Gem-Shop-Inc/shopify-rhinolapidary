# Epic L Policy 2.0 B08B-2 — dedicated private intake proof

Status: engineering proof complete in isolated local scope; not deployed or operational.

## Decision

Shopify Forms and Flow are not dependencies. B08B-1 rejected that transport after the Forms-owned record, app-owned handoff, and merchant-owned comparison all failed to establish an acceptable Basic-plan path. Direct API control worked, but did not cure Forms custody, reconciliation, or privacy gaps. The selected successor is a direct browser-to-Worker transport with D1 receipts and Turnstile abuse screening.

The native theme section is disabled by default. The committed Worker default is also disabled and contains a placeholder D1 identity. No production endpoint, credential, customer authority, publication authority, or notification route exists in this batch.

## Request and persistence boundary

The browser supplies only contact assertions, ordinary answers, machine selections, an idempotency key, and a Turnstile token. It does not supply GIDs, domain identities, timestamps, roles, case states, or authority. The Worker resolves active machine selections from the accepted 2026-11-23 catalog snapshot and creates all authoritative receipt, command, correlation, customer, contact, case, and registration identities.

Processing has two durable phases:

1. One D1 `batch()` atomically writes the receipt, separate contact row, private payload, and initial append-only event. No accepted response can precede this commit.
2. A leased attempt invokes the existing B08A normalization and established registration/support/safety services. A second D1 `batch()` atomically persists domain commands, registrations or support cases, audit events, the completed attempt, and final receipt state.

D1 documents that a batch runs in one SQLite transaction and rolls back every statement if any statement or commit fails. Failure injection proves recovery after receipt commit, after in-memory domain execution, Worker restart, and database reopening. A D1 receipt is not called complete until its demonstrated domain projection is in the same final batch.

Private contact data and raw narratives are separated from routine receipt diagnostics. The older synthetic support contract receives only a minimized private-evidence reference; the narrative remains in the D1 private payload. Explicit or ambiguous safety answers reuse the existing private safety rules. No guest endpoint exposes private registration, case, audit, or safety state.

## Abuse and identity boundaries

The production adapter calls Turnstile Siteverify server-side, fails closed, and validates action and hostname. Tokens are capped at 2,048 characters and tracked for replay. Local acceptance uses an unmistakable isolated synthetic adapter and no provider request. CORS/origin checks and rate limiting reduce abuse but are not identity. Guest contact remains `UNVERIFIED_GUEST_ASSERTION`; it grants no ownership, staff, warranty, technical, or publication authority.

## Storefront component

`sections/rhino-policy2-private-intake.liquid` provides registration and support journeys with repeatable machines, conditional first-use date, ordinary language, keyboard tabs, accessible errors, mobile layout, progress, and duplicate-click prevention. The browser sends a human machine key; the Worker resolves exact Product/Variant GIDs. The section requires three independent settings—enablement, service URL, and Turnstile site key—and otherwise renders an inactive notice.

## Free allowance assessment

Official limits checked 2026-11-30:

- Workers Free: 100,000 requests/day, 10 ms CPU/request, 128 MB memory, 50 subrequests/request.
- D1 Free: 5 million rows read/day, 100,000 rows written/day, 5 GB total across 10 databases; each database is capped at 500 MB and has seven-day Time Travel.
- Turnstile Free: up to 20 widgets, 10 hostnames/widget, and unlimited verification challenges.

The low-volume proof fits these published allowances, but shared account use, real traffic, CPU, row consumption, and quota failure must be measured before activation. D1 quota exhaustion fails the request without an accepted acknowledgement. Free allowance is not a capacity commitment or an SLA.

References: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 batch API](https://developers.cloudflare.com/d1/worker-api/d1-database/), [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/), [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/), [Turnstile server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## Attachment direction

Attachments are explicitly disabled and return `ATTACHMENTS_DISABLED`. R2 Standard currently includes 10 GB-month, 1 million Class A operations, 10 million Class B operations, and free egress each month, but R2 is usage-priced beyond that allowance. No bucket or billing was provisioned. A future authorization must establish private buckets, authenticated retrieval, file signatures and size/type limits, malware assessment, orphan cleanup, retention/deletion, evidence linkage, backup, quota controls, and processor access before enabling uploads. Public Shopify Files, Drive links, email, `r2.dev`, and public object URLs are not substitutes for private custody. References: [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [R2 limits](https://developers.cloudflare.com/r2/platform/limits/).

## Local demonstration and future deployment

Run `npm run demo:epic-l-policy2-b08b2`, then open `http://127.0.0.1:8792`. Data persists outside the repository under `Policy2IntakeDemo`; tests always use new operating-system temporary directories and never access `Policy2ResourceAdmin/registry.json`.

Future deployment requires separate authorization. The bounded commands are:

```powershell
npx wrangler d1 create rhino-policy2-intake
# Replace the committed placeholder database_id with the returned isolated D1 ID.
npx wrangler d1 migrations apply rhino-policy2-intake --remote --config server/epic-l-policy2-intake/wrangler.jsonc
npx wrangler secret put TURNSTILE_SECRET --config server/epic-l-policy2-intake/wrangler.jsonc
npx wrangler secret put RECEIPT_SIGNING_SECRET --config server/epic-l-policy2-intake/wrangler.jsonc
npx wrangler deploy --config server/epic-l-policy2-intake/wrangler.jsonc
```

Before those commands, an authorized owner must create an exact-hostname Turnstile widget, approve the isolated Cloudflare account/resources, replace the placeholder binding, set the exact storefront origin, perform retention/security review, and explicitly change service enablement. Theme publication remains a separate authorized action.

## Limitations

This is durable end-to-end for the demonstrated registration/support path in local D1. It does not prove globally deployed latency, production identity, staff access, notification delivery, attachment custody, privacy retention/deletion, external backup, quota alerting, or operational support. All eight readiness blockers remain active.
