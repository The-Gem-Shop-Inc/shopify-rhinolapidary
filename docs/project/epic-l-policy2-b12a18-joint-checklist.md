# B12A18 | Joint entry review

**No execution authority.** Use the [review packet](../../data/epic-l-policy2-b12a18-joint-review.json) and [detached results](implementation-records/epic-l-policy2-b12a18-storefront.md) alongside the [B12A13 case plan](epic-l-policy2-b12a13-connected-plan.md). Keep the 39 method assignments, 12 groups and 47 variants. The [B12A17 checklist](epic-l-policy2-b12a17-joint-checklist.md) remains applicable except for the superseded slot and arm design and the new detached evidence. All entry gates are pending.

## Proposed inputs for source review only

| Component | Pin or disposition |
| --- | --- |
| Accepted storefront | `a7eac69ceddc859cadabfc72ba0250beb59c439c` |
| Backend | `309a39287e22c71eddecebb91f1e13855efd7f3a` |
| Transport SHA-256 | `9e11dd90ee3613fdc68ddec29a412d7e283098dbfa19ecf7ea11a18a8120849b` |
| Contract 1.2.0 SHA-256 | `b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e` |
| Node 24.14.1 SHA-256 | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| Original locked runner and cases | `c444af279cec3a987ca8f9ee363383b1e93c7d8f`, unchanged |
| Revised [controls](../../scripts/lib/epic-l-policy2/r4c-review/b12a18-controls.mjs) | `0c010785c58fdb77b6721cf99f139fc7f5d670a7`, unconditionally locked |
| [Stop and settlement](../../scripts/lib/epic-l-policy2/r4c-review/b12a18-stop.mjs) | `0c43bc152768ba0d93cc4cc2e0dc36e583d1d531`, unconditionally locked |
| Current evidence packet | `31ece25216e5f0798340b17b87f51dc108df6d12` |
| Historical packet | `7753092a025b3dea3e41e1ac8ea6f99ca67723f5` |
| Client selection | Pending. Isolated `e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1` requires identity and growth approval |
| K/J | `fb2d0d562a7e139912a9fc49ce157240c9ae062e` excluded |

Do not launch either draft, unlock the old runner or pair the detached transport mode with a browser. A future approved successor must bind the private service and transport exclusively to the custodian. Authenticate and restrict every IPC peer. No raw cookie, nonce, payload, proof, recovery secret, private row, key, target digest or fault control may flow into a report. The runner uses opaque case handles. No customer-controlled fault selector.

## Privileged observation proposal

1. The test and custody owners must approve an observer independently of the browser page, client code and server under test. It must prove sole control of the disposable browser, context, tab, top-level frame, initiator, expected action, operation and peer connection. Enforce the pinned case schedule outside the request. Exclude unrelated tabs, workers, redirects, service workers, copied requests and competing attempts during selection.
2. Reserve one bounded pause before initiating the real action. A trusted browser-network observer must be able to hold the **original** request after final cookie selection and body serialization but before dispatch. Establish exact HTTPS origin, method, path, operation, sender, connection and clock. Prove that its view gives the true bytes, especially for recovery confirmation and evidence. A passive event arriving after admission is too late. A cookie jar lookup before request assembly is insufficient. No replacement fetch, TLS proxy, new header, URL flag, scripted body rewrite or response fulfillment.
3. Derive the ticket inside the trusted boundary. Use the exact 32 lowercase hex nonce, integer millisecond header value, ordinary path, SHA-256 of raw body bytes including empty bodies and SHA-256 of the **cookie value alone** encoded as UTF-8, excluding the cookie name and delimiters. Only genuinely credential-free operations use null. Every currently scheduled hold requires a credential. For bootstrap restrict selection to ROTATION_CONFIRM bound independently to the expected challenge and original verification nonce. Reject unexpected clocks, ambiguous copies and unavailable fields.
4. Drain prior slots under a bounded wait. Privately call `armFault(route,phase,{nonce,credentialDigest,bodySha256,path,stamp})` and resume the original request once without edits. Correlate the validated private claim and response with the same observed connection and delivery. Destroy ephemeral observation material after use. A failed or ambiguous match, cancelled arm, changed request, unexpected early dispatch, stop signal or expired deadline requires immediate cutoff and incident retention. No fallback to route-only correlation.
5. The candidate binds an envelope and local slot. It cannot independently distinguish identical simultaneous network copies or prove a tab's identity. Independently establish that observation preserves ordinary preflight, caching, socket pooling and retransmission behavior. If the chosen instrumentation changes those properties, leave the affected variant unqualified. Record uncontrolled retransmission as UNOBSERVED unless measured. Separate the controlled two-connection check. Each accepted and denied delivery requires independent admission and domain witnesses.
6. Observe the actual server terminal event, browser header reception, cookie installation or removal, completed or interrupted body and UI independently. A Node response callback does not establish Chromium cookie state. Require the exact localized notice, focus, no stale repaint and separately verified private state. An empty 204 allows BEFORE_HEADERS only. The review clock permits 10 s for an arm and 5 s for a hold. Stop on observation gaps, without extending either deadline.

## Case trace

The machine packet preserves each original variant label and UNEXECUTED state. The controls schedule covers nine browser holds within C05–C08. The additional C09 hold is a controlled catalog probe within the existing concurrency variant. No browser case is added. The archived runner still names R4B and the historical cases use substring checks. Those sources are retained for traceability only. Require the full localized ended or uncertain notice, focus, private state and cookie evidence for every applicable exit including C09 and C12. Substring matches are inadmissible. The following obligations also apply to the original acceptance cases.

| Group | Count | Required witness |
| --- | ---: | --- |
| C01 | 4 | Unrelated origin, inactive Contact fallback, no JS and keyboard opt-in without early requests |
| C02 | 3 | Cold and warm preflights, exact envelopes, forbidden inputs never producing privileged controls |
| C03 | 3 | Original deadline, monotonic denial after rollback and restart |
| C04 | 8 | Exact targets, privacy, safety and warranty, commitment barriers and immutable retries |
| C05 | 3 | BEFORE_HEADERS pooled loss, two independent connections, AFTER_PREFIX truncation and one durable effect |
| C06 | 4 | Exclusive bootstrap ticket for bound confirmation, stale denial, recovery limits and no receipt enumeration |
| C07 | 2 | Revoke-first private barrier, rotation-first verify hold, independent peer denial, current revoke, exact confirmation |
| C08 | 7 | Verify and confirmation loss, cookie installation order, delayed rotation/revoke, freeze and unavailable signals |
| C09 | 3 | Explicit revoke after ordinary exhaustion, perimeter denial, eight distinct slots and last-byte freeze with zero new effects |
| C10 | 4 | Interrupted upload, obsolete version, partial write and orphan reconciliation under independent custody |
| C11 | 2 | Unrelated receipt and recovered evidence denial |
| C12 | 4 | Exact notices, keyboard, focus, route budgets and accessibility at 1140, 768, 390 and 320 px |

### C09 ordering for source review

Start with an idle transport. An independently supervised private barrier must keep a synthetic catalog dispatch alive through the timeout and actual server terminal event. Require 1 active, 0 wire and 1 outstanding. Only this controlled probe sequence allows arming alongside that known survivor. The custodian prepares a second ordinary catalog request, binds its exact five fields using the same privileged interface and observes its original connection. Hold before headers. Six other requests under separate private barriers must bring the counts to 7/7/8. Require a ninth 403, one additional perimeter denial and no private invocation or durable admission. After SEND and observed settlement require 7/6/7, one successful fresh request and a return to 7/6/7. Release the private barriers, drain to zero and reconcile every admission. All deadlines and emergency cutoffs still apply.

Observe the browser's current revoke before freezing. Then establish an independently valid synthetic request with its last byte withheld. Freeze at 1/1/1, finish only that probe and require 503, zero new private effects and continued refusal on existing connections. This ordering avoids testing with an already revoked credential or trying to revoke after irreversible cutoff. The barriers, observer and admission witnesses are design requirements. Neither detached success nor static source checks implement these controls in a connected environment.

## Entry checklist and disposition

- **G01 Privacy owner** must independently approve disposable identities, generated evidence, local checkbox, trusted observation, data minimization, incident retention and destruction. Durable production consent remains unresolved.
- **G02 Test owner** must verify exact OS, Node, Chromium, Playwright, TLS binaries, dependencies, immutable exports and digests in the final enclosure.
- **G03 Test and stop owners** must demonstrate OS default-deny containment for the full process tree, blocked external resolution and bypass paths, isolated internal canaries with zero sink traffic, and an independent cutoff of new and established channels. No real external test destinations.
- **G04 Test owner** must prequalify separate listeners. Keep API at 127.0.0.1 port 4443 and Trade on an approved distinct loopback port. Map only api.rhino.test to API and shop.rhino.test and sibling.rhino.test to Trade. Retain HTTPS origins on logical port 4443. Require normal hostname and chain trust in the disposable environment, wrong-name and untrusted negatives and verified trust removal. The disconnected browser harness uses its own test doubles and trust bypass.
- **G05 Joint engineering** must obtain the client decision, review the final observer, runner, private fault schedule, all 39 inherited methods and their variant-specific witnesses, then pin successor sources. Require authenticated clocks and actual native Trade navigation. Preserve historical sources and avoid launching the review drafts.
- **G06 Custodian, independent reviewer and stop owner** must agree on incident ownership, separate reviewer key enrollment, authenticated scope, key revocation and trusted time. Provide an external default-deny lease outside all tested process trees, authenticated monotonic progress, non-extendable deadlines and independent stop for event-loop stalls, process death or egress. Freeze and drain private, wire and distinct slots to zero, include socket closure and private barriers, then seal listeners and writers. Resolve partial startup or stop refusal under incident custody. Never infer rollback from abort.
- **G06 Settlement** requires an exclusive write fence over actual D1 and R2, full independent final state and prior-state delta, positive and negative case predicates, exact target and object effects and renewal history. Bind sealed revision and digest to the approved run, variant, tuple and key. Require durable first redemption across restart and alternate receipts, crash reconciliation and trusted storage. A separate authenticated disposition permit must precede destruction. Under the same fence recheck the final digest, key, freshness, quiescence and permit immediately before disposal. Verify destruction before closing the ledger. On ambiguity preserve the incident. Never substitute SQLite review success.
- **G07 Both engineering owners** must sign a complete immutable tuple with the above evidence and named test, custody, reviewer, privacy and stop roles. All missing pins remain null.
- **G08 Product Owner** must explicitly authorize a bounded connected trial after G01–G07. A client growth approval has no execution effect.

RHINO-JS 2.0.0, the independent hosted qualification requirement, outstanding theme gates and all eight operational readiness blockers continue.
