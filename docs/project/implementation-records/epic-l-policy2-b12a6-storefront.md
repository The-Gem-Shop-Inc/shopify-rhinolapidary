# Epic L Policy 2.0 | B12A6 Trade client handoff

**Local synthetic qualification only.** Storefront branch `feat/epic-l-policy2-storefront` started clean at `68b1527c4e5f527701256c7fb28ff562b606ffec`. The [proposed contract v1.0.0](../../../data/epic-l-policy2-b12a-gateway.json) remains unchanged. The earlier inactive candidate `d0232a998bf7c028c78ef29d26d8fb7e2f6f8bab` and its manifest refer only to SF05. The new client changes theme files and has no release designation.

The supplied employee reference `537932ff0566af9ac8b42f640a56e840940080` does not resolve. The local branch and [B12A5 handoff](epic-l-policy2-b12a-storefront.md) identified `537932ff0566af9ac3c8b42f640a56e840940080`. The employee branch then advanced independently to `8c629e7d2051c2aac46bc9e5e45ccbbc22f0d416`. Its B12A-R1 review informed the dependencies below. Neither revision was merged or exercised.

## B12A6.1 | Native customer adapter

- Exact Trade preview origin `https://shop.rhino.test:4443` and exact API origin `https://api.rhino.test:4443` are fixed synthetic names. No merchant switch, URL override or live allowlist exists. Normal storefront hosts retain Contact. The original SF05 `customer.local` render and 127.0.0.1 browser fixture remain separate.
- On each task page, require an unchecked-by-default opt-in and explicit continue before any gateway request. This is local consent to temporary example processing. The closed v1.0.0 bootstrap accepts only an empty object. No audit record, identity verification, marketing permission or customer policy acceptance is inferred. Agree any auditable consent requirement and schema with the backend and privacy owners before connecting.
- Deferred Trade scripts use a restricted request function. Requests use credentialed HTTPS, exact methods and paths, no redirect, referrer or cache, and a fixed version header. The API sets a Secure, HttpOnly, host-only, SameSite Strict cookie. The page keeps CSRF in memory and generates a new 128-bit nonce and current millisecond timestamp per authenticated attempt. Verification and single-use enforcement remain server responsibilities. No upstream session IDs, storage keys, delivery values or employee privileges enter the storefront contract.
- Keep the reviewed submission and idempotency key unchanged on uncertain outcomes. Refresh attempt proof and transport headers. Evidence retries reuse the selected receipt, target, purpose and generated samples. No file chooser, public URL, real upload, admission, automated coverage or delivery. Retry state lasts only on the current page. Reload requires a reference or separate authorized recovery.
- Recovery challenge text comes from local copy. Clear the entered code on submission. After successful verification, bootstrap again before showing the matched result. Require changed CSRF and the same original absolute expiry. Expired, denied or ambiguous rotation clears the panel. End session removes visible data immediately and requires 204 to confirm revocation. A failed revoke explicitly leaves server state uncertain. A same-origin BroadcastChannel sends only an invalidation hint to active tabs. Suspended or unsupported tabs may miss it. Server authorization at every operation and commitment remains essential.

## B12A6.2 | Compatibility and backend work

The browser requires JSON bootstrap, never private page initialization. The standalone test uses a small HTTPS responder without the private processor. The broader regression uses the existing B12A synthetic gateway, whose internal F4/F5 HTML initialization, Maps and process locks remain fixture limitations. Its external deadline and denials cannot prove upstream atomicity or multi-instance safety. Synthetic contact, verification proof and sample generation must stay isolated from real intake.

| Backend review | Required successor behavior and joint acceptance |
| --- | --- |
| R1-01 and R1-02 | Authenticate a private service binding. Explicitly bootstrap an opaque server-held family. Atomically revoke its current generation, private F4/F5 rights, challenges, grants and reservations. Race revoke against commitment and retry after process restart. |
| R1-03 and R1-04 | Enforce shared time, nonce, rate, digest and idempotency limits. Verify once before custody claim, then atomically link initiating authority and receipt. Race independent workers, altered payloads, replay and invalid proof before a valid retry. |
| R1-05 | Rotate without extending the original server deadline. Reject obsolete credentials with fresh nonces. Limit recovered access to the exact receipt, status only, for at most ten minutes and within the family deadline. Preserve only independently established initiating rights. |
| R1-06 | Prove independent delivery verification, bounded challenge attempts, atomic consume and rotation, generic responses, timing and logging safeguards. Use approved fixtures only. |
| R1-07 | Version reservations and renewal. Bind immutable digests and reconcile interrupted object writes with database state. Require quarantine, inspection and separate custody and admission authority. Keep private storage inaccessible to browsers. |

**Next proposed batch** is backend-owned B12A-R2 for explicit sessions, trusted binding, durable replay control and verified intake. B12A-R3 covers recovery, delivery and custody. Await a reviewed versioned successor, including route, error, consent and rotation semantics, before adapting and qualifying connected local revisions together in B12A-R4. The B12A-R1 isolated model supplies no connected HTTP guarantee. B12B remains separately gated.

## B12A6.3 | Executable evidence

Use the repository dependencies, Chromium for Playwright and OpenSSL on PATH. Run from the storefront root. The first command isolates the client. The second includes that test and the full local synthetic journey.

```powershell
node --test --test-name-pattern="standalone client" scripts/test-epic-l-policy2-b12a6.mjs
npm run validate:epic-l-policy2-b12a6
```

The harness renders the Trade layout via the local LiquidJS fixture and maps test hosts to an ephemeral 127.0.0.1 HTTPS listener. Chromium accepts a temporary self-signed certificate inside the harness. This exercises browser fetch, preflight and cookies. Shopify rendering, real certificate trust, CDN and provider behavior, hosted origins, assistive technology and other browser engines remain unqualified.

| Test | Observed outcome |
| --- | --- |
| B12A6 final run | 2/2 passed in 60,640 ms. All 12 proposed routes, 30 distinct authenticated nonces including denial probes. No unexpected browser requests, page errors or Web Storage entries in the checks. |
| Standalone responder | No requests before consent. Rejected extended deadline, stale session and a 200 receipt with an extra staff field. Suppressed canary messages and 503 details. Unconfirmed revocation removed the form without claiming success. |
| Registration and evidence | Lost response after commitment, locked edit, same snapshot and key with new proof. Two additional concurrent attempts converged on the original receipt and two registrations. A generated PDF write was interrupted before the custody record. Identical reservation retry yielded one group, one record and one object matching the contract digest. |
| Support and warranty | Three receipts overall, two support cases including one safety hold and a warranty inquiry routed for review. |
| Isolation | A second browser context could not read the receipt before recovery. Wrong code cleared. Correct code rotated cookie and CSRF at the original deadline. Other receipt and evidence access denied. Old credentials after rotation and revoke returned 403 with fresh nonces. Other active tabs cleared on both transitions. Sibling origin retained Contact and failed CORS. Browser clock expiry cleared locally without a new request. |
| Keyboard, axe and width | Consent, uncertain registration, quarantine receipt, safety review, challenge, recovered status and revoked state at 1140, 768, 390 and 320 px. 28 checks, zero axe violations or horizontal overflow. Space, Enter and result focus exercised. |
| Earlier regression suites rerun locally | SF05 2/2 in 138,103 ms, 60 axe/overflow checks clean. B12A 81 checks including 53 expected failures or denials. B11F1–6 passed 9/9 including 45 F6 accessibility checks. B11G1 passed 1/1. Policy R3 passed 23/23. |
| Repository | Registers, theme architecture, storefront JS, global navigation IA (8 menus, 89 items), static homepage performance and repository hygiene passed. See separate failures below. |

## B12A6.4 | Release disposition

[Separate remediation proposal](../epic-l-policy2-b12a6-theme-remediation.md) covers one inherited Theme Check warning, three missing section markers and the aggregate JS gate. The client increased the aggregate by 2,751 bytes to 19,992 against 10,240. No unrelated section or threshold changed. Do not promote this tree. No hosted qualification, production resource, live Shopify change, real customer data or employee access was involved.

All eight blockers remain active as recorded in [B12A5](../../../data/epic-l-policy2-b12a-storefront-progress.json).

- `DECISION_PROVENANCE_UNRESOLVED`
- `POLICY_CUSTOMER_COPY_NOT_APPROVED`
- `COVERAGE_APPROVAL_PENDING`
- `RESOURCE_APPROVAL_PENDING`
- `SUPPORT_OPERATIONS_UNRESOLVED`
- `MANUFACTURER_HANDOFF_UNRESOLVED`
- `PRIVACY_RETENTION_UNRESOLVED`
- `M1_ACTIVATION_BLOCKED`

## Local revision inventory

| Commit | Scope |
| --- | --- |
| `0ca3328d67a5570cbcaa62b1250104d2cda92f0a` | Trade adapter, native consent and forms |
| `7154c3e1388f552f1bc19087a52ea51ba4405b91` | Independent harness and command |
| `f0dc3388202c6330811cf2d2bf9c7dcaf1de4bf0` | Twelve-route synthetic journey |
| `7ab51eb413cbf293ef4f13772afcda7e3b1d0b1b` | Cross-tab invalidation and final theme code |
| `01c6657dfb426571ef62d513fb18bb7a37d5fd2b` | Final tested tree including rotated-tab and extra-field assertions |

Changed paths including the documentation commit follow.

```text
assets/rhino-customer-evidence.js
assets/rhino-customer-gateway.js
assets/rhino-customer-registration.css
assets/rhino-customer-registration.js
assets/rhino-customer-status.js
assets/rhino-customer-support.js
docs/project/epic-l-policy2-b12a6-theme-remediation.md
docs/project/implementation-records/epic-l-policy2-b12a6-storefront.md
locales/en.default.json
package.json
scripts/lib/epic-l-policy2/b12a6-trade.mjs
scripts/test-epic-l-policy2-b12a6.mjs
sections/rhino-customer-service.liquid
sections/rhino-service-task.liquid
snippets/rhino-customer-evidence.liquid
snippets/rhino-customer-registration.liquid
snippets/rhino-customer-status.liquid
snippets/rhino-customer-support.liquid
snippets/rhino-service-panel.liquid
```
