CREATE TABLE b10d_processor_scope (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  purpose TEXT NOT NULL CHECK(purpose='HOSTED_SYNTHETIC_NOTIFICATIONS'),
  policy_revision TEXT NOT NULL CHECK(policy_revision='EPIC_L_B10D_APPROVED_NOTIFICATION_DIRECTION'),
  config_revision TEXT NOT NULL,
  config_digest TEXT NOT NULL CHECK(length(config_digest)=64),
  dispatch_expires INTEGER NOT NULL,
  suspended INTEGER NOT NULL DEFAULT 1 CHECK(suspended IN (0,1))
);
CREATE TRIGGER b10d_scope_identity_immutable BEFORE UPDATE ON b10d_processor_scope
WHEN NEW.singleton<>OLD.singleton OR NEW.purpose<>OLD.purpose OR NEW.policy_revision<>OLD.policy_revision
  OR NEW.config_revision<>OLD.config_revision OR NEW.config_digest<>OLD.config_digest OR NEW.dispatch_expires<>OLD.dispatch_expires
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER b10d_scope_no_delete BEFORE DELETE ON b10d_processor_scope
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;

CREATE TABLE b10d_notification_provenance (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_notification_intents(notification_id),
  policy_revision TEXT NOT NULL CHECK(policy_revision='EPIC_L_B10D_APPROVED_NOTIFICATION_DIRECTION')
);
CREATE TRIGGER b10d_provenance_immutable BEFORE UPDATE ON b10d_notification_provenance
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER b10d_provenance_no_delete BEFORE DELETE ON b10d_notification_provenance
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;

CREATE TABLE b10d_send_permits (
  notification_id TEXT PRIMARY KEY REFERENCES b10d_notification_provenance(notification_id),
  permit_channel TEXT NOT NULL CHECK(permit_channel IN ('DISCORD','RESEND')),
  test_outcome TEXT,
  approval_reference TEXT NOT NULL,
  CHECK((permit_channel='DISCORD' AND test_outcome IS NULL) OR
    (permit_channel='RESEND' AND test_outcome IN ('delivered','bounced','complained')))
);
CREATE UNIQUE INDEX b10d_one_discord_permit ON b10d_send_permits(permit_channel) WHERE permit_channel='DISCORD';
CREATE UNIQUE INDEX b10d_one_email_per_outcome ON b10d_send_permits(test_outcome) WHERE permit_channel='RESEND';
CREATE TRIGGER b10d_permit_no_change BEFORE UPDATE ON b10d_send_permits
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER b10d_permit_no_delete BEFORE DELETE ON b10d_send_permits
BEGIN SELECT RAISE(ABORT,'B10D_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER b10d_permit_guard BEFORE INSERT ON b10d_send_permits
WHEN NOT EXISTS(SELECT 1 FROM b10d_processor_scope WHERE singleton=1 AND purpose='HOSTED_SYNTHETIC_NOTIFICATIONS'
  AND policy_revision='EPIC_L_B10D_APPROVED_NOTIFICATION_DIRECTION' AND dispatch_expires>unixepoch())
  OR NOT EXISTS(SELECT 1 FROM notification_ledger n WHERE n.notification_id=NEW.notification_id
    AND n.attempt_count=0 AND n.state='PENDING'
    AND ((NEW.permit_channel='DISCORD' AND n.channel='SYNTHETIC_DISCORD' AND n.required=0 AND n.message_class='INCIDENT_ALERT')
      OR (NEW.permit_channel='RESEND' AND n.channel='SYNTHETIC_EMAIL' AND n.required=1)))
BEGIN SELECT RAISE(ABORT,'B10D_PERMIT_DENIED'); END;
CREATE TRIGGER b10d_hosted_claim_guard BEFORE INSERT ON notification_history
WHEN NEW.action='CLAIM' AND EXISTS(SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND purpose='HOSTED_SYNTHETIC')
  AND NOT EXISTS(SELECT 1 FROM b10d_send_permits p JOIN notification_ledger n USING(notification_id)
    CROSS JOIN b10d_processor_scope s WHERE p.notification_id=NEW.notification_id AND n.attempt_count=0
      AND s.singleton=1 AND s.suspended=0 AND s.dispatch_expires>unixepoch())
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_STALE'); END;

CREATE TABLE b10d_fallbacks (
  primary_id TEXT PRIMARY KEY REFERENCES b10c_notification_intents(notification_id),
  fallback_id TEXT NOT NULL UNIQUE REFERENCES b10c_notification_intents(notification_id),
  reason TEXT NOT NULL CHECK(reason IN ('CONFIRMED_UNAVAILABLE','URGENT_UNCERTAIN_ESCALATION')),
  created_at TEXT NOT NULL
);
CREATE TRIGGER b10d_fallback_guard BEFORE INSERT ON b10d_fallbacks
WHEN NOT EXISTS(SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC')
  OR NOT EXISTS(SELECT 1 FROM notification_ledger p JOIN notification_ledger f ON f.case_reference=p.case_reference
  WHERE p.notification_id=NEW.primary_id AND f.notification_id=NEW.fallback_id AND p.channel='SYNTHETIC_DISCORD'
    AND p.message_class<>'RECOVERY_ALERT' AND f.message_class='EMERGENCY_FALLBACK'
    AND ((p.state='DELIVERY_FAILED' AND NEW.reason='CONFIRMED_UNAVAILABLE')
      OR (p.state='RECOVERY_REQUIRED' AND p.message_class='INCIDENT_ALERT' AND NEW.reason='URGENT_UNCERTAIN_ESCALATION')))
BEGIN SELECT RAISE(ABORT,'B10D_FALLBACK_DENIED'); END;
CREATE TRIGGER b10d_fallback_immutable BEFORE UPDATE ON b10d_fallbacks
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10d_fallback_no_delete BEFORE DELETE ON b10d_fallbacks
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10d_completed_case_reviews (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_notification_intents(notification_id),
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  event_id TEXT NOT NULL UNIQUE REFERENCES b10c_email_events(event_id),
  original_case_state TEXT NOT NULL CHECK(original_case_state IN ('RESOLVED','CLOSED'))
);
CREATE TRIGGER b10d_adverse_completed_case AFTER INSERT ON b10c_email_events
WHEN NEW.kind IN ('BOUNCED','SUPPRESSED','FAILED','COMPLAINED')
BEGIN
  INSERT INTO b10d_completed_case_reviews
  SELECT n.notification_id,c.case_reference,NEW.event_id,c.state
  FROM notification_ledger n JOIN private_support_cases c USING(case_reference)
  WHERE n.notification_id=NEW.notification_id AND c.state IN ('RESOLVED','CLOSED')
  ON CONFLICT(notification_id) DO NOTHING;
END;
CREATE TRIGGER b10d_review_immutable BEFORE UPDATE ON b10d_completed_case_reviews
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10d_review_no_delete BEFORE DELETE ON b10d_completed_case_reviews
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10d_warning_revisions (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_notification_intents(notification_id),
  revision TEXT NOT NULL CHECK(revision='B10D_SYNTHETIC_STOP_USE_V1')
);
CREATE TRIGGER b10d_warning_revision_no_update BEFORE UPDATE ON b10d_warning_revisions
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10d_warning_revision_no_delete BEFORE DELETE ON b10d_warning_revisions
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TABLE b10d_warning_evidence (
  evidence_id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES b10c_notification_intents(notification_id),
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  warning_revision TEXT NOT NULL CHECK(warning_revision='B10D_SYNTHETIC_STOP_USE_V1'),
  method TEXT NOT NULL CHECK(method IN ('RECEIPT_ACKNOWLEDGEMENT','PHONE','IN_PERSON','DIRECT_REPLY')),
  outcome TEXT NOT NULL CHECK(outcome IN ('ACKNOWLEDGED','COMMUNICATED','UNSUCCESSFUL')),
  satisfies INTEGER NOT NULL CHECK(satisfies=(outcome IN ('ACKNOWLEDGED','COMMUNICATED'))),
  actor_reference TEXT NOT NULL,
  supporting_reference TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  binding_version INTEGER,
  grant_version INTEGER,
  expires_at INTEGER,
  CHECK((method='RECEIPT_ACKNOWLEDGEMENT' AND outcome='ACKNOWLEDGED') OR
    (method<>'RECEIPT_ACKNOWLEDGEMENT' AND outcome IN ('COMMUNICATED','UNSUCCESSFUL')))
);
CREATE UNIQUE INDEX b10d_warning_satisfaction ON b10d_warning_evidence(notification_id) WHERE satisfies=1;
CREATE TRIGGER b10d_warning_scope BEFORE INSERT ON b10d_warning_evidence
WHEN NOT EXISTS(SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC')
  OR NOT EXISTS(SELECT 1 FROM notification_ledger n JOIN private_support_cases c USING(case_reference)
    JOIN b10d_warning_revisions w USING(notification_id)
    WHERE n.notification_id=NEW.notification_id AND c.case_reference=NEW.case_reference AND c.state='SAFETY_HOLD'
      AND w.revision=NEW.warning_revision
      AND julianday(NEW.occurred_at)>=julianday(n.created_at) AND julianday(NEW.occurred_at)<=julianday('now')
      AND n.required=1 AND n.message_class='STATIC_APPROVED_STOP_USE_WARNING_REQUIRED'
      AND json_extract(c.record_json,'$.data.warningNotificationId')=n.notification_id
      AND ((NEW.method='RECEIPT_ACKNOWLEDGEMENT' AND NEW.actor_reference=c.customer_reference AND NEW.supporting_reference=c.receipt_id)
        OR (NEW.method<>'RECEIPT_ACKNOWLEDGEMENT' AND COALESCE(NEW.expires_at,0)>unixepoch() AND EXISTS (
          SELECT 1 FROM staff_bindings b JOIN notification_recovery_grants g USING(staff_ref)
          JOIN staff_effective_grants v ON v.staff_ref=b.staff_ref AND v.operation='case'
          WHERE b.staff_ref=NEW.actor_reference AND b.version=NEW.binding_version AND b.state='ACTIVE'
            AND b.verification='VERIFIED' AND b.principal_type='human' AND g.active=1 AND g.version=NEW.grant_version
            AND ((g.scope='all' AND v.record_scope='all') OR (g.scope='assigned' AND v.record_scope IN ('assigned','all')
              AND json_extract(c.record_json,'$.data.assignedOwnerReference')=b.staff_ref))
        ) AND EXISTS(SELECT 1 FROM private_events e WHERE e.domain_reference=c.case_reference AND e.event_type='STAFF_EVIDENCE_REFERENCE'
          AND json_extract(e.details_json,'$.reference')=NEW.supporting_reference))))
BEGIN SELECT RAISE(ABORT,'B10D_WARNING_EVIDENCE_DENIED'); END;
CREATE TRIGGER b10d_warning_apply AFTER INSERT ON b10d_warning_evidence WHEN NEW.satisfies=1
BEGIN
  UPDATE notification_ledger SET state='DELIVERY_CONFIRMED',version=version+1,lease_until=NULL,current_attempt=NULL,eligible_at=0
  WHERE notification_id=NEW.notification_id;
END;
CREATE TRIGGER b10d_warning_immutable BEFORE UPDATE ON b10d_warning_evidence
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10d_warning_no_delete BEFORE DELETE ON b10d_warning_evidence
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

DROP TRIGGER b10c_email_conflict_apply;
CREATE TRIGGER b10c_email_conflict_apply AFTER INSERT ON b10c_email_conflicts
BEGIN
  UPDATE notification_ledger SET state='RECOVERY_REQUIRED',version=version+1,lease_until=NULL,current_attempt=NULL,eligible_at=0
  WHERE notification_id=NEW.notification_id
    AND NOT EXISTS(SELECT 1 FROM b10d_warning_evidence w WHERE w.notification_id=NEW.notification_id AND w.satisfies=1);
END;

DROP TRIGGER b10c_intent_guard;
CREATE TRIGGER b10c_intent_guard BEFORE INSERT ON b10c_notification_intents
WHEN NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND (purpose='LOCAL_SYNTHETIC'
  OR (purpose='HOSTED_SYNTHETIC' AND EXISTS(SELECT 1 FROM b10d_processor_scope WHERE purpose='HOSTED_SYNTHETIC_NOTIFICATIONS'))))
  OR EXISTS (SELECT 1 FROM discord_connectivity_proof)
  OR NOT EXISTS (SELECT 1 FROM notification_ledger n WHERE n.notification_id=NEW.notification_id
    AND n.content_revision='B10A_SYNTHETIC_V1' AND n.attempt_count=0 AND n.state='PENDING'
    AND ((n.channel='SYNTHETIC_EMAIL' AND n.required=1 AND NEW.content_revision='B10C_EMAIL_FIXTURE_V1')
      OR (n.channel='SYNTHETIC_DISCORD' AND n.required=0 AND NEW.content_revision='B10C_SYNTHETIC_V1')
      OR (n.channel='SYNTHETIC_INTERNAL' AND n.required=0 AND n.message_class='EMERGENCY_FALLBACK' AND NEW.content_revision='B10D_FALLBACK_V1'))
    AND ((n.message_class='RECOVERY_ALERT' AND NEW.recovery_of IS NOT NULL AND EXISTS (
      SELECT 1 FROM notification_ledger prior JOIN b10c_notification_intents i USING(notification_id)
      WHERE prior.notification_id=NEW.recovery_of AND prior.case_reference=n.case_reference
        AND prior.message_class<>'RECOVERY_ALERT' AND prior.state IN ('DELIVERY_FAILED','RECOVERY_REQUIRED')
    )) OR (n.message_class<>'RECOVERY_ALERT' AND NEW.recovery_of IS NULL)))
BEGIN SELECT RAISE(ABORT,'B10C_INTENT_DENIED'); END;


DROP TRIGGER b10c_email_event_apply;
CREATE TRIGGER b10c_email_event_apply AFTER INSERT ON b10c_email_events
WHEN NEW.kind IN ('DELIVERED','BOUNCED','SUPPRESSED','FAILED','COMPLAINED')
BEGIN
  UPDATE notification_ledger SET state=CASE WHEN NEW.kind='DELIVERED'
    AND message_class='SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES' THEN 'DELIVERY_CONFIRMED' ELSE 'RECOVERY_REQUIRED' END,
    version=version+1,lease_until=NULL,current_attempt=NULL,eligible_at=0
  WHERE notification_id=NEW.notification_id
    AND NOT EXISTS(SELECT 1 FROM b10d_warning_evidence w WHERE w.notification_id=NEW.notification_id AND w.satisfies=1)
    AND (NEW.kind<>'DELIVERED' OR NOT EXISTS(SELECT 1 FROM b10c_email_events prior WHERE prior.notification_id=NEW.notification_id
      AND prior.kind IN ('BOUNCED','SUPPRESSED','FAILED','COMPLAINED')))
    AND (NEW.kind<>'DELIVERED' OR NOT EXISTS(SELECT 1 FROM b10c_email_conflicts conflict WHERE conflict.notification_id=NEW.notification_id))
    AND (NEW.kind='DELIVERED' OR state<>'DELIVERY_FAILED' OR NOT EXISTS(
      SELECT 1 FROM notification_history h WHERE h.notification_id=NEW.notification_id AND h.action='RECONCILE'
        AND h.state='DELIVERY_FAILED'));
END;

DROP VIEW notification_delivery_evidence;
CREATE VIEW notification_delivery_evidence AS
SELECT notification_id,attempt_id,evidence_ref,outcome,'SYNTHETIC' AS source,NULL AS message_id,NULL AS channel_id
FROM synthetic_notification_observations
UNION ALL
SELECT notification_id,attempt_id,evidence_ref,'CHANNEL_CREATED',source,message_id,channel_id FROM discord_provider_evidence
UNION ALL
SELECT r.notification_id,r.attempt_id,r.evidence_ref,'ACCEPTED',
  CASE WHEN p.notification_id IS NULL THEN 'B10C_DISCORD_SIMULATED' ELSE 'B10D_DISCORD_HOSTED_SYNTHETIC' END,
  r.message_id,r.channel_id FROM b10c_staff_receipts r LEFT JOIN b10d_send_permits p USING(notification_id)
UNION ALL
SELECT e.notification_id,e.attempt_id,e.event_id,'REJECTED',
  CASE WHEN p.notification_id IS NULL THEN 'RESEND_SIMULATED' ELSE 'RESEND_PROVIDER_TEST' END,
  NULL,NULL FROM b10c_email_events e LEFT JOIN b10d_send_permits p USING(notification_id)
WHERE e.kind IN ('BOUNCED','SUPPRESSED','FAILED','COMPLAINED');

DROP TRIGGER notification_history_guard;
CREATE TRIGGER notification_history_guard BEFORE INSERT ON notification_history
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton = 1
    AND (purpose = 'LOCAL_SYNTHETIC' OR (purpose = 'HOSTED_SYNTHETIC' AND EXISTS (
      SELECT 1 FROM b10d_processor_scope WHERE singleton=1 AND purpose='HOSTED_SYNTHETIC_NOTIFICATIONS'
        AND policy_revision='EPIC_L_B10D_APPROVED_NOTIFICATION_DIRECTION'))) AND authorization_revision = 'EPIC-L-POLICY2-B09C-2-STAFF-AUTHORIZATION')
    THEN RAISE(ABORT,'NOTIFICATION_SCOPE_DENIED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM notification_ledger n WHERE n.notification_id = NEW.notification_id AND n.version = NEW.expected_version AND (
      (NEW.action = 'CLAIM' AND n.state = 'PENDING' AND n.eligible_at <= unixepoch() AND n.attempt_count < 3
        AND n.content_revision = 'B10A_SYNTHETIC_V1' AND NEW.state = 'DELIVERY_ATTEMPTED' AND NEW.attempt_id IS NOT NULL)
      OR (NEW.action = 'OUTCOME' AND n.state = 'DELIVERY_ATTEMPTED' AND NEW.attempt_id = n.current_attempt AND n.lease_until > unixepoch()
        AND NEW.state IN ('PENDING','DELIVERY_CONFIRMED','DELIVERY_FAILED','RECOVERY_REQUIRED') AND (NEW.state <> 'PENDING' OR n.attempt_count < 3))
      OR (NEW.action = 'EXPIRE' AND n.state = 'DELIVERY_ATTEMPTED' AND NEW.attempt_id = n.current_attempt AND n.lease_until <= unixepoch()
        AND NEW.state = 'RECOVERY_REQUIRED')
      OR (NEW.action = 'RECONCILE' AND n.state = 'RECOVERY_REQUIRED' AND NEW.state IN ('DELIVERY_CONFIRMED','DELIVERY_FAILED'))
      OR (NEW.action = 'DISPOSITION' AND n.state = 'DELIVERY_FAILED' AND n.required = 0 AND NEW.state = 'TERMINAL_DISPOSITION')
    )
  ) THEN RAISE(ABORT,'NOTIFICATION_STALE') END;
  SELECT CASE WHEN (NEW.state IN ('DELIVERY_CONFIRMED','TERMINAL_DISPOSITION') OR NEW.action = 'RECONCILE') AND NOT EXISTS (
    SELECT 1 FROM notification_delivery_evidence e JOIN notification_ledger n USING(notification_id)
    JOIN notification_history claim ON claim.notification_id = n.notification_id AND claim.attempt_id = e.attempt_id AND claim.action = 'CLAIM'
    WHERE e.notification_id = NEW.notification_id AND e.evidence_ref = NEW.evidence_ref AND e.attempt_id = NEW.attempt_id
      AND (NEW.action <> 'OUTCOME' OR e.attempt_id = n.current_attempt)
      AND ((e.source = 'SYNTHETIC' AND NOT EXISTS (SELECT 1 FROM discord_connectivity_proof p WHERE p.notification_id = n.notification_id))
        OR (e.source IN ('DISCORD_ACTUAL','DISCORD_FIXTURE','B10C_DISCORD_SIMULATED','B10D_DISCORD_HOSTED_SYNTHETIC') AND n.channel = 'SYNTHETIC_DISCORD' AND n.required = 0)
        OR (e.source IN ('RESEND_SIMULATED','RESEND_PROVIDER_TEST') AND n.channel = 'SYNTHETIC_EMAIL' AND n.required = 1 AND e.outcome = 'REJECTED'))
      AND NOT EXISTS(SELECT 1 FROM notification_history newer WHERE newer.notification_id = n.notification_id
        AND newer.action = 'CLAIM' AND newer.expected_version > claim.expected_version)
      AND ((NEW.state = 'DELIVERY_CONFIRMED' AND (e.outcome = 'CONFIRMED' OR (e.outcome IN ('ACCEPTED','CHANNEL_CREATED') AND n.required = 0)))
        OR (NEW.state IN ('DELIVERY_FAILED','TERMINAL_DISPOSITION') AND e.outcome = 'REJECTED'))
  ) THEN RAISE(ABORT,'NOTIFICATION_EVIDENCE_REQUIRED') END;
  SELECT CASE WHEN NEW.action IN ('RECONCILE','DISPOSITION') AND (
    COALESCE(NEW.session_expires,0) <= unixepoch() OR NOT EXISTS (
      SELECT 1 FROM notification_recovery_grants g JOIN staff_bindings b USING(staff_ref)
      JOIN staff_effective_grants v ON v.staff_ref = g.staff_ref AND v.operation = 'case'
      JOIN notification_ledger n ON n.notification_id = NEW.notification_id
      JOIN private_support_cases c ON c.case_reference = n.case_reference
      WHERE g.staff_ref = NEW.actor_ref AND g.version = NEW.grant_version AND g.active = 1 AND b.version = NEW.binding_version
        AND b.state = 'ACTIVE' AND b.verification = 'VERIFIED' AND b.principal_type = 'human'
        AND ((g.scope = 'all' AND v.record_scope = 'all')
          OR (g.scope = 'assigned' AND v.record_scope IN ('all','assigned')
            AND json_extract(c.record_json,'$.data.assignedOwnerReference') = g.staff_ref))
    )
  ) THEN RAISE(ABORT,'NOTIFICATION_AUTHORIZATION_CHANGED') END;
END;
