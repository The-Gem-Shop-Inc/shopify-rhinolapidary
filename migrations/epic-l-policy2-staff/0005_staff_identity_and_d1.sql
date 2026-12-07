CREATE TABLE staff_workspace_guard (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  purpose TEXT NOT NULL CHECK (purpose IN ('LOCAL_SYNTHETIC', 'HOSTED_SYNTHETIC'))
);

CREATE TABLE staff_bindings (
  staff_ref TEXT PRIMARY KEY NOT NULL,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  principal_type TEXT NOT NULL CHECK (principal_type IN ('human', 'service')),
  role_label TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING', 'ACTIVE', 'REVOKED')),
  verification TEXT NOT NULL CHECK (verification IN ('UNVERIFIED', 'VERIFIED')),
  identity_evidence TEXT,
  approval_evidence TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (issuer, subject),
  CHECK (state <> 'ACTIVE' OR (principal_type = 'human' AND verification = 'VERIFIED'
    AND identity_evidence IS NOT NULL AND approval_evidence IS NOT NULL))
);

CREATE TABLE staff_grants (
  staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL CHECK (operation IN ('case','context','assign','registration','recovery','receipt','restricted',
    'note','evidence','acknowledge','transition','safety-interrupt','reopen','safety-disposition','identity-admin')),
  record_scope TEXT NOT NULL CHECK (record_scope IN ('all', 'assigned', 'safety')),
  state TEXT NOT NULL CHECK (state IN ('PROPOSED', 'ACTIVE', 'REVOKED')),
  decision_evidence TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  PRIMARY KEY (staff_ref, operation),
  CHECK (operation NOT IN ('registration','recovery','identity-admin') OR record_scope = 'all')
);

CREATE TRIGGER staff_binding_no_delete BEFORE DELETE ON staff_bindings
BEGIN SELECT RAISE(ABORT, 'staff bindings retain historical attribution'); END;
CREATE TRIGGER staff_binding_guard BEFORE UPDATE ON staff_bindings
WHEN NEW.staff_ref <> OLD.staff_ref OR NEW.issuer <> OLD.issuer OR NEW.subject <> OLD.subject
  OR NEW.principal_type <> OLD.principal_type OR NEW.version <> OLD.version + 1
  OR (OLD.state = 'REVOKED' AND NEW.state <> 'REVOKED')
BEGIN SELECT RAISE(ABORT, 'invalid staff binding update'); END;
CREATE TRIGGER staff_grant_no_delete BEFORE DELETE ON staff_grants
BEGIN SELECT RAISE(ABORT, 'staff grants retain historical attribution'); END;
CREATE TRIGGER staff_grant_guard BEFORE UPDATE ON staff_grants
WHEN NEW.staff_ref <> OLD.staff_ref OR NEW.operation <> OLD.operation OR NEW.version <> OLD.version + 1
  OR (OLD.state = 'REVOKED' AND NEW.state <> 'REVOKED')
BEGIN SELECT RAISE(ABORT, 'invalid staff grant update'); END;
CREATE TRIGGER staff_grant_added AFTER INSERT ON staff_grants
BEGIN UPDATE staff_bindings SET version = version + 1 WHERE staff_ref = NEW.staff_ref; END;
CREATE TRIGGER staff_grant_changed AFTER UPDATE ON staff_grants
BEGIN UPDATE staff_bindings SET version = version + 1 WHERE staff_ref = NEW.staff_ref; END;

CREATE VIEW staff_assignable AS
SELECT b.staff_ref FROM staff_bindings b
JOIN staff_grants v ON v.staff_ref = b.staff_ref AND v.operation = 'case' AND v.state = 'ACTIVE' AND v.record_scope IN ('assigned','all')
JOIN staff_grants m ON m.staff_ref = b.staff_ref AND m.operation = 'transition' AND m.state = 'ACTIVE' AND m.record_scope IN ('assigned','all')
WHERE b.principal_type = 'human' AND b.state = 'ACTIVE' AND b.verification = 'VERIFIED';

CREATE TABLE staff_authorization_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  target_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  actor_version INTEGER NOT NULL,
  target_version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('BOOTSTRAP', 'IDENTITY_VERIFIED', 'APPROVE', 'REVOKE_GRANT', 'REVOKE_BINDING')),
  operation TEXT,
  evidence_ref TEXT NOT NULL,
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  session_expires INTEGER
);
CREATE INDEX staff_auth_history ON staff_authorization_events(target_ref, occurred_at, event_id);
CREATE TRIGGER staff_auth_event_no_update BEFORE UPDATE ON staff_authorization_events
BEGIN SELECT RAISE(ABORT, 'staff authorization history is append-only'); END;
CREATE TRIGGER staff_auth_event_no_delete BEFORE DELETE ON staff_authorization_events
BEGIN SELECT RAISE(ABORT, 'staff authorization history is append-only'); END;
CREATE TRIGGER staff_identity_observation_guard BEFORE INSERT ON staff_authorization_events
WHEN NEW.action = 'IDENTITY_VERIFIED'
BEGIN
  SELECT CASE WHEN NEW.actor_ref <> NEW.target_ref OR COALESCE(NEW.session_expires, 0) <= unixepoch() OR NOT EXISTS (
    SELECT 1 FROM staff_bindings b WHERE b.staff_ref = NEW.target_ref AND b.version = NEW.target_version
      AND b.principal_type = 'human' AND b.state = 'PENDING' AND b.verification = 'UNVERIFIED'
  ) THEN RAISE(ABORT, 'B09B_BINDING_CHANGED') END;
END;
CREATE TRIGGER staff_auth_admin_guard BEFORE INSERT ON staff_authorization_events
WHEN NEW.action IN ('APPROVE', 'REVOKE_GRANT', 'REVOKE_BINDING')
BEGIN
  SELECT CASE WHEN NEW.actor_ref = NEW.target_ref OR COALESCE(NEW.session_expires, 0) <= unixepoch()
    OR NOT EXISTS (
      SELECT 1 FROM staff_bindings b JOIN staff_grants g ON g.staff_ref = b.staff_ref
      WHERE b.staff_ref = NEW.actor_ref AND b.version = NEW.actor_version AND b.principal_type = 'human'
        AND b.state = 'ACTIVE' AND b.verification = 'VERIFIED' AND g.operation = 'identity-admin' AND g.state = 'ACTIVE'
    ) THEN RAISE(ABORT, 'B09B_AUTHORIZATION_CHANGED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM staff_bindings b WHERE b.staff_ref = NEW.target_ref AND b.version = NEW.target_version
      AND b.principal_type = 'human' AND b.state <> 'REVOKED'
      AND (NEW.action <> 'APPROVE' OR (b.state = 'PENDING' AND b.verification = 'VERIFIED'
        AND NOT EXISTS (SELECT 1 FROM staff_grants g WHERE g.staff_ref = b.staff_ref AND g.operation = 'identity-admin')))
  ) THEN RAISE(ABORT, 'B09B_BINDING_CHANGED') END;
  SELECT CASE WHEN NEW.action = 'REVOKE_GRANT' AND NOT EXISTS (
    SELECT 1 FROM staff_grants WHERE staff_ref = NEW.target_ref AND operation = NEW.operation AND state = 'ACTIVE'
  ) THEN RAISE(ABORT, 'B09B_BINDING_CHANGED') END;
END;

ALTER TABLE staff_commands ADD COLUMN binding_version INTEGER;
ALTER TABLE staff_commands ADD COLUMN grant_version INTEGER;
ALTER TABLE staff_commands ADD COLUMN session_expires INTEGER;
ALTER TABLE staff_commands ADD COLUMN assignee_reference TEXT;
ALTER TABLE staff_commands ADD COLUMN authority_evidence TEXT;

CREATE TRIGGER staff_command_commit_guard BEFORE INSERT ON staff_commands
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM private_support_cases c WHERE c.case_reference = NEW.case_reference
      AND json_extract(c.record_json, '$.version') = NEW.expected_version
  ) THEN RAISE(ABORT, 'B09B_CASE_CHANGED') END;
  SELECT CASE WHEN COALESCE(NEW.session_expires, 0) <= unixepoch() OR NOT EXISTS (
    SELECT 1 FROM staff_bindings b CROSS JOIN private_support_cases c
    JOIN staff_grants g ON g.staff_ref = b.staff_ref AND g.operation = NEW.operation AND g.state = 'ACTIVE'
    JOIN staff_grants v ON v.staff_ref = b.staff_ref AND v.operation = 'case' AND v.state = 'ACTIVE'
    WHERE b.staff_ref = NEW.actor_reference AND b.version = NEW.binding_version
      AND b.principal_type = 'human' AND b.state = 'ACTIVE' AND b.verification = 'VERIFIED'
      AND g.version = NEW.grant_version AND c.case_reference = NEW.case_reference
      AND (g.record_scope = 'all' OR (g.record_scope = 'assigned' AND json_extract(c.record_json,'$.data.assignedOwnerReference') = b.staff_ref)
        OR (g.record_scope = 'safety' AND json_extract(c.record_json,'$.data.safetyHoldActive') = 1))
      AND (v.record_scope = 'all' OR (v.record_scope = 'assigned' AND json_extract(c.record_json,'$.data.assignedOwnerReference') = b.staff_ref)
        OR (v.record_scope = 'safety' AND json_extract(c.record_json,'$.data.safetyHoldActive') = 1))
      AND (NEW.operation NOT IN ('reopen','safety-disposition') OR (g.decision_evidence IS NOT NULL AND g.decision_evidence = NEW.authority_evidence))
  ) THEN RAISE(ABORT, 'B09B_AUTHORIZATION_CHANGED') END;
  SELECT CASE WHEN NEW.operation = 'assign' AND NOT EXISTS (
    SELECT 1 FROM staff_assignable WHERE staff_ref = NEW.assignee_reference
  ) THEN RAISE(ABORT, 'B09B_ASSIGNEE_CHANGED') END;
END;
