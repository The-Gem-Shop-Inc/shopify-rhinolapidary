'use strict';

const { createHmac, randomUUID } = require('node:crypto');
const { Webhook } = require('standardwebhooks');
const { readBoundedJsonBytes } = require('../epic-l-policy2-intake/request-body');
const { safeJson } = require('./discord-transport');
const { StaffError } = require('./authorization');
const { email } = require('../../data/epic-l-policy2-b10c-notification-channels.json');

const syntheticSender = 'support@example.invalid';
const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9.-]{1,178}\.invalid$/i;
const providerId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const eventId = /^msg_[A-Za-z0-9_-]{8,120}$/;
const types = Object.freeze({
  'email.sent': 'SENT', 'email.delivery_delayed': 'DELAYED', 'email.delivered': 'DELIVERED',
  'email.bounced': 'BOUNCED', 'email.suppressed': 'SUPPRESSED', 'email.failed': 'FAILED', 'email.complained': 'COMPLAINED',
});
const templates = Object.freeze({
  SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES: [
    'Synthetic support request acknowledgement', 'Synthetic test only. A sample support request was recorded.',
  ],
  STATIC_APPROVED_STOP_USE_WARNING_REQUIRED: [
    'Synthetic safety warning workflow', 'Synthetic test only. This fixture exercises the stop-use warning delivery workflow.',
  ],
});
const epoch = () => Math.floor(Date.now() / 1000);
const digestValue = (key, type, input) => createHmac('sha256', key).update(type + '\0').update(input).digest('hex');

function resolveSyntheticDestination(store, reference, caseReference) {
  return store.get(`SELECT v.email FROM private_support_cases c JOIN intake_receipts r ON r.receipt_id=c.receipt_id
    JOIN private_contact_values v ON v.contact_reference=r.contact_reference
    WHERE c.case_reference=? AND r.notification_destination_reference=?`, caseReference, reference);
}

function mayReuseEmailKey(created, now) {
  return now >= created && now - created < email.idempotencyWindowSeconds - 60;
}

function createResendSimulation({ store, binding, signingSecret, digestKey, providerTest }) {
  if ((!binding && !providerTest) || !signingSecret || !digestKey) throw new Error('B10C_EMAIL_DISABLED');
  const syntheticAddress = providerTest ? /^(delivered|bounced|complained)@resend\.dev$/ : emailPattern;
  const from = providerTest ? 'Rhino Lapidary Support <' + providerTest.sender + '>' : syntheticSender;
  if (providerTest && (providerTest.sender !== 'onboarding@resend.dev' || typeof providerTest.send !== 'function')) {
    throw new Error('B10D_TEST_EMAIL_CONFIGURATION_DENIED');
  }
  const verifier = new Webhook(signingSecret);
  const link = 'INSERT INTO b10c_email_provider_links VALUES (?,?,?) ON CONFLICT(notification_id) DO NOTHING';
  async function deliver(row, attempt) {
    const template = templates[row.message_class];
    const permit = providerTest ? await store.get('SELECT test_outcome FROM b10d_send_permits WHERE notification_id=? AND permit_channel=?',
      row.notification_id, 'RESEND') : null;
    const recipient = providerTest ? permit?.test_outcome + '@resend.dev'
      : (await resolveSyntheticDestination(store, row.destination_ref, row.case_reference))?.email;
    if (!template || !syntheticAddress.test(recipient || '')) return { outcome: 'DESTINATION_UNAVAILABLE' };
    const [subject, text] = template;
    let plan = await store.get('SELECT * FROM b10c_email_requests WHERE notification_id=?', row.notification_id);
    const tag = plan?.correlation_tag || randomUUID();
    const body = JSON.stringify({ from, to: [recipient], subject, text, tags: [{ name: 'rhino_attempt', value: tag }] });
    const fingerprint = digestValue(digestKey, 'request', body);
    const digest = digestValue(digestKey, 'recipient', recipient);
    if (!plan) {
      const created = epoch();
      const key = 'rhino-b10c/' + row.notification_id;
      await store.batch([['INSERT INTO b10c_email_requests VALUES (?,?,?,?,?,?,?,?)',
        row.notification_id, tag, digest, fingerprint, email.senderReference, key, created, email.contentRevision]]);
      plan = { fingerprint, recipient_digest: digest, idempotency_key: key, created_epoch: created, content_revision: email.contentRevision };
    }
    if (plan.fingerprint !== fingerprint || digest !== plan.recipient_digest || plan.content_revision !== email.contentRevision) {
      return { outcome: 'UNCERTAIN', reasonCode: 'EMAIL_REQUEST_CHANGED' };
    }
    if (!mayReuseEmailKey(plan.created_epoch, epoch())) return { outcome: 'UNCERTAIN', reasonCode: 'EMAIL_IDEMPOTENCY_EXPIRED' };
    if (await store.get('SELECT 1 FROM b10c_email_provider_links WHERE notification_id=?', row.notification_id)) return { outcome: 'ACCEPTED' };
    let response;
    const signal = AbortSignal.timeout(5000);
    try {
      const options = {
        method: 'POST', redirect: 'manual', signal, body,
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': plan.idempotency_key },
      };
      response = providerTest ? await providerTest.send(options) : await binding.fetch('http://b10c-provider.invalid/emails', options);
      const result = await safeJson(response);
      if (signal.aborted) return { outcome: 'TIMEOUT' };
      if (response.status === 429) {
        const raw = response.headers.get('Retry-After') || '';
        const delay = /^\d+(?:\.\d+)?$/.test(raw) ? Math.ceil(Number(raw)) : Infinity;
        return !providerTest && delay <= 900 ? { outcome: 'RATE_LIMITED', retryAfter: delay }
          : { outcome: 'UNCERTAIN', reasonCode: 'EMAIL_THROTTLE_REVIEW' };
      }
      if ([400, 401, 403, 422].includes(response.status)) return { outcome: 'PERMANENT_REJECTION' };
      if (!response.ok || !providerId.test(result?.id || '')) return { outcome: 'MALFORMED_RESPONSE' };
      await store.batch([[link, row.notification_id, result.id, 'SEND_RESPONSE']]);
      const pinned = await store.get('SELECT provider_id FROM b10c_email_provider_links WHERE notification_id=?', row.notification_id);
      if (pinned?.provider_id !== result.id) {
        await store.batch([['INSERT INTO b10c_email_conflicts VALUES (?,?,?,?)',
          row.notification_id, attempt, result.id, epoch()]]);
        return { outcome: 'UNCERTAIN', reasonCode: 'EMAIL_MESSAGE_ID_CONFLICT' };
      }
      return { outcome: 'ACCEPTED' };
    } catch { return { outcome: signal.aborted ? 'TIMEOUT' : 'LOST_RESPONSE' }; }
  }

  async function ingest(request) {
    const payload = await readBoundedJsonBytes(request, 16_384);
    const id = request.headers.get('svix-id') || '';
    const timestamp = request.headers.get('svix-timestamp') || '';
    const signature = request.headers.get('svix-signature') || '';
    if (!eventId.test(id) || !/^\d{10}$/.test(timestamp) || signature.length > 512) {
      throw new StaffError(401, 'EMAIL_EVENT_SIGNATURE_DENIED', 'Email event verification failed.');
    }
    try {
      verifier.verify(payload, { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': signature }, { jsonParse: false });
    } catch {
      throw new StaffError(401, 'EMAIL_EVENT_SIGNATURE_DENIED', 'Email event verification failed.');
    }
    let event;
    try { event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)); }
    catch { throw new StaffError(422, 'EMAIL_EVENT_INVALID', 'Email event is invalid.'); }
    const data = event?.data;
    const kind = Object.hasOwn(types, event?.type) ? types[event.type] : null;
    const recipient = Array.isArray(data?.to) && data.to.length === 1 && data.to[0];
    const tag = data?.tags?.rhino_attempt;
    const happened = Math.floor(Date.parse(event?.created_at) / 1000);
    if (!kind || typeof recipient !== 'string' || !syntheticAddress.test(recipient)
      || ![from, providerTest?.sender].filter(Boolean).includes(data.from)
      || !providerId.test(data.email_id || '') || (tag !== undefined && !providerId.test(tag))
      || !Number.isSafeInteger(happened) || happened > epoch() + 300) {
      throw new StaffError(422, 'EMAIL_EVENT_INVALID', 'Email event is unsupported or incomplete.');
    }
    const fingerprint = digestValue(digestKey, 'event', payload);
    const duplicate = async () => {
      const prior = await store.get('SELECT fingerprint FROM b10c_email_events WHERE event_id=?', id);
      if (prior && prior.fingerprint !== fingerprint) throw new StaffError(409, 'EMAIL_EVENT_CONFLICT', 'The event identity has conflicting evidence.');
      return !!prior;
    };
    if (await duplicate()) return { duplicate: true };
    const plan = await store.get(`SELECT q.*,p.provider_id,
      (SELECT attempt_id FROM notification_history h WHERE h.notification_id=q.notification_id AND h.action='CLAIM'
        ORDER BY expected_version DESC LIMIT 1) AS attempt_id
      FROM b10c_email_requests q LEFT JOIN b10c_email_provider_links p USING(notification_id)
      WHERE p.provider_id=? OR (q.correlation_tag=? AND p.provider_id IS NULL)`, data.email_id, tag ?? null);
    if (!plan?.attempt_id || (tag && tag !== plan.correlation_tag) || plan.recipient_digest !== digestValue(digestKey, 'recipient', recipient)
      || happened < plan.created_epoch - 300) throw new StaffError(422, 'EMAIL_EVENT_UNCORRELATED', 'Email event could not be matched.');
    if (providerTest && !await store.get(`SELECT 1 FROM b10d_send_permits
      WHERE notification_id=? AND permit_channel='RESEND' AND test_outcome||'@resend.dev'=?`, plan.notification_id, recipient)) {
      throw new StaffError(422, 'EMAIL_EVENT_UNCORRELATED', 'Email event could not be matched.');
    }
    try {
      await store.batch([
        [link, plan.notification_id, data.email_id, 'SIGNED_EVENT'],
        ['INSERT INTO b10c_email_events VALUES (?,?,?,?,?,?,?,?)', id, plan.notification_id, plan.attempt_id,
          data.email_id, kind, happened, epoch(), fingerprint],
      ]);
    } catch (error) {
      if (await duplicate()) return { duplicate: true };
      if (String(error.message).includes('B10C_EVENT_UNCORRELATED') || String(error.message).includes('provider_id')) {
        throw new StaffError(422, 'EMAIL_EVENT_UNCORRELATED', 'Email event could not be matched.');
      }
      throw error;
    }
    return { duplicate: false };
  }
  return { deliver, ingest };
}

module.exports = { createResendSimulation, mayReuseEmailKey };
