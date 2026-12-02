# B08B-3C opaque recovery dispatch proposal

Status: proposal only. No Queue, consumer binding, additional Worker, or paid service has been provisioned.

## Reason

Targeted optimization reduced a representative safety recovery from 18 ms CPU to a 5.789 ms median, but the hosted 16-sample non-empty set had an 8.3825 ms median, 15.356 ms maximum, and five samples above the Workers Free 10 ms request/Cron allowance. Recovery following deployment reached 13.994 ms and expired-lease recovery reached 12.892 ms. No invocation was terminated, but occasional platform flexibility is not compliance evidence.

## Proposed boundary

1. The five-minute scheduled handler performs only an indexed, bounded D1 discovery and sends one opaque message such as `{ "receiptReference": "rcpt_..." }`.
2. The message contains no contact value, support narrative, evidence, Product Owner data, or customer record.
3. A Queue consumer looks up the referenced receipt and private payload in D1, then invokes the existing claim, domain processing, guarded finalization, retry, and attention paths for exactly one receipt.
4. D1 remains authoritative. Receipt state, processing lease, attempt identity, retry schedule, command uniqueness, commit guard, audit history, and final domain records never move into Queue or memory.
5. Queue delivery is treated as at-least-once. Duplicate messages converge through the current D1 claim and uniqueness constraints. The consumer acknowledges only after completed, rejected, or durably recorded retry/attention state.
6. The scheduler may redispatch a still-recoverable D1 reference after a bounded dispatch lease. This prevents Queue retention or delivery exhaustion from losing durable work and avoids an unbounded in-memory cursor.

## Free-plan constraints

- 10,000 Queue operations per day are included. A typical successfully delivered message uses three operations (write, read, acknowledge), before retries.
- Free-plan message retention is 24 hours; D1 rediscovery therefore remains necessary.
- Maximum retries are configurable up to 100. The domain retry ceiling remains five and wins before Queue exhaustion.
- Consumer batches remain one message for this proof even though the platform permits larger batches.
- The Queues documentation lists a 30-second default CPU allowance per consumer invocation and a 15-minute wall limit. Confirm the effective limits on the existing Free account in the proof. Dispatch must independently meet the 10 ms scheduled CPU limit.
- With one reference every five minutes, a continuously full proof would dispatch at most 288 messages per day, about 864 operations before redelivery or retries. The five-minute schedule is experimental and a backlog can span multiple intervals.

## Acceptance work requiring separate authorization

Provision one proof-only Queue, bind it to the existing isolated proof Worker, add the dispatch lease fields/index migration, implement one-message producer and consumer handlers, and repeat the full correctness/CPU/Turnstile suite. Do not create a production queue, additional Worker, paid subscription, customer notification, or production intake authority.

Official references:

- <https://developers.cloudflare.com/queues/platform/limits/>
- <https://developers.cloudflare.com/queues/platform/pricing/>
- <https://developers.cloudflare.com/queues/reference/delivery-guarantees/>
- <https://developers.cloudflare.com/workers/platform/limits/>
