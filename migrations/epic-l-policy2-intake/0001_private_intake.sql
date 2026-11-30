PRAGMA foreign_keys = ON;

CREATE TABLE intake_receipts (
  receipt_id TEXT PRIMARY KEY NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  payload_digest TEXT NOT NULL,
  submission_kind TEXT NOT NULL CHECK (submission_kind IN ('REGISTRATION', 'SUPPORT')),
  state TEXT NOT NULL CHECK (state IN ('RECEIVED', 'PROCESSING', 'RETRY_REQUIRED', 'REJECTED', 'COMPLETED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  current_attempt_id TEXT,
  lease_expires_at INTEGER NOT NULL DEFAULT 0,
  command_id TEXT NOT NULL UNIQUE,
  correlation_id TEXT NOT NULL UNIQUE,
  customer_reference TEXT NOT NULL,
  notification_destination_reference TEXT NOT NULL,
  contact_reference TEXT NOT NULL UNIQUE,
  receipt_token_hash TEXT NOT NULL,
  target_type TEXT,
  target_count INTEGER,
  error_code TEXT,
  received_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  production_authority INTEGER NOT NULL DEFAULT 0 CHECK (production_authority = 0),
  customer_activation_permitted INTEGER NOT NULL DEFAULT 0 CHECK (customer_activation_permitted = 0),
  CHECK ((state = 'COMPLETED' AND target_type IS NOT NULL AND target_count IS NOT NULL) OR state != 'COMPLETED')
);

CREATE INDEX intake_receipts_recovery_idx
  ON intake_receipts (state, lease_expires_at, updated_at);

CREATE TABLE private_contact_values (
  contact_reference TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL UNIQUE REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  email TEXT NOT NULL,
  phone TEXT,
  verification_state TEXT NOT NULL CHECK (verification_state = 'UNVERIFIED_GUEST_ASSERTION'),
  created_at TEXT NOT NULL
);

CREATE TABLE private_submission_payloads (
  receipt_id TEXT PRIMARY KEY NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  payload_json TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE processing_attempts (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  state TEXT NOT NULL CHECK (state IN ('STARTED', 'RETRY_REQUIRED', 'REJECTED', 'COMPLETED')),
  error_code TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (receipt_id, sequence)
);

CREATE INDEX processing_attempts_receipt_idx
  ON processing_attempts (receipt_id, sequence);

CREATE TABLE processing_commit_guards (
  receipt_id TEXT PRIMARY KEY NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  attempt_id TEXT NOT NULL UNIQUE REFERENCES processing_attempts(attempt_id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);

CREATE TRIGGER processing_commit_guard_current_attempt
BEFORE INSERT ON processing_commit_guards
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM intake_receipts
    WHERE receipt_id = NEW.receipt_id
      AND state = 'PROCESSING'
      AND current_attempt_id = NEW.attempt_id
  ) THEN RAISE(ABORT, 'stale processing attempt') END;
END;

CREATE TABLE domain_commands (
  command_id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  command_type TEXT NOT NULL,
  outcome TEXT NOT NULL,
  result_reference TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  UNIQUE (receipt_id, command_type, result_reference)
);

CREATE TABLE private_registrations (
  registration_id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  command_id TEXT NOT NULL UNIQUE REFERENCES domain_commands(command_id) ON DELETE RESTRICT,
  customer_reference TEXT NOT NULL,
  state TEXT NOT NULL,
  product_gid TEXT NOT NULL,
  variant_gid TEXT NOT NULL,
  machine_version TEXT NOT NULL,
  record_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX private_registrations_receipt_idx
  ON private_registrations (receipt_id);

CREATE TABLE private_support_cases (
  case_reference TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL UNIQUE REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  command_id TEXT NOT NULL UNIQUE REFERENCES domain_commands(command_id) ON DELETE RESTRICT,
  customer_reference TEXT NOT NULL,
  state TEXT NOT NULL,
  safety_disposition TEXT NOT NULL,
  record_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE private_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES intake_receipts(receipt_id) ON DELETE RESTRICT,
  domain_reference TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  details_json TEXT NOT NULL
);

CREATE INDEX private_events_receipt_idx
  ON private_events (receipt_id, occurred_at);

CREATE TRIGGER private_events_no_update
BEFORE UPDATE ON private_events
BEGIN
  SELECT RAISE(ABORT, 'private events are append-only');
END;

CREATE TRIGGER private_events_no_delete
BEFORE DELETE ON private_events
BEGIN
  SELECT RAISE(ABORT, 'private events are append-only');
END;

CREATE TABLE turnstile_redemptions (
  token_digest TEXT PRIMARY KEY NOT NULL,
  action TEXT NOT NULL,
  hostname TEXT NOT NULL,
  receipt_id TEXT,
  redeemed_at TEXT NOT NULL
);

CREATE INDEX turnstile_redemptions_time_idx
  ON turnstile_redemptions (redeemed_at);

CREATE TABLE intake_rate_windows (
  rate_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 1),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (rate_key, window_start)
);

CREATE INDEX intake_rate_windows_expiry_idx
  ON intake_rate_windows (expires_at);
