# B12A21 | Product Owner decision on sterile qualification

**Pending. Recommend conditional approval of one preliminary lab session only.** Choose approve as bounded below, amend and resubmit, or defer. Approval takes effect only for a fully populated, countersigned manifest. No session, trust change or connected R4 trial is authorized by this document.

**Decision record** — Choice ___ · Product Owner name and signature ___ · UTC window ___ · manifest SHA-256 ___ · signed role roster and evidence recipients ___

## People and approvals

Every appointment is open. Record the person, signature and authority for each role in the roster. Require written concurrence before starting.

| Signatories | Approval and responsibility |
| --- | --- |
| Privacy owner and incident owner | G01 synthetic inputs, report allowlist, retention, investigation, access and final disposition |
| Test owner and enclosure administrator | G02–G04 image, runtime, routing, canaries, isolated trust, limits and rollback |
| External stop owner and trusted time owner | G03/G06 independent cutoff, clock source, drift tolerance and escalation. Stop owner must control the boundary outside the tested tree |
| Backend custodian and storefront engineering owner | G05/G06 fixed inert probes, fixture boundaries, exact exports and absence of application execution |
| Independent settlement reviewer, permit issuer and completion witness | G06 three distinct people and separately controlled test keys, independent of the acting custodian. Record public fingerprints, identity checks, validity, revocation checks and revocation authority |

## Proposed ceiling and environment

One disposable Windows x64 VM on an isolated laboratory control plane. No routed uplink, host mounts, clipboard, credentials, customer data or production endpoints. Use read-only verified inputs, fresh bounded synthetic storage and a separately controlled append-only evidence volume. Allow one serial session of **30 minutes**, including shutdown, 4 vCPU, 8 GiB RAM, 64 tested processes including helpers, 1 GiB fixture writes, 100 MiB evidence, 8 concurrent local flows and one browser profile. Cap each fault probe at 60 seconds. Require external isolation within 2 seconds of a trip. No extension or automatic rerun. Proposed redacted retention is seven days. Isolate uncertain evidence under a privacy-approved incident hold with a named review deadline.

Attach the exact OS build and image hash, hypervisor, policy, binary paths, source archives, both dependency locks, transitive/native modules, browser bundle, TLS tooling, trust fingerprints, canaries and time source to the manifest. Candidate pins are in the [register](../../data/epic-l-policy2-b12a21-entry.json). Use Node 24.14.1, Playwright 1.61.1 and full Chromium 149.0.7827.55 build 1228. Verify every hash inside the VM. Missing values or drift block start.

## Required evidence and stop rules

1. **G01–G03** sign the privacy scope and runtime inventory. Prove default denial for IPv4/IPv6, DNS, proxy, TCP/UDP, existing and new channels, helpers and restarts. Use only internal synthetic canaries. Correlate external deny logs with zero forbidden sink arrivals and a positive local control.
2. **G04** use inert HTTPS responders only. Logical port 4443 for all three names. Map only api.rhino.test to 127.0.0.1:4443 and shop.rhino.test plus sibling.rhino.test to one distinct preapproved ephemeral loopback port recorded before launch. Prove exact Origin, SNI, separation and normal chain and hostname validation. Require wrong-name, untrusted, unmapped and post-removal failures. Approve temporary trust only inside the disposable browser boundary. No bypass, wildcard or host trust change.
3. **G05** review all 39 methods and 47 cases on paper. Inert probes may assess original serialized request attribution after cookie selection and before dispatch. Require exclusive correlation and unchanged pooling, caching, preflights and retries. No gateway, Trade, customer selectors, client activation or connected variants.
4. **G06** supervise externally with authenticated monotonic progress and an absolute deadline. Test missed startup, silence, stall, duplicate/invalid progress, continued pulses past expiry, child, parent and observer death and denied egress. Require independent records of complete tree exit, zero open channels and terminal cutoff times.
5. **G06** use only disposable local D1/R2. Challenge the writer fence with separate processes, restarts, open handles, rename and replacement. Require zero unauthorized changes through readback. Log zero private, wire and distinct slots, sealed inventory, one redemption, fresh permit, one durable attempt, action identity, witnessed absence and signed completion reopened outside the target. Inject interruption around redemption, attempt, removal and readback. Preserve unknowns without retry. Prove actor and object continuity separately.

**Rollback** — On drift, missing evidence, limit, stop fault or unexpected traffic, fail closed immediately. Isolate channels, stop all descendants and seal writers externally. Preserve unresolved storage and journal under incident custody. Revoke lab keys, remove temporary trust and profile, verify trust rejection, ports and process exit, compare host baseline, then retire only cleared disposable resources under witnessed permission. Keep only authorized redacted counts, timing, digests, signatures and decisions. Exclude payloads, cookies, codes, private keys, tickets and raw storage identifiers. Require signed closure or an incident reference.

Client growth, section adoption, G07 joint signatures and G08 connected authorization remain separate decisions.
