CREATE TABLE staff_commands (
  command_id TEXT PRIMARY KEY NOT NULL,
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  actor_reference TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  expected_version INTEGER NOT NULL,
  committed_version INTEGER NOT NULL CHECK (committed_version > expected_version),
  operation TEXT NOT NULL,
  committed_at TEXT NOT NULL
);

CREATE TRIGGER staff_commands_no_update BEFORE UPDATE ON staff_commands
BEGIN SELECT RAISE(ABORT, 'staff commands are append-only'); END;
CREATE TRIGGER staff_commands_no_delete BEFORE DELETE ON staff_commands
BEGIN SELECT RAISE(ABORT, 'staff commands are append-only'); END;

ALTER TABLE private_events ADD COLUMN staff_command_id TEXT REFERENCES staff_commands(command_id);
ALTER TABLE private_events ADD COLUMN staff_actor_reference TEXT;

CREATE INDEX private_events_workspace_history ON private_events(domain_reference, occurred_at, event_id);
CREATE INDEX private_cases_workspace_owner ON private_support_cases(
  json_extract(record_json, '$.data.assignedOwnerReference'), case_reference
);

CREATE TABLE staff_notification_obligations (
  notification_id TEXT PRIMARY KEY NOT NULL,
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  staff_command_id TEXT NOT NULL REFERENCES staff_commands(command_id),
  state TEXT NOT NULL CHECK (state IN ('PENDING', 'RECOVERY_REQUIRED')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json))
);

CREATE INDEX staff_notification_case ON staff_notification_obligations(case_reference);

CREATE TRIGGER private_cases_staff_projection_guard BEFORE UPDATE ON private_support_cases
WHEN NEW.case_reference IS NOT OLD.case_reference
  OR NEW.receipt_id IS NOT OLD.receipt_id
  OR NEW.command_id IS NOT OLD.command_id
  OR NEW.customer_reference IS NOT OLD.customer_reference
  OR NEW.created_at IS NOT OLD.created_at
  OR json_extract(NEW.record_json, '$.recordId') IS NOT json_extract(OLD.record_json, '$.recordId')
  OR json_extract(NEW.record_json, '$.state') IS NOT NEW.state
  OR COALESCE(json_extract(NEW.record_json, '$.version'), 0) <= json_extract(OLD.record_json, '$.version')
BEGIN SELECT RAISE(ABORT, 'invalid staff case projection'); END;
