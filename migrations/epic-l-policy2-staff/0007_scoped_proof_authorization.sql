-- Apply only after 0006 on the isolated B09C-2 proof dataset.
ALTER TABLE staff_workspace_guard ADD COLUMN authorization_revision TEXT;

CREATE TABLE staff_proof_enrollment_slots (
  role_key TEXT PRIMARY KEY CHECK (role_key IN ('avery','veronica')),
  staff_ref TEXT NOT NULL UNIQUE,
  address_digest TEXT NOT NULL UNIQUE CHECK (length(address_digest) = 64),
  individual_evidence TEXT NOT NULL UNIQUE CHECK (length(individual_evidence) >= 12),
  expires_at INTEGER NOT NULL
);

CREATE TABLE staff_proof_enrollment_consents (
  evidence TEXT PRIMARY KEY,
  approver_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  target_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  approver_version INTEGER NOT NULL,
  target_version INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK (approver_ref <> target_ref)
);
CREATE INDEX staff_proof_current_consent ON staff_proof_enrollment_consents(approver_ref,expires_at);
CREATE TRIGGER staff_proof_consent_no_update BEFORE UPDATE ON staff_proof_enrollment_consents
BEGIN SELECT RAISE(ABORT,'B09C2_CONSENT_APPEND_ONLY'); END;
CREATE TRIGGER staff_proof_consent_no_delete BEFORE DELETE ON staff_proof_enrollment_consents
BEGIN SELECT RAISE(ABORT,'B09C2_CONSENT_APPEND_ONLY'); END;
CREATE TRIGGER staff_proof_consent_guard BEFORE INSERT ON staff_proof_enrollment_consents
WHEN NEW.expires_at <= unixepoch() OR NEW.expires_at > unixepoch() + 1800 OR NOT EXISTS (
  SELECT 1 FROM staff_proof_enrollment_slots a JOIN staff_proof_enrollment_slots b ON a.role_key <> b.role_key
  JOIN staff_bindings x ON x.staff_ref = a.staff_ref JOIN staff_bindings y ON y.staff_ref = b.staff_ref
  WHERE a.staff_ref = NEW.approver_ref AND b.staff_ref = NEW.target_ref
    AND a.expires_at >= NEW.expires_at AND b.expires_at >= NEW.expires_at
    AND x.state = 'PENDING' AND y.state = 'PENDING' AND x.verification = 'VERIFIED' AND y.verification = 'VERIFIED'
    AND x.version = NEW.approver_version AND y.version = NEW.target_version
)
BEGIN SELECT RAISE(ABORT,'B09C2_CONSENT_DENIED'); END;

CREATE TABLE staff_role_responsibility_scopes (
  role_key TEXT NOT NULL CHECK (role_key = 'kevin'),
  operation TEXT NOT NULL,
  responsibility TEXT NOT NULL CHECK (
    (responsibility = 'work' AND operation IN ('case','context','restricted','evidence'))
    OR (responsibility = 'review' AND operation = 'reopen')
  ),
  PRIMARY KEY (role_key,operation),
  FOREIGN KEY (role_key,operation) REFERENCES staff_role_permissions(role_key,operation)
);

CREATE TABLE staff_reopening_reviews (
  command_id TEXT PRIMARY KEY REFERENCES staff_commands(command_id),
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  requester_reference TEXT NOT NULL REFERENCES staff_individual_accounts(staff_ref),
  reviewer_reference TEXT NOT NULL REFERENCES staff_individual_accounts(staff_ref),
  expires_at INTEGER NOT NULL,
  CHECK (requester_reference <> reviewer_reference)
);
CREATE INDEX staff_reopening_review_scope ON staff_reopening_reviews(case_reference,reviewer_reference,expires_at);
CREATE TRIGGER staff_reopening_review_no_change BEFORE UPDATE ON staff_reopening_reviews
BEGIN SELECT RAISE(ABORT,'B09C2_REVIEW_APPEND_ONLY'); END;
CREATE TRIGGER staff_reopening_review_no_delete BEFORE DELETE ON staff_reopening_reviews
BEGIN SELECT RAISE(ABORT,'B09C2_REVIEW_APPEND_ONLY'); END;

CREATE VIEW staff_active_reopening_reviews AS
SELECT r.case_reference,r.reviewer_reference,r.expires_at
FROM staff_reopening_reviews r JOIN private_support_cases c ON c.case_reference = r.case_reference
JOIN staff_commands request ON request.command_id = r.command_id
JOIN staff_effective_grants reviewer ON reviewer.staff_ref = r.reviewer_reference
  AND reviewer.operation = 'reopen' AND reviewer.decision_evidence IS NOT NULL
WHERE r.expires_at > unixepoch() AND c.state IN ('CLOSED','RESOLVED')
  AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 0
  AND NOT EXISTS (SELECT 1 FROM staff_commands completed
    WHERE completed.case_reference = r.case_reference AND completed.operation = 'reopen'
      AND completed.committed_version > request.committed_version);

CREATE TRIGGER staff_reopening_review_guard BEFORE INSERT ON staff_reopening_reviews
BEGIN
  SELECT CASE WHEN NEW.expires_at <= unixepoch() OR NEW.expires_at > unixepoch() + 86400 OR NOT EXISTS (
    SELECT 1 FROM staff_commands cmd JOIN private_support_cases c ON c.case_reference = cmd.case_reference
    JOIN staff_individual_accounts i ON i.staff_ref = NEW.reviewer_reference AND i.role_key = 'kevin'
    JOIN staff_effective_grants g ON g.staff_ref = i.staff_ref AND g.operation = 'reopen' AND g.decision_evidence IS NOT NULL
    WHERE cmd.command_id = NEW.command_id AND cmd.operation = 'request-reopening-review'
      AND cmd.actor_reference = NEW.requester_reference AND cmd.case_reference = NEW.case_reference
      AND c.state IN ('CLOSED','RESOLVED') AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 0
      AND json_extract(c.record_json,'$.version') = cmd.committed_version
  ) THEN RAISE(ABORT,'B09C2_REVIEW_DENIED') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM staff_active_reopening_reviews WHERE case_reference = NEW.case_reference
  ) THEN RAISE(ABORT,'B09C2_REVIEW_ALREADY_OPEN') END;
END;

-- Effective responsibility access is computed per case and per operation.
-- Personal assignment, Warehouse membership and ordinary grants remain independent.
CREATE VIEW staff_case_responsibility_access AS
SELECT c.case_reference, g.staff_ref, g.operation
FROM staff_effective_grants g
JOIN staff_individual_accounts i ON i.staff_ref = g.staff_ref
JOIN staff_role_responsibility_scopes s ON s.role_key = i.role_key AND s.operation = g.operation
CROSS JOIN private_support_cases c
WHERE (s.responsibility = 'work' AND (
  json_extract(c.record_json,'$.data.syntheticFacts.supportIntake.category') = 'TECHNICAL_GUIDANCE'
  OR COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 1
  OR json_extract(c.record_json,'$.data.syntheticFacts.supportIntake.safetyDisclosure') = 'AMBIGUOUS_REVIEW_REQUIRED'
)) OR EXISTS (
  SELECT 1 FROM staff_active_reopening_reviews r WHERE r.case_reference = c.case_reference AND r.reviewer_reference = g.staff_ref
);

DROP TRIGGER staff_command_commit_guard;
CREATE TRIGGER staff_command_commit_guard BEFORE INSERT ON staff_commands
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM private_support_cases c WHERE c.case_reference = NEW.case_reference
      AND json_extract(c.record_json,'$.version') = NEW.expected_version
  ) THEN RAISE(ABORT,'B09B_CASE_CHANGED') END;
  SELECT CASE WHEN COALESCE(NEW.session_expires,0) <= unixepoch() OR NOT EXISTS (
    SELECT 1 FROM staff_bindings b JOIN private_support_cases c ON c.case_reference = NEW.case_reference
    JOIN staff_effective_grants g ON g.staff_ref = b.staff_ref AND g.version = NEW.grant_version
      AND g.operation = CASE NEW.operation WHEN 'request-reopening-review' THEN 'assign' ELSE NEW.operation END
    JOIN staff_effective_grants v ON v.staff_ref = b.staff_ref AND v.operation = 'case'
    WHERE b.staff_ref = NEW.actor_reference AND b.version = NEW.binding_version
      AND (NEW.operation <> 'request-reopening-review' OR (g.record_scope = 'all' AND v.record_scope = 'all'))
      AND NOT EXISTS (
        SELECT 1 FROM staff_effective_grants s WHERE s.staff_ref = b.staff_ref AND s.operation IN ('case',g.operation)
          AND NOT (s.record_scope = 'all'
            OR (s.record_scope = 'assigned' AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS b.staff_ref)
            OR (s.record_scope = 'safety' AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 1)
            OR (s.department_read = 1 AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 0 AND EXISTS (
              SELECT 1 FROM staff_case_routing_intents r JOIN staff_department_members d ON d.department_key = r.department_key
              WHERE r.case_reference = c.case_reference AND d.staff_ref = b.staff_ref AND d.active = 1
            ))
            OR EXISTS (
              SELECT 1 FROM staff_case_responsibility_access z
              WHERE z.case_reference = c.case_reference AND z.staff_ref = b.staff_ref AND z.operation = s.operation
            ))
      )
      AND (NEW.operation NOT IN ('reopen','safety-disposition') OR
        (g.decision_evidence IS NOT NULL AND g.decision_evidence = NEW.authority_evidence))
  ) THEN RAISE(ABORT,'B09B_AUTHORIZATION_CHANGED') END;
  SELECT CASE WHEN NEW.operation = 'assign' AND NOT EXISTS (
    SELECT 1 FROM staff_assignable WHERE staff_ref = NEW.assignee_reference
  ) THEN RAISE(ABORT,'B09B_ASSIGNEE_CHANGED') END;
END;
