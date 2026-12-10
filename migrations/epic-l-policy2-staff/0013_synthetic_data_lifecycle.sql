CREATE TABLE b11_workspace (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  purpose TEXT NOT NULL CHECK (purpose='LOCAL_SYNTHETIC'),
  policy_revision TEXT NOT NULL CHECK (policy_revision='B11A-SYNTHETIC-1')
);
CREATE TRIGGER b11_workspace_no_update BEFORE UPDATE ON b11_workspace BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_workspace_no_delete BEFORE DELETE ON b11_workspace BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TABLE b11_grants (
  staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL CHECK (operation IN ('inspect','manage_hold','legal_hold','privacy_review','privacy_approve','archive_review','backup_review')),
  subject_ref TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  PRIMARY KEY (staff_ref,operation,subject_ref)
);
CREATE TRIGGER b11_grant_version BEFORE UPDATE ON b11_grants
WHEN NEW.version<>OLD.version+1 OR NEW.staff_ref<>OLD.staff_ref OR NEW.operation<>OLD.operation OR NEW.subject_ref<>OLD.subject_ref
BEGIN SELECT RAISE(ABORT,'B11_GRANT_VERSION'); END;

CREATE TABLE b11_requests (
  reference TEXT PRIMARY KEY,
  subject_ref TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('access','correction','export','deletion')),
  state TEXT NOT NULL CHECK (state IN ('CREATED','VERIFIED','AUTHORIZED','DISCOVERED','ASSESSED','APPROVED','REJECTED','READY','RECORDED')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  created_at TEXT NOT NULL
);
CREATE TABLE b11_request_evidence (
  audit_id TEXT PRIMARY KEY,
  request_ref TEXT NOT NULL REFERENCES b11_requests(reference),
  evidence_ref TEXT NOT NULL
);
CREATE TABLE b11_subject_verifications (
  subject_ref TEXT PRIMARY KEY,
  evidence_ref TEXT NOT NULL UNIQUE,
  verified_until TEXT NOT NULL
);
CREATE TABLE b11_holds (
  reference TEXT PRIMARY KEY,
  subject_ref TEXT NOT NULL,
  case_ref TEXT REFERENCES private_support_cases(case_reference),
  kind TEXT NOT NULL CHECK (kind IN ('OPEN_SUPPORT','SERIOUS_SAFETY','WARRANTY_DISPUTE','LEGAL','INVESTIGATION','PRIVACY_REQUEST','RESTORE_REVIEW')),
  actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  placed_at TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  release_rule TEXT NOT NULL CHECK (release_rule IN ('MANUAL_REVIEW','INDEPENDENT_LEGAL_REVIEW'))
);
CREATE TABLE b11_hold_releases (
  hold_ref TEXT PRIMARY KEY REFERENCES b11_holds(reference),
  actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  released_at TEXT NOT NULL,
  evidence_ref TEXT NOT NULL
);
CREATE TABLE b11_actions (
  audit_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('HOLD_PLACED','HOLD_RELEASED','REQUEST_CREATED','REQUEST_STEP','EXPORT_PLANNED')),
  target_ref TEXT NOT NULL,
  subject_ref TEXT NOT NULL,
  actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL,
  binding_version INTEGER NOT NULL,
  grant_subject TEXT NOT NULL,
  grant_version INTEGER NOT NULL,
  expected_version INTEGER,
  occurred_at TEXT NOT NULL
);
CREATE TRIGGER b11_action_guard BEFORE INSERT ON b11_actions
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM b11_workspace WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC')
    OR NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC')
    OR NOT EXISTS (SELECT 1 FROM staff_bindings b JOIN b11_grants g USING(staff_ref)
      WHERE b.staff_ref=NEW.actor_ref AND b.version=NEW.binding_version AND b.state='ACTIVE' AND b.verification='VERIFIED'
        AND b.principal_type='human' AND g.operation=NEW.operation AND g.subject_ref=NEW.grant_subject
        AND g.subject_ref IN ('*',NEW.subject_ref) AND g.version=NEW.grant_version AND g.active=1)
    THEN RAISE(ABORT,'B11_AUTHORITY_CHANGED') END;
  SELECT CASE WHEN NEW.kind='REQUEST_STEP' AND NOT EXISTS (SELECT 1 FROM b11_requests r
    WHERE r.reference=NEW.target_ref AND r.subject_ref=NEW.subject_ref AND r.version=NEW.expected_version)
    THEN RAISE(ABORT,'B11_REQUEST_CHANGED') END;
  SELECT CASE WHEN NEW.kind='HOLD_RELEASED' AND NOT EXISTS (SELECT 1 FROM b11_holds h
    WHERE h.reference=NEW.target_ref AND h.subject_ref=NEW.subject_ref
    AND ((h.release_rule='INDEPENDENT_LEGAL_REVIEW' AND NEW.operation='legal_hold' AND h.actor_ref<>NEW.actor_ref)
      OR (h.release_rule='MANUAL_REVIEW' AND NEW.operation='manage_hold'))
    AND NOT EXISTS(SELECT 1 FROM b11_hold_releases r WHERE r.hold_ref=h.reference))
    THEN RAISE(ABORT,'B11_RELEASE_DENIED') END;
END;
CREATE TRIGGER b11_actions_no_update BEFORE UPDATE ON b11_actions BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_actions_no_delete BEFORE DELETE ON b11_actions BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_holds_no_update BEFORE UPDATE ON b11_holds BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_holds_no_delete BEFORE DELETE ON b11_holds BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_releases_no_update BEFORE UPDATE ON b11_hold_releases BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_releases_no_delete BEFORE DELETE ON b11_hold_releases BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_no_update BEFORE UPDATE ON b11_request_evidence BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_no_delete BEFORE DELETE ON b11_request_evidence BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;

CREATE TABLE b11_export_manifests (
  reference TEXT PRIMARY KEY REFERENCES b11_actions(audit_id),
  manifest_json TEXT NOT NULL CHECK (json_valid(manifest_json))
);
CREATE TRIGGER b11_manifest_no_update BEFORE UPDATE ON b11_export_manifests BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_manifest_no_delete BEFORE DELETE ON b11_export_manifests BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;

CREATE TABLE b11_request_decisions (
  audit_id TEXT PRIMARY KEY REFERENCES b11_actions(audit_id),
  request_ref TEXT NOT NULL REFERENCES b11_requests(reference),
  state TEXT NOT NULL,
  discovery_json TEXT CHECK (discovery_json IS NULL OR json_valid(discovery_json)),
  preservation_json TEXT CHECK (preservation_json IS NULL OR json_valid(preservation_json)),
  proposed_action TEXT CHECK (proposed_action IN ('review_scoped_export','review_correction','review_deletion')),
  execution TEXT NOT NULL CHECK (execution='DRY_RUN_ONLY')
);
CREATE TRIGGER b11_decisions_no_update BEFORE UPDATE ON b11_request_decisions BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
CREATE TRIGGER b11_decisions_no_delete BEFORE DELETE ON b11_request_decisions BEGIN SELECT RAISE(ABORT,'B11_APPEND_ONLY'); END;
