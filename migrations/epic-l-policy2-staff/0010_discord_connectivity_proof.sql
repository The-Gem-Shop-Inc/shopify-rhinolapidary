-- A separate evidence source and one durable dispatch permit for the isolated B10B proof.
CREATE TABLE discord_connectivity_proof (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  notification_id TEXT NOT NULL UNIQUE REFERENCES notification_ledger(notification_id),
  source TEXT NOT NULL CHECK(source IN ('DISCORD_ACTUAL','DISCORD_FIXTURE')),
  template_revision TEXT NOT NULL CHECK(template_revision = 'B10B_DISCORD_V1'),
  channel_id TEXT NOT NULL CHECK(length(channel_id) BETWEEN 17 AND 20 AND channel_id NOT GLOB '*[^0-9]*'),
  webhook_id TEXT NOT NULL CHECK(length(webhook_id) BETWEEN 17 AND 20 AND webhook_id NOT GLOB '*[^0-9]*'),
  created_at TEXT NOT NULL
);
CREATE TRIGGER discord_proof_scope_guard BEFORE INSERT ON discord_connectivity_proof
WHEN NOT EXISTS (SELECT 1 FROM staff_workspace_guard WHERE singleton = 1 AND purpose = 'LOCAL_SYNTHETIC'
    AND authorization_revision = 'EPIC-L-POLICY2-B09C-2-STAFF-AUTHORIZATION')
  OR (SELECT count(*) FROM private_support_cases) <> 1 OR (SELECT count(*) FROM intake_receipts) <> 1
  OR (SELECT count(*) FROM notification_ledger) <> 1
  OR NOT EXISTS (SELECT 1 FROM notification_ledger n JOIN private_events e ON e.event_id = n.event_id
    WHERE n.notification_id = NEW.notification_id AND n.channel = 'SYNTHETIC_DISCORD' AND n.required = 0
      AND n.message_class = 'INCIDENT_ALERT' AND n.content_revision = 'B10A_SYNTHETIC_V1'
      AND e.event_type = 'DISCORD_SYNTHETIC_CONNECTIVITY_PROOF' AND n.state = 'PENDING' AND n.attempt_count = 0)
BEGIN SELECT RAISE(ABORT,'DISCORD_PROOF_SCOPE_DENIED'); END;
CREATE TRIGGER discord_proof_no_update BEFORE UPDATE ON discord_connectivity_proof
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER discord_proof_no_delete BEFORE DELETE ON discord_connectivity_proof
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE discord_provider_evidence (
  evidence_ref TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES discord_connectivity_proof(notification_id),
  attempt_id TEXT NOT NULL UNIQUE,
  message_id TEXT NOT NULL UNIQUE CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
  channel_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('DISCORD_ACTUAL','DISCORD_FIXTURE')),
  observed_via TEXT NOT NULL CHECK(observed_via IN ('POST_RESPONSE','MESSAGE_LOOKUP')),
  recorded_at TEXT NOT NULL
);
CREATE TRIGGER discord_evidence_guard BEFORE INSERT ON discord_provider_evidence
WHEN NOT EXISTS (SELECT 1 FROM discord_connectivity_proof p JOIN notification_ledger n USING(notification_id)
    JOIN notification_history h ON h.notification_id = n.notification_id AND h.attempt_id = NEW.attempt_id
    AND h.action = 'CLAIM' AND h.reason_code = 'DISCORD_PROOF_RESERVED'
  WHERE p.notification_id = NEW.notification_id AND p.channel_id = NEW.channel_id AND p.source = NEW.source
    AND n.channel = 'SYNTHETIC_DISCORD' AND n.required = 0 AND n.attempt_count = 1
    AND ((NEW.observed_via = 'POST_RESPONSE' AND n.state = 'DELIVERY_ATTEMPTED' AND n.current_attempt = NEW.attempt_id)
      OR (NEW.observed_via = 'MESSAGE_LOOKUP' AND n.state = 'RECOVERY_REQUIRED')))
BEGIN SELECT RAISE(ABORT,'DISCORD_EVIDENCE_SCOPE_DENIED'); END;
CREATE TRIGGER discord_evidence_no_update BEFORE UPDATE ON discord_provider_evidence
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER discord_evidence_no_delete BEFORE DELETE ON discord_provider_evidence
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TRIGGER discord_one_message_guard BEFORE INSERT ON notification_history
WHEN EXISTS (SELECT 1 FROM discord_connectivity_proof p JOIN notification_ledger n USING(notification_id)
  WHERE p.notification_id = NEW.notification_id
    AND ((NEW.action = 'CLAIM' AND (n.attempt_count <> 0 OR NEW.reason_code <> 'DISCORD_PROOF_RESERVED'
      OR (SELECT count(*) FROM intake_receipts) <> 1 OR (SELECT count(*) FROM notification_ledger) <> 1))
      OR NEW.state = 'PENDING' OR NEW.action = 'DISPOSITION'))
  OR (NEW.reason_code = 'DISCORD_PROOF_RESERVED' AND NOT EXISTS (
    SELECT 1 FROM discord_connectivity_proof p WHERE p.notification_id = NEW.notification_id))
BEGIN SELECT RAISE(ABORT,'DISCORD_PROOF_ATTEMPT_DENIED'); END;

CREATE VIEW notification_delivery_evidence AS
SELECT notification_id,attempt_id,evidence_ref,outcome,'SYNTHETIC' AS source,NULL AS message_id,NULL AS channel_id
FROM synthetic_notification_observations
UNION ALL
SELECT notification_id,attempt_id,evidence_ref,'CHANNEL_CREATED',source,message_id,channel_id
FROM discord_provider_evidence;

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
        OR (e.source IN ('DISCORD_ACTUAL','DISCORD_FIXTURE') AND n.channel = 'SYNTHETIC_DISCORD' AND n.required = 0))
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
