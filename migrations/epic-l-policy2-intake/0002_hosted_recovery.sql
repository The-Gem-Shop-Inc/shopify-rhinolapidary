CREATE TABLE deployment_guards (
  environment_id TEXT PRIMARY KEY NOT NULL,
  execution_mode TEXT NOT NULL,
  database_purpose TEXT NOT NULL CHECK (database_purpose = 'EPIC_L_POLICY2_PRIVATE_INTAKE_PROOF'),
  established_at TEXT NOT NULL
);

INSERT INTO deployment_guards (environment_id, execution_mode, database_purpose, established_at)
VALUES ('epic-l-policy2-intake-local', 'isolated-synthetic', 'EPIC_L_POLICY2_PRIVATE_INTAKE_PROOF', '2026-12-01T00:00:00.000Z');

ALTER TABLE intake_receipts ADD COLUMN receipt_token_version INTEGER NOT NULL DEFAULT 1 CHECK (receipt_token_version >= 1);
ALTER TABLE intake_receipts ADD COLUMN receipt_token_expires_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE intake_receipts ADD COLUMN receipt_token_revoked_at TEXT;
ALTER TABLE intake_receipts ADD COLUMN retry_after_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE intake_receipts ADD COLUMN attention_required INTEGER NOT NULL DEFAULT 0 CHECK (attention_required IN (0, 1));

CREATE INDEX intake_receipts_bounded_recovery_idx
  ON intake_receipts (attention_required, state, retry_after_epoch, lease_expires_at, received_at);

CREATE TABLE recovery_runs (
  recovery_run_id TEXT PRIMARY KEY NOT NULL,
  scheduled_at TEXT NOT NULL,
  cron TEXT NOT NULL,
  examined_count INTEGER NOT NULL CHECK (examined_count >= 0),
  completed_count INTEGER NOT NULL CHECK (completed_count >= 0),
  failed_count INTEGER NOT NULL CHECK (failed_count >= 0),
  attention_count INTEGER NOT NULL CHECK (attention_count >= 0),
  duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0)
);
