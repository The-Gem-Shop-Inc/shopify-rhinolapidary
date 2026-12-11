# B11F5 - Local receipt status and recovery

Continuation of F4 detached successor recovery qualification (24def49). Dedicated F5 workspace marker and opt-in local preview. Existing Shopify section and default F1-F4 routes remain inactive. Receipt reference is never sufficient for status access. A current initiating browser can read its completed receipt through its existing F4 claim. A different browser must obtain a distinct status-only recovery grant via an independently delivered synthetic proof.

F5 uses separate HttpOnly SameSite Strict session cookies, five-minute challenges, ten-minute exact receipt grants, five attempts per challenge, bounded session/challenge stores, and per-session and per-receipt issuance limits. Verification consumes the challenge before asynchronous authority checks, rotates the status session and rechecks current receipt, subject, contact reference and token version. Revoked receipts are denied. Unknown and eligible references return the same generic begin response. Only the injected local verification fixture receives a generated code. No email or real identity provider is connected.

The status grant does not recreate F4 upload authority. No new database tables, persistent recovery credentials, staff routes, original document retrieval or customer release. Restart destroys status sessions and unredeemed challenges; a fresh challenge recovers the persisted receipt. The public receipt projection is limited to intake status, kind, count and timestamps.

Final browser proof: 2 receipts, 5 synthetic verification deliveries, 3 accessibility widths, 0 restored evidence authority, 0 persistent recovery secrets, 0 external browser requests. One test passed in 19.552 seconds. Cross-session, wrong code, attempt exhaustion, replay, wrong receipt, expired code/grant, revoked receipt and pre-restart credential denial verified. Initial restart cleanup timed out; closing browser resources before runtime shutdown and bounded browser waits resolved it. Theme Check initially flagged a fixture-only Liquid variable; moving conditional presentation to the local renderer resolved the warning (663 files, zero offenses).

Next: F6 integrated customer acceptance. Real contact verification, provider delivery, production abuse controls, customer release and unified staff presentation remain blocked.

## Regression evidence

Seven predecessor gates passed after correcting the initial Theme Check warning. F1 was rerun after the renderer correction (2 tests passed, 19.173 seconds). F2, F3, F4, R3, repository hygiene and corrected Theme Check passed. F5 enhanced test passed, including attempt exhaustion. No Shopify theme section change remains.
