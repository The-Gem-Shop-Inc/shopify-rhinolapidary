# B11F4D ? Customer evidence preservation and inert validation recovery

Local synthetic evidence-specific lifecycle reconciliation. Migration 0022 defines an independent, versioned preservation grant, request, and approval ledger. Explicit inventory classifies fourteen F4 tables and two views. Exact table/column/view inventory, receipt-target association, original/derivative digest dependencies, unknown object rejection, and bounded reads are enforced. Existing B11C archive cryptographic primitives encrypt and sign a separate F4 evidence-only preservation format. Capture requires two distinct authorized actors and a stable approved snapshot. Session claims, submission-key verifiers and preservation authority are excluded; review grants are projected inactive. All customer originals and derivatives remain preserved, including missing metadata and unconfirmed bytes. Legacy export and successor archive entry points reject the unsupported schema, preventing incomplete disclosure.

The detached local validation target contains only inert custody records, members and marker, not application tables or active authority. It is served by a 404-only worker, with fresh isolated D1/R2 storage. Readback verifies record sets, exact objects and digests. No restore into the application is offered. Missing/unconfirmed custody blocks the validation restore. No automated disposition, portability, or live restoration is authorized.

Combined C+D proof passed: 3 actual scans, 3 review decisions, 3 encrypted bundles (complete, missing, unconfirmed), 6 restored objects, 9 record sets, 0 restored authority. Unknown table/object, wrong digest, approval drift, missing/unconfirmed restore, repeat publication and revoked verification denied. Test duration 41.1 seconds. All test artifacts used generated samples and temporary storage; test cleanup removes them. The actual B11D5 detached application-recovery and disposition integration remains unqualified, not silently marked complete. No hosted change or real customer data.

Next: integrate full B11D5 detached custody/restore restrictions before operational approval; F5 remains the distinct customer receipt recovery work. Do not activate customer uploads or promote the candidate.

## Final regression evidence

All 11 regression gates passed (163.23 seconds wall time).

| Command | Exit | Elapsed (ms) |
|---|---:|---:|
| `validate:epic-l-policy2-b11f4` | 0 | 24590 |
| `validate:epic-l-policy2-b11f1` | 0 | 19719 |
| `validate:epic-l-policy2-b11f2` | 0 | 15196 |
| `validate:epic-l-policy2-b11f3` | 0 | 16236 |
| `validate:epic-l-policy2-b11d2` | 0 | 31848 |
| `validate:epic-l-policy2-b11d4` | 0 | 1415 |
| `validate:epic-l-policy2-r3` | 0 | 1247 |
| `validate:registers` | 0 | 2678 |
| `validate:epic-l-policy2-architecture` | 0 | 5161 |
| `validate:theme-repository` | 0 | 1497 |
| `theme:check` | 0 | 42500 |

The combined C/D scanner and custody proof also passed independently in 41.129 seconds. No production activation or external mutation.
