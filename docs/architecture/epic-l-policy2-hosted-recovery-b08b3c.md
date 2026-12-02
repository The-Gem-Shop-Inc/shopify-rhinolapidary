# Epic L Policy 2.0 B08B-3C hosted recovery

## Scope and authority

B08B-3C hardens only the isolated synthetic proof Worker. D1 remains the authoritative durable recovery source. The five-minute reconciliation objective remains experimental and is not an operational SLA. Production intake, notification delivery, attachments, customer decisions, resource publication, and every later batch remain unauthorized.

## CPU attribution

Cloudflare Analytics reports 18.666 ms CPU and 629.601 ms wall at 2026-12-01 20:09:47Z, the same second as the safety receipt finalized in D1. Deployment history places that invocation on version `4b1e3f6c-5cf2-47da-9d50-a557d643f748`, deployed at 20:08:52Z. Version `fedd35b9-ef8c-411e-a5ad-bacc0df6efc9` became active at 20:20:40Z.

Local profiling measures CPU over batches and synchronous stage wall time separately. Governed registration and support processing dominate the measured application work. For safety cases, the inclusive support call averaged 1.17 ms synchronous wall, with audit generation averaging 0.017 ms per event across six events. Normalization and validation averaged 0.009 and 0.013 ms per receipt. Local median CPU per safety receipt was 1.485 ms for domain processing, 0.0032 ms for discovery and row mapping with a D1 double, and 0.031 ms for finalization preparation and binding. Separate JSON parsing was below the CPU timer's resolution in the median batch. D1 waiting is excluded from component CPU attribution. Hosted invocation evidence measures whole-invocation CPU and does not isolate the remaining platform/runtime costs.

## Optimized design

- The deeply frozen support contract and stateless configuration are shared within an isolate. The exact catalog index is built once and used for relationship lookups.
- Every receipt still receives a new private record store, notification outbox, command ledgers, and domain services that hold mutable state.
- Registration recovery no longer constructs unused support and safety services.
- Internal machine lookup uses frozen catalog entries without serialization cloning; the externally callable resolver still returns a defensive clone.
- The recovery query remains indexed, ordered, limited, and batch-bounded, and now selects only the receipt fields needed to claim and process one item.
- Leases, stale finalization guards, command uniqueness, atomic D1 batches, bounded retries, staff attention, validation, audit events, authorization checks, and duplicate prevention remain intact.

No customer record or mutable private domain state is cached globally. No durable step was moved to `waitUntil` or an untracked promise.

## Conditional queue alternative

Hosted individual-receipt measurements exceeded 10 ms in 5 of 16 non-empty samples. The separately authorized proof described in `epic-l-policy2-recovery-queue-proposal-b08b3c.md` would test whether splitting dispatch from processing meets both budgets. D1 would remain authoritative and queue messages would carry only opaque processing references.

Official references:

- <https://developers.cloudflare.com/workers/platform/limits/>
- <https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/>
- <https://developers.cloudflare.com/queues/platform/limits/>
- <https://developers.cloudflare.com/queues/platform/pricing/>
