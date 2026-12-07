-- B09C-1. Apply on an explicitly isolated staff proof dataset after 0005.
ALTER TABLE staff_workspace_guard ADD COLUMN policy_revision TEXT;
CREATE TABLE staff_responsibility_policy (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision TEXT NOT NULL CHECK (revision = 'EPIC-L-POLICY2-B09C-1-STAFF-RESPONSIBILITIES')
);
CREATE TABLE staff_individual_roles (
  role_key TEXT PRIMARY KEY,
  may_offboard INTEGER NOT NULL CHECK (may_offboard IN (0,1))
);
CREATE TABLE staff_role_permissions (
  role_key TEXT NOT NULL REFERENCES staff_individual_roles(role_key),
  operation TEXT NOT NULL,
  record_scope TEXT NOT NULL CHECK (record_scope IN ('all','assigned','safety')),
  department_read INTEGER NOT NULL CHECK (department_read = 0 OR (department_read = 1 AND operation IN ('case','context') AND record_scope = 'assigned')),
  PRIMARY KEY (role_key,operation)
);
CREATE TABLE staff_individual_accounts (
  staff_ref TEXT PRIMARY KEY REFERENCES staff_bindings(staff_ref),
  role_key TEXT NOT NULL REFERENCES staff_individual_roles(role_key),
  individual_account_evidence TEXT NOT NULL CHECK (length(individual_account_evidence) >= 12),
  automatic_target INTEGER NOT NULL DEFAULT 0 CHECK (automatic_target IN (0,1))
);
CREATE INDEX staff_individual_route_targets ON staff_individual_accounts(role_key,automatic_target);
CREATE TABLE staff_departments (department_key TEXT PRIMARY KEY);
CREATE TABLE staff_department_members (
  staff_ref TEXT NOT NULL REFERENCES staff_individual_accounts(staff_ref),
  department_key TEXT NOT NULL REFERENCES staff_departments(department_key),
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  evidence TEXT NOT NULL CHECK (length(evidence) >= 12),
  PRIMARY KEY (staff_ref,department_key)
);

CREATE TRIGGER staff_individual_guard BEFORE INSERT ON staff_individual_accounts
WHEN NOT EXISTS (SELECT 1 FROM staff_bindings WHERE staff_ref = NEW.staff_ref AND principal_type = 'human')
BEGIN SELECT RAISE(ABORT,'B09C_INDIVIDUAL_REQUIRED'); END;
CREATE TRIGGER staff_individual_no_change BEFORE UPDATE ON staff_individual_accounts
BEGIN SELECT RAISE(ABORT,'B09C_INDIVIDUAL_IMMUTABLE'); END;
CREATE TRIGGER staff_individual_no_delete BEFORE DELETE ON staff_individual_accounts
BEGIN SELECT RAISE(ABORT,'B09C_INDIVIDUAL_IMMUTABLE'); END;
CREATE TRIGGER staff_policy_grant_creation BEFORE INSERT ON staff_grants
WHEN NOT EXISTS (
  SELECT 1 FROM staff_individual_accounts i JOIN staff_role_permissions p ON p.role_key = i.role_key
  WHERE i.staff_ref = NEW.staff_ref AND p.operation = NEW.operation AND p.record_scope = NEW.record_scope
)
BEGIN SELECT RAISE(ABORT,'B09C_INDIVIDUAL_GRANT_REQUIRED'); END;
CREATE TRIGGER staff_policy_grant_scope BEFORE UPDATE ON staff_grants
WHEN NEW.record_scope <> OLD.record_scope
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_GRANT_SCOPE'); END;
CREATE TRIGGER staff_department_policy_guard BEFORE INSERT ON staff_department_members
WHEN NEW.department_key <> 'warehouse' OR NOT EXISTS (
  SELECT 1 FROM staff_individual_accounts WHERE staff_ref = NEW.staff_ref AND role_key = 'warehouse_employee'
)
BEGIN SELECT RAISE(ABORT,'B09C_INDIVIDUAL_REQUIRED'); END;
CREATE TRIGGER staff_department_added AFTER INSERT ON staff_department_members
BEGIN UPDATE staff_bindings SET version = version + 1 WHERE staff_ref = NEW.staff_ref; END;
CREATE TRIGGER staff_department_changed AFTER UPDATE ON staff_department_members
BEGIN UPDATE staff_bindings SET version = version + 1 WHERE staff_ref = OLD.staff_ref; END;
CREATE TRIGGER staff_department_retained BEFORE DELETE ON staff_department_members
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_MEMBERSHIP'); END;
CREATE TRIGGER staff_department_identity_immutable BEFORE UPDATE ON staff_department_members
WHEN NEW.staff_ref <> OLD.staff_ref OR NEW.department_key <> OLD.department_key
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_MEMBERSHIP'); END;

CREATE TABLE staff_case_routing_intents (
  case_reference TEXT PRIMARY KEY REFERENCES private_support_cases(case_reference),
  policy_revision TEXT NOT NULL,
  route_key TEXT NOT NULL,
  primary_role TEXT NOT NULL,
  fallback_role TEXT NOT NULL,
  primary_destination TEXT,
  fallback_destination TEXT,
  department_key TEXT REFERENCES staff_departments(department_key),
  disposition TEXT NOT NULL CHECK (disposition IN ('PRIMARY_ASSIGNED','FALLBACK_ASSIGNED','DEPARTMENT_QUEUE','COORDINATION_QUEUE')),
  initial_assignee TEXT REFERENCES staff_individual_accounts(staff_ref),
  assignee_version INTEGER,
  recorded_at TEXT NOT NULL,
  CHECK ((initial_assignee IS NULL) = (assignee_version IS NULL))
);
CREATE INDEX staff_case_routing_department ON staff_case_routing_intents(department_key,case_reference);
CREATE TRIGGER staff_route_no_change BEFORE UPDATE ON staff_case_routing_intents
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_ROUTING_INTENT'); END;
CREATE TRIGGER staff_route_no_delete BEFORE DELETE ON staff_case_routing_intents
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_ROUTING_INTENT'); END;

CREATE VIEW staff_effective_grants AS
SELECT g.staff_ref, g.operation, g.record_scope, g.version, g.decision_evidence, p.department_read
FROM staff_grants g JOIN staff_individual_accounts i ON i.staff_ref = g.staff_ref
JOIN staff_role_permissions p ON p.role_key = i.role_key AND p.operation = g.operation AND p.record_scope = g.record_scope
JOIN staff_bindings b ON b.staff_ref = i.staff_ref
WHERE g.state = 'ACTIVE' AND b.state = 'ACTIVE' AND b.verification = 'VERIFIED' AND b.principal_type = 'human';

DROP VIEW staff_assignable;
CREATE VIEW staff_assignable AS
SELECT b.staff_ref FROM staff_bindings b
JOIN staff_effective_grants v ON v.staff_ref = b.staff_ref AND v.operation = 'case' AND v.record_scope IN ('assigned','all')
JOIN staff_effective_grants m ON m.staff_ref = b.staff_ref AND m.operation = 'transition' AND m.record_scope IN ('assigned','all');

CREATE TRIGGER staff_routing_commit_guard BEFORE INSERT ON staff_case_routing_intents
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM staff_responsibility_policy WHERE revision = NEW.policy_revision
  ) THEN RAISE(ABORT,'B09C_POLICY_REQUIRED') END;
  SELECT CASE WHEN NEW.initial_assignee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM staff_assignable a JOIN staff_bindings b ON b.staff_ref = a.staff_ref
    JOIN staff_individual_accounts i ON i.staff_ref = a.staff_ref
    WHERE a.staff_ref = NEW.initial_assignee AND b.version = NEW.assignee_version AND i.automatic_target = 1
      AND 1 = (SELECT COUNT(*) FROM staff_individual_accounts j JOIN staff_assignable s ON s.staff_ref = j.staff_ref
        WHERE j.role_key = i.role_key AND j.automatic_target = 1 AND (j.role_key <> 'warehouse_employee' OR EXISTS (
          SELECT 1 FROM staff_department_members m WHERE m.staff_ref = j.staff_ref AND m.department_key = 'warehouse' AND m.active = 1
        )))
      AND (CASE NEW.disposition WHEN 'PRIMARY_ASSIGNED' THEN NEW.primary_role WHEN 'FALLBACK_ASSIGNED' THEN NEW.fallback_role END
        = i.role_key OR (i.role_key = 'warehouse_employee' AND NEW.department_key = 'warehouse'
          AND (CASE NEW.disposition WHEN 'PRIMARY_ASSIGNED' THEN NEW.primary_role WHEN 'FALLBACK_ASSIGNED' THEN NEW.fallback_role END) = 'warehouse'
          AND EXISTS (SELECT 1 FROM staff_department_members d WHERE d.staff_ref = i.staff_ref AND d.department_key = 'warehouse' AND d.active = 1)))
  ) THEN RAISE(ABORT,'B09B_ASSIGNEE_CHANGED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM private_support_cases c WHERE c.case_reference = NEW.case_reference
      AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS NEW.initial_assignee
  ) THEN RAISE(ABORT,'B09C_ROUTING_CASE_MISMATCH') END;
END;

DROP TRIGGER staff_command_commit_guard;
CREATE TRIGGER staff_command_commit_guard BEFORE INSERT ON staff_commands
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM private_support_cases c WHERE c.case_reference = NEW.case_reference
      AND json_extract(c.record_json,'$.version') = NEW.expected_version
  ) THEN RAISE(ABORT,'B09B_CASE_CHANGED') END;
  SELECT CASE WHEN COALESCE(NEW.session_expires,0) <= unixepoch() OR NOT EXISTS (
    SELECT 1 FROM staff_bindings b JOIN private_support_cases c ON c.case_reference = NEW.case_reference
    JOIN staff_effective_grants g ON g.staff_ref = b.staff_ref AND g.operation = NEW.operation AND g.version = NEW.grant_version
    JOIN staff_effective_grants v ON v.staff_ref = b.staff_ref AND v.operation = 'case'
    WHERE b.staff_ref = NEW.actor_reference AND b.version = NEW.binding_version
      AND NOT EXISTS (
        SELECT 1 FROM staff_effective_grants s WHERE s.staff_ref = b.staff_ref AND s.operation IN ('case',NEW.operation)
          AND NOT (s.record_scope = 'all'
            OR (s.record_scope = 'assigned' AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS b.staff_ref)
            OR (s.record_scope = 'safety' AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 1)
            OR (s.department_read = 1 AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 0 AND EXISTS (
              SELECT 1 FROM staff_case_routing_intents r JOIN staff_department_members d ON d.department_key = r.department_key
              WHERE r.case_reference = c.case_reference AND d.staff_ref = b.staff_ref AND d.active = 1
            )))
      )
      AND (NEW.operation NOT IN ('reopen','safety-disposition') OR
        (g.decision_evidence IS NOT NULL AND g.decision_evidence = NEW.authority_evidence))
  ) THEN RAISE(ABORT,'B09B_AUTHORIZATION_CHANGED') END;
  SELECT CASE WHEN NEW.operation = 'assign' AND NOT EXISTS (
    SELECT 1 FROM staff_assignable WHERE staff_ref = NEW.assignee_reference
  ) THEN RAISE(ABORT,'B09B_ASSIGNEE_CHANGED') END;
END;

-- The 0005 ordinary approval guard still rejects targets with proposed administrator grants.
CREATE TRIGGER staff_policy_admin_guard BEFORE INSERT ON staff_authorization_events
WHEN NEW.action IN ('APPROVE','REVOKE_GRANT','REVOKE_BINDING')
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM staff_effective_grants g JOIN staff_individual_accounts i ON i.staff_ref = g.staff_ref
    JOIN staff_individual_roles p ON p.role_key = i.role_key
    WHERE g.staff_ref = NEW.actor_ref AND g.operation = 'identity-admin'
      AND (NEW.action = 'APPROVE' OR p.may_offboard = 1)
  ) OR NOT EXISTS (SELECT 1 FROM staff_individual_accounts WHERE staff_ref = NEW.target_ref)
  THEN RAISE(ABORT,'B09B_AUTHORIZATION_CHANGED') END;
END;

CREATE TABLE staff_administrator_approvals (
  target_ref TEXT PRIMARY KEY REFERENCES staff_individual_accounts(staff_ref),
  target_role TEXT NOT NULL UNIQUE CHECK (target_role IN ('avery','veronica')),
  approver_ref TEXT NOT NULL REFERENCES staff_individual_accounts(staff_ref),
  target_version INTEGER NOT NULL,
  approver_version INTEGER NOT NULL,
  approval_evidence TEXT NOT NULL UNIQUE CHECK (length(approval_evidence) >= 12),
  expires_at INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK (target_ref <> approver_ref)
);
CREATE TRIGGER staff_foundation_approval_guard BEFORE INSERT ON staff_administrator_approvals
BEGIN
  SELECT CASE WHEN NEW.expires_at <= unixepoch() OR NOT EXISTS (
    SELECT 1 FROM staff_bindings t JOIN staff_individual_accounts i ON i.staff_ref = t.staff_ref
    JOIN staff_grants g ON g.staff_ref = t.staff_ref AND g.operation = 'identity-admin' AND g.record_scope = 'all' AND g.state = 'PROPOSED'
    JOIN staff_bindings a ON a.staff_ref = NEW.approver_ref
    JOIN staff_individual_accounts j ON j.staff_ref = a.staff_ref
    WHERE t.staff_ref = NEW.target_ref AND i.role_key = NEW.target_role AND t.version = NEW.target_version
      AND t.verification = 'VERIFIED' AND t.state = 'PENDING' AND t.identity_evidence IS NOT NULL
      AND j.role_key IN ('avery','veronica') AND j.role_key <> i.role_key AND a.version = NEW.approver_version
      AND a.verification = 'VERIFIED' AND a.identity_evidence IS NOT NULL AND a.state = 'PENDING'
  ) THEN RAISE(ABORT,'B09C_BOOTSTRAP_INVALID') END;
END;
CREATE TRIGGER staff_foundation_no_change BEFORE UPDATE ON staff_administrator_approvals
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_APPROVAL'); END;
CREATE TRIGGER staff_foundation_no_delete BEFORE DELETE ON staff_administrator_approvals
BEGIN SELECT RAISE(ABORT,'B09C_PRESERVE_APPROVAL'); END;
CREATE TRIGGER staff_admin_grant_requires_foundation BEFORE UPDATE ON staff_grants
WHEN NEW.operation = 'identity-admin' AND NEW.state = 'ACTIVE' AND OLD.state <> 'ACTIVE'
  AND ((SELECT COUNT(*) FROM staff_administrator_approvals) <> 2
    OR NOT EXISTS (SELECT 1 FROM staff_administrator_approvals WHERE target_ref = NEW.staff_ref))
BEGIN SELECT RAISE(ABORT,'B09C_BOOTSTRAP_INVALID'); END;
CREATE TRIGGER staff_admin_active_insert_denied BEFORE INSERT ON staff_grants
WHEN NEW.operation = 'identity-admin' AND NEW.state = 'ACTIVE'
BEGIN SELECT RAISE(ABORT,'B09C_BOOTSTRAP_INVALID'); END;
CREATE TRIGGER staff_last_admin_grant_guard BEFORE UPDATE ON staff_grants
WHEN OLD.operation = 'identity-admin' AND OLD.state = 'ACTIVE' AND (NEW.state <> 'ACTIVE' OR NEW.record_scope <> OLD.record_scope)
  AND EXISTS (SELECT 1 FROM staff_effective_grants WHERE staff_ref = OLD.staff_ref AND operation = 'identity-admin')
  AND NOT EXISTS (SELECT 1 FROM staff_effective_grants WHERE staff_ref <> OLD.staff_ref AND operation = 'identity-admin')
BEGIN SELECT RAISE(ABORT,'B09C_LAST_ADMIN'); END;
CREATE TRIGGER staff_last_admin_binding_guard BEFORE UPDATE ON staff_bindings
WHEN (NEW.state <> OLD.state OR NEW.verification <> OLD.verification)
  AND EXISTS (SELECT 1 FROM staff_effective_grants WHERE staff_ref = OLD.staff_ref AND operation = 'identity-admin')
  AND NOT EXISTS (SELECT 1 FROM staff_effective_grants WHERE staff_ref <> OLD.staff_ref AND operation = 'identity-admin')
BEGIN SELECT RAISE(ABORT,'B09C_LAST_ADMIN'); END;
