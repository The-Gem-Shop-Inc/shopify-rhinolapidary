# Epic L Policy 2.0 B11S2 — Local workerd custody coordination

## Scope

B11S1 baseline d4e8d12bec248f03f44156be6882f2350be523aa. The Product Owner requested continuation and a generalized security framework across applications. This batch keeps Rhino independent and extracts a reusable synchronous transaction adapter seam; no shared repository, external application or production infrastructure is modified.

## Implementation

- local-coordinator.mjs exposes createSqlCoordinator for the same authorization state machine used by Node SQLite and workerd SQLite. The existing local wrapper and fixture database isolation checks remain.
- workerd-custody.mjs defines a SQLite-backed CustodyCoordinator Durable Object and named CustodyService and FixtureControl Worker entrypoints. Default HTTP and Durable Object fetch return 404. The synthetic fixture requires explicit local mode. No deploy configuration is supplied. The conformance harness exists only inside the test.
- The Durable Object owns a single named coordinator, initializes the same four classified tables and seeds synthetic grants only on first creation. transactionSync fences claim, nonce consumption, current grant versions, expiry, cryptographic operation and completion. An asynchronous lookup occurs after durable claim, and execution rechecks current authority after lookup. A pending/uncertain claim is not repeated.
- The caller supplies independently signed, scope-bound synthetic human assertions; separate public trust anchors verify human evidence and fixture revocation. Transport HMAC is independently checked. This is not a real staff identity provider. No actual B09 authority or B11C approval is connected.
- Runtime key bindings are local generated values. A local service-binding barrier simulates asynchronous secret retrieval to test concurrent revocation. Actual Secrets Store behavior and separate key authority are not verified. The worker and coordinator hold both wrapping and archive signing capabilities within the same local trust boundary.
- The existing B11C envelope format and crypto implementation are retained. Rotation is tested by restarting with a new trusted catalog and historical key versions; old keys remain read-only, retired signers verify-only. The catalog is not yet independently witnessed or protected against administrator rollback.
- Opening an archive requires the exact configured synthetic target reference and returns only a digest and restored:false. No plaintext response or restoration activation occurs. Actual isolated D1/R2 restore integration is B11S3.

## Acceptance

The test uses actual local Miniflare/workerd with a named RPC service binding and SQLite Durable Object persistence, not a mock coordinator. The test creates generated keys and fixtures only, starts and disposes the runtime multiple times, and removes its temporary persistence directory. It verifies five direct HTTP probes, forged identity and transport rejection, cross-application scope rejection, independent approval, concurrent claim exclusivity, durable replay protection, stale catalog rejection, historical decryption, retired-key denial, missing-key uncertainty, no retry after restart, new key compatibility, signed monotonic fixture revocation, revocation persistence and a revocation race after PENDING during asynchronous key retrieval. The final race leaves no result digest and no plaintext returned.

## Custody inventory and platform qualification

The temporary Durable Object contains the same four tables and fields already classified in data/epic-l-policy2-b11s-custody-contract.json. No application migration or new production data class is introduced. The isolated storage location and ephemeral key binding lifecycle are described by the B11S2 progress artifact. A separate schema inventory will be required when integrating a real authority.

Platform reference: https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/ and https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ (checked December 11, 2026). Local workerd compatibility is tested; hosted identity, storage quotas, runtime cost, availability, administrative compromise resistance and secrets management are not established.

## Next

B11S3 should integrate verified B09 identities and exact B11C jobs, holds, approvals and witness state, rather than using these fixture grants as real authority. Route opened documents directly to verified isolated recovery targets and prove actual restore after rotation. B11S4 retains independent recovery/witness and deployment authority qualification. Generalized security library extraction is a separate cross-project design effort; share contracts and conformance tests, not keys, business policies or live authority. All eight readiness blockers remain active. R3-009 remains blocked. No hosted or production mutation is authorized.

## Regression results

All six scoped validation commands passed, recorded in the progress artifact. B11S1: five tests; B11S2: one workerd integration suite; B11C: four integration tests and one browser/accessibility test; R3: 23/23; register validation; Theme Check: 641 files with no offenses. No dependency version changed. Production RPC size and resource limits, authoritative catalog rollback resistance and separate key deployment still require qualification.
