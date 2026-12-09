'use strict';

const { createHash, randomUUID } = require('node:crypto');
const policy = require('../../data/epic-l-policy2-b10c-notification-channels.json');
const { createDiscordRouting, postStaffFixture } = require('./discord-routing');
const { createResendSimulation } = require('./resend-simulation');
const { consolidatedRouting } = require('./notification-audiences');
const { businessOpen, staffEligibleAt } = require('./notification-schedule');
const { emergencyFallback, warningEvidence, routes: consolidatedRoutes, revision: consolidatedRevision } = require('../../data/epic-l-policy2-b10d-notification-decisions.json');

const digest = (value) => createHash('sha256').update(value).digest('hex').slice(0, 32);
const staffClasses = Object.freeze({ INCIDENT_ALERT: 'safety', ASSIGNMENT_ALERT: 'assignment', REVIEW_ALERT: 'attention', RECOVERY_ALERT: 'recovery' });
const intent = (id, route, email, recoveryOf = null) => ['INSERT INTO b10c_notification_intents VALUES (?,?,?,?)',
  id, route, email ? policy.email.contentRevision : policy.revision, recoveryOf];
const provenance = (id, b10d) => b10d ? [['INSERT INTO b10d_notification_provenance VALUES (?,?)', id, consolidatedRevision]] : [];
function staffNotice(reference, event, kind, route, at, recoveryOf, { b10d, urgent } = {}) {
  const id = 'ntf_' + digest(event + '/' + kind);
  return [[`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
    destination_ref,channel,required,created_at,eligible_at) VALUES (?,?,?,?,'B10A_SYNTHETIC_V1',?,'SYNTHETIC_DISCORD',0,?,?)`,
  id, reference, event, kind, 'dst_' + digest(route), at, b10d ? staffEligibleAt(at, urgent) : 0], intent(id, route, false, recoveryOf),
  ...provenance(id, b10d)];
}

function b10cNotificationWrites({ reference, record, events, notifications = [], previousOwner, now, b10d }) {
  const event = (type) => events.find((row) => row.eventType === type)?.eventId;
  const data = record.data;
  const intake = data.syntheticFacts.supportIntake;
  const configuredRoutes = b10d ? consolidatedRoutes : policy.routes;
  const businessRoute = Object.hasOwn(configuredRoutes, intake.category) ? intake.category : 'COORDINATION';
  const hazard = event('SAFETY_INTERRUPT_ENTERED') || (intake.safetyDisclosure === 'AMBIGUOUS_REVIEW_REQUIRED' && event('RECORD_CREATED'));
  const assignment = previousOwner === data.assignedOwnerReference ? null : event('SUPPORT_CASE_OWNER_ASSIGNED');
  const writes = notifications.flatMap((notification) => {
    const trigger = notification.messageClass === 'STATIC_APPROVED_STOP_USE_WARNING_REQUIRED'
      ? event('SAFETY_INTERRUPT_ENTERED') : event('SUPPORT_ACKNOWLEDGEMENT_CREATED');
    return [[`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
      destination_ref,channel,required,created_at) VALUES (?,?,?,?,'B10A_SYNTHETIC_V1',?,'SYNTHETIC_EMAIL',1,?)`,
    notification.notificationId, reference, trigger, notification.messageClass, notification.destinationReference, now],
    intent(notification.notificationId, 'CUSTOMER', true), ...provenance(notification.notificationId, b10d),
    ...(b10d && trigger === event('SAFETY_INTERRUPT_ENTERED')
      ? [['INSERT INTO b10d_warning_revisions VALUES (?,?)', notification.notificationId, warningEvidence.revision]] : [])];
  });
  if (hazard) writes.push(...staffNotice(reference, hazard, 'INCIDENT_ALERT', 'SERIOUS_SAFETY', now, null, { b10d, urgent: true }));
  else if (b10d && event('RECORD_CREATED')) writes.push(...staffNotice(reference, event('RECORD_CREATED'), 'REVIEW_ALERT',
    businessRoute, now, null, { b10d }));
  else if (assignment) writes.push(...staffNotice(reference, assignment, 'ASSIGNMENT_ALERT',
    b10d ? 'ASSIGNMENT' : data.safetyHoldActive ? 'SERIOUS_SAFETY' : businessRoute, now, null, { b10d }));
  else if (event('RECORD_CREATED')) writes.push(...staffNotice(reference, event('RECORD_CREATED'), 'REVIEW_ALERT',
    businessRoute, now, null, { b10d }));
  return writes;
}

function createB10CSimulation({ store, binding, signingSecret, digestKey, config, b10d, providerTest, postDiscord }) {
  const routes = b10d ? consolidatedRouting(config, providerTest ? 'HOSTED_SYNTHETIC' : 'LOCAL_SYNTHETIC') : createDiscordRouting(config);
  const email = createResendSimulation({ store, binding, signingSecret, digestKey, providerTest });
  async function deliver(row, attempt) {
    if (row.channel === 'SYNTHETIC_EMAIL') return email.deliver(row, attempt);
    if (b10d && !providerTest && row.message_class === 'EMERGENCY_FALLBACK') {
      let confirmed = false;
      try {
        const response = await binding.fetch('http://b10c-provider.invalid/warehouse', {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination: emergencyFallback.destination, caseReference: row.case_reference }),
        });
        confirmed = response.status === 204;
        await response.body?.cancel();
      } catch { return { outcome: 'UNCERTAIN' }; }
      if (!confirmed) return { outcome: 'UNCERTAIN' };
      await store.batch([['INSERT INTO synthetic_notification_observations VALUES (?,?,?,?)',
        attempt, row.notification_id, 'ntfevidence_' + randomUUID(), 'ACCEPTED']]);
      return { outcome: 'ACCEPTED' };
    }
    if (row.channel !== 'SYNTHETIC_DISCORD') return { outcome: 'DESTINATION_UNAVAILABLE' };
    const info = await store.get('SELECT route_key FROM b10c_notification_intents WHERE notification_id=?', row.notification_id);
    const template = staffClasses[row.message_class];
    const severity = template === 'safety' ? row.case_state === 'SAFETY_HOLD' ? 'serious' : 'safety_review' : 'ordinary';
    const assignee = b10d && info?.route_key === 'ASSIGNMENT' ? await store.get(`SELECT a.role_key,
      json_extract(c.record_json,'$.data.syntheticFacts.supportIntake.category') AS category FROM private_events e
      JOIN staff_individual_accounts a ON a.staff_ref=json_extract(e.details_json,'$.ownerReference')
      JOIN private_support_cases c ON c.case_reference=e.domain_reference
      WHERE e.event_id=? AND e.domain_reference=? AND e.event_type='SUPPORT_CASE_OWNER_ASSIGNED'`, row.event_id, row.case_reference) : null;
    const rendered = info && routes.payload(info.route_key, template, { caseReference: row.case_reference, severity, state: row.case_state },
      assignee?.role_key, assignee?.category);
    if (!rendered) return { outcome: 'DESTINATION_UNAVAILABLE' };
    const posted = postDiscord ? await postDiscord(rendered) : await postStaffFixture(binding, rendered);
    if (!posted.evidence) return { outcome: posted.reason === 'DISCORD_REJECTED' ? 'PERMANENT_REJECTION'
      : posted.reason === 'DISCORD_DESTINATION_UNVERIFIED' ? 'DESTINATION_UNAVAILABLE' : 'UNCERTAIN', reasonCode: posted.reason };
    await store.batch([['INSERT INTO b10c_staff_receipts VALUES (?,?,?,?,?,?,?)',
      'ntfevidence_' + randomUUID(), row.notification_id, attempt, posted.evidence.messageId, rendered.route.channelId,
      rendered.route.reference, Number(rendered.route.fallback)]]);
    return { outcome: 'ACCEPTED' };
  }

  async function queueRecoveryAlerts() {
    if (providerTest) return;
    if (b10d) await queueFallbacks();
    const rows = await store.all(`SELECT n.notification_id,n.case_reference,c.receipt_id,n.message_class FROM notification_ledger n
      JOIN b10c_notification_intents i USING(notification_id) JOIN private_support_cases c USING(case_reference)
      WHERE n.message_class NOT IN ('RECOVERY_ALERT','EMERGENCY_FALLBACK') AND n.state IN ('DELIVERY_FAILED','RECOVERY_REQUIRED')
      ${b10d ? 'AND NOT EXISTS(SELECT 1 FROM b10d_fallbacks f WHERE f.primary_id=n.notification_id)' : ''}
      AND NOT EXISTS(SELECT 1 FROM b10c_notification_intents r WHERE r.recovery_of=n.notification_id)
      AND (n.channel<>'SYNTHETIC_EMAIL' OR NOT EXISTS(SELECT 1 FROM b10c_email_provider_links p WHERE p.notification_id=n.notification_id)
        OR EXISTS(SELECT 1 FROM b10c_email_events e WHERE e.notification_id=n.notification_id AND e.kind IN ('FAILED','BOUNCED','SUPPRESSED','COMPLAINED'))
        OR EXISTS(SELECT 1 FROM b10c_email_requests q WHERE q.notification_id=n.notification_id AND q.created_epoch<=unixepoch()-900
          AND NOT EXISTS(SELECT 1 FROM b10c_email_events delivered WHERE delivered.notification_id=n.notification_id AND delivered.kind='DELIVERED'))
        OR EXISTS(SELECT 1 FROM b10c_email_conflicts e WHERE e.notification_id=n.notification_id))
      ORDER BY n.notification_id LIMIT 8`);
    for (const row of rows) {
      const event = 'evt_' + digest('b10c_recovery/' + row.notification_id);
      const at = new Date().toISOString();
      try {
        await store.batch([[ `INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json)
          VALUES (?,?,?,'NOTIFICATION_RECOVERY_ALERT_QUEUED',?,'{}')`, event, row.receipt_id, row.case_reference, at],
        ...staffNotice(row.case_reference, event, 'RECOVERY_ALERT', 'NOTIFICATION_RECOVERY', at, row.notification_id,
          { b10d, urgent: row.message_class === 'STATIC_APPROVED_STOP_USE_WARNING_REQUIRED' })]);
      } catch (error) {
        if (String(error.message).includes('B10C_INTENT_DENIED')) continue;
        if (!await store.get('SELECT 1 FROM b10c_notification_intents WHERE recovery_of=?', row.notification_id)) throw error;
      }
    }
  }
  async function queueFallbacks() {
    const rows = await store.all(`SELECT n.notification_id,n.case_reference,c.receipt_id,n.state,n.message_class
      FROM notification_ledger n JOIN private_support_cases c USING(case_reference)
      JOIN b10c_notification_intents i USING(notification_id)
      WHERE n.channel='SYNTHETIC_DISCORD' AND n.message_class<>'RECOVERY_ALERT'
        AND NOT EXISTS(SELECT 1 FROM b10d_fallbacks f WHERE f.primary_id=n.notification_id)
        AND (n.state='DELIVERY_FAILED' OR (n.state='RECOVERY_REQUIRED' AND n.message_class='INCIDENT_ALERT'
          AND EXISTS(SELECT 1 FROM notification_history h WHERE h.notification_id=n.notification_id AND h.expected_version=n.version-1
            AND unixepoch(h.occurred_at)+?<=unixepoch())))
      ORDER BY n.notification_id LIMIT 8`, emergencyFallback.urgentUncertainEscalationDelaySeconds);
    for (const row of rows) {
      const reason = row.state === 'DELIVERY_FAILED' ? 'CONFIRMED_UNAVAILABLE' : 'URGENT_UNCERTAIN_ESCALATION';
      const at = new Date().toISOString();
      const id = 'ntf_' + digest(row.notification_id + '/warehouse');
      const event = 'evt_' + digest(row.notification_id + '/warehouse');
      try {
        await store.batch([
          [`INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json)
            VALUES (?,?,?,'WAREHOUSE_EMERGENCY_FALLBACK',?,?)`, event, row.receipt_id, row.case_reference, at, JSON.stringify({ reason })],
          [`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
            destination_ref,channel,required,created_at,eligible_at)
            VALUES (?,?,?,'EMERGENCY_FALLBACK','B10A_SYNTHETIC_V1',?,'SYNTHETIC_INTERNAL',0,?,?)`,
          id, row.case_reference, event, 'dst_' + digest(emergencyFallback.destination), at,
          staffEligibleAt(at, row.message_class === 'INCIDENT_ALERT')],
          ['INSERT INTO b10c_notification_intents VALUES (?,?,?,NULL)', id, 'WAREHOUSE_FALLBACK', 'B10D_FALLBACK_V1'],
          ['INSERT INTO b10d_fallbacks VALUES (?,?,?,?)', row.notification_id, id, reason, at],
        ]);
      } catch (error) {
        if (!String(error.message).includes('B10D_FALLBACK_DENIED')
          && !await store.get('SELECT 1 FROM b10d_fallbacks WHERE primary_id=?', row.notification_id)) throw error;
      }
    }
  }
  return { deliver, ingest: email.ingest, queueRecoveryAlerts, businessOpen: () => businessOpen(new Date()) };
}

module.exports = { b10cNotificationWrites, createB10CSimulation };
