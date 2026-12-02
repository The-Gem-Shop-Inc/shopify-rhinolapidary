# Epic L Policy 2.0 B08B-3C implementation record

Recorded: 2026-12-02

Status: repository optimization, deployment, and hosted correctness complete; Free-plan CPU acceptance and authenticated Turnstile proof remain blocked.

The repository began at local, tracking, and remote SHA `b61a1261804172b19fe22657b7383dd272516a0d`. That B08B-3 commit has parent `d0f3219393608556965b2ae6f8b78da3da5b2dc4` and exactly 21 paths. All 39 B06 protected files matched their committed SHA-256 values. Thirty-nine independently owned current worktree files were captured with exact status, byte count, and SHA-256 in `data/epic-l-policy2-b08b3c-unrelated-paths.json` and are excluded from the B08B-3C allowlist.

The local recovery suite passes 33 assertions over empty, registration, ordinary support, safety support, maximum-machine, multiple-pending, expired-lease, interrupted-finalization, permanent-failure, and post-redeployment scenarios. Batch size is one; the permanent failure reaches attention after five attempts; later work proceeds; duplicate domain records remain zero.

All eight readiness blockers remain active. R3-006 remains operationally blocked. Production activations, customer submissions, notifications, attachments, decisions, Shopify mutations, and publications remain zero.

The hosted acceptance version was `5357cf9c-08b4-4065-8c58-4c90cf5ff18c` (deployment `8c4b9134-8be7-4748-bee1-40f18681f86d`). Its script etag is identical to final five-minute version `cc888e6c-51db-4ac0-b51c-18cbb2c87bd7` (deployment `34cf81bb-c52f-4a1e-ae03-28b59293a7a0`); only the temporary one-minute acceptance trigger/binding differed and was restored.

An initial schedule-only change left the exact-cron binding at five minutes. The Worker rejected the mismatched events before reading D1. The temporary acceptance deployment then aligned both values. After restoration and propagation, five successful invocations in the final deployment window measured 2.475 ms median CPU and 4.091 ms maximum CPU.

Across 16 non-empty hosted samples, median CPU was 8.3825 ms and maximum CPU was 15.356 ms. Five samples exceeded 10 ms; zero were terminated for CPU. Three empty samples had 1.19 ms median and 2.115 ms maximum. Correctness completed 13 receipts, retained three safety holds, marked two expired leases, produced 21 unique commands, 14 unique registrations, and seven unique support cases, and moved one permanent failure to attention after exactly five attempts.

The synthetic backlog exercised one receipt per invocation. The hosted interruption scenario seeded the durable state left by interrupted finalization. The isolated local test also injected the interruption through the existing test-only path. The hosted recovery rows were seeded directly in proof D1 and provide no Turnstile evidence.

Because post-redeployment, ordinary support, safety, and expired-lease samples can exceed the hard Free allowance, a Queue dispatch/consumer architecture is proposed but not provisioned. Hosted Turnstile success, rejection binding, replacement, replay, and retry proof still requires the authorized Product Owner browser session.
