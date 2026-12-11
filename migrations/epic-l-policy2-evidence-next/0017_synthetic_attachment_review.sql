-- B11D4 opt-in successor; B11D2 prefix intentionally keeps legacy export guard active.
CREATE TABLE b11d2_inspection_claims(
 reference TEXT PRIMARY KEY, group_ref TEXT NOT NULL REFERENCES b11d2_groups(reference),
 slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 4), actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL, grant_version INTEGER NOT NULL, original_digest TEXT NOT NULL,
 started_at TEXT NOT NULL, UNIQUE(group_ref,slot,reference)
);
CREATE TABLE b11d2_inspection_results(
 claim_ref TEXT PRIMARY KEY REFERENCES b11d2_inspection_claims(reference),
 status TEXT NOT NULL CHECK(status IN ('CANDIDATE','REJECTED','UNAVAILABLE','UNCERTAIN','UNSUPPORTED')),
 engine TEXT, database_revision INTEGER, database_date TEXT, engine_attempt TEXT UNIQUE,
 preview_digest TEXT, preview_size INTEGER, preview_page INTEGER, completed_at TEXT NOT NULL,
 CHECK((status='CANDIDATE' AND engine IS NOT NULL AND database_revision>0 AND database_date IS NOT NULL AND engine_attempt IS NOT NULL AND length(preview_digest)=64 AND preview_size BETWEEN 1 AND 2097152 AND (preview_page IS NULL OR preview_page=1))
 OR (status<>'CANDIDATE' AND preview_digest IS NULL AND preview_size IS NULL AND preview_page IS NULL))
);
CREATE TABLE b11d2_review_decisions(
 group_ref TEXT NOT NULL REFERENCES b11d2_groups(reference), slot INTEGER NOT NULL,
 claim_ref TEXT NOT NULL REFERENCES b11d2_inspection_results(claim_ref),
 actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref), binding_version INTEGER NOT NULL,
 grant_version INTEGER NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('APPROVED_SYNTHETIC','REJECTED')),
 preview_digest TEXT NOT NULL, decided_at TEXT NOT NULL, PRIMARY KEY(group_ref,slot)
);
CREATE TRIGGER b11d4_claim_guard BEFORE INSERT ON b11d2_inspection_claims BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11d2_groups r JOIN staff_bindings b ON b.staff_ref=NEW.actor_ref
 JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref AND g.operation='inspect'
 JOIN staff_bindings u ON u.staff_ref=r.uploader JOIN b11_evidence_grants ug ON ug.staff_ref=u.staff_ref AND ug.case_ref=r.case_ref AND ug.operation='upload'
 JOIN private_support_cases c ON c.case_reference=r.case_ref
 JOIN b11d2_events e ON e.group_ref=r.reference AND e.slot=NEW.slot AND e.kind='ORIGINAL_STORED'
 WHERE r.reference=NEW.group_ref AND b.staff_ref<>r.uploader AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=NEW.binding_version AND g.active=1 AND g.version=NEW.grant_version
 AND u.state='ACTIVE' AND u.verification='VERIFIED' AND u.principal_type='human' AND u.version=r.binding_version AND ug.active=1 AND ug.version=r.grant_version
 AND e.original_digest=NEW.original_digest AND r.expires_at>NEW.started_at AND c.state<>'CLOSED' AND json_extract(c.record_json,'$.version')=r.case_version AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS r.case_owner)
 THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
 SELECT CASE WHEN (SELECT count(*) FROM b11d2_inspection_claims WHERE group_ref=NEW.group_ref AND slot=NEW.slot)>=3 OR EXISTS(
 SELECT 1 FROM b11d2_inspection_claims q LEFT JOIN b11d2_inspection_results s ON s.claim_ref=q.reference
 WHERE q.group_ref=NEW.group_ref AND q.slot=NEW.slot AND (s.status IS NULL OR s.status IN ('CANDIDATE','REJECTED','UNSUPPORTED')))
 THEN RAISE(ABORT,'EVIDENCE_INSPECTION_ALREADY_CLAIMED') END;
END;
CREATE TRIGGER b11d4_result_guard BEFORE INSERT ON b11d2_inspection_results BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11d2_inspection_claims q JOIN b11d2_groups r ON r.reference=q.group_ref
 JOIN staff_bindings b ON b.staff_ref=q.actor_ref JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref AND g.operation='inspect'
 JOIN staff_bindings u ON u.staff_ref=r.uploader JOIN b11_evidence_grants ug ON ug.staff_ref=u.staff_ref AND ug.case_ref=r.case_ref AND ug.operation='upload'
 JOIN private_support_cases c ON c.case_reference=r.case_ref
 WHERE q.reference=NEW.claim_ref AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=q.binding_version AND g.active=1 AND g.version=q.grant_version
 AND u.state='ACTIVE' AND u.verification='VERIFIED' AND u.principal_type='human' AND u.version=r.binding_version AND ug.active=1 AND ug.version=r.grant_version
 AND r.expires_at>NEW.completed_at AND c.state<>'CLOSED' AND json_extract(c.record_json,'$.version')=r.case_version AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS r.case_owner)
 THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
END;
CREATE TRIGGER b11d4_preview_guard BEFORE INSERT ON b11d2_events WHEN NEW.kind IN ('PREVIEW_RESERVED','PREVIEW_STORED') BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11d2_inspection_claims q JOIN b11d2_inspection_results s ON s.claim_ref=q.reference
 WHERE q.group_ref=NEW.group_ref AND q.slot=NEW.slot AND q.original_digest=NEW.original_digest AND s.status='CANDIDATE' AND s.preview_digest=NEW.preview_digest AND s.preview_size=NEW.preview_size)
 THEN RAISE(ABORT,'EVIDENCE_INSPECTION_REQUIRED') END;
END;
CREATE TRIGGER b11d4_decision_guard BEFORE INSERT ON b11d2_review_decisions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM b11d2_groups r JOIN b11d2_inspection_claims q ON q.group_ref=r.reference AND q.slot=NEW.slot
 JOIN b11d2_inspection_results s ON s.claim_ref=q.reference JOIN b11d2_events e ON e.group_ref=r.reference AND e.slot=q.slot AND e.kind='PREVIEW_STORED'
 JOIN staff_bindings b ON b.staff_ref=NEW.actor_ref JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref AND g.operation='inspect'
 JOIN private_support_cases c ON c.case_reference=r.case_ref
 JOIN staff_bindings u ON u.staff_ref=r.uploader JOIN b11_evidence_grants ug ON ug.staff_ref=u.staff_ref AND ug.case_ref=r.case_ref AND ug.operation='upload'
 WHERE u.state='ACTIVE' AND u.verification='VERIFIED' AND u.principal_type='human' AND u.version=r.binding_version AND ug.active=1 AND ug.version=r.grant_version AND r.reference=NEW.group_ref AND q.reference=NEW.claim_ref AND s.status='CANDIDATE' AND s.preview_digest=NEW.preview_digest AND e.preview_digest=NEW.preview_digest
 AND b.staff_ref<>r.uploader AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=NEW.binding_version AND g.active=1 AND g.version=NEW.grant_version
 AND c.state<>'CLOSED' AND json_extract(c.record_json,'$.version')=r.case_version AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS r.case_owner
 AND NOT EXISTS(SELECT 1 FROM b11d2_events x WHERE x.group_ref=r.reference AND x.slot=q.slot AND x.kind='INSPECTION_REJECTED'))
 THEN RAISE(ABORT,'EVIDENCE_REVIEW_DENIED') END;
END;
CREATE TRIGGER b11d4_inspection_claims_update BEFORE UPDATE ON b11d2_inspection_claims BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d4_inspection_claims_delete BEFORE DELETE ON b11d2_inspection_claims BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d4_inspection_results_update BEFORE UPDATE ON b11d2_inspection_results BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d4_inspection_results_delete BEFORE DELETE ON b11d2_inspection_results BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d4_review_decisions_update BEFORE UPDATE ON b11d2_review_decisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d4_review_decisions_delete BEFORE DELETE ON b11d2_review_decisions BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
