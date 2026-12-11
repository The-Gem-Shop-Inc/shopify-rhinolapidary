# Epic L Policy 2.0 B11S — Security hardening and custody conformance

## Scope and provenance

The Product Owner approved decisions A–G on December 11, 2026, authorizing business direction, package remediation and local security engineering. See the successor decision record. Exact legal durations, processor approval, production grants, actual attachment admission and all eight readiness blockers remain unresolved. R3-009 remains operationally blocked. This batch does not activate any hosted service or create production keys.

## FileCaboNet reference

The December 11 handoff assesses local revision fd1fd26f188a7e99c98bbd1c223c91dd3160b928 on feat/authentication-robustness-b01 in The-Gem-Shop-Inc/cloudflare-filecabonet-oauth. The reference branch was not published at the inspected baseline; reported historical test counts were not independently rerun. Its relevant candidates are internal-request.ts, nonce-replay.ts, operation.ts, recovery-authorization.ts, connection-reservation.ts, connection-exchange-start.ts, connection-dispatch.ts and connection-completion.ts under workers/qbo-token-coordinator/src. The diagram on page 9 separates the application, private authorization coordinator, cryptographic custody and independent recovery witness; page 12 identifies common control-plane and deployment risks. Adopt the patterns, not the source or a shared runtime. No FileCaboNet files or credentials were accessed or changed by this implementation. Actual source qualification and shared library release governance are deferred.

## Dependency remediation

The branch audit identified GHSA-37g9-w4hg-h9qr (ws automatic pong memory-exhaustion denial of service), reported as three high findings via ws, Miniflare and Wrangler. The original default-branch GitHub warning is not a branch-specific inventory. Pin Wrangler 4.173.1 (from 4.155.0), resolving Miniflare 5.20261208.1, ws 8.23.1 and workerd 1.20261208.1. Full and runtime-only npm audits returned zero; isolated locked installation passed. All 32 historical validation commands passed, including Theme Check (639 files, no offenses). The exact commands and audit summary are recorded in data/epic-l-policy2-b11s-dependency-review.json. The update uses npm's compatible fix, without a forced audit fix. Transitive package count increased. The install emits a node-domexception deprecation warning. No production deployment occurred.

## Local custody conformance

The existing B11C archive format and archive service are preserved. The new independent local fixture uses strict canonical scope claims, HMAC-SHA256 transport authentication, a fixed Rhino application/environment/audience, 30-second transport timestamp tolerance, and a five-minute maximum permit. Human approval is distinct from service authentication. A trusted injected synthetic identity verifier binds two different canonical principal references to the exact scope and authority stage; caller assertions alone cannot authorize an operation. SQLite transactions reserve the nonce and permit before key access, and recheck current grant versions, expiry and active status under a writer fence around a bounded synchronous cryptographic operation. A failed or ambiguous claim remains pending/uncertain rather than being repeated. This is a fixture, not a production identity verifier, general revocation authority, or Durable Object deployment.

The provider accepts an immutable trusted catalog of explicit version references and allowlisted synthetic binding names. It supports strings and Secrets Store-style get() bindings. It retains AES-256-GCM envelope encryption and independent Ed25519 archive attestation format compatibility. Old wrapping keys can be read-only and old signers verify-only; disabled versions cannot operate. The provider verifies the signed archive before retrieving its wrapping key. Invalid keys, altered payloads and missing bindings fail closed. The private local test harness uses generated fixture content only; a hosted open operation must deliver directly to a verified isolated recovery target. Key buffers are cleared where practical; JavaScript and runtime-managed keys do not provide guaranteed memory erasure. The wrapping and attestation binding sets are distinct, but the local provider runs in one process: independent deployment authority is not demonstrated.

The standalone fixture database is isolated from B11C data, rejects unrelated databases, and has a separate exact table and field inventory. It is temporary, not a competing application ledger or source of real grants. No real keys or customer data are persisted. The current application still uses its accepted B11C synthetic authority and witness; no production integration is implied.

## Cloudflare custody recommendation

Current platform references (reviewed December 11, 2026):
- https://developers.cloudflare.com/secrets-store/
- https://developers.cloudflare.com/secrets-store/manage-secrets/
- https://developers.cloudflare.com/secrets-store/integrations/workers/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
- https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/

Cloudflare Worker secrets and Secrets Store are candidates for primary runtime key material. Secrets Store remains open beta; documented quota is 100 production secrets per account. A stored value cannot be retrieved through ordinary management API/dashboard, but a Worker with the binding can use it. This is not an HSM or complete KMS. Use distinct versioned wrapping and attestation authorities, separate service identities and application-specific Access audiences. The intake, notifications and ordinary staff Workers receive no unrestricted key bindings. Private service bindings constrain routing, not human authority. The future coordinator must atomically fence current grants and exact claims; a preflight check alone is insufficient. Independently preserve recovery wrapping material, public trust anchors and monotonic witnessed restrictions outside the ordinary Cloudflare application failure domain. Rotation, compromised-key disablement, historical reads and destruction require governed catalog changes; the local tests demonstrate version compatibility, not actual rewrapping or production recovery after account loss. If deployment administrator compromise is in scope, consider independently administered external KMS/HSM or separate control plane; a private Worker under the same administrator is not independent custody.

## Next implementation boundary

Qualify the provider in local workerd with private bindings; design an independent Rhino coordinator using verified B09 identities and current B11C approval, hold and witness evidence; establish authoritative atomic reservation/dispatch and revocation fencing rather than copying fixture grants into production. Connect archive operations through a restricted provider and verify real B11C snapshot restoration after rotation. Keep FileCaboNet code and credentials separate. No new hosted resources, actual key generation/import, customer exports, operational deletions or production activation are authorized.

Run npm run validate:epic-l-policy2-b11s for contract, inventory, register and local custody conformance.
