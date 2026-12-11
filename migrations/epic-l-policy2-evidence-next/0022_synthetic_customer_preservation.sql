-- B11F4D local customer preservation; no application restoration or disposition.
CREATE TABLE b11f4_preservation_workspace (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), source_ref TEXT NOT NULL UNIQUE,
 purpose TEXT NOT NULL CHECK(purpose='LOCAL_SYNTHETIC_CUSTOMER_PRESERVATION')
);
CREATE TABLE b11f4_preservation_grants (
 staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 operation TEXT NOT NULL CHECK(operation IN('capture','approve','verify')),
 active INTEGER NOT NULL CHECK(active IN(0,1)), version INTEGER NOT NULL CHECK(version>0),
 expires_at TEXT NOT NULL, PRIMARY KEY(staff_ref,operation)
);
CREATE TABLE b11f4_preservation_jobs (
 reference TEXT PRIMARY KEY, requester TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL, grant_version INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE b11f4_preservation_approvals (
 job_ref TEXT PRIMARY KEY REFERENCES b11f4_preservation_jobs(reference),
 approver TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL, grant_version INTEGER NOT NULL,
 snapshot_digest TEXT NOT NULL CHECK(length(snapshot_digest)=64), approved_at TEXT NOT NULL
);
CREATE TRIGGER b11f4_preservation_grant_guard BEFORE UPDATE ON b11f4_preservation_grants
 WHEN NEW.staff_ref<>OLD.staff_ref OR NEW.operation<>OLD.operation OR NEW.version<>OLD.version+1
 BEGIN SELECT RAISE(ABORT,'ARCHIVE_AUTHORITY_CHANGED'); END;
CREATE TRIGGER b11f4_preservation_grant_delete BEFORE DELETE ON b11f4_preservation_grants BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_approval_guard BEFORE INSERT ON b11f4_preservation_approvals BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11f4_preservation_jobs j JOIN staff_bindings b ON b.staff_ref=NEW.approver JOIN b11f4_preservation_grants g ON g.staff_ref=b.staff_ref AND g.operation='approve' WHERE j.reference=NEW.job_ref AND j.requester<>NEW.approver AND j.expires_at>NEW.approved_at AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=NEW.binding_version AND g.active=1 AND g.version=NEW.grant_version AND g.expires_at>NEW.approved_at) THEN RAISE(ABORT,'ARCHIVE_AUTHORITY_CHANGED') END;
END;
CREATE TRIGGER b11f4_preservation_workspace_update BEFORE UPDATE ON b11f4_preservation_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_workspace_delete BEFORE DELETE ON b11f4_preservation_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_jobs_update BEFORE UPDATE ON b11f4_preservation_jobs BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_jobs_delete BEFORE DELETE ON b11f4_preservation_jobs BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_approvals_update BEFORE UPDATE ON b11f4_preservation_approvals BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preservation_approvals_delete BEFORE DELETE ON b11f4_preservation_approvals BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
