# Epic L Policy 2.0 B11S3 — Application-authorized recovery after key rotation

## Scope

Baseline 581e0d234bf52f17b1a7696aa842407a725edb5f. The Product Owner requested B11S3 through Desktop Worker. This is local synthetic qualification only. Preserve the earlier B11C standalone and detached recovery paths and B11S1–S2 conformance. No actual staff grants, production keys, customer data, hosted resources or provider messages.

## Authority

The application recovery authority bridge uses the existing B09 createStaffProvider and local Access issuer/audience/public JWK. It verifies two independently signed synthetic human assertions, maps their stable subjects to current verified active staff bindings, and rejects identical human identities. The actual B11C job, PREPARED and APPROVED events, requester/approver grants, their binding and grant versions, job expiry, archive identity and original ciphertext digest are checked in one D1 query. It verifies the existing signed recovery order and the independent restriction register checkpoint against current authoritative data. The exact operation scope binds the archive, digest, catalog, historical key references and reserved recovery target. A hash of the authoritative evidence is compared at each boundary. No duplicated employee grants are seeded into the new Durable Object.

## Private recovery processing

The local ApplicationRecovery named RPC entrypoint invokes an isolated SQLite Durable Object; default fetch and DO fetch deny access. The existing protocol verifies HMAC transport, app/environment/audience, exact scope, nonce and time. Claim and nonce reservation use transactionSync. The three classified DO tables record workspace identity, single-use claims and nonce history. The same existing B11C signed recovery order is consumed before decryption; failure cannot proceed to a second target through the legacy path. A claimed operation remains pending or uncertain on failure. No automatic retry.

The rotated fixture catalog contains the old B11C wrapping key as READ_ONLY and its old signer as VERIFY_ONLY. The new version is active catalog metadata, but no new application archive is created under it in this batch. The recovery Worker has no private archive attestation key binding. The original B11C envelope signature and authenticated decryption are verified by the existing provider. Actual hosted key bindings and separate custody authorities are not demonstrated; the local source still holds the historical key.

The private receiver gets the opened document only via its configured service binding, checks target, digest and current authority, and holds bounded generated fixture content temporarily in memory. The RPC response contains only the document digest and target reference. The adapter traps the legacy local open interface for integrated recovery, then uses existing B11C snapshot validation, signed order and witness checks, and the original isolated D1/R2 restore engine. The actual restored target identity is selected before dispatch. The original RESTORED event remains governed by B11C's D1 commit trigger. Independent candidate validation remains on the established B11C path; there is no change to ordinary staff UI.

## Acceptance and boundaries

The initial local integration test passed: actual existing archive version b11c_kek_1, 340 records, 9 resources, one remaining quarantined object, one disposition, one revoked/superseded identity and one later hold applied; 8.046 seconds measured recovery. Three Durable Object claims: one confirmed and two uncertain (missing old key, current approver revoked after claim). One target only. Claims survive runtime restart. The initial Worker startup rejected non-handler module exports; fixed by making the constants internal before passing the test. Final results recorded separately after full scoped verification.

This is not atomic distributed authorization between D1 and Durable Objects. The adapter checks current D1 evidence before claim, after key preparation, before and after receiver acknowledgment, at each existing B11C recovery checkpoint and before returning. The receiver checks authority itself. The existing commit guard and inert restored target are additional boundaries, not a guarantee against every race. A revocation after a valid private read cannot undo that read; do not represent this local exercise as production confidentiality or distributed linearizability proof. A future implementation must establish the authoritative dispatch fence, independently witnessed catalog and key lifecycle, and governed recovery after account loss. No common framework repository or other application is changed.

## Next

B11S4: independent recovery custody, key catalog witnessing, role/deployment separation and emergency recovery. Also carry forward migration of archive creation and independent validation to the restricted provider, actual B09 operational identities and production dispatch fence. B11D realistic attachment formats and inspection remain subsequent. All eight readiness blockers and R3-009 operational block remain active.

## Final verification

All seven scoped validation commands passed. B11S3 final integration: 340 records, 9 resources, 1 restored quarantined object, 1 subsequent disposition, 1 revoked and replaced identity, 1 later hold, 8.072 seconds measured restoration, 3 durable claims, 1 confirmed, 2 uncertain, 1 target. B11S1: five tests; B11S2: one integration suite; B11C: four integration tests and one browser/accessibility test; R3: 23/23; register validation; Theme Check: 642 files, no offenses. The exact commands and final measurements are recorded in the progress artifact. No hosted resources, production keys or other application code were modified.
