# B09C-2 staff authorization and hosted proof preflight

The original preflight below documents the historical custom hostname. The Product Owner subsequently approved a replacement `workers.dev` origin. [Current B09C-2 preflight and rollout](epic-l-policy2-b09c2-workers-dev.md)

The approved permissions and reciprocal enrollment flow were exercised against isolated local D1. The hosted candidate remains inactive because the exact hostname and shared subscription headroom are unverified. The Product Owner’s conditional authorization covers Avery and Veronica as synthetic proof testers.

## Approved responsibilities

| Role | Implemented case access and authority |
| --- | --- |
| Avery | Personally assigned requests, including warranty inquiries, with ordinary case work, notes, and evidence. Workspace access administration is separately granted. Warranty execution remains blocked. |
| Veronica | Comprehensive support visibility and delegation, ordinary work and restricted evidence on her own assignments, and separately granted access approval and offboarding. |
| Kevin | Assigned work, technical support, active safety reviews, and closed or resolved cases referred by an authorized delegator. Reopening and safety dispositions require case evidence and Kevin’s verified decision authority. |
| Warehouse employees | Individually verified access to the parts queue and active technical and shipping backup requests, with ordinary work where personally assigned and authorized. Serious-safety fallback is a notification responsibility. The mailbox has no interactive permission. |

Kevin’s review expires within 24 hours and stops authorizing access after reopening. A later closure requires a new referral unless Kevin already has the relevant assignment. D1 checks current case scope, grant, binding version, and decision authority at commit. Delegation remains separate from decision authority. The local D1 tests cover excluded cases and evidence, protected safety state, repeated reviews, authorization revocation during a command, and signed reciprocal enrollment. The narrow-screen browser check covers the updated Avery, Veronica, and Kevin views and runs axe.

Run `npm run demo:epic-l-policy2-b09c2` and open `http://127.0.0.1:4189` for the synthetic fixture workspace. The command uses a dedicated directory. Avery can open the assigned warranty inquiry. Veronica can open that same inquiry and delegate it. Kevin’s technical and review view includes the safety case and excludes unrelated warranty and parts cases.

## Read-only preflight

| Check | Evidence or remaining dependency |
| --- | --- |
| Account | Wrangler identified `5730081da21c60a5171a41dc792371cd`. The previous Product Owner attestation records Workers Paid at US$5/month with renewal January 1, 2027. Current metered consumption requires dashboard evidence. |
| Zone and hostname | Public authoritative DNS is Nexcess at `dns928-1.nexcess.net` and `dns928-2.nexcess.net`. `rhino-staff-proof.thegemshop.com` returned NXDOMAIN for A, AAAA, and CNAME. An active Cloudflare zone in the authorized account, private record and Access conflicts, and the no-cost certificate path remain unverified. |
| Existing D1 and Workers | Wrangler listed three D1 databases. The B08 database `b9b9865d-d573-471e-9f6f-7a0ef3c57386` and quotation database `2a63307d-b07f-43f1-a6be-85418781fb6c` are separate. Active B08 deployment `f68f0f62-d92e-46fb-956f-84b4367b92ad` sends 100% of traffic to version `0e600400-f1fb-4aec-a650-75f0c0227165`. The candidate Worker and D1 database were absent. |
| Access and permissions | Wrangler reported Workers, routes, D1, zone read, and certificate scopes. Exact DNS and Access administrative permissions, Access policy conflicts, and available seats for the two approved individuals remain unverified. |

An active Cloudflare zone is required for a Worker Custom Domain. Nexcess delegation leaves open the possibility of an existing Business or Enterprise partial zone. Such a zone needs a compatible route and an authoritative record for this new hostname. A qualifying existing setup could leave the storefront migration independent. Confirm the exact supported path before treating the hostname as feasible. [Worker Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Partial DNS setup](https://developers.cloudflare.com/dns/zone-setups/partial-setup/) · [Universal SSL](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/)

The minimum dashboard evidence is the active zone’s account and setup type under Websites, an available hostname and included certificate path under DNS and SSL/TLS, the absence of a conflicting Access application under Zero Trust, and two available seats with scoped administrative rights. Under Billing and Workers & Pages usage, confirm remaining Workers requests and CPU, D1 reads, writes and storage against the proof envelope below. A sanitized yes/no confirmation with remaining allowances is sufficient. If the zone path is unavailable, continue local review or separately approve a hostname on an existing eligible zone. A protected `workers.dev` alternative would require a separate exception to the disabled endpoint requirement.

## Inactive proof candidate and rollout order

| Resource | Approved candidate |
| --- | --- |
| Worker | `rhino-policy2-staff-proof` |
| Origin | `https://rhino-staff-proof.thegemshop.com` |
| Access | `Rhino Policy 2.0 Staff Proof`, exact hostname across every path, own audience, two individual testers |
| D1 | `rhino-policy2-staff-proof-d1`, purpose `HOSTED_SYNTHETIC`, B09C-1 routing and B09C-2 authorization revisions |

1. After the gate clears, protect the exact origin with Access and confirm unauthorized denial on the workspace, assets, API, and enrollment paths. Keep the Worker inactive until those checks pass. Verify the returned issuer and audience for the dedicated application. Use 100 ms CPU, 50 subrequests, and disabled `workers.dev`, preview URLs and paid observability.
2. Verify account and new D1 ID before applying intake migrations 0001–0003 and staff migrations 0004–0007 in order. Generate reviewable synthetic SQL using `node scripts/prepare-epic-l-policy2-b09c2-seed.mjs <new-local-sql-file>`. The script runs the accepted intake pipeline in an empty temporary local dataset and exports policy, routing, receipts and append-only events. A fresh local import produced five receipts, four support cases, two registrations, four routing intents, and zero staff bindings. Apply it only to the empty migrated proof database and verify its purpose, authorization revision and zero staff bindings before enrollment. The export contains no signing key, receipt capability, or customer dataset.
3. Reserve two time-limited slots from the approved individual roster in restricted private configuration. `proofAddressDigest` derives the slot lookup from the approved address and a fresh Worker secret. The operator records only the role, opaque staff and individual-evidence references, digest, and expiry in D1. At the approved origin the Worker verifies a signed human assertion with exact issuer and audience, then records the stable subject in the proposed binding. The first approval is durable and cannot activate either binding on its own. The second completes the atomic reciprocal approval. Disable the enrollment routes and remove the roster-matching secret when complete.
4. After tester acceptance, collect sanitized CPU and elapsed samples, D1 reads and writes, storage, subrequests, and counts of authentication and authorization outcomes. On a material failure block Access first, make the Worker inactive, and preserve D1 history. A rollback may use only a version compatible with migration 0007 and the installed revision.

## One browser session per approved tester

Both testers use their ordinary browser at the protected `/proof/enrollment` page. Each signs in with their own approved individual account, selects **Enroll my approved sign-in**, then **Approve the other tester** after both have enrolled. Each waits for **Both independent approvals are complete**. No technical browser steps or security material are needed.

- **Veronica** opens **All requests**, assigns the warranty inquiry to Avery, and leaves the separate carrier case assigned elsewhere or unassigned. She checks that **Staff access** is available. Once Avery has saved the synthetic note, Veronica removes Avery’s note permission, checks the access history, and verifies that her own removal controls are unavailable. Last-administrator database protection is exercised with local fixtures.
- **Avery** opens **My assigned requests**, checks that only the assigned inquiry is visible, saves one synthetic private note, and checks the timeline after refresh. Avery verifies **Staff access** remains available. After Veronica removes the note permission, Avery refreshes the workspace while signed in and confirms that the request remains visible and adding a note is unavailable.

The hosted exercise still needs real Access sign-ins and measured results. Local controls cover denial for grantless signed principals, wrong audience, mismatched identity, concurrent revocation, replay, department scope, and restricted evidence. The original effective Shopify permission gap remains open.

## Cost and operating status

The proof planning envelope is 10,000 monthly Worker requests, 1 million CPU milliseconds at the configured ceiling, 10 million D1 rows read, 100,000 rows written, 0.1 GB stored, one additional database and two Access seats. Published Workers Paid inclusions are 10 million requests, 30 million CPU milliseconds, 25 billion D1 reads, 50 million D1 writes, 5 GB and 100,000 databases. The proof would add US$0 within verified shared allowances. The same usage at fully marginal Workers and D1 variable rates would be about US$0.21 per month, excluding any Access seats or database-count charge. The account-wide totals and hosted sample counts remain unmeasured for this candidate. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [Access plans](https://www.cloudflare.com/sase/products/access/)

External infrastructure mutations, hosted staff bindings, incremental spending, and production activations were all zero. R3-006 remains operationally blocked. R3-007 remains externally blocked pending verification of operational identities and their effective permissions. All eight readiness blockers remain active.

## Regression results

The established Policy 2.0 gates through B09C-1 and the B08B-3E Turnstile dummy-key browser checks passed. B09C-2 passed five D1 and signed-fixture tests, a narrow-screen browser journey with axe, successor schema validation, a fresh seed migration/import, and an inactive Wrangler dry run. The repository register checks and Theme Check also passed. Theme Check inspected 610 files. The scoped Git diff is clean. The independent admin report retains its two preexisting trailing-whitespace findings.
