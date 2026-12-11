-- B11F4C local-only exact-group staff custody and independent review.
CREATE TABLE b11f4_review_grants (
 group_ref TEXT NOT NULL REFERENCES b11f4_groups(reference),
 staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 operation TEXT NOT NULL CHECK(operation IN ('inspect','review','preview')),
 active INTEGER NOT NULL CHECK(active IN(0,1)), version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(group_ref,staff_ref,operation)
);
CREATE TABLE b11f4_inspections (
 reference TEXT PRIMARY KEY, group_ref TEXT NOT NULL, slot INTEGER NOT NULL,
 actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL, grant_version INTEGER NOT NULL,
 original_digest TEXT NOT NULL, started_at TEXT NOT NULL,
 FOREIGN KEY(group_ref,slot) REFERENCES b11f4_stored(group_ref,slot),
 UNIQUE(group_ref,slot)
);
CREATE TABLE b11f4_inspection_results (
 claim_ref TEXT PRIMARY KEY REFERENCES b11f4_inspections(reference),
 status TEXT NOT NULL CHECK(status IN('CANDIDATE','REJECTED','UNAVAILABLE','UNCERTAIN','UNSUPPORTED')),
 engine TEXT, database_revision INTEGER, database_date TEXT, engine_attempt TEXT UNIQUE,
 preview_digest TEXT, preview_size INTEGER, preview_page INTEGER, completed_at TEXT NOT NULL,
 CHECK((status='CANDIDATE' AND engine IS NOT NULL AND database_revision>0 AND database_date IS NOT NULL AND engine_attempt IS NOT NULL AND length(preview_digest)=64 AND preview_size BETWEEN 1 AND 2097152 AND (preview_page IS NULL OR preview_page=1)) OR (status<>'CANDIDATE' AND preview_digest IS NULL AND preview_size IS NULL AND preview_page IS NULL))
);
CREATE TABLE b11f4_preview_stored (
 claim_ref TEXT PRIMARY KEY REFERENCES b11f4_inspection_results(claim_ref),
 digest TEXT NOT NULL, stored_at TEXT NOT NULL
);
CREATE TABLE b11f4_review_decisions (
 claim_ref TEXT PRIMARY KEY REFERENCES b11f4_preview_stored(claim_ref),
 actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL, grant_version INTEGER NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN('APPROVED_SYNTHETIC','REJECTED')),
 digest TEXT NOT NULL, decided_at TEXT NOT NULL
);
CREATE VIEW b11f4_current_targets AS
 SELECT g.reference FROM b11f4_groups g JOIN intake_receipts r ON r.receipt_id=g.receipt_id
 CROSS JOIN b11f4_workspace w CROSS JOIN staff_workspace_guard s
 WHERE w.purpose='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE' AND s.purpose='LOCAL_SYNTHETIC'
 AND r.state='COMPLETED' AND r.production_authority=0 AND r.customer_activation_permitted=0 AND r.receipt_token_revoked_at IS NULL
 AND ((r.submission_kind='REGISTRATION' AND EXISTS(SELECT 1 FROM private_registrations x WHERE x.registration_id=g.target_ref AND x.receipt_id=r.receipt_id AND x.customer_reference=r.customer_reference AND json_extract(x.record_json,'$.version')=g.target_version))
 OR (r.submission_kind='SUPPORT' AND EXISTS(SELECT 1 FROM private_support_cases x WHERE x.case_reference=g.target_ref AND x.receipt_id=r.receipt_id AND x.customer_reference=r.customer_reference AND x.state<>'CLOSED' AND json_extract(x.record_json,'$.version')=g.target_version)));
CREATE VIEW b11f4_current_review_grants AS SELECT g.group_ref,g.staff_ref,g.operation,g.version grant_version,b.version binding_version FROM b11f4_review_grants g JOIN staff_bindings b USING(staff_ref) JOIN b11f4_current_targets t ON t.reference=g.group_ref WHERE g.active=1 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human';
CREATE TRIGGER b11f4_review_grant_guard BEFORE UPDATE ON b11f4_review_grants WHEN NEW.group_ref<>OLD.group_ref OR NEW.staff_ref<>OLD.staff_ref OR NEW.operation<>OLD.operation OR NEW.version<>OLD.version+1 BEGIN SELECT RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED'); END;
CREATE TRIGGER b11f4_review_grant_delete BEFORE DELETE ON b11f4_review_grants BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_inspection_guard BEFORE INSERT ON b11f4_inspections BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11f4_current_review_grants a JOIN b11f4_stored s ON s.group_ref=a.group_ref WHERE a.group_ref=NEW.group_ref AND a.staff_ref=NEW.actor_ref AND a.operation='inspect' AND a.binding_version=NEW.binding_version AND a.grant_version=NEW.grant_version AND s.slot=NEW.slot AND s.digest=NEW.original_digest) THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
END;
CREATE TRIGGER b11f4_result_guard BEFORE INSERT ON b11f4_inspection_results BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11f4_inspections i JOIN b11f4_current_review_grants a ON a.group_ref=i.group_ref AND a.staff_ref=i.actor_ref AND a.operation='inspect' WHERE i.reference=NEW.claim_ref AND a.binding_version=i.binding_version AND a.grant_version=i.grant_version) THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
END;
CREATE TRIGGER b11f4_preview_guard BEFORE INSERT ON b11f4_preview_stored BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11f4_inspection_results r JOIN b11f4_inspections i ON i.reference=r.claim_ref JOIN b11f4_current_review_grants a ON a.group_ref=i.group_ref AND a.staff_ref=i.actor_ref AND a.operation='inspect' WHERE i.reference=NEW.claim_ref AND r.status='CANDIDATE' AND r.preview_digest=NEW.digest AND a.binding_version=i.binding_version AND a.grant_version=i.grant_version) THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
END;
CREATE TRIGGER b11f4_decision_guard BEFORE INSERT ON b11f4_review_decisions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11f4_inspections i JOIN b11f4_inspection_results r ON r.claim_ref=i.reference JOIN b11f4_preview_stored p ON p.claim_ref=i.reference JOIN b11f4_current_review_grants a ON a.group_ref=i.group_ref AND a.staff_ref=NEW.actor_ref AND a.operation='review' WHERE i.reference=NEW.claim_ref AND i.actor_ref<>NEW.actor_ref AND a.binding_version=NEW.binding_version AND a.grant_version=NEW.grant_version AND r.status='CANDIDATE' AND p.digest=NEW.digest AND r.preview_digest=NEW.digest) THEN RAISE(ABORT,'EVIDENCE_REVIEW_DENIED') END;
END;
CREATE TRIGGER b11f4_inspections_update BEFORE UPDATE ON b11f4_inspections BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_inspections_delete BEFORE DELETE ON b11f4_inspections BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_inspection_results_update BEFORE UPDATE ON b11f4_inspection_results BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_inspection_results_delete BEFORE DELETE ON b11f4_inspection_results BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preview_stored_update BEFORE UPDATE ON b11f4_preview_stored BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_preview_stored_delete BEFORE DELETE ON b11f4_preview_stored BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_review_decisions_update BEFORE UPDATE ON b11f4_review_decisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11f4_review_decisions_delete BEFORE DELETE ON b11f4_review_decisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
