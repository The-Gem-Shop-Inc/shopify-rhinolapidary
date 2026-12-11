-- Opt-in B11D2 fixture only. Do not add to historical application migration chain.
CREATE TABLE b11d2_workspace (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 purpose TEXT NOT NULL CHECK(purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS')
);
CREATE TABLE b11d2_preview_grants (
 staff_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(staff_ref,case_ref)
);
CREATE TRIGGER b11d2_preview_grant_version BEFORE UPDATE ON b11d2_preview_grants
WHEN NEW.version<>OLD.version+1 OR NEW.staff_ref<>OLD.staff_ref OR NEW.case_ref<>OLD.case_ref
BEGIN SELECT RAISE(ABORT,'EVIDENCE_GRANT_VERSION'); END;
CREATE TABLE b11d2_groups (
 reference TEXT PRIMARY KEY,
 case_ref TEXT NOT NULL REFERENCES private_support_cases(case_reference),
 event_ref TEXT NOT NULL REFERENCES private_events(event_id),
 uploader TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 command_ref TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose IN ('MACHINE_PHOTO','SERIAL','PURCHASE','TECHNICAL','SAFETY','WARRANTY','CARRIER','CORRESPONDENCE')),
 case_version INTEGER NOT NULL,
 case_owner TEXT,
 binding_version INTEGER NOT NULL,
 grant_version INTEGER NOT NULL,
 manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json) AND json_type(manifest_json)='array'),
 file_count INTEGER NOT NULL CHECK(file_count BETWEEN 1 AND 5),
 total_bytes INTEGER NOT NULL CHECK(total_bytes BETWEEN 1 AND 52428800),
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 UNIQUE(uploader,command_ref),
 CHECK(json_array_length(manifest_json)=file_count)
);
CREATE TRIGGER b11d2_group_guard BEFORE INSERT ON b11d2_groups
BEGIN
 SELECT CASE WHEN NOT EXISTS (
 SELECT 1 FROM b11d2_workspace w CROSS JOIN staff_workspace_guard s
 JOIN staff_bindings b ON b.staff_ref=NEW.uploader
 JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=NEW.case_ref AND g.operation='upload'
 JOIN private_support_cases c ON c.case_reference=NEW.case_ref
 JOIN private_events e ON e.event_id=NEW.event_ref AND e.domain_reference=c.case_reference AND e.receipt_id=c.receipt_id
 WHERE w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND s.purpose='LOCAL_SYNTHETIC'
 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=NEW.binding_version
 AND g.active=1 AND g.version=NEW.grant_version AND c.state<>'CLOSED'
 AND json_extract(c.record_json,'$.version')=NEW.case_version
 AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS NEW.case_owner
 ) THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
 SELECT CASE WHEN EXISTS (SELECT 1 FROM json_each(NEW.manifest_json) f WHERE
 json_type(f.value,'$.size') IS NOT 'integer' OR json_extract(f.value,'$.size') NOT BETWEEN 1 AND 10485760
 OR json_type(f.value,'$.digest') IS NOT 'text' OR length(json_extract(f.value,'$.digest'))<>64
 OR json_type(f.value,'$.reference') IS NOT 'text'
 OR json_extract(f.value,'$.mediaType') IS NULL OR json_extract(f.value,'$.mediaType') NOT IN ('image/jpeg','image/png','application/pdf'))
 OR (SELECT sum(json_extract(value,'$.size')) FROM json_each(NEW.manifest_json)) IS NOT NEW.total_bytes
 OR (SELECT count(DISTINCT json_extract(value,'$.reference')) FROM json_each(NEW.manifest_json))<>NEW.file_count
 THEN RAISE(ABORT,'EVIDENCE_GROUP_LIMIT') END;
END;
CREATE TABLE b11d2_events (
 id INTEGER PRIMARY KEY,
 group_ref TEXT NOT NULL REFERENCES b11d2_groups(reference),
 slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 4),
 kind TEXT NOT NULL CHECK(kind IN ('ORIGINAL_STORED','PREVIEW_RESERVED','PREVIEW_STORED','INSPECTION_PENDING','INSPECTION_REJECTED','PDF_PENDING')),
 actor_ref TEXT NOT NULL REFERENCES staff_bindings(staff_ref),
 binding_version INTEGER NOT NULL,
 grant_version INTEGER NOT NULL,
 original_digest TEXT NOT NULL CHECK(length(original_digest)=64),
 preview_digest TEXT,
 preview_size INTEGER,
 occurred_at TEXT NOT NULL,
 UNIQUE(group_ref,slot,kind),
 CHECK((kind IN ('PREVIEW_RESERVED','PREVIEW_STORED') AND preview_digest IS NOT NULL AND length(preview_digest)=64 AND preview_size BETWEEN 1 AND 2097152)
 OR (kind NOT IN ('PREVIEW_RESERVED','PREVIEW_STORED') AND preview_digest IS NULL AND preview_size IS NULL))
);
CREATE TRIGGER b11d2_event_guard BEFORE INSERT ON b11d2_events
BEGIN
 SELECT CASE WHEN NOT EXISTS (
 SELECT 1 FROM b11d2_groups r JOIN staff_bindings b ON b.staff_ref=NEW.actor_ref
 JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=r.case_ref
 JOIN private_support_cases c ON c.case_reference=r.case_ref
 CROSS JOIN b11d2_workspace w CROSS JOIN staff_workspace_guard s
 WHERE r.reference=NEW.group_ref AND NEW.slot<r.file_count
 AND json_extract(r.manifest_json,'$['||NEW.slot||'].digest')=NEW.original_digest
 AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND s.purpose='LOCAL_SYNTHETIC'
 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human'
 AND b.version=NEW.binding_version AND g.active=1 AND g.version=NEW.grant_version
 AND ((NEW.kind='ORIGINAL_STORED' AND g.operation='upload' AND b.staff_ref=r.uploader AND b.version=r.binding_version AND g.version=r.grant_version)
 OR (NEW.kind<>'ORIGINAL_STORED' AND g.operation='inspect' AND b.staff_ref<>r.uploader))
 AND r.expires_at>NEW.occurred_at AND c.state<>'CLOSED'
 AND json_extract(c.record_json,'$.version')=r.case_version
 AND json_extract(c.record_json,'$.data.assignedOwnerReference') IS r.case_owner
 AND EXISTS(SELECT 1 FROM staff_bindings u JOIN b11_evidence_grants ug ON ug.staff_ref=u.staff_ref
 WHERE u.staff_ref=r.uploader AND u.state='ACTIVE' AND u.verification='VERIFIED' AND u.principal_type='human' AND u.version=r.binding_version
 AND ug.case_ref=r.case_ref AND ug.operation='upload' AND ug.active=1 AND ug.version=r.grant_version)
 ) THEN RAISE(ABORT,'EVIDENCE_AUTHORITY_CHANGED') END;
 SELECT CASE WHEN NEW.kind<>'ORIGINAL_STORED' AND NOT EXISTS(SELECT 1 FROM b11d2_events e WHERE e.group_ref=NEW.group_ref AND e.slot=NEW.slot AND e.kind='ORIGINAL_STORED')
 THEN RAISE(ABORT,'EVIDENCE_QUARANTINED') END;
 SELECT CASE WHEN NEW.kind IN ('PREVIEW_RESERVED','PREVIEW_STORED') AND EXISTS(SELECT 1 FROM b11d2_events e WHERE e.group_ref=NEW.group_ref AND e.slot=NEW.slot AND e.kind IN ('INSPECTION_REJECTED','PDF_PENDING'))
 THEN RAISE(ABORT,'EVIDENCE_QUARANTINED') END;
 SELECT CASE WHEN NEW.kind='PREVIEW_STORED' AND NOT EXISTS(SELECT 1 FROM b11d2_events e WHERE e.group_ref=NEW.group_ref AND e.slot=NEW.slot AND e.kind='PREVIEW_RESERVED' AND e.preview_digest=NEW.preview_digest AND e.preview_size=NEW.preview_size)
 THEN RAISE(ABORT,'EVIDENCE_PREVIEW_MISMATCH') END;
END;
CREATE TRIGGER b11d2_group_update BEFORE UPDATE ON b11d2_groups BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d2_group_delete BEFORE DELETE ON b11d2_groups BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d2_event_update BEFORE UPDATE ON b11d2_events BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d2_event_delete BEFORE DELETE ON b11d2_events BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d2_workspace_update BEFORE UPDATE ON b11d2_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
CREATE TRIGGER b11d2_workspace_delete BEFORE DELETE ON b11d2_workspace BEGIN SELECT RAISE(ABORT,'EVIDENCE_APPEND_ONLY'); END;
