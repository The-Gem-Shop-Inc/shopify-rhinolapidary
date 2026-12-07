# Epic L Policy 2.0 B09A private staff administration

## Local review

With Node 24, run `npm run demo:epic-l-policy2-b09a` and open <http://127.0.0.1:4179>. The default database is `RhinoLapidary/Policy2StaffB09A/b09a-staff.sqlite` under the local application-data directory. Use `-- --data-dir <dedicated-directory>` to create another isolated workspace. Browser and server tests open temporary databases. The start command refuses production mode and checks the file's workspace identifier before running migrations.

- **Queue coordinator** can review the queue, assign an eligible case, record an internal acknowledgement, and inspect the registration and processing recovery views.
- **Case owner** can find the assigned bench case, add an observation and an evidence reference, and move it from acknowledged to triaged. A second case owner sees a different assigned scope.
- **Kevin authority fixture** can inspect restricted synthetic evidence and perform an evidence-backed reopen or the narrowly scoped safety disposition exercise. The ordinary private safety hold remains locked while its warning is unresolved.
- **Warehouse fallback** can see the restricted safety queue summary. The fallback fixture has no case mutation or decision operations.

Records are synthetic. The registration, support case, processing, and history views use the B08 data model. Historical serial values and evidence details require explicit scope. Contact destinations and customer contact fields are unavailable in this workspace.

## Persistence and authorization

The local Node SQLite workspace applies the three B08 migrations, then applies a separate staff migration. First-run fixtures call the B08 intake store and domain adapter for durable receipts, registrations, cases, and processing attempts. Subsequent synthetic state fixtures append a labelled setup event. The database retains the original intake receipt, payload, command, and audit history. The existing support case row is the current projection. Staff notes and evidence are append-only case events.

Each staff action runs in an immediate SQLite transaction. It checks the authenticated actor, current case scope, requested operation, expected version, and applicable authority evidence before finalizing any change. The version-checked projection update, idempotent staff command receipt, assignment and other case events, and any new unresolved notification obligation commit together. An identical command can replay while its actor remains authorized for that case. The command receipt uses a separate staff namespace from intake. Conflicting reuse and stale writes return a conflict. B08 audit protections apply to staff events as well.

The workspace rehydrates a case into the established private record port for each command and persists the result. Assignment, acknowledgement, ordinary transitions, reopening, and safety disposition use `GovernedSupportIntakeService` or `SupportSafetyService`. The API publishes the approved subset of contract transitions. The browser renders those options and server-provided blocked reasons. Acknowledgement records an internal obligation. The disabled delivery port preserves uncertain warning delivery after a safety interruption. Pending or failed obligations keep resolution, closure, and hold release blocked. The separate warning-confirmation fixture is explicitly synthetic.

The server binds to the exact loopback host, enforces same-origin writes, and issues an expiring HttpOnly session after selecting a fixture from the server registry. Permission assignment, case scope, and decision evidence are resolved on the server. Sign-out revokes the session. The future Access adapter would verify issuer, audience, signature, expiry, and provider subject, then match that stable subject to an independently approved, revocable staff binding. The authenticated subject alone carries no private case grant. The staff code and migration are separate from the hosted Worker and its migration directory.

## Audit and boundaries

Shopify app scopes and Cloudflare list visibility were verified using read-only interfaces. The connected Shopify app lacks `read_users`. No operational staff identity or decision binding was verified. The [R3-007 identity matrix and consolidated worksheet](../epic-l-policy2-b09a-staff-audit.md) record the findings and genuinely unresolved decisions.

Browser validation covers assignment, scoped notes and evidence, transition history and version, safety denial, registration and failed-receipt inspection, keyboard focus, and a 375 px viewport. Executable API tests cover role and case isolation, transactional rollback, stale and concurrent updates, idempotency, synthetic authority, and restart persistence.

The workspace provides read-only recovery history. Production staff activation, outbound delivery and obligation reconciliation, retention and backup implementation, attachments, employee permissions, and warranty and manufacturer workflows remain separate scopes. R3-006 remains operationally blocked. R3-007 remains externally blocked. All eight readiness blockers remain active. B08 hosted proof and the accepted B08 evidence were preserved.
