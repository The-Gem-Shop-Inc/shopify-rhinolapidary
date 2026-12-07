# B09B persistent staff identity and D1 administration

B09B runs the existing staff case operations in local workerd against a D1 binding. The accepted B09A SQLite demonstration continues to use those same governed operations. The candidate staff Worker has an inactive entry point, disabled public and preview URLs, an unbound database placeholder, and no configured Access origin, issuer, or audience. [B09B progress](../../../data/epic-l-policy2-b09b-progress.json)

## Use the local workspace

Run `npm run demo:epic-l-policy2-b09b` and open [the localhost workspace](http://127.0.0.1:4185). It uses the dedicated `RhinoLapidary/Policy2StaffB09B` application data directory. The launcher binds to IPv4 loopback, rejects existing directories without its own marker, and creates a new ephemeral signing key for each server process. A separately generated local receipt signing value preserves synthetic receipt access across restarts. The accepted `npm run demo:epic-l-policy2-b09a` remains available at [port 4179](http://127.0.0.1:4179). Automated acceptance uses temporary storage.

- Open the Queue coordinator view to inspect and assign an unassigned case, check notification obligations, and inspect read-only registrations and processing recovery.
- Switch to the assigned case owner to record a private note or evidence reference and perform an available transition. An unresolved notification obligation keeps the applicable completion actions blocked.
- Open the Warehouse fallback view and inspect a private safety hold. The Kevin authority fixture can review case-specific evidence. An unresolved safety warning keeps the hold active.
- Choose Pending employee to record a verified synthetic sign-in. Switch to Identity administrator to inspect the proposed operation grants, approve the binding, review history, and revoke an individual grant or the binding. The unbound, service, and revoked fixtures exercise denied access. Identity administrators have no implicit case authority.

## Verification and authorization boundary

The staff adapter uses the existing Access RS256 verifier and Web Crypto. It pins the configured Cloudflare Access issuer and its key endpoint, requires the exact application audience, and checks application token type, expiration, issuance, applicable validity time, and a stable signed subject. Signed service indicators prevent interactive access. A verified human session supplies the issuer and subject. D1 resolves the binding, explicit operation grants, per-grant case scope, and decision authority evidence for that principal. Shopify permissions remain independently governed. [Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [Cloudflare application token claims](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/) · [Shopify access scopes](https://shopify.dev/docs/api/usage/access-scopes)

Bindings have an internal reference, immutable provider identity and type, role assignment label, verification and approval evidence, and monotonic versions. Grants retain the operation, record scope, status, decision evidence, and version. Each grant change increments its binding version. The isolated registry lets a separate administrator approve a verified binding with existing proposed grants, revoke one active grant, or revoke an entire binding. The application and database enforce self-administration denial and preserve append-only authorization evidence. Removing case or transition access makes an assignee unavailable for assignment. Queue coordinators can identify the resulting work and assign an eligible existing employee without issuing additional grants.

## D1 command persistence

The B08 receipt, original command, case row, and immutable intake history remain linked in the same database. Staff operations read and rehydrate the canonical case row, invoke the B09A support and safety services, then prepare one D1 batch. An initial staff command insert fires a guard that checks the current case version, current binding and grant versions, grant scope, session validity, applicable decision evidence, and eligible assignment target. A failed check aborts the batch. The remaining statements apply the expected-version case projection update, staff audit and assignment events, and any notification obligations. D1 supplies atomicity through `batch()`. [D1 database binding](https://developers.cloudflare.com/d1/worker-api/d1-database/) · [D1 SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)

Command IDs are bound to the actor, case, and normalized input. If the response is lost after D1 commits, the saved command supplies the original result and version. The same command with different input conflicts. Revocation and reassignment preserve existing actor attribution and history. Intake receipt responses continue to use the B08 capability and public projection.

## Acceptance evidence

The integration command exercises the actual local D1 binding with applied intake migrations 0001–0003 and staff migrations 0004–0005. It covers valid and rejected signed identity assertions, provider and service boundaries, approval and revocation, scope errors, stale versions, a revocation committed while a case batch is paused, injected rollback and lost response, append-only records, restart, and production denial. Locally submitted registration and support records are read from the same database by the staff UI. The support test asserts that original intake data remains byte-equivalent at the row boundary after staff changes and that an authorized customer receipt contains no staff notes, evidence, or case timeline. Browser tests cover navigation, authorization administration, assignment, notes, triage, registration, private safety restrictions, narrow layout and automated WCAG checks. [Workerd integration](../../../scripts/test-epic-l-policy2-b09b.mjs) · [Browser coverage](../../../tests/epic-l-policy2-b09b.spec.js)

## Identity decisions still open

The B09A audit recorded app installation scopes and limited infrastructure metadata. The Shopify installation lacked `read_users`. Effective human privileges for Customers, Content and metaobjects, Forms, Flow, Files, Export, Deletion, Apps, and secrets and integration administration remain unverified. No current employee/provider binding or case authority has been established. [B09A staff audit](../epic-l-policy2-b09a-staff-audit.md)

| Decision | Earlier evidence reviewed | Minimum confirmation |
| --- | --- | --- |
| Named employee roster | R3 business roles and read-only Shopify and Cloudflare results | Confirm the people eligible for the workspace and identify shared mailboxes and departments as routing destinations. Enrollment later captures and records a verified provider subject. |
| Responsibilities and fallback | R3 case ownership, notification escalation, and private safety obligations | Name primary and fallback owners for assignment, recovery and receipt of escalations. Identify separate decision responsibilities where applicable. |
| Approval and offboarding | B09A proposed responsibilities and the B09B binding and grant lifecycle | Identify who may approve each grant, verify Kevin's restricted authority, and revoke access and reassign work on departure or change of duties. |

## Operational status

R3-006 remains blocked and R3-007 remains externally blocked. All eight readiness blockers persist. Manufacturer referral, warranty or refund decisions, safety release with an unresolved warning, outbound delivery, attachments, and administrative receipt retries remain unavailable. Registration and recovery views remain read-only.

The B08 hosted proof and existing operator workspaces were outside B09B testing. The branch contains an inactive Worker candidate and an additive migration. Hosted deployment, real grants, additional resources, billing changes, and production activation counts are zero. [B09C proposal](../epic-l-policy2-b09c-proposal.md)
