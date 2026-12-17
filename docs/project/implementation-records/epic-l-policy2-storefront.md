# Epic L Policy 2.0 storefront reconciliation

## SF01 · Architecture decision

Local engineering only. The reconciliation branch resolved to fbaa5690a154bfc9406f0e301089b28806020ad4, five commits ahead of its tracking ref. Its parent 663f83a0e4333cbc5747b91914d1fffa8782116a contains F6 acceptance. Isolated worktree C:/rlcc-policy2-storefront, branch feat/epic-l-policy2-storefront. See [production roadmap](../epic-l-policy2-production-roadmap.md) and B11F1, F2, F3, F4A/B/C/D/D2, F5 and F6 records in this directory. Preserve the F1 route register, F6 local qualification, registration and support 2.2.0, warranty 1.1.0 and the separate synthetic registration payload 1.1.0.

Trade owns the layout, skip link, breadcrumbs, main-page H1 and global navigation. Keep page.rhino-service for the hub. Bind four task-specific JSON templates to one fixed task section, localized snippets and deferred page assets. Require the exact synthetic host, page handle and matching template. No merchant endpoint, switch, query parameter or design-mode bypass. On actual hosts only neutral Contact is available. The existing page.contact remains independent, with a heading correction in SF05. Never forward machine details through Contact. Keep the customer-service pattern script-free on Shopify. Any interactive hosted version requires a pattern review before release.

### Transport and trust boundary

Local proof uses only the existing loopback customer gateway. No proxy, application installation, DNS, provider or production endpoint is assumed. [Shopify app proxy authentication](https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies) documents stripping Cookie and Set-Cookie. Proxy signatures cannot preserve F4/F5 browser authority. Proposed B12A design for backend agreement is a dedicated same-site HTTPS customer API origin, with the site itself and every customer page staying in Shopify. Do not point relative /v1 calls at Shopify or expose the private service directly.

* Approve exact storefront and API origin pairs per environment. Deny unknown, missing and null write origins, arbitrary preview domains, redirects, query strings and unexpected method, path, size, fields or content type. Credentialed CORS with exact ACAO, Vary Origin and restricted preflight, never wildcard. Validate server-side Host, Origin, CSRF session binding, nonce and fresh action/hostname verification per attempt, rate limits and idempotency before processing. No synthetic test tokens in hosted operation. Authenticate gateway to private processor independently. No forwarding Shopify or employee credentials.
* Backend must agree a session bootstrap before hosted testing. The fixture sets cookies on page GET, which a separate API cannot do. Require explicit credentials on approved API fetches, distinct Secure HttpOnly SameSite Strict host-only session cookies, ephemeral claims and revocation checks. Confirm browser cookie behavior and theme connect policy on an approved same-site preview. Fail closed when cookies, origin or verification fail. No grant via account, receipt ID or navigation. No shared API change in this branch.
* Permit GET /v1/catalog and POST /v1/intake/{registration,support}. Keep exact immutable payload/key and obtain new verification on uncertain retry. Require completed receipt and exact target count. Never return bearer tokens. Use no-store responses and suppress referrers. Keep receipt and verification secrets out of URLs, analytics, web storage and logs. Audit third-party storefront scripts and session replay before private input. Keep form values in page memory only.
* F4 allows POST /v1/customer-evidence/{options,reserve}, GET /v1/customer-evidence/sample/{fixture} locally only and PUT /v1/customer-evidence/upload/{group}/{slot}. Initiating session (30 minutes), exact receipt, target version, purpose, manifest, time and digest must be rechecked server-side. Private quarantine only. No public originals, downloads, Files or staff grants. Keep F4B renewal limits, F4C independent inspection and F4D/D2 preservation without recovered authority.
* F5 allows POST /v1/customer-status/{read,begin,verify}. Initiator or exact status-only grant after independent proof. Generic begin, five-minute challenge, five attempts, rotate on redemption, ten-minute grant, deny replay, expiry, revocation and cross-receipt access. No evidence authority from recovery. Service errors preserve the committed request and show conservative retry or Contact. No customer or staff domain decisions in Liquid.

## SF02 · Route proposal

[data/epic-l-policy2-storefront-proposal.json](../../../data/epic-l-policy2-storefront-proposal.json) maps exact paths to templates. The pattern validator requires a localized preset. Limit it to one instance on pages and deny mismatched template/handle pairs. Use empty page bodies. The hub alone is proposed for the deferred mega-support-center and footer-model-support-center entries. Retain primary-contact, footer Contact, parts and homepage fallbacks. No changes to navigation-spec, global-navigation-ia, footer-support-resources, menus, redirects or layout. To promote, resolve dep-support-route, verify path ownership and page identities, obtain content and navigation approvals, update all three registers with preview evidence and revalidate before separate menu authorization. No inferred warranty or resource routes.

## SF03 · Registration, support and warranty

Moved the F2/F3 examples into native shared snippets. Historical tests and fixture now read the same Liquid. Labels, safety warnings and eligibility caveats use the existing English locale. Deferred scripts refuse non-loopback execution. Retain same-model separate machines, historical exceptions, optional dates, edit/review and immutable uncertain retry. Support keeps four distinct topics and optional model. Warranty fixes WARRANTY_DECISION for human review only. YES and UNSURE show the warning at selection, review and receipt. The service distinguishes hold from required review. No automatic denial, ownership proof, safety clearance or warranty decision.

## SF04 · Evidence and recovery

Native F4 render on the receipt replaces markup injection. Pass only task kind and use the existing private options/reserve/upload flow. Keep the button disabled until authorized options load. The receipt links to F5 without identifiers. Recovery uses hidden-until-bound POST forms to prevent GET leakage, with focus moved to the code or result. No real picker, external delivery, customer lookup, original read or status-to-write upgrade. Reuse the F5 synthetic delivery callback in tests only.

## SF05 · Candidate and reconciliation · 2026-12-17

**Inactive theme candidate d0232a998bf7c028c78ef29d26d8fb7e2f6f8bab. Operational status BLOCKED.** The accompanying [manifest](../../../data/epic-l-policy2-storefront-rc.json) binds the theme delta to Git blobs. This qualifies a local synthetic build only. No push, deployment, credentials, Shopify writes, real customers, policy or resource publication, external delivery, employee permissions or new service contracts.

Run npm run validate:epic-l-policy2-storefront from the worktree with project dependencies and Chromium installed. The offline npm cache lacked a locked package, so the isolated worktree used a copy of the existing dependency directory. No dependency or lockfile changes. The shared F6 driver exercises two renderers. The original fixture remains available. The new Playwright adapter substitutes the real local Trade theme HTML and assets after visiting the gateway for its real session cookies. It renders layout/theme.liquid, JSON template order, main-page, header and footer groups, breadcrumbs, Contact banner and form, settings, English locale and native service snippets via LiquidJS. It limits browser traffic to local assets, exact pages and allowed API verbs and paths. It substitutes Shopify drops, fonts, color operations, remote banner, contact form tag, menu data and inline CSP for local testing. Shopify platform code, external analytics and actual Contact submission are excluded. This cannot establish CDN behavior, real Shopify rendering fidelity, browser coverage or live performance.

### Results

| Check | Measured outcome |
| --- | --- |
| Route and activation checks | 5 candidates on 3 denied hosts plus 4 wrong assignments. No candidate links in global chrome. Contact retained. |
| Integrated test | 2/2 tests, 108,231 ms overall, 101,345 ms in the journey. Six destinations, 15 states at 1140, 768, 390 and 320 CSS px. 60 axe runs, zero violations or horizontal overflow. One H1 per page. |
| Keyboard and failure | Skip link, mobile drawer to Contact, 503 catalog retry, registration review/edit/return, challenge and recovered status focus. Committed intake loss and object-write interruption both recovered by exact retry. |
| Records | 2 distinct same-model registrations, 3 cases including 1 hold, 1 uncertain review and 1 warranty inquiry. 4 receipts, 2 groups, 3 digest-matched generated originals. No duplicate records or coverage determinations. |
| Privacy | 4 foreign reads refused. Foreign origin, queue, raw receipt, original access, replay, cross-receipt and recovered upload authority denied. One injected proof. Zero external requests, browser storage entries, file inputs or activations. |
| Regression | npm run validate:epic-l-policy2-b11f1 through b11f6 passed across the run. F6 repeated 45/45 viewport checks. G1 passed including six registration role denials, staff cookie isolation and denied receipt projection. R3 23/23, registers, repository hygiene, theme architecture, global navigation IA and static homepage performance passed. 32 governed routes, 8 menus, 89 items and 10 unresolved navigation dependencies remain. |

The first Contact audit exposed a missing H1 with main-page disabled. The existing form title now opts into H1 on page.contact while retaining its visual size and submission behavior. Other templates retain H2. Keep the disabled page body and check heading uniqueness after any editor changes. The first legacy evidence run missed the nested snippet because the renderer lacked a global request drop. Supplying that drop restored the custody test. A run overlapping status localization timed out while mixing preloaded markup and newer assets. Fresh F4, F5, F6 and SF05 passed. No scanner, processor, detached restore or hosted tests were repeated.

### Performance and open repository gates

Customer-only asset costs below are sums of individually gzipped files loaded per route. No service script is requested on inactive hosts. No new global script, stylesheet or third-party host.

| Page | Files | JS bytes | CSS bytes |
| --- | ---: | ---: | ---: |
| Hub | 1 | 0 | 620 |
| Registration | 5 | 4445 | 1746 |
| Support or warranty | 6 | 3798 | 2115 |
| Status | 3 | 1063 | 1490 |
| Contact | 0 | 0 | 0 |

* npm run theme:check failed the warning threshold. 677 files inspected, one UnusedAssign for machines at sections/rhino-g-catalog-navigation.liquid line 10. Reproduced on an archive of fbaa569. No SF offenses. The catalog file also has unrelated edits in the employee worktree.
* npm run validate:rhino-section-patterns still reports three baseline missing markers in rhino-g-catalog-directory, rhino-g-catalog-navigation and rhino-policy2-private-intake. The new task preset satisfies the customer-service pattern. Schema ID checks passed for the two customer sections and Contact.
* npm run validate:brand-performance fails both aggregate JS checks. The validator combines all rhino-*.js at gzip level 9, including scripts never loaded together. Same calculation on the baseline gave 17,340 bytes and the candidate gives 17,241 against 10,240. No thresholds relaxed. Resolve repository-wide debt with the theme owners before release. Hosted LCP, CLS, TBT and third-party effects remain unmeasured.

### Backend coordination and next action

Employee engineering advanced independently to d83d417 (G2A). A git merge-tree simulation with the candidate was clean. Neither branch was merged. G1 passed on the verified base. Recheck combined G2A and subsequent changes on integration. G2B registration and exact receipt review still need explicit owner permission. Keep B09C2 denials, independent G3 review, G4 notification/resources, G5 retention and G6 rehearsal on the employee track.

**Next action** is a B12A design review with backend engineering. Agree the isolated customer gateway origin, credentialed session bootstrap, CSRF and verification protocol, receipt projection, redaction, evidence limits, revocation and failure matrix. Record any new shared contract before coding. B12B/C require separate hosted/provider authorization, isolated test identity, abuse controls, scanner freshness and independent custody/recovery. A connected preview requires a new reviewed revision. Changing a hostname alone cannot enable this one.

### B12D unpublished preview plan

1. Obtain written scope for the exact store, isolated unpublished theme ID, preview pages, menu copies, access controls, duration, rollback owner and allowed mutations. Record current theme, menu, page and asset readbacks. Use a separate test store if page visibility or menu changes could affect customers. Never edit shared live objects.
2. Verify the candidate and manifest, reconcile current upstream changes, rerun all gates and record exceptions requiring owner resolution. Transfer only reviewed theme files under the authorized preview procedure. Compare remote readback to exact revisions. Confirm five neutral Contact-only states first, including wrong assignments, alternate views, theme editor and disabled JavaScript. Verify Contact form semantics without sending it.
3. Only after separate gateway and interactive-preview review, use the new approved synthetic build in an access-controlled same-site environment. Assign the five proposed handles and copied menus. Confirm direct paths, redirects, back, breadcrumbs, keyboard drawer, locale links, one H1, focus, zoom, screen reader announcements, forced colors and responsive reflow on Chromium, WebKit and Firefox. Check real apps, font and media layout. Record screenshots and redacted network traces.
4. Repeat F1–F6 checks with generated examples only. Verify origin, CSRF, token renewal, malformed and oversized requests, expiry, replay, revoke, interruptions, cross-browser isolation and no private leakage to caches, pixels or logs. Confirm staff isolation and correct routing with G6. Compare three cold mobile and desktop runs with the control and approved budgets. Stop on any unexpected delivery, capability, public exposure, live change or accessibility regression.
5. Remove preview bindings, revoke test sessions, restore saved preview state and verify live readbacks unchanged. Rehearse gateway denial and Contact rollback, preserve restricted evidence under the agreed test procedure, and record sign-off or defects. Require B12E hosted acceptance, B13 operational rehearsal and separate B14 owner authorization before any pilot.

All eight roadmap gates remain open. DECISION_PROVENANCE_UNRESOLVED needs exact customer artifacts under the existing decision receipt. POLICY_CUSTOMER_COPY_NOT_APPROVED needs versioned wording, effective date, prior purchase treatment and approved safety warning. COVERAGE_APPROVAL_PENDING includes the 31 classifications and applicable active products. RESOURCE_APPROVAL_PENDING includes nine revisions. SUPPORT_OPERATIONS_UNRESOLVED needs named staff, fallback and recovery. MANUFACTURER_HANDOFF_UNRESOLVED needs compatible handoff and escalation terms. PRIVACY_RETENTION_UNRESOLVED needs approved processors, durations, holds, rights and custody. M1_ACTIVATION_BLOCKED requires all mandatory PBIs, exact release evidence and final owner approval.
