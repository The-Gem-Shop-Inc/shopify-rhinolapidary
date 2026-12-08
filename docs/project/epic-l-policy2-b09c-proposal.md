# Proposed isolated B09C hosted staff proof

The current approved synthetic origin is `https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev`. The B09C-2 authorization and subsequent hostname approval supersede the origin, tester roster, and permission assumptions in the historical B09C-1 proposal below. [Current B09C-2 preflight and rollout](implementation-records/epic-l-policy2-b09c2-workers-dev.md)

B09C-1 prepares the candidate and tests the responsibilities model locally. A separate approval is required for the following resources on Cloudflare account 5730081da21c60a5171a41dc792371cd.

| Resource | Proposed name or boundary |
| --- | --- |
| One Worker | rhino-policy2-staff-proof, with workers.dev and preview URLs disabled |
| One custom hostname | https://staff-proof.rhinolapidary.com, contingent on confirming the active zone, hostname availability, and approval of this mapping |
| One Access application | Rhino Policy 2.0 Staff Proof, protecting the exact hostname on every path, with its own audience and deny-by-default policy for individually verified synthetic testers |
| One D1 database | rhino-policy2-staff-proof-d1, bound only as STAFF_DB with purpose HOSTED_SYNTHETIC and the exact B09C-1 policy revision |

The Access application, reusable tester Allow policy, and custom hostname mapping are part of the requested approval. Cloudflare creates DNS and certificates for the custom hostname. Enable independent MFA and require app-level verification of issuer, audience, signature, and individual binding. Keep Worker observability off initially. Use the proof-only 100 ms CPU and 50 subrequest limits. [Access configuration](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) · [Worker Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

## Enrollment and testing

1. Use two independently verified people for the minimum hosted proof. One acts as the Avery-equivalent access administrator and the other as the Veronica-equivalent access administrator and case delegator. Two testers can demonstrate reciprocal approval, self-approval denial, separate case grants, and revocation while a session remains valid. A third individually verified tester is proposed for a separate technical or departmental role. A fourth is needed only if Kevin and a Warehouse employee must both be exercised with real Access sessions while both administrators remain active. The full employee roster is unnecessary.
2. Prepare the isolated D1 with intake migrations 0001–0003 and staff migrations 0004–0006. Install the reviewed policy, verify the database purpose and revision, and import only approved synthetic receipts and routing history. The new proof uses its own dataset. Leave the existing B08 Worker, database, Queue, Turnstile, Access policy, and quotation resources as they are.
3. The approved provisioning operator captures verified issuer and subject at the protected sign-in boundary and stages individual proof bindings with approved role proposals. Verify that each tester controls an individual company or Gmail account. A signed email claim alone is insufficient. Use the one-time reciprocal approval procedure against this exact proof database. Each approval references separately recorded consent, and both approvals commit together. Remove the operator's temporary provisioning privilege when complete. The ordinary access registry cannot bootstrap or elevate an administrator.
4. After scope approval, package the inactive candidate with the exact proof resource identities, set the hosted synthetic mode and revision, and protect the origin with Access before opening it. Test self-approval denial, wrong audience and unbound denial, live revocation, last-administrator protection, and responsibility scope. Record identities, measured usage, and results. Keep synthetic enrollment handling within an approved protected operator ceremony.
5. For rollback, remove or block access to the proof hostname first, preserve the proof database and append-only audit evidence, and make the proof Worker inactive. Resume only from a version compatible with migration 0006. Retain the Access deny boundary and avoid rolling back database data as part of a Worker rollback. [Cloudflare rollback limits](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

Replacement of an administrator, including offboarding the sole routine offboarding administrator, needs a separate approved handoff. The reciprocal proof approval cannot be reused and there is no self-removal exception.

## Cost estimate

The existing Workers Paid subscription has a $5 per account monthly base and includes 10 million Worker requests, 30 million CPU milliseconds, 25 billion D1 rows read, 50 million rows written, and 5 GB of D1 storage. A proof scenario of 10,000 monthly requests at up to 100 ms each, 10 million D1 reads, 100,000 writes, and 0.1 GB storage would use about 1 million CPU milliseconds and fit within the published allowances from an otherwise empty account. Estimated incremental Workers and D1 cost is **$0 with sufficient shared headroom**. At fully marginal usage rates the scenario is about **$0.21 per month**, plus $0.10 if the database count itself exceeds its separate allowance. This excludes Access seat charges. Confirm actual shared Workers, D1, and Access headroom at the approval gate. The proposed small roster fits the published free Access offer if existing seat capacity permits. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [Access plans](https://www.cloudflare.com/sase/products/access/)

## Remaining decisions

- Confirm the proposed production Department Requests boundaries for individually enrolled Warehouse employees. The local proof shows parts requests and active Warehouse technical or shipping fallback. Serious safety fallback is a delivery intent only.
- Confirm the proof hostname and the individual testers and backup operator. The approved provisioning operator captures technical identity evidence through verified sign-in.
- Approve the exact isolated Worker, hostname mapping, Access application and policy, and D1 plan after the headroom check.

Warehouse's mailbox is confirmed as a notification destination. The shared sign-in is excluded from interactive access, assignment, grants, and decisions. The actual staff enrollment and effective Shopify permission verification remain external dependencies. [Business responsibility contract](../../data/epic-l-policy2-b09c1-staff-responsibilities.json)
