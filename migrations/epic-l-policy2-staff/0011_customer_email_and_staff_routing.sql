CREATE TABLE b10c_notification_intents (
  notification_id TEXT PRIMARY KEY REFERENCES notification_ledger(notification_id),
  route_key TEXT NOT NULL,
  content_revision TEXT NOT NULL,
  recovery_of TEXT UNIQUE REFERENCES notification_ledger(notification_id)
);
CREATE TRIGGER b10c_intent_immutable BEFORE UPDATE ON b10c_notification_intents
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_intent_no_delete BEFORE DELETE ON b10c_notification_intents
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_intent_guard BEFORE INSERT ON b10c_notification_intents
WHEN NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC')
  OR EXISTS (SELECT 1 FROM discord_connectivity_proof)
  OR NOT EXISTS (SELECT 1 FROM notification_ledger n WHERE n.notification_id=NEW.notification_id
    AND n.content_revision='B10A_SYNTHETIC_V1' AND n.attempt_count=0 AND n.state='PENDING'
    AND ((n.channel='SYNTHETIC_EMAIL' AND n.required=1 AND NEW.content_revision='B10C_EMAIL_FIXTURE_V1')
      OR (n.channel='SYNTHETIC_DISCORD' AND n.required=0 AND NEW.content_revision='B10C_SYNTHETIC_V1'))
    AND ((n.message_class='RECOVERY_ALERT' AND NEW.recovery_of IS NOT NULL AND EXISTS (
      SELECT 1 FROM notification_ledger prior JOIN b10c_notification_intents i USING(notification_id)
      WHERE prior.notification_id=NEW.recovery_of AND prior.case_reference=n.case_reference
        AND prior.message_class<>'RECOVERY_ALERT' AND prior.state IN ('DELIVERY_FAILED','RECOVERY_REQUIRED')
    )) OR (n.message_class<>'RECOVERY_ALERT' AND NEW.recovery_of IS NULL)))
BEGIN SELECT RAISE(ABORT,'B10C_INTENT_DENIED'); END;

CREATE TABLE b10c_staff_receipts (
  evidence_ref TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES b10c_notification_intents(notification_id),
  attempt_id TEXT NOT NULL UNIQUE,
  message_id TEXT NOT NULL UNIQUE,
  channel_id TEXT NOT NULL,
  responsibility TEXT NOT NULL,
  used_fallback INTEGER NOT NULL CHECK(used_fallback IN (0,1))
);
CREATE TRIGGER b10c_staff_receipt_guard BEFORE INSERT ON b10c_staff_receipts
WHEN NOT EXISTS (SELECT 1 FROM notification_ledger n WHERE n.notification_id=NEW.notification_id
  AND n.channel='SYNTHETIC_DISCORD' AND n.required=0 AND n.current_attempt=NEW.attempt_id AND n.state='DELIVERY_ATTEMPTED'
  AND n.lease_until>unixepoch())
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_STALE'); END;
CREATE TRIGGER b10c_staff_receipt_immutable BEFORE UPDATE ON b10c_staff_receipts
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_staff_receipt_no_delete BEFORE DELETE ON b10c_staff_receipts
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10c_email_requests (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_notification_intents(notification_id),
  correlation_tag TEXT NOT NULL UNIQUE,
  recipient_digest TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  sender_reference TEXT NOT NULL CHECK(sender_reference='rhino_synthetic_transactional'),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_epoch INTEGER NOT NULL,
  content_revision TEXT NOT NULL CHECK(content_revision='B10C_EMAIL_FIXTURE_V1')
);
CREATE TRIGGER b10c_email_request_guard BEFORE INSERT ON b10c_email_requests
WHEN NOT EXISTS(SELECT 1 FROM notification_ledger n WHERE n.notification_id=NEW.notification_id AND n.channel='SYNTHETIC_EMAIL'
  AND n.required=1 AND n.state='DELIVERY_ATTEMPTED' AND n.lease_until>unixepoch())
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_STALE'); END;
CREATE TRIGGER b10c_email_request_immutable BEFORE UPDATE ON b10c_email_requests
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_email_request_no_delete BEFORE DELETE ON b10c_email_requests
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10c_email_provider_links (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_email_requests(notification_id),
  provider_id TEXT NOT NULL UNIQUE,
  observed_via TEXT NOT NULL CHECK(observed_via IN ('SEND_RESPONSE','SIGNED_EVENT'))
);
CREATE TRIGGER b10c_email_link_immutable BEFORE UPDATE ON b10c_email_provider_links
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_email_link_no_delete BEFORE DELETE ON b10c_email_provider_links
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10c_email_conflicts (
  notification_id TEXT PRIMARY KEY REFERENCES b10c_email_provider_links(notification_id),
  attempt_id TEXT NOT NULL,
  conflicting_provider_id TEXT NOT NULL,
  received_epoch INTEGER NOT NULL
);
CREATE TRIGGER b10c_email_conflict_guard BEFORE INSERT ON b10c_email_conflicts
WHEN NOT EXISTS(SELECT 1 FROM b10c_email_provider_links p JOIN notification_history h USING(notification_id)
  WHERE p.notification_id=NEW.notification_id AND p.provider_id<>NEW.conflicting_provider_id
    AND h.attempt_id=NEW.attempt_id AND h.action='CLAIM')
BEGIN SELECT RAISE(ABORT,'B10C_EVENT_UNCORRELATED'); END;
CREATE TRIGGER b10c_email_conflict_apply AFTER INSERT ON b10c_email_conflicts
BEGIN
  UPDATE notification_ledger SET state='RECOVERY_REQUIRED',version=version+1,lease_until=NULL,current_attempt=NULL,eligible_at=0
  WHERE notification_id=NEW.notification_id;
END;
CREATE TRIGGER b10c_email_conflict_immutable BEFORE UPDATE ON b10c_email_conflicts
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_email_conflict_no_delete BEFORE DELETE ON b10c_email_conflicts
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE b10c_email_events (
  event_id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES b10c_email_provider_links(notification_id),
  attempt_id TEXT NOT NULL,
  provider_id TEXT NOT NULL REFERENCES b10c_email_provider_links(provider_id),
  kind TEXT NOT NULL CHECK(kind IN ('SENT','DELAYED','DELIVERED','BOUNCED','SUPPRESSED','FAILED','COMPLAINED')),
  occurred_epoch INTEGER NOT NULL,
  received_epoch INTEGER NOT NULL,
  fingerprint TEXT NOT NULL
);
CREATE INDEX b10c_email_events_by_notification ON b10c_email_events(notification_id,kind,occurred_epoch);
CREATE TRIGGER b10c_email_event_guard BEFORE INSERT ON b10c_email_events
WHEN (SELECT count(*) FROM b10c_email_events e WHERE e.notification_id=NEW.notification_id) >= 64
  OR NOT EXISTS (SELECT 1 FROM b10c_email_provider_links p JOIN b10c_email_requests q USING(notification_id)
  JOIN notification_history h ON h.notification_id=p.notification_id AND h.attempt_id=NEW.attempt_id AND h.action='CLAIM'
  WHERE p.notification_id=NEW.notification_id AND p.provider_id=NEW.provider_id
  AND NEW.occurred_epoch>=q.created_epoch-300)
BEGIN SELECT RAISE(ABORT,'B10C_EVENT_UNCORRELATED'); END;
CREATE TRIGGER b10c_email_event_apply AFTER INSERT ON b10c_email_events
WHEN NEW.kind IN ('DELIVERED','BOUNCED','SUPPRESSED','FAILED','COMPLAINED')
BEGIN
  UPDATE notification_ledger SET state=CASE WHEN NEW.kind='DELIVERED'
    AND message_class='SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES' THEN 'DELIVERY_CONFIRMED' ELSE 'RECOVERY_REQUIRED' END,
    version=version+1,lease_until=NULL,current_attempt=NULL,eligible_at=0
  WHERE notification_id=NEW.notification_id
    AND (NEW.kind<>'DELIVERED' OR NOT EXISTS(SELECT 1 FROM b10c_email_events prior WHERE prior.notification_id=NEW.notification_id
      AND prior.kind IN ('BOUNCED','SUPPRESSED','FAILED','COMPLAINED')))
    AND (NEW.kind<>'DELIVERED' OR NOT EXISTS(SELECT 1 FROM b10c_email_conflicts conflict WHERE conflict.notification_id=NEW.notification_id))
    AND (NEW.kind='DELIVERED' OR state<>'DELIVERY_FAILED' OR NOT EXISTS(
      SELECT 1 FROM notification_history h WHERE h.notification_id=NEW.notification_id AND h.action='RECONCILE'
        AND h.state='DELIVERY_FAILED'));
END;
CREATE TRIGGER b10c_email_event_immutable BEFORE UPDATE ON b10c_email_events
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER b10c_email_event_no_delete BEFORE DELETE ON b10c_email_events
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

DROP VIEW notification_delivery_evidence;
CREATE VIEW notification_delivery_evidence AS
SELECT notification_id,attempt_id,evidence_ref,outcome,'SYNTHETIC' AS source,NULL AS message_id,NULL AS channel_id
FROM synthetic_notification_observations
UNION ALL
SELECT notification_id,attempt_id,evidence_ref,'CHANNEL_CREATED',source,message_id,channel_id
FROM discord_provider_evidence
UNION ALL
SELECT notification_id,attempt_id,evidence_ref,'ACCEPTED','B10C_DISCORD_SIMULATED',message_id,channel_id FROM b10c_staff_receipts
UNION ALL
SELECT notification_id,attempt_id,event_id,'REJECTED','RESEND_SIMULATED',NULL,NULL FROM b10c_email_events
WHERE kind IN ('BOUNCED','SUPPRESSED','FAILED','COMPLAINED');

DROP TRIGGER notification_history_guard;
CREATE TRIGGER notification_history_guard BEFORE INSERT ON notification_history
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton = 1
    AND purpose = 'LOCAL_SYNTHETIC' AND authorization_revision = 'EPIC-L-POLICY2-B09C-2-STAFF-AUTHORIZATION')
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
        OR (e.source IN ('DISCORD_ACTUAL','DISCORD_FIXTURE','B10C_DISCORD_SIMULATED') AND n.channel = 'SYNTHETIC_DISCORD' AND n.required = 0)
        OR (e.source = 'RESEND_SIMULATED' AND n.channel = 'SYNTHETIC_EMAIL' AND n.required = 1 AND e.outcome = 'REJECTED'))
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
