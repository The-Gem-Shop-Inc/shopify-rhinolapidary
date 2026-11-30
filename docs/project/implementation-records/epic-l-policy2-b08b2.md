# Epic L Policy 2.0 B08B-2 implementation record

Date: 2026-11-30
Scope: dedicated private intake and durable local storage proof
Status: engineering complete locally; operationally blocked and not deployed

Implemented a separate `rhino-policy2-intake` Worker with strict registration/support endpoints, exact catalog resolution, Siteverify-compatible Turnstile validation, bounded requests, CORS allowlisting, rate limiting, opaque server identities, idempotency/conflict protection, restricted receipt projections, and denied activation/private-record/attachment routes.

D1 migrations persist receipts, separated contact/payload rows, attempts, domain commands, registrations, support cases, append-only events, token redemptions, and rate windows. Two atomic batches ensure durable receipt-before-acknowledgement and complete demonstrated domain persistence. Existing B08A normalization and registration/support/safety services remain the governed rule engines; fixture filesystem and credentials are not bundled.

Added an inactive native Shopify section and a local interface with repeatable registration machines and private support/safety intake. Local Wrangler/D1 acceptance executes interruption, conflict, concurrency, restart, failure, access, and safety scenarios. Browser acceptance covers real form submission, keyboard behavior, WCAG checks, mobile layout, and operational denials.

No Worker, D1 database, R2 bucket, Turnstile widget, DNS record, Shopify object, theme, form, Flow, customer record, notification, or public endpoint was created or changed. Attachments remain disabled. See `data/epic-l-policy2-b08b1-transport-decision.json`, `data/epic-l-policy2-b08b2-progress.json`, and `docs/architecture/epic-l-policy2-dedicated-private-intake-b08b2.md`.
