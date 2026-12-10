CREATE TABLE b11c_workspace (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  source_ref TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK(purpose='LOCAL_SYNTHETIC_ARCHIVE'),
  epoch INTEGER NOT NULL DEFAULT 0 CHECK(epoch>=0)
);
CREATE TABLE b11c_grants (
  staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL CHECK(operation IN ('PREPARE','APPROVE','CREATE','CUSTODY','RESTORE','RESTORE_APPROVE','VALIDATE','DISPOSITION','DISPOSITION_APPROVE','EXECUTE','RECONCILE','RECONCILE_IDENTITY','APPROVE_IDENTITY_RESTRICTION')),
  scope_ref TEXT NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  version INTEGER NOT NULL CHECK(version>0),
  expires_at TEXT NOT NULL,
  PRIMARY KEY(staff_ref,operation,scope_ref)
);
CREATE TABLE b11c_jobs (
  reference TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('portability','case','archive','backup','restore','disposition','identity_restriction','payload_restriction')),
  scope_ref TEXT NOT NULL,
  requester TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE b11c_job_events (
  job_ref TEXT NOT NULL REFERENCES b11c_jobs(reference),
  action TEXT NOT NULL CHECK(action IN ('PREPARED','APPROVED','CREATED','RESTORED','VALIDATED','REMOVAL_AUTHORIZED','REMOVAL_ATTEMPTED','REMOVAL_UNCERTAIN','ABSENCE_VERIFIED','DISPOSITION_COMPLETED','REMOVAL_CANCELLED','RESTRICTION_RECORDED')),
  actor TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
  operation TEXT NOT NULL,
  grant_scope TEXT NOT NULL,
  binding_version INTEGER NOT NULL,
  grant_version INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  details_json TEXT NOT NULL CHECK(json_valid(details_json)),
  PRIMARY KEY(job_ref,action)
);
CREATE TABLE b11c_private_marks (
  reference TEXT PRIMARY KEY REFERENCES b11_evidence_reservations(reference),
  case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  source_event TEXT NOT NULL REFERENCES private_events(event_id),
  subject_ref TEXT NOT NULL,
  fixture_policy TEXT NOT NULL CHECK(fixture_policy='B11C-DISPOSABLE-ONLY-1')
);
CREATE TABLE b11c_private_payloads (
  reference TEXT PRIMARY KEY REFERENCES b11c_private_marks(reference),
  private_text TEXT NOT NULL
);
CREATE TABLE b11c_removal_claims (
  job_ref TEXT PRIMARY KEY REFERENCES b11c_jobs(reference),
  evidence_ref TEXT NOT NULL REFERENCES b11c_private_marks(reference),
  case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  subject_ref TEXT NOT NULL,
  started_at TEXT NOT NULL
);
CREATE TRIGGER b11c_job_authority BEFORE INSERT ON b11c_job_events
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM b11c_jobs j JOIN staff_bindings b ON b.staff_ref=NEW.actor
    JOIN b11c_grants g ON g.staff_ref=b.staff_ref AND g.operation=NEW.operation AND g.scope_ref=NEW.grant_scope
    CROSS JOIN b11c_workspace w CROSS JOIN staff_workspace_guard s
    WHERE j.reference=NEW.job_ref AND w.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND s.purpose='LOCAL_SYNTHETIC'
      AND b.principal_type='human' AND b.verification='VERIFIED' AND b.state='ACTIVE' AND b.version=NEW.binding_version
      AND g.active=1 AND g.version=NEW.grant_version AND g.expires_at>NEW.occurred_at
      AND (g.scope_ref='*' OR g.scope_ref=j.scope_ref)
      AND (j.expires_at>NEW.occurred_at OR NEW.action IN ('ABSENCE_VERIFIED','DISPOSITION_COMPLETED','REMOVAL_CANCELLED'))
      AND (NEW.action NOT IN ('APPROVED','VALIDATED') OR j.requester<>NEW.actor)
      AND (NEW.action NOT IN ('CREATED','RESTORED','VALIDATED','REMOVAL_AUTHORIZED','REMOVAL_ATTEMPTED','RESTRICTION_RECORDED') OR EXISTS (
         SELECT 1 FROM b11c_job_events e JOIN staff_bindings approver ON approver.staff_ref=e.actor
           JOIN b11c_grants a ON a.staff_ref=e.actor AND a.operation=e.operation AND a.scope_ref=e.grant_scope
         WHERE e.job_ref=j.reference AND e.action='APPROVED' AND approver.state='ACTIVE' AND approver.version=e.binding_version
           AND a.active=1 AND a.version=e.grant_version AND a.expires_at>NEW.occurred_at))
    ) THEN RAISE(ABORT,'B11C_AUTHORITY_CHANGED') END;
END;

CREATE TRIGGER b11c_hold_fence BEFORE INSERT ON b11_holds WHEN EXISTS (
  SELECT 1 FROM b11c_removal_claims c WHERE c.subject_ref=NEW.subject_ref
    AND (NEW.case_ref IS NULL OR NEW.case_ref=c.case_ref)
    AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=c.job_ref AND e.action IN ('DISPOSITION_COMPLETED','REMOVAL_CANCELLED')))
BEGIN SELECT RAISE(ABORT,'B11C_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11c_privacy_fence BEFORE INSERT ON b11_requests WHEN EXISTS (
  SELECT 1 FROM b11c_removal_claims c WHERE c.subject_ref=NEW.subject_ref
    AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=c.job_ref AND e.action IN ('DISPOSITION_COMPLETED','REMOVAL_CANCELLED')))
BEGIN SELECT RAISE(ABORT,'B11C_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11c_case_fence BEFORE UPDATE ON private_support_cases WHEN EXISTS (
  SELECT 1 FROM b11c_removal_claims c WHERE c.case_ref=OLD.case_reference
    AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=c.job_ref AND e.action IN ('DISPOSITION_COMPLETED','REMOVAL_CANCELLED')))
BEGIN SELECT RAISE(ABORT,'B11C_CUSTODY_RECONCILIATION_REQUIRED'); END;

CREATE TRIGGER b11c_claim_guard BEFORE INSERT ON b11c_removal_claims
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM b11c_private_marks m JOIN private_support_cases c ON c.case_reference=m.case_ref
    JOIN b11c_jobs j ON j.reference=NEW.job_ref AND j.purpose='disposition' AND j.scope_ref=m.reference
    WHERE m.reference=NEW.evidence_ref AND m.case_ref=NEW.case_ref AND m.subject_ref=NEW.subject_ref
      AND c.state='CLOSED' AND c.safety_disposition NOT IN ('SAFETY_HOLD','SAFETY_REVIEW_REQUIRED')
      AND NOT EXISTS(SELECT 1 FROM b11c_removal_claims x WHERE x.case_ref=m.case_ref
        AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=x.job_ref AND e.action='REMOVAL_CANCELLED'))
      AND NOT EXISTS(SELECT 1 FROM b11_holds h WHERE h.subject_ref=m.subject_ref AND (h.case_ref IS NULL OR h.case_ref=m.case_ref)
        AND NOT EXISTS(SELECT 1 FROM b11_hold_releases r WHERE r.hold_ref=h.reference))
      AND NOT EXISTS(SELECT 1 FROM b11_requests q WHERE q.subject_ref=m.subject_ref AND q.state NOT IN ('RECORDED','REJECTED'))
  ) THEN RAISE(ABORT,'B11C_PRESERVATION_REQUIRED') END;
END;
CREATE TRIGGER b11c_disposition_payload_guard BEFORE DELETE ON b11c_private_payloads
WHEN NOT EXISTS (SELECT 1 FROM b11c_removal_claims c JOIN b11c_job_events e ON e.job_ref=c.job_ref
  WHERE c.evidence_ref=OLD.reference AND e.action='ABSENCE_VERIFIED')
BEGIN SELECT RAISE(ABORT,'B11C_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11c_job_immutable_update BEFORE UPDATE ON b11c_jobs BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_job_immutable_delete BEFORE DELETE ON b11c_jobs BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_event_immutable_update BEFORE UPDATE ON b11c_job_events BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_event_immutable_delete BEFORE DELETE ON b11c_job_events BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_mark_immutable_update BEFORE UPDATE ON b11c_private_marks BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_mark_immutable_delete BEFORE DELETE ON b11c_private_marks BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_claim_immutable_update BEFORE UPDATE ON b11c_removal_claims BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_claim_immutable_delete BEFORE DELETE ON b11c_removal_claims BEGIN SELECT RAISE(ABORT,'B11C_APPEND_ONLY'); END;
CREATE TRIGGER b11c_grant_version BEFORE UPDATE ON b11c_grants
WHEN NEW.version<>OLD.version+1 OR NEW.staff_ref<>OLD.staff_ref OR NEW.operation<>OLD.operation OR NEW.scope_ref<>OLD.scope_ref
BEGIN SELECT RAISE(ABORT,'B11C_GRANT_VERSION'); END;

CREATE TRIGGER b11c_epoch_hold AFTER INSERT ON b11_holds BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_release AFTER INSERT ON b11_hold_releases BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_privacy AFTER INSERT ON b11_requests BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_privacy_step AFTER UPDATE ON b11_requests BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_case AFTER UPDATE ON private_support_cases BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_binding AFTER UPDATE ON staff_bindings BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_evidence AFTER INSERT ON b11_evidence_events BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
CREATE TRIGGER b11c_epoch_removal AFTER INSERT ON b11c_job_events
WHEN NEW.action IN ('REMOVAL_AUTHORIZED','REMOVAL_ATTEMPTED','REMOVAL_UNCERTAIN','ABSENCE_VERIFIED','DISPOSITION_COMPLETED','REMOVAL_CANCELLED','RESTRICTION_RECORDED')
BEGIN UPDATE b11c_workspace SET epoch=epoch+1; END;
