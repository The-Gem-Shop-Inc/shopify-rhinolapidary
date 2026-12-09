'use strict';

const { createHash, randomUUID } = require('node:crypto');
const policy = require('../../data/epic-l-policy2-b10a-notifications.json');
const support = require('../../data/epic-l-policy2-support-safety-contract.json');
const { StaffError } = require('./authorization');
const { notificationTimeline } = require('./notification-timeline');

const ACK = 'SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES';
const WARNING = 'STATIC_APPROVED_STOP_USE_WARNING_REQUIRED';
const CASE_REF = /^case_[A-Za-z0-9_-]{8,80}$/;
const OPAQUE = /^[a-z]+_[A-Za-z0-9_-]{8,80}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const STATES = new Set(support.stateMachine.states);
const WORKER_ORIGIN = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/;
const destination = (ref) => 'dst_' + createHash('sha256').update(ref).digest('hex');
const entry = (info, eventId, messageClass, destinationRef, notificationId = 'ntf_' + randomUUID()) => {
  const rule = policy.classes[messageClass];
  return [`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
    destination_ref,channel,required,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
  notificationId, info.reference, eventId, messageClass, policy.revision, destinationRef, rule.channel,
  Number(rule.blocksCompletion), info.now];
};

function notificationWrites({ reference, record, events, notifications = [], now }) {
  const info = { reference, now };
  const event = (type) => events.find((item) => item.eventType === type)?.eventId;
  const writes = notifications.map((notification) => entry(info,
    event(policy.classes[notification.messageClass].trigger), notification.messageClass,
    notification.destinationReference, notification.notificationId));
  const assignment = event('SUPPORT_CASE_OWNER_ASSIGNED');
  if (assignment && record.data.assignedOwnerReference) {
    writes.push(entry(info, assignment, 'ASSIGNMENT_ALERT', destination(record.data.assignedOwnerReference)));
  }
  const incident = event('SAFETY_INTERRUPT_ENTERED') ||
    (record.data.syntheticFacts.supportIntake.safetyDisclosure === 'AMBIGUOUS_REVIEW_REQUIRED' && event('RECORD_CREATED'));
  if (incident) writes.push(entry(info, incident, 'INCIDENT_ALERT', destination('serious_safety_route')));
  return writes;
}

function discordPayload({ caseReference, severity, state }, origin) {
  if (!CASE_REF.test(caseReference) || !['ordinary', 'safety_review', 'serious'].includes(severity)
    || !STATES.has(state) || !WORKER_ORIGIN.test(origin) || new URL(origin).origin !== origin) {
    throw new TypeError('Invalid synthetic alert projection');
  }
  const link = new URL('/?request=' + encodeURIComponent(caseReference), origin).href;
  return {
    content: [caseReference, severity, state, link].join('\n'),
    allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
  };
}

// The caller supplies a local service binding. This adapter never uses global fetch or a webhook credential.
function syntheticTransport({ binding, origin }) {
  return {
    async deliver(row, attemptId) {
      const signal = AbortSignal.timeout(5000);
      const payload = row.channel === 'SYNTHETIC_DISCORD' ? discordPayload({
        caseReference: row.case_reference, severity: row.case_state === 'SAFETY_HOLD' ? 'serious' : 'safety_review',
        state: row.case_state,
      }, origin) : {};
      let response;
      try {
        response = await binding.fetch('http://synthetic-notifications.invalid/deliver', {
          method: 'POST', signal, headers: {
            'Content-Type': 'application/json', 'X-Synthetic-Notification': row.notification_id,
            'X-Synthetic-Attempt': attemptId, 'X-Synthetic-Message-Class': row.message_class,
          }, body: JSON.stringify(payload), redirect: 'manual',
        });
        if (response.status === 429) return rateLimited(response.headers.get('Retry-After'));
        if (response.status === 503) return { outcome: 'TEMPORARY_REJECTION' };
        if (response.status === 410) return { outcome: 'DESTINATION_UNAVAILABLE' };
        if (response.status === 400) return { outcome: 'PERMANENT_REJECTION' };
        if (response.status === 504) return { outcome: 'TIMEOUT' };
        if (!response.ok) return { outcome: 'MALFORMED_RESPONSE' };
        const type = response.headers.get('X-Synthetic-Outcome');
        return { outcome: ['CONFIRMED', 'ACCEPTED', 'LOST_RESPONSE'].includes(type) ? type : 'MALFORMED_RESPONSE' };
      } catch {
        return { outcome: signal.aborted ? 'TIMEOUT' : 'LOST_RESPONSE' };
      } finally {
        if (response?.body) await response.body.cancel().catch(() => {});
      }
    },
  };
}

function rateLimited(header) {
  return { outcome: 'RATE_LIMITED', retryAfter: /^\d{1,5}$/.test(header || '') ? Math.min(900, Number(header)) : 0 };
}

function projection(record, rows) {
  const confirmed = new Set(rows.filter((row) => row.state === 'DELIVERY_CONFIRMED').map((row) => row.notification_id));
  const data = record.data;
  data.unresolvedNotificationIds = data.unresolvedNotificationIds.filter((id) => !confirmed.has(id));
  const warning = data.safetyInterruption?.stopUseWarning;
  if (warning && confirmed.has(data.warningNotificationId)) warning.deliveryStatus = 'DELIVERY_CONFIRMED';
  const ack = data.syntheticFacts.supportIntake.acknowledgement;
  if (confirmed.has(ack.notificationId)) ack.status = 'DELIVERY_CONFIRMED';
}

function historyStatement(row, { id = 'ntfevt_' + randomUUID(), action, state, attempt = null, reason, evidence = null,
  actor, grant, eligibleAt = 0 }, clock = () => new Date().toISOString()) {
  return [`INSERT INTO notification_history (event_id,notification_id,expected_version,action,state,
    attempt_id,reason_code,evidence_ref,actor_ref,binding_version,grant_version,session_expires,eligible_at,occurred_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, row.notification_id, row.version, action, state,
  attempt, reason, evidence, actor?.id ?? null, actor?.version ?? null, grant?.version ?? null,
  actor?.expiresAt ?? null, eligibleAt, clock()];
}

function createNotificationProcessing(store, { transport, discordProof = false, b10c = false, b10d = false, hostedChannels = null,
  clock = () => new Date().toISOString() } = {}) {
  const save = (row, event) => store.batch([historyStatement(row, event, clock)]);
  const evidenceTable = discordProof || b10c ? 'notification_delivery_evidence' : 'synthetic_notification_observations';
  const observations = `SELECT o.attempt_id,o.evidence_ref,o.outcome FROM ${evidenceTable} o
    JOIN notification_history h ON h.attempt_id = o.attempt_id AND h.notification_id = o.notification_id AND h.action = 'CLAIM'
    WHERE o.notification_id = ? AND h.expected_version = (SELECT max(expected_version) FROM notification_history
      WHERE notification_id = o.notification_id AND action = 'CLAIM')
    ORDER BY (o.outcome = 'ACCEPTED'), o.evidence_ref LIMIT 1`;
  const scope = b10c ? 'AND n.notification_id IN (SELECT notification_id FROM b10c_notification_intents)' : '';
  const stale = (error) => String(error?.message || '').includes('NOTIFICATION_STALE');
  async function trySave(row, event) {
    try { await save(row, event); return true; } catch (error) { if (stale(error)) return false; throw error; }
  }
  async function processOne(row) {
    const attempt = 'ntfatt_' + randomUUID();
    if (!await trySave(row, { action: 'CLAIM', state: 'DELIVERY_ATTEMPTED', attempt, reason: 'RESERVED' })) return;
    const { outcome, retryAfter, reasonCode } = await transport.deliver(row, attempt);
    const observed = await store.get(observations, row.notification_id);
    const retry = policy.recovery.automaticRetry.includes(outcome) && row.attempt_count + 1 < policy.retry.maximumAttempts;
    const accepts = (outcome === 'CONFIRMED' && observed?.outcome === 'CONFIRMED')
      || (outcome === 'ACCEPTED' && !row.required && observed?.outcome === 'ACCEPTED');
    const rejected = ['RATE_LIMITED', 'TEMPORARY_REJECTION', 'DESTINATION_UNAVAILABLE', 'PERMANENT_REJECTION'].includes(outcome);
    const state = accepts ? 'DELIVERY_CONFIRMED' : retry ? 'PENDING' : rejected ? 'DELIVERY_FAILED' : 'RECOVERY_REQUIRED';
    const reason = reasonCode || (outcome === 'ACCEPTED' && !accepts ? 'ACCEPTED_AWAITING_DELIVERY'
      : outcome === 'CONFIRMED' && !accepts ? 'MALFORMED_RESPONSE' : outcome);
    const delay = retry ? Math.max(policy.retry.backoffSeconds[row.attempt_count], retryAfter || 0) : 0;
    await trySave({ ...row, version: row.version + 1 }, { action: 'OUTCOME', state, attempt, reason,
      evidence: observed?.evidence_ref, eligibleAt: delay ? Math.floor(Date.parse(clock()) / 1000) + delay : 0 });
  }
  async function tick() {
    if (!transport) throw new StaffError(403, 'NOTIFICATION_PROCESSING_DISABLED', 'Synthetic processing is unavailable.');
    const expired = await store.all(`SELECT n.* FROM notification_ledger n
      WHERE state = 'DELIVERY_ATTEMPTED' AND lease_until <= unixepoch() ${scope} ORDER BY lease_until LIMIT 8`);
    for (const row of expired) await trySave(row, { action: 'EXPIRE', state: 'RECOVERY_REQUIRED', attempt: row.current_attempt, reason: 'LEASE_EXPIRED' });
    const permits = hostedChannels ? `AND n.attempt_count=0 AND n.notification_id IN (SELECT notification_id FROM b10d_send_permits
      WHERE permit_channel IN (SELECT value FROM json_each(?)))` : '';
    const ordinarySchedule = b10d && !transport.businessOpen() ? `AND (n.channel='SYNTHETIC_EMAIL' OR n.message_class='INCIDENT_ALERT'
      OR EXISTS(SELECT 1 FROM b10c_notification_intents i JOIN notification_ledger prior ON prior.notification_id=i.recovery_of
        WHERE i.notification_id=n.notification_id AND prior.message_class='STATIC_APPROVED_STOP_USE_WARNING_REQUIRED')
      OR EXISTS(SELECT 1 FROM b10d_fallbacks f JOIN notification_ledger prior ON prior.notification_id=f.primary_id
        WHERE f.fallback_id=n.notification_id AND prior.message_class='INCIDENT_ALERT'))` : '';
    const ready = await store.all(`SELECT n.*, c.state AS case_state FROM notification_ledger n JOIN private_support_cases c USING(case_reference)
      WHERE n.state = 'PENDING' AND n.eligible_at <= unixepoch() AND n.content_revision = ? ${scope} ${permits} ${ordinarySchedule}
      ORDER BY n.eligible_at,n.notification_id LIMIT ${hostedChannels ? 1 : 8}`, policy.revision, ...(hostedChannels ? [JSON.stringify(hostedChannels)] : []));
    for (const row of ready) await processOne(row);
    if (b10c) await transport.queueRecoveryAlerts();
  }
  async function grantFor(actor, record) {
    const grant = await store.get('SELECT scope,version FROM notification_recovery_grants WHERE staff_ref = ? AND active = 1', actor.id);
    if (grant?.scope === 'all' && actor.scope === 'all') return grant;
    if (grant?.scope === 'assigned' && ['assigned','all'].includes(actor.scope) && record.data.assignedOwnerReference === actor.id) return grant;
    return null;
  }
  async function list(actor, reference, record, before, restricted) {
    const grant = await grantFor(actor, record);
    if (!grant) return null;
    if (before && !OPAQUE.test(before)) throw new StaffError(422, 'INVALID_PAGE_CURSOR', 'Reload the first page.');
    const rows = await store.all(`SELECT * FROM notification_ledger WHERE case_reference = ? AND notification_id > ?
      ORDER BY notification_id LIMIT 9`, reference, before || '');
    const items = await Promise.all(rows.slice(0, 8).map(async (row) => {
      const events = await store.all(`SELECT h.action,h.reason_code AS reason,h.occurred_at AS at,o.outcome AS evidence,
        h.attempt_id AS attempt,h.expected_version AS sequence,h.event_id AS identity
        ${discordProof ? ',o.source,CASE WHEN ? THEN o.message_id END AS messageId,CASE WHEN ? THEN o.channel_id END AS channelId' : ''}
        FROM notification_history h LEFT JOIN ${evidenceTable} o ON o.evidence_ref = h.evidence_ref
        WHERE h.notification_id = ? ORDER BY h.expected_version DESC LIMIT 12`, ...(discordProof ? [Number(restricted), Number(restricted)] : []), row.notification_id);
      const evidence = ['RECOVERY_REQUIRED', 'DELIVERY_FAILED'].includes(row.state) ? await store.get(observations, row.notification_id) : null;
      const reconcile = row.state === 'RECOVERY_REQUIRED' && (evidence?.outcome === 'CONFIRMED' || evidence?.outcome === 'REJECTED'
        || (['ACCEPTED', 'CHANNEL_CREATED'].includes(evidence?.outcome) && !row.required));
      const disposition = row.state === 'DELIVERY_FAILED' && !row.required && evidence?.outcome === 'REJECTED';
      const email = b10c && row.channel === 'SYNTHETIC_EMAIL';
      const providerEvents = email ? await store.all(`SELECT event_id,attempt_id,kind,occurred_epoch,received_epoch FROM b10c_email_events
        WHERE notification_id=? ORDER BY occurred_epoch DESC,event_id LIMIT 64`, row.notification_id) : [];
      const emailStatus = email ? await store.get(`SELECT EXISTS(SELECT 1 FROM b10c_email_provider_links p WHERE p.notification_id=q.notification_id) accepted,
        EXISTS(SELECT 1 FROM b10c_email_conflicts c WHERE c.notification_id=q.notification_id) conflict,
        EXISTS(SELECT 1 FROM b10c_email_events e WHERE e.notification_id=q.notification_id AND e.kind='DELIVERED') delivered,
        EXISTS(SELECT 1 FROM b10c_email_events e WHERE e.notification_id=q.notification_id AND e.kind='DELAYED') delayed,
        (SELECT kind FROM b10c_email_events e WHERE e.notification_id=q.notification_id AND e.kind IN ('BOUNCED','FAILED','SUPPRESSED','COMPLAINED')
          ORDER BY occurred_epoch DESC,event_id LIMIT 1) adverse FROM b10c_email_requests q WHERE q.notification_id=?`, row.notification_id) : null;
      const routing = b10c && !email ? await store.get(`SELECT i.route_key, r.responsibility, r.used_fallback
        FROM b10c_notification_intents i LEFT JOIN b10c_staff_receipts r USING(notification_id) WHERE i.notification_id=?`, row.notification_id) : null;
      const warning = b10d && row.message_class === WARNING ? await store.get(`SELECT
        MAX(satisfies) AS satisfied,COUNT(*) AS observations FROM b10d_warning_evidence WHERE notification_id=?`, row.notification_id) : null;
      const completedReview = b10d && !!await store.get('SELECT 1 FROM b10d_completed_case_reviews WHERE notification_id=?', row.notification_id);
      return { id: row.notification_id, version: row.version, type: row.message_class, state: row.state, required: !!row.required,
        attempts: row.attempt_count, events: notificationTimeline(events, providerEvents, emailStatus?.accepted),
        action: reconcile ? 'reconcile' : disposition ? 'dispose' : null,
        ...(b10c ? { email, emailStatus, routing } : {}),
        ...(b10d ? { warning, completedReview, eligibleAt: row.eligible_at ? new Date(row.eligible_at * 1000).toISOString() : null } : {}),
        ...(discordProof ? { discordProof: true } : {}) };
    }));
    return { items, next: rows.length > 8 ? rows[7].notification_id : null,
      responsibility: grant.scope === 'all' ? 'Failed-delivery oversight' : 'Assigned request recovery' };
  }
  async function recover(actor, reference, record, input) {
    const grant = await grantFor(actor, record);
    if (!grant) throw new StaffError(403, 'NOTIFICATION_RECOVERY_DENIED', 'Ask the assigned employee or failed-delivery coordinator to review this message.');
    if (!input || !OPAQUE.test(input.id) || !UUID.test(input.commandId) || !Number.isSafeInteger(input.version)
      || !['reconcile','dispose'].includes(input.action) || Object.keys(input).length !== 4) {
      throw new StaffError(422, 'INVALID_NOTIFICATION_ACTION', 'Choose a message action in the request and try again.');
    }
    const row = await store.get('SELECT * FROM notification_ledger WHERE notification_id = ? AND case_reference = ?', input.id, reference);
    if (!row) throw new StaffError(404, 'WORKSPACE_RECORD_NOT_FOUND', 'This notification is unavailable.');
    const id = 'ntfrec_' + input.commandId;
    const action = input.action === 'reconcile' ? 'RECONCILE' : 'DISPOSITION';
    const replay = async () => {
      const event = await store.get('SELECT * FROM notification_history WHERE event_id = ?', id);
      if (!event) return false;
      if (event.actor_ref !== actor.id || event.notification_id !== row.notification_id || event.action !== action || event.expected_version !== input.version)
        throw new StaffError(409, 'NOTIFICATION_COMMAND_CONFLICT', 'Reload the current notification before recording another action.');
      return true;
    };
    if (await replay()) return { recorded: true };
    if (row.version !== input.version) throw new StaffError(409, 'NOTIFICATION_CHANGED', 'Review the latest delivery information and try again.');
    const evidence = await store.get(observations, row.notification_id);
    const failed = evidence?.outcome === 'REJECTED';
    const confirmed = evidence?.outcome === 'CONFIRMED' || (['ACCEPTED', 'CHANNEL_CREATED'].includes(evidence?.outcome) && !row.required);
    if ((action === 'RECONCILE' && (row.state !== 'RECOVERY_REQUIRED' || (!failed && !confirmed)))
      || (action === 'DISPOSITION' && (row.state !== 'DELIVERY_FAILED' || row.required || !failed))) {
      throw new StaffError(422, 'NOTIFICATION_EVIDENCE_REQUIRED', 'The delivery service needs to supply matching evidence before you can record an outcome.');
    }
    const state = action === 'DISPOSITION' ? 'TERMINAL_DISPOSITION' : failed ? 'DELIVERY_FAILED' : 'DELIVERY_CONFIRMED';
    try {
      await save(row, { id, action, state, attempt: evidence.attempt_id, evidence: evidence.evidence_ref,
        reason: action === 'DISPOSITION' ? 'OPTIONAL_ALERT_DISPOSITION'
          : evidence.outcome === 'CHANNEL_CREATED' ? 'DISCORD_EVIDENCE_RECONCILED' : 'SYNTHETIC_EVIDENCE_RECONCILED', actor, grant });
    } catch (error) {
      if (await replay()) return { recorded: true };
      if (stale(error)) throw new StaffError(409, 'NOTIFICATION_CHANGED', 'Review the latest delivery information and try again.');
      if (String(error.message).includes('NOTIFICATION_AUTHORIZATION_CHANGED'))
        throw new StaffError(403, 'NOTIFICATION_RECOVERY_DENIED', 'Your recovery permission changed before the outcome was saved.');
      throw error;
    }
    return { recorded: true };
  }
  return { tick, list, recover };
}

module.exports = { ACK, WARNING, notificationWrites, discordPayload, syntheticTransport, projection, createNotificationProcessing, historyStatement };
