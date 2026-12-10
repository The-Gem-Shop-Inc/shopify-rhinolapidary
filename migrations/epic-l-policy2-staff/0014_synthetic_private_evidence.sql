CREATE TABLE b11_evidence_workspace (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  purpose TEXT NOT NULL CHECK (purpose='LOCAL_SYNTHETIC'),
  policy_revision TEXT NOT NULL CHECK (policy_revision='B11B-SYNTHETIC-1')
);
CREATE TABLE b11_evidence_grants (
  staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  operation TEXT NOT NULL CHECK (operation IN ('metadata','download','upload','inspect','replace','recover','disposition_review')),
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  version INTEGER NOT NULL CHECK (version>0),
  PRIMARY KEY (staff_ref,case_ref,operation)
);
CREATE TRIGGER b11_evidence_grant_version BEFORE UPDATE ON b11_evidence_grants
WHEN NEW.version<>OLD.version+1 OR NEW.staff_ref<>OLD.staff_ref OR NEW.case_ref<>OLD.case_ref OR NEW.operation<>OLD.operation
BEGIN SELECT RAISE(ABORT,'EVIDENCE_GRANT_VERSION'); END;

CREATE TABLE b11_evidence_reservations (
  reference TEXT PRIMARY KEY,
  case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  event_ref TEXT NOT NULL REFERENCES private_events(event_id),
  purpose TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source='STAFF'),
  uploader TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  command_ref TEXT NOT NULL,
  case_version INTEGER NOT NULL,
  case_owner TEXT,
  storage_ref TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL CHECK (length(digest)=64),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  declared_type TEXT NOT NULL CHECK (declared_type='image/png'),
  replacement_of TEXT REFERENCES b11_evidence_revisions(reference),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  retention_class TEXT NOT NULL CHECK (retention_class='attachment'),
  scope TEXT NOT NULL CHECK (scope='RESTRICTED_CASE_EVIDENCE'),
  UNIQUE(uploader,command_ref)
);
CREATE INDEX b11_evidence_by_case ON b11_evidence_reservations(case_ref,created_at);
CREATE TABLE b11_evidence_revisions (
  reference TEXT PRIMARY KEY REFERENCES b11_evidence_reservations(reference),
  revision INTEGER NOT NULL CHECK (revision>0),
  root_ref TEXT NOT NULL REFERENCES b11_evidence_reservations(reference),
  replaces TEXT UNIQUE REFERENCES b11_evidence_revisions(reference),
  reason TEXT CHECK (reason IN ('CORRECTED_CAPTURE','ADDITIONAL_CLARITY')),
  detected_type TEXT NOT NULL CHECK (detected_type='image/png'),
  admitted_at TEXT NOT NULL,
  UNIQUE(root_ref,revision),
  CHECK ((revision=1 AND replaces IS NULL AND reason IS NULL) OR (revision>1 AND replaces IS NOT NULL AND reason IS NOT NULL))
);
CREATE TABLE b11_evidence_events (
  id INTEGER PRIMARY KEY,
  evidence_ref TEXT NOT NULL REFERENCES b11_evidence_reservations(reference),
  kind TEXT NOT NULL CHECK (kind IN ('STORED','STRUCTURE_REJECTED','INSPECTION_UNAVAILABLE','INSPECTION_UNCERTAIN','INSPECTION_REJECTED','ADMITTED','STORAGE_MISSING','RECONCILED')),
  actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL,
  binding_version INTEGER NOT NULL,
  grant_version INTEGER NOT NULL,
  detail_code TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX b11_evidence_event_sequence ON b11_evidence_events(evidence_ref,id);
CREATE UNIQUE INDEX b11_evidence_milestones ON b11_evidence_events(evidence_ref,kind)
  WHERE kind NOT IN ('STORAGE_MISSING','RECONCILED');
CREATE TRIGGER b11_evidence_event_guard BEFORE INSERT ON b11_evidence_events
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM b11_evidence_reservations r JOIN staff_bindings b ON b.staff_ref=NEW.actor_ref
      JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref AND g.operation=NEW.operation
      CROSS JOIN b11_evidence_workspace w CROSS JOIN staff_workspace_guard s
    WHERE r.reference=NEW.evidence_ref AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human'
      AND b.version=NEW.binding_version AND g.active=1 AND g.version=NEW.grant_version
      AND w.purpose='LOCAL_SYNTHETIC' AND w.policy_revision='B11B-SYNTHETIC-1' AND s.purpose='LOCAL_SYNTHETIC'
      AND ((NEW.kind IN ('STORED','STRUCTURE_REJECTED') AND (g.operation='recover' OR (g.operation='upload' AND r.uploader=b.staff_ref)))
        OR (NEW.kind IN ('ADMITTED','INSPECTION_UNAVAILABLE','INSPECTION_UNCERTAIN','INSPECTION_REJECTED') AND g.operation='inspect')
        OR (NEW.kind IN ('STORAGE_MISSING','RECONCILED') AND g.operation='recover')))
    THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
  SELECT CASE WHEN NEW.kind='ADMITTED' AND (
    NOT EXISTS (SELECT 1 FROM b11_evidence_events WHERE evidence_ref=NEW.evidence_ref AND kind='STORED')
    OR EXISTS (SELECT 1 FROM b11_evidence_events WHERE evidence_ref=NEW.evidence_ref AND kind IN ('STRUCTURE_REJECTED','INSPECTION_REJECTED'))
    OR NOT EXISTS (
      SELECT 1 FROM b11_evidence_reservations r JOIN private_support_cases c ON c.case_reference=r.case_ref
      JOIN staff_bindings b ON b.staff_ref=r.uploader
      JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref AND g.operation='upload'
      WHERE r.reference=NEW.evidence_ref AND r.expires_at>NEW.occurred_at AND c.state<>'CLOSED'
        AND json_extract(c.record_json,'$.version')=r.case_version
        AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS r.case_owner
        AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND g.active=1
        AND (r.replacement_of IS NULL OR EXISTS (SELECT 1 FROM b11_evidence_grants rep
          WHERE rep.staff_ref=r.uploader AND rep.case_ref=r.case_ref AND rep.operation='replace' AND rep.active=1))))
    THEN RAISE(ABORT,'EVIDENCE_ADMISSION_DENIED') END;
END;

CREATE TRIGGER b11_evidence_workspace_update BEFORE UPDATE ON b11_evidence_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_workspace_delete BEFORE DELETE ON b11_evidence_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_reservation_update BEFORE UPDATE ON b11_evidence_reservations BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_reservation_delete BEFORE DELETE ON b11_evidence_reservations BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_revision_update BEFORE UPDATE ON b11_evidence_revisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_revision_delete BEFORE DELETE ON b11_evidence_revisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_event_update BEFORE UPDATE ON b11_evidence_events BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_event_delete BEFORE DELETE ON b11_evidence_events BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;

CREATE TABLE b11_evidence_orphans (
  storage_ref TEXT PRIMARY KEY,
  reviewer TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  observed_at TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition='PRESERVE_UNCONFIRMED')
);
CREATE TRIGGER b11_evidence_orphan_update BEFORE UPDATE ON b11_evidence_orphans BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11_evidence_orphan_delete BEFORE DELETE ON b11_evidence_orphans BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
