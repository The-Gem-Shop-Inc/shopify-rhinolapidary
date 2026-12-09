'use strict';

const { createHash, randomUUID } = require('node:crypto');
const policy = require('../../data/epic-l-policy2-b10c-notification-channels.json');
const { createDiscordRouting, postStaffFixture } = require('./discord-routing');
const { createResendSimulation } = require('./resend-simulation');

const digest = (value) => createHash('sha256').update(value).digest('hex').slice(0, 32);
const staffClasses = Object.freeze({ INCIDENT_ALERT: 'safety', ASSIGNMENT_ALERT: 'assignment', REVIEW_ALERT: 'attention', RECOVERY_ALERT: 'recovery' });
const intent = (id, route, email, recoveryOf = null) => ['INSERT INTO b10c_notification_intents VALUES (?,?,?,?)',
  id, route, email ? policy.email.contentRevision : policy.revision, recoveryOf];
function staffNotice(reference, event, kind, route, at, recoveryOf) {
  const id = 'ntf_' + digest(event + '/' + kind);
  return [[`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
    destination_ref,channel,required,created_at) VALUES (?,?,?,?,'B10A_SYNTHETIC_V1',?,'SYNTHETIC_DISCORD',0,?)`,
  id, reference, event, kind, 'dst_' + digest(route), at], intent(id, route, false, recoveryOf)];
}

function b10cNotificationWrites({ reference, record, events, notifications = [], previousOwner, now }) {
  const event = (type) => events.find((row) => row.eventType === type)?.eventId;
  const data = record.data;
  const intake = data.syntheticFacts.supportIntake;
  const businessRoute = Object.hasOwn(policy.routes, intake.category) ? intake.category : 'COORDINATION';
  const hazard = event('SAFETY_INTERRUPT_ENTERED') || (intake.safetyDisclosure === 'AMBIGUOUS_REVIEW_REQUIRED' && event('RECORD_CREATED'));
  const assignment = previousOwner === data.assignedOwnerReference ? null : event('SUPPORT_CASE_OWNER_ASSIGNED');
  const writes = notifications.flatMap((notification) => {
    const trigger = notification.messageClass === 'STATIC_APPROVED_STOP_USE_WARNING_REQUIRED'
      ? event('SAFETY_INTERRUPT_ENTERED') : event('SUPPORT_ACKNOWLEDGEMENT_CREATED');
    return [[`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
      destination_ref,channel,required,created_at) VALUES (?,?,?,?,'B10A_SYNTHETIC_V1',?,'SYNTHETIC_EMAIL',1,?)`,
    notification.notificationId, reference, trigger, notification.messageClass, notification.destinationReference, now],
    intent(notification.notificationId, 'CUSTOMER', true)];
  });
  if (hazard) writes.push(...staffNotice(reference, hazard, 'INCIDENT_ALERT', 'SERIOUS_SAFETY', now));
  else if (assignment) writes.push(...staffNotice(reference, assignment, 'ASSIGNMENT_ALERT', data.safetyHoldActive ? 'SERIOUS_SAFETY' : businessRoute, now));
  else if (event('RECORD_CREATED')) writes.push(...staffNotice(reference, event('RECORD_CREATED'), 'REVIEW_ALERT', businessRoute, now));
  return writes;
}

function createB10CSimulation({ store, binding, signingSecret, digestKey, config }) {
  const routes = createDiscordRouting(config);
  const email = createResendSimulation({ store, binding, signingSecret, digestKey });
  async function deliver(row, attempt) {
    if (row.channel === 'SYNTHETIC_EMAIL') return email.deliver(row, attempt);
    if (row.channel !== 'SYNTHETIC_DISCORD') return { outcome: 'DESTINATION_UNAVAILABLE' };
    const info = await store.get('SELECT route_key FROM b10c_notification_intents WHERE notification_id=?', row.notification_id);
    const template = staffClasses[row.message_class];
    const severity = template === 'safety' ? row.case_state === 'SAFETY_HOLD' ? 'serious' : 'safety_review' : 'ordinary';
    const rendered = info && routes.payload(info.route_key, template, { caseReference: row.case_reference, severity, state: row.case_state });
    if (!rendered) return { outcome: 'DESTINATION_UNAVAILABLE' };
    const message = await postStaffFixture(binding, rendered);
    if (!message) return { outcome: 'UNCERTAIN' };
    await store.batch([['INSERT INTO b10c_staff_receipts VALUES (?,?,?,?,?,?,?)',
      'ntfevidence_' + randomUUID(), row.notification_id, attempt, message, rendered.route.channelId,
      rendered.route.reference, Number(rendered.route.fallback)]]);
    return { outcome: 'ACCEPTED' };
  }

  async function queueRecoveryAlerts() {
    const rows = await store.all(`SELECT n.notification_id,n.case_reference,c.receipt_id FROM notification_ledger n
      JOIN b10c_notification_intents i USING(notification_id) JOIN private_support_cases c USING(case_reference)
      WHERE n.message_class<>'RECOVERY_ALERT' AND n.state IN ('DELIVERY_FAILED','RECOVERY_REQUIRED')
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
        ...staffNotice(row.case_reference, event, 'RECOVERY_ALERT', 'NOTIFICATION_RECOVERY', at, row.notification_id)]);
      } catch (error) {
        if (String(error.message).includes('B10C_INTENT_DENIED')) continue;
        if (!await store.get('SELECT 1 FROM b10c_notification_intents WHERE recovery_of=?', row.notification_id)) throw error;
      }
    }
  }
  return { deliver, ingest: email.ingest, queueRecoveryAlerts };
}

module.exports = { b10cNotificationWrites, createB10CSimulation };
