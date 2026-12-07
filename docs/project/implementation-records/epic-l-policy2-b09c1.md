# B09C-1 staff responsibilities and authorization

The Product Owner confirmed Avery as the Product Owner alias, the staff roster and coverage, and the Warehouse mailbox as a destination only. The successor contract records separate business decisions, application grants, delivery intents, and external identity verification. Vejdi remains a manufacturer backup destination role without workspace approval. The earlier R3 decision and backlog remain historical. [Responsibility contract](../../../data/epic-l-policy2-b09c1-staff-responsibilities.json)

## Executable behavior

- Migration 0006 records individually approved accounts, role permissions, explicit Warehouse memberships, and immutable routing intent. Individually authenticated users still need a verified binding and an effective grant. Warehouse's department grant permits viewing relevant cases and context. Notes, changes, and restricted evidence require individually granted access on a personal assignment. The shared mailbox contributes only an opaque destination to routing intent.
- Intake creates its initial routing intent and permitted automatic owner in the same D1 batch as the canonical case and receipt. The assignment uses the existing safety domain operation. A revoked or stale target cannot be committed by the batch. Parts requests remain in the Warehouse queue when no eligible opted-in individual is available. Technical and shipping fallback may route to Warehouse; serious safety fallback records the destination while retaining restricted safety review. Manual reassignment writes a separate employee command and audit events while preserving the initial intent.
- Veronica, Stephanie, and Sarah have comprehensive support case visibility and delegation. Administrator status is separate. Avery can review and approve workspace access and does not acquire case access merely from administration. Veronica holds both grants and manages routine offboarding. Kevin's reopening and safety decision grants remain evidence-bound. Warranty decisions, coverage authorization, and delivery remain outside the executable Product Owner grants.
- Two individually verified proof actors approve each other in one transaction with distinct explicit approval evidence. This one-time procedure has no Worker route. The ordinary approval guard cannot elevate a pending administrator. The database prevents removal of the last active administrator and preserves approval records and revoked actor attribution.

## Local review

Run `npm run demo:epic-l-policy2-b09c1` and open [the local workspace](http://127.0.0.1:4187). Try **Avery · Product Owner** for staff access without case navigation and **Veronica** for both domains. **Stephanie** can review recovery. **Sarah** can delegate work. **Kevin** can review a private safety hold under the existing guard. The two individual **Warehouse employee** profiles can inspect department work, while only the assignee can record a note or update an assigned request. The shared mailbox and Vejdi have no selectable interactive account. B09A and B09B retain their existing commands and data directories.

## Acceptance and operational status

Local workerd integration covers the successor rules, actual intake batch, account and case scope, signed proof approvals, restricted projections, revocation during an in-flight command, durable attribution, delegation, and last-administrator protection. Baseline coverage for D1 concurrency, atomic rollback, idempotency, and B09B-UX remains part of the gate. [Acceptance tests](../../../scripts/test-epic-l-policy2-b09c1.mjs)

No hosted resources were provisioned. R3-006 remains operationally blocked. R3-007 has confirmed business direction and remains externally blocked for verified staff identities and effective permission evidence. All eight readiness blockers remain active. [Hosted plan and remaining decisions](../epic-l-policy2-b09c-proposal.md)
