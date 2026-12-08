CREATE TABLE notification_ledger (
  notification_id TEXT PRIMARY KEY,
  case_reference TEXT NOT NULL REFERENCES private_support_cases(case_reference),
  event_id TEXT NOT NULL REFERENCES private_events(event_id),
  message_class TEXT NOT NULL,
  content_revision TEXT NOT NULL CHECK(content_revision IN ('B10A_SYNTHETIC_V1','LEGACY_UNAPPROVED')),
  destination_ref TEXT NOT NULL CHECK(destination_ref GLOB 'dst_*' AND length(destination_ref) BETWEEN 20 AND 85),
  channel TEXT NOT NULL CHECK(channel IN ('SYNTHETIC_EMAIL','SYNTHETIC_INTERNAL','SYNTHETIC_DISCORD')),
  required INTEGER NOT NULL CHECK(required IN (0,1)),
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','DELIVERY_ATTEMPTED','DELIVERY_CONFIRMED','DELIVERY_FAILED','RECOVERY_REQUIRED','TERMINAL_DISPOSITION')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
  version INTEGER NOT NULL DEFAULT 1,
  eligible_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  current_attempt TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(event_id,message_class),
  CHECK((state = 'DELIVERY_ATTEMPTED') = (lease_until IS NOT NULL AND current_attempt IS NOT NULL))
);
CREATE INDEX notification_due ON notification_ledger(state, eligible_at, notification_id);
CREATE INDEX notification_leases ON notification_ledger(state, lease_until);
CREATE INDEX notification_case ON notification_ledger(case_reference, required, state);
CREATE TRIGGER notification_ledger_case_guard BEFORE INSERT ON notification_ledger
WHEN NOT EXISTS (SELECT 1 FROM private_events e WHERE e.event_id = NEW.event_id AND e.domain_reference = NEW.case_reference)
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_EVENT_REQUIRED'); END;
CREATE TRIGGER notification_ledger_no_delete BEFORE DELETE ON notification_ledger
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER notification_case_completion_guard BEFORE UPDATE OF state ON private_support_cases
WHEN NEW.state <> OLD.state AND (NEW.state IN ('RESOLVED','CLOSED') OR OLD.state = 'SAFETY_HOLD')
  AND EXISTS (SELECT 1 FROM notification_ledger n WHERE n.case_reference = OLD.case_reference
    AND n.required = 1 AND n.state <> 'DELIVERY_CONFIRMED')
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_CASE_COMPLETION_DENIED'); END;

CREATE TABLE notification_recovery_grants (
  staff_ref TEXT PRIMARY KEY REFERENCES staff_bindings(staff_ref),
  scope TEXT NOT NULL CHECK(scope IN ('assigned','all')),
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TRIGGER notification_grant_update BEFORE UPDATE ON notification_recovery_grants
WHEN NEW.staff_ref <> OLD.staff_ref OR NEW.scope <> OLD.scope OR NEW.version <> OLD.version + 1
BEGIN SELECT RAISE(ABORT,'INVALID_NOTIFICATION_GRANT_UPDATE'); END;
CREATE TRIGGER notification_grant_no_delete BEFORE DELETE ON notification_recovery_grants
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

CREATE TABLE notification_history (
  event_id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES notification_ledger(notification_id),
  expected_version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('CLAIM','OUTCOME','EXPIRE','RECONCILE','DISPOSITION')),
  state TEXT NOT NULL,
  attempt_id TEXT,
  reason_code TEXT NOT NULL,
  evidence_ref TEXT,
  actor_ref TEXT REFERENCES staff_bindings(staff_ref),
  binding_version INTEGER,
  grant_version INTEGER,
  session_expires INTEGER,
  eligible_at INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  UNIQUE(notification_id,expected_version)
);
CREATE INDEX notification_history_by_case ON notification_history(notification_id,expected_version DESC);
CREATE TRIGGER notification_history_immutable BEFORE UPDATE ON notification_history
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER notification_history_no_delete BEFORE DELETE ON notification_history
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

-- This is the synthetic provider's receipt register. Case restrictions read the ledger.
CREATE TABLE synthetic_notification_observations (
  attempt_id TEXT NOT NULL,
  notification_id TEXT NOT NULL REFERENCES notification_ledger(notification_id),
  evidence_ref TEXT NOT NULL UNIQUE,
  outcome TEXT NOT NULL CHECK(outcome IN ('CONFIRMED','ACCEPTED','REJECTED')),
  PRIMARY KEY(attempt_id,outcome)
);
CREATE UNIQUE INDEX synthetic_notification_final_evidence ON synthetic_notification_observations(attempt_id)
WHERE outcome IN ('CONFIRMED','REJECTED');
CREATE TRIGGER synthetic_notification_observation_guard BEFORE INSERT ON synthetic_notification_observations
WHEN NOT EXISTS(SELECT 1 FROM notification_ledger n WHERE n.notification_id = NEW.notification_id
  AND ((n.current_attempt = NEW.attempt_id AND n.state = 'DELIVERY_ATTEMPTED') OR
    (n.state = 'RECOVERY_REQUIRED' AND NEW.attempt_id = (SELECT h.attempt_id FROM notification_history h
      WHERE h.notification_id = n.notification_id AND h.action = 'CLAIM' ORDER BY h.expected_version DESC LIMIT 1))))
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_STALE'); END;
CREATE TRIGGER synthetic_notification_observation_immutable BEFORE UPDATE ON synthetic_notification_observations
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;
CREATE TRIGGER synthetic_notification_observation_no_delete BEFORE DELETE ON synthetic_notification_observations
BEGIN SELECT RAISE(ABORT,'NOTIFICATION_HISTORY_APPEND_ONLY'); END;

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
    SELECT 1 FROM synthetic_notification_observations e JOIN notification_ledger n USING(notification_id)
    JOIN notification_history claim ON claim.notification_id = n.notification_id AND claim.attempt_id = e.attempt_id AND claim.action = 'CLAIM'
    WHERE e.notification_id = NEW.notification_id AND e.evidence_ref = NEW.evidence_ref AND e.attempt_id = NEW.attempt_id
      AND (NEW.action <> 'OUTCOME' OR e.attempt_id = n.current_attempt)
      AND NOT EXISTS(SELECT 1 FROM notification_history newer WHERE newer.notification_id = n.notification_id
        AND newer.action = 'CLAIM' AND newer.expected_version > claim.expected_version)
      AND ((NEW.state = 'DELIVERY_CONFIRMED' AND (e.outcome = 'CONFIRMED' OR (e.outcome = 'ACCEPTED' AND n.required = 0)))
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
CREATE TRIGGER notification_history_apply AFTER INSERT ON notification_history
BEGIN
  UPDATE notification_ledger SET state = NEW.state, version = version + 1, eligible_at = NEW.eligible_at,
    attempt_count = attempt_count + (NEW.action = 'CLAIM'),
    current_attempt = CASE WHEN NEW.action = 'CLAIM' THEN NEW.attempt_id END,
    lease_until = CASE WHEN NEW.action = 'CLAIM' THEN unixepoch() + 30 END
  WHERE notification_id = NEW.notification_id;
END;

-- Preserve pre-B10 rows as historical evidence and carry their unresolved meaning forward.
INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,destination_ref,
  channel,required,state,created_at)
SELECT o.notification_id,o.case_reference,
  (SELECT e.event_id FROM private_events e WHERE e.staff_command_id = o.staff_command_id
    AND e.event_type = 'STAFF_COMMAND_RECORDED' LIMIT 1),
  json_extract(o.record_json,'$.messageClass'),'LEGACY_UNAPPROVED',json_extract(o.record_json,'$.destinationReference'),
  'SYNTHETIC_EMAIL',1,o.state,json_extract(o.record_json,'$.createdAt')
FROM staff_notification_obligations o;

INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,destination_ref,
  channel,required,state,created_at)
SELECT json_extract(c.record_json,'$.data.warningNotificationId'),c.case_reference,
  (SELECT e.event_id FROM private_events e WHERE e.domain_reference = c.case_reference
    AND e.event_type = 'SAFETY_INTERRUPT_ENTERED' ORDER BY e.rowid LIMIT 1),
  'STATIC_APPROVED_STOP_USE_WARNING_REQUIRED','LEGACY_UNAPPROVED',json_extract(c.record_json,'$.data.destinationReference'),
  'SYNTHETIC_EMAIL',1,'RECOVERY_REQUIRED',c.created_at
FROM private_support_cases c
WHERE json_extract(c.record_json,'$.data.warningNotificationId') IN (SELECT value FROM json_each(c.record_json,'$.data.unresolvedNotificationIds'))
  AND NOT EXISTS (SELECT 1 FROM notification_ledger n WHERE n.notification_id = json_extract(c.record_json,'$.data.warningNotificationId'));
