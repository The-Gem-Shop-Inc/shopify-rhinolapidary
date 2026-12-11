# B11F4D2 ? Customer evidence in detached successor recovery

Continuation of B11F4D at 287cad0. Explicit opt-in successor preservation profile version 2 covers the full B11D5 application history and fourteen classified customer custody tables, two views, original objects and sanitized derivatives. Legacy version 1 retains its existing format and policy digest. The separate B11F4D evidence-only preservation format remains unchanged. No hosted change.

The archive binds exact customer receipt, registration or support target, subject, target version, purpose, manifest and digest. A witnessed restriction checkpoint binds customer custody history and current targets. Any later customer history change, including a review grant change, blocks recovery from an older archive until a new capture. Existing B11D5 hold, revocation, and staff disposition reconciliation stays active. Customer evidence has a preservation-only disposition policy; staff disposition cannot delete a customer group. Recovery excludes session claims, authority/configuration markers and preservation grants/jobs/approvals. Review grants are restored inactive with incremented versions. Source receipt credentials are disabled by the existing projection. The detached target has no customer or staff service routes or activation authority.

The local integration proof used real intake, customer quarantine adapter, actual scanner and independent staff review, encrypted mixed-source backup, one-use detached recovery after closing source, and independent verification on source reopening. Result: 98 tables, 6 objects (4 customer objects), 2 real scans and decisions, zero restored customer authority; 54.820 seconds. Old signed order and old archive denied after later customer grant revocation.

Scanner health: existing container inherits clamdcheck.sh, which probes TCP 3310; configured scanner uses /tmp/rhino-clamd.sock with networking disabled. Direct configured clamdscan ping returned PONG. Future proof runner explicitly sets health command to this socket probe. Existing container was not replaced; Docker health remains an operational limitation. No live data, provider calls or production activation.

Next: F5 receipt/status recovery, separate from F4 evidence upload authority. F6 integrated customer acceptance. Production retention and customer portability remain blocked.

## Final regression gates

Six of six passed (278.43 seconds wall time), including strengthened proof of unknown objects, customer disposition denial even with a grant, and legacy archive-profile mismatch.

| Command | Exit | Duration (ms) |
|---|---:|---:|
| `validate:epic-l-policy2-b11d5a` | 0 | 36749 |
| `validate:epic-l-policy2-b11d5b` | 0 | 66489 |
| `validate:epic-l-policy2-b11d5c` | 0 | 88580 |
| `validate:epic-l-policy2-b11f4` | 0 | 24339 |
| `validate:epic-l-policy2-b11d3` | 0 | 1846 |
| `proof:epic-l-policy2-b11f4-successor` | 0 | 59532 |
