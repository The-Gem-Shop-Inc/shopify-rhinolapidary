-- Opt-in disposable successor fixture. Existing demos never apply this migration.
-- Reuse the classified archive job and event ledger; no new tables.
CREATE TRIGGER b11d5c_disposition_guard BEFORE INSERT ON b11c_job_events
WHEN EXISTS(SELECT 1 FROM b11c_jobs j JOIN b11d2_groups r ON r.reference=j.scope_ref WHERE j.reference=NEW.job_ref AND j.purpose='disposition')
BEGIN
 SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11d2_groups r ON r.reference=j.scope_ref
 JOIN private_support_cases c ON c.case_reference=r.case_ref
 CROSS JOIN b11d2_workspace w
 WHERE j.reference=NEW.job_ref AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS'
 AND c.state='CLOSED' AND c.safety_disposition NOT IN ('SAFETY_HOLD','SAFETY_REVIEW_REQUIRED')
 AND r.purpose<>'SAFETY' AND r.expires_at<=NEW.occurred_at
 AND NOT EXISTS(SELECT 1 FROM b11_holds h WHERE h.subject_ref=c.customer_reference AND (h.case_ref IS NULL OR h.case_ref=c.case_reference) AND NOT EXISTS(SELECT 1 FROM b11_hold_releases x WHERE x.hold_ref=h.reference))
 AND NOT EXISTS(SELECT 1 FROM b11_requests p WHERE p.subject_ref=c.customer_reference AND p.state NOT IN ('RECORDED','REJECTED'))
 AND NOT EXISTS(SELECT 1 FROM b11d2_inspection_claims q LEFT JOIN b11d2_inspection_results s ON s.claim_ref=q.reference WHERE q.group_ref=r.reference AND s.claim_ref IS NULL)
 AND (NEW.action='PREPARED' AND NEW.operation='DISPOSITION' AND NEW.actor=j.requester
 OR NEW.action='APPROVED' AND NEW.operation='DISPOSITION_APPROVE' AND NEW.actor<>j.requester
 OR NEW.action IN ('REMOVAL_AUTHORIZED','REMOVAL_ATTEMPTED','ABSENCE_VERIFIED','DISPOSITION_COMPLETED') AND NEW.operation='EXECUTE' AND NEW.actor=j.requester
 OR NEW.action='RESTRICTION_RECORDED' AND NEW.operation='DISPOSITION_APPROVE' AND NEW.actor<>j.requester
 OR NEW.action IN ('ABSENCE_VERIFIED','DISPOSITION_COMPLETED') AND NEW.operation='RECONCILE' AND NEW.actor=j.requester
 OR NEW.action='REMOVAL_UNCERTAIN' AND NEW.operation='EXECUTE' AND NEW.actor=j.requester)
 ) THEN RAISE(ABORT,'SUCCESSOR_PRESERVATION_REQUIRED') END;
 SELECT CASE WHEN json_extract(NEW.details_json,'$.kind') IS NOT 'SUCCESSOR_DISPOSITION_V1'
 THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_SCOPE') END;
 SELECT CASE WHEN NEW.action<>'PREPARED' AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=NEW.job_ref AND e.action='PREPARED' AND e.details_json=NEW.details_json)
 THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_SCOPE') END;
 SELECT CASE WHEN NEW.action='REMOVAL_AUTHORIZED' AND EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11c_jobs x ON x.scope_ref=j.scope_ref AND x.purpose='disposition' AND x.reference<>j.reference JOIN b11c_job_events e ON e.job_ref=x.reference AND e.action='REMOVAL_AUTHORIZED' WHERE j.reference=NEW.job_ref)
 THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_EXISTS') END;
 SELECT CASE WHEN NEW.action IN ('REMOVAL_AUTHORIZED','REMOVAL_ATTEMPTED','ABSENCE_VERIFIED','DISPOSITION_COMPLETED','RESTRICTION_RECORDED') AND NOT EXISTS(SELECT 1 FROM b11c_job_events a JOIN staff_bindings b ON b.staff_ref=a.actor JOIN b11c_grants g ON g.staff_ref=b.staff_ref AND g.operation='DISPOSITION_APPROVE' AND g.scope_ref=a.grant_scope WHERE a.job_ref=NEW.job_ref AND a.action='APPROVED' AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=a.binding_version AND g.active=1 AND g.version=a.grant_version AND g.expires_at>NEW.occurred_at) THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_APPROVAL_CHANGED') END;
 SELECT CASE WHEN NEW.action='RESTRICTION_RECORDED' AND (NOT EXISTS(SELECT 1 FROM b11c_job_events a WHERE a.job_ref=NEW.job_ref AND a.action='REMOVAL_ATTEMPTED') OR EXISTS(SELECT 1 FROM b11c_job_events a WHERE a.job_ref=NEW.job_ref AND a.action='DISPOSITION_COMPLETED')) THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_SEQUENCE') END;
 SELECT CASE WHEN NEW.operation='RECONCILE' AND NOT EXISTS(SELECT 1 FROM b11c_job_events a JOIN staff_bindings b ON b.staff_ref=a.actor JOIN b11c_grants g ON g.staff_ref=b.staff_ref AND g.operation='DISPOSITION_APPROVE' AND g.scope_ref=a.grant_scope WHERE a.job_ref=NEW.job_ref AND a.action='RESTRICTION_RECORDED' AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=a.binding_version AND g.active=1 AND g.version=a.grant_version AND g.expires_at>NEW.occurred_at) THEN RAISE(ABORT,'SUCCESSOR_RECONCILIATION_APPROVAL_REQUIRED') END;
 SELECT CASE WHEN NEW.action='REMOVAL_ATTEMPTED' AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=NEW.job_ref AND e.action='REMOVAL_AUTHORIZED')
 OR NEW.action IN ('ABSENCE_VERIFIED','REMOVAL_UNCERTAIN') AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=NEW.job_ref AND e.action='REMOVAL_ATTEMPTED')
 OR NEW.action='DISPOSITION_COMPLETED' AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=NEW.job_ref AND e.action='ABSENCE_VERIFIED')
 THEN RAISE(ABORT,'SUCCESSOR_DISPOSITION_SEQUENCE') END;
END;
CREATE TRIGGER b11d5c_hold_fence BEFORE INSERT ON b11_holds WHEN EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11d2_groups r ON r.reference=j.scope_ref JOIN private_support_cases c ON c.case_reference=r.case_ref
 JOIN b11c_job_events a ON a.job_ref=j.reference AND a.action='REMOVAL_AUTHORIZED'
 WHERE j.purpose='disposition' AND c.customer_reference=NEW.subject_ref AND (NEW.case_ref IS NULL OR NEW.case_ref=r.case_ref)
 AND NOT EXISTS(SELECT 1 FROM b11c_job_events x WHERE x.job_ref=j.reference AND x.action='DISPOSITION_COMPLETED'))
BEGIN SELECT RAISE(ABORT,'SUCCESSOR_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11d5c_privacy_fence BEFORE INSERT ON b11_requests WHEN EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11d2_groups r ON r.reference=j.scope_ref JOIN private_support_cases c ON c.case_reference=r.case_ref
 JOIN b11c_job_events a ON a.job_ref=j.reference AND a.action='REMOVAL_AUTHORIZED'
 WHERE j.purpose='disposition' AND c.customer_reference=NEW.subject_ref
 AND NOT EXISTS(SELECT 1 FROM b11c_job_events x WHERE x.job_ref=j.reference AND x.action='DISPOSITION_COMPLETED'))
BEGIN SELECT RAISE(ABORT,'SUCCESSOR_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11d5c_case_fence BEFORE UPDATE ON private_support_cases WHEN EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11d2_groups r ON r.reference=j.scope_ref
 JOIN b11c_job_events a ON a.job_ref=j.reference AND a.action='REMOVAL_AUTHORIZED'
 WHERE j.purpose='disposition' AND r.case_ref=OLD.case_reference
 AND NOT EXISTS(SELECT 1 FROM b11c_job_events x WHERE x.job_ref=j.reference AND x.action='DISPOSITION_COMPLETED'))
BEGIN SELECT RAISE(ABORT,'SUCCESSOR_CUSTODY_RECONCILIATION_REQUIRED'); END;
CREATE TRIGGER b11d5c_event_fence BEFORE INSERT ON b11d2_events WHEN EXISTS(
 SELECT 1 FROM b11c_jobs j JOIN b11c_job_events a ON a.job_ref=j.reference AND a.action='REMOVAL_AUTHORIZED'
 WHERE j.purpose='disposition' AND j.scope_ref=NEW.group_ref)
BEGIN SELECT RAISE(ABORT,'SUCCESSOR_DISPOSITION_EXISTS'); END;

-- Replacement links are classified private activity records, not removal authority.
CREATE TRIGGER b11d5c_replacement_guard BEFORE INSERT ON private_events
WHEN NEW.event_type='B11D5C_SYNTHETIC_ATTACHMENT_REPLACEMENT'
BEGIN
 SELECT CASE WHEN NOT json_valid(NEW.details_json) THEN RAISE(ABORT,'SUCCESSOR_REPLACEMENT_SCOPE') END;
 SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM b11d2_groups p JOIN b11d2_groups n ON n.reference=json_extract(NEW.details_json,'$.replacement')
 JOIN private_support_cases c ON c.case_reference=p.case_ref JOIN staff_bindings b ON b.staff_ref=NEW.staff_actor_reference
 JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=c.case_reference AND g.operation='replace'
 CROSS JOIN b11d2_workspace w CROSS JOIN staff_workspace_guard s
 WHERE p.reference=json_extract(NEW.details_json,'$.previous') AND n.case_ref=p.case_ref AND n.purpose=p.purpose
 AND n.reference<>p.reference AND n.created_at>p.created_at AND NEW.domain_reference=c.case_reference AND NEW.receipt_id=c.receipt_id AND c.state<>'CLOSED'
 AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND s.purpose='LOCAL_SYNTHETIC'
 AND json_extract(NEW.details_json,'$.reason') IN ('CORRECTED_SUBMISSION','SUPERSEDING_EVIDENCE')
 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND b.version=json_extract(NEW.details_json,'$.bindingVersion')
 AND g.active=1 AND g.version=json_extract(NEW.details_json,'$.grantVersion')
 AND json_extract(c.record_json,'$.version')=json_extract(NEW.details_json,'$.caseVersion')
 AND (SELECT count(*) FROM b11d2_review_decisions d WHERE d.group_ref=p.reference AND d.decision='APPROVED_SYNTHETIC')=p.file_count
 AND (SELECT count(*) FROM b11d2_review_decisions d WHERE d.group_ref=n.reference AND d.decision='APPROVED_SYNTHETIC')=n.file_count
 AND NOT EXISTS(SELECT 1 FROM b11c_jobs j JOIN b11c_job_events e ON e.job_ref=j.reference AND e.action='REMOVAL_AUTHORIZED' WHERE j.purpose='disposition' AND j.scope_ref IN (p.reference,n.reference))
 AND NOT EXISTS(SELECT 1 FROM private_events e WHERE e.event_type=NEW.event_type AND (json_extract(e.details_json,'$.previous')=p.reference OR json_extract(e.details_json,'$.replacement')=n.reference)))
 THEN RAISE(ABORT,'SUCCESSOR_REPLACEMENT_SCOPE') END;
END;
