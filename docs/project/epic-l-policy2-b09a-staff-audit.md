# B09A staff identity and least-privilege audit

The connected Rhino Lapidary Shopify app exposed its installation and scope list through two read-only Admin GraphQL queries. The scope list included Customers, Content, metaobjects, Files, and Apps access. It omitted `read_users`. Staff identities and effective human permissions therefore remain unverified through this connection. The Cloudflare account interface returned one membership and its Access list returned zero application records. Those results establish interface visibility. They supply no binding for a named business role or a staff workspace grant. The existing B08 proof has an independently recorded tester boundary. [Shopify app installation scopes](https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes) · [Shopify staff access requirements](https://shopify.dev/docs/api/admin-graphql/latest/objects/staffmember)

No customer records, secret values, contact destinations, or Product Owner registries were retrieved. The [machine-readable matrix](../../data/epic-l-policy2-b09a-staff-audit.json) keeps opaque references, source and evidence status, proposed permissions, scope, fallback, approval ownership, and offboarding requirements.

## Responsibility and permission view

| Role | Primary responsibility and fallback | Private workspace authority |
| --- | --- | --- |
| Avery and Veronica | Business coverage mapping for exact Product and Variant relationships | No case or safety grant established |
| Kevin | Technical review, primary safety notification, and separately evidenced safety disposition and reopening | Exact identity and decision evidence required for each authority |
| Warehouse | Department or group label for fallback notification and proposed custody responsibilities | Fallback receipt conveys no safety disposition, case reopen, export, or deletion grant |
| Stephanie | Failed-delivery oversight and fallback for ordinary contact failure | Recovery review and case scope await individual binding and approval |
| Assigned employees | Case-level responsibility where assigned | Active assignment governs reads and case work. Resolution requires owner confirmation and evidence |
| Designated staff mailbox | Shared notification destination | No interactive staff session or decision grant |
| Designated backups | Temporary scoped delegation during absence | Active delegate identity and specific backup mandate required |
| Shopify connected app and Cloudflare proof Worker | Separate application and infrastructure principals | No staff binding or case authority |

| Shopify permission category | Read-only audit result |
| --- | --- |
| Customers | Connected app has `read_customers` and `write_customers`. The audit read only scope metadata. |
| Content and metaobjects | Connected app has read/write scopes for Content, metaobjects, and definitions. |
| Forms and Flow | Effective staff and app privileges for these surfaces remain unverified. |
| Files | Connected app has `read_files` and `write_files`. |
| Export and deletion | Effective staff authority and scope remain unverified. |
| Apps | Connected app has `read_apps`. |
| Secrets and integration administration | Operational roles for app administration and secret management remain unverified. |

## Outstanding verification

An authorized administrator still needs to verify the employee sign-in bindings, record scoped approval evidence, and assess effective Shopify privileges for the listed surfaces. Verify shared delivery destinations and delegates through an approved private channel. Record Kevin's decision authority and the independent access and offboarding approvals separately. The Product Owner can confirm staffing and responsibilities in the [staff workspace worksheet](epic-l-policy2-staff-access-worksheet.md).

R3-007 remains externally blocked. B09A grants authority only to its isolated synthetic fixtures.
