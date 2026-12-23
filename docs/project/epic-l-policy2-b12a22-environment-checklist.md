# B12A22 | Environment acceptance checklist

**Hold. No host has been accepted.** All boxes are open. This checklist and the [65-field evidence register](../../data/epic-l-policy2-b12a22-entry.json) supplement the [Product Owner packet](epic-l-policy2-b12a21-sterile-decision.md). Neither authorizes a laboratory session. Complete the checks in order and record who verified each item, its date, artifact digest, result and expiration. Missing, stale, inconsistent or unverifiable evidence keeps the hold in place.

## A. Documentary screening before any activation

- [ ] **G02 capacity.** Identify the specific physical device and administrator. Obtain independently dated, signed capacity evidence under representative load. Demonstrate allocatable 4 vCPU and 8,192 MiB guest RAM with host and hypervisor headroom, plus sufficient disk, write and evidence capacity. Reconfirm before any later admission. No overcommit assumption or reduction in the guest allocation.
- [ ] **G02/G03 capability.** Identify the exact supported hypervisor, version, enabled management facilities, operator permissions and an independent control path capable of enforcing policy and isolation even after guest or supervisor failure. Include image provenance, Windows x64 guest build, clean image hash and reset plan.
- [ ] **G01/G06 ownership.** Complete all twelve role records with verified identity, signed appointment and public-key evidence. Review conflicts, delegated scope, independence, possession, validity, expiry and revocation. Require independent control of settlement review, permit issuance and completion witnessing, separate from the acting custodian. Check stop authority outside the tested tree and privacy independence. Do not infer identity from different labels or hashes. Record actual G07 engineering signatories separately if their authority is absent from these appointments.
- [ ] **G01 privacy.** Approve synthetic-only inputs, redaction, recipients, retention, investigation, access and destruction. Restrict reporting to allowed counts, times, outcomes and digests. Exclude credentials, raw payloads, cookies, proofs, tickets, private keys and storage identifiers. Specify review deadlines for quarantined evidence.
- [ ] **G02 exact inputs.** Verify the [pinned runtime inventory](../../data/epic-l-policy2-b12a21-entry.json), both source trees, both locks, transitive and native modules, all helpers, browser distribution and TLS tools. Require read-only exports and an independently controlled append-only evidence volume. The draft fixes RECON-05 as the backend baseline. Also bind the RECON-06 review artifacts and exact future probe revisions in the export inventory.
- [ ] **G03/G04/G06 plans.** Approve the external policy, internal canary topology, precise route map, observer, temporary trust fingerprints, clock bounds, stop, storage fence, disposition, recovery and rollback plans. Require no host mounts, clipboard, credentials, external uplink, gateway or Trade client. Specify each limit's enforcement and evidence source.

### Host finding

The RECON-06 observation of MottleShim recorded Windows 11 Pro x64 build 26300, 12 logical CPUs, 15.68 GiB total RAM and approximately 1.41 GiB available. That is about **6.59 GiB short** of the guest allocation alone. Total installed RAM does not demonstrate availability. Hypervisor presence was reported, Get-VM was unavailable and vmms was not found. A Sandbox executable does not establish a managed enclosure. Neither effective Hyper-V management nor equivalent isolation has been demonstrated. This is historical evidence, not a new host measurement. Require fresh evidence on a specifically proposed host. No alternate host is approved.

### Fixed proposal

| Resource | Unchanged constraint |
| --- | --- |
| Guest | One disposable isolated Windows x64 VM, 4 vCPU and 8 GiB RAM |
| Session | One serial UTC window up to 30 minutes including shutdown. No automatic extension or rerun |
| Processes and network | 64 tested processes including helpers, 8 local flows, one browser profile |
| Storage | 1 GiB synthetic writes, 100 MiB redacted evidence |
| Faults and stop | 60 seconds per fault probe and at most 2 seconds from trip to externally verified isolation |
| Retention | Proposed seven days for redacted evidence with separately governed incident holds |

## B. Authorization boundary

- [ ] Recompute every evidence hash against its actual artifact. Independently validate signatures, identity, authority, current key status, conflicts and time. Reconcile the 29 technical and planning fields and 36 roster fields. Preserve both authorization fields as null. A filled shape yields only `STRUCTURE_COMPLETE_UNVERIFIED`.
- [ ] Obtain a **separate written sterile-only decision** from the Product Owner and relevant specialists binding the final immutable manifest digest, exact device, inputs, approvals, people, UTC window, limits, permitted inert probes, evidence recipients and rollback. No substitutions. This decision cannot satisfy G07 or G08.

## C. Evidence to collect only under separate preliminary authorization

These are future acceptance criteria. No probe below was run in B12A22.

- [ ] **G02/G03.** Rehash the environment inside the isolated guest. Independently verify quota enforcement, default-deny IPv4/IPv6, DNS, proxy and TCP/UDP behavior, helpers, descendants, restart and existing connections using internal canaries only. Require a positive permitted local control, correlated external deny events and zero forbidden sink arrivals.
- [ ] **G04.** Use inert HTTPS responders only. Preserve logical HTTPS port 4443. Map api.rhino.test to 127.0.0.1:4443 and shop.rhino.test and sibling.rhino.test to one distinct approved loopback port in 49152–65535. Verify exact SNI, Origin, host routing and normal chain and hostname checks. Prove rejection of wrong-name, untrusted, unmapped and post-rollback requests. Temporary trust stays in the disposable browser boundary. No bypass or host trust change.
- [ ] **G05.** Independently correlate the sole original browser transaction after cookie selection and final serialization, before dispatch. Bind context, frame, initiator, operation, connection and private claim without exposing raw values. Reject ambiguous copies, unobserved sends and customer-controlled selectors. Measure unchanged preflights, pooling, cache and retries. Keep browser cookie, UI and focus observations independent of wire and private evidence. Only inert attribution controls belong in a preliminary session. All 47 real cases stay locked.
- [ ] **G06 supervision.** Require an external owner, authenticated monotonic progress and a non-extendable deadline. Test missed startup, silence, stalled runtime, invalid or duplicate progress, pulses past expiry, child, parent and observer death and denied egress. Independently time isolation of new and established channels, prove complete tree retirement, listener closure and zero private, wire and distinct slots. Require independent fail-closed escalation on loss of the supervisor.
- [ ] **G06 storage.** Independently seal all writers and the namespace from inventory through final readback. Prove that other processes, helpers, surviving handles, aliases, renames, replacement and restarts cannot change the D1/R2 target or inventory. Compare independently expected table, object and authority deltas. A path hash or local freeze alone cannot establish exclusion.
- [ ] **G06 disposition.** Bind run, case, tuple, snapshot, target and attempt. Require independent settlement, atomic first redemption, a separate fresh permit, durable attempt, same-fence recheck, authenticated action and actor, continuous object identity and an independent witness to the approved destruction outcome. Persist signed completion outside the target and verify it from a fresh process under the fence. Test loss before and after redemption, during removal and before readback. Signed path absence, orphaned custody, unknown actor or lost continuity requires incident retention without automatic retry.
- [ ] **Rollback.** On any failed check, evidence gap or limit, isolate immediately and retire the tree. Preserve unknown storage and journal under incident custody. Revoke lab keys, remove temporary trust and profile, demonstrate rejection, verify no residual listeners or processes and compare the host to its signed baseline. Retire only explicitly cleared resources under witnessed permission. Require signed closure or an incident record.

## D. Connected decisions remain separate

- [ ] Independently accept G01–G06, including actual client selection and joint review of all 39 methods and 47 pending predicates. Sterile results alone cannot establish connected outcomes.
- [ ] **G07** requires both engineering owners to sign one immutable expiring execution tuple covering all accepted evidence and final pins.
- [ ] **G08** requires separate explicit bounded Product Owner authorization for that exact tuple. No preparation record, preliminary approval or client decision grants it.
