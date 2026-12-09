'use strict';

const phases = { RESERVED: 0, EMAIL_SENT: 1, EMAIL_DELAYED: 2, EMAIL_DELIVERED: 3, EMAIL_BOUNCED: 4,
  EMAIL_SUPPRESSED: 4, EMAIL_FAILED: 4, EMAIL_COMPLAINED: 4 };
const stamp = (seconds) => new Date(seconds * 1000).toISOString();

function notificationTimeline(history, provider, accepted) {
  const claims = new Map(history.filter((event) => event.action === 'CLAIM').map((event) => [event.attempt, event]));
  const signed = new Map();
  for (const event of [...provider].sort((a, b) => a.occurred_epoch - b.occurred_epoch
    || a.received_epoch - b.received_epoch || a.event_id.localeCompare(b.event_id))) {
    const key = event.attempt_id + '/' + event.kind;
    if (!signed.has(key)) signed.set(key, {
      reason: 'EMAIL_' + event.kind, at: stamp(event.occurred_epoch), observedAt: stamp(event.received_epoch),
      attempt: event.attempt_id, identity: event.event_id,
    });
  }
  const acceptedAttempts = new Set();
  const events = history.filter((event) => {
    if (event.reason !== 'ACCEPTED_AWAITING_DELIVERY') return true;
    acceptedAttempts.add(event.attempt);
    return !signed.has(event.attempt + '/SENT');
  }).map((event) => event.reason === 'ACCEPTED_AWAITING_DELIVERY' ? { ...event, reason: 'EMAIL_SENT' } : event);
  events.push(...signed.values());
  if (accepted && signed.size) {
    const first = [...signed.values()][0];
    if (!acceptedAttempts.has(first.attempt) && !signed.has(first.attempt + '/SENT')) {
      events.push({ ...first, reason: 'EMAIL_SENT', identity: first.identity + '/accepted', inferred: true });
    }
  }
  const acceptance = new Map(events.filter((event) => event.reason === 'EMAIL_SENT')
    .map((event) => [event.attempt, Math.max(Date.parse(event.at), Date.parse(claims.get(event.attempt)?.at || event.at))]));
  return events.map((event) => {
    const at = Date.parse(event.at);
    const claimed = Date.parse(claims.get(event.attempt)?.at || event.at);
    const phase = phases[event.reason] ?? (event.action === 'RECONCILE' || event.action === 'DISPOSITION' ? 6 : 5);
    const causalAt = Math.max(at, claimed, phase > 1 && event.reason.startsWith('EMAIL_') ? acceptance.get(event.attempt) ?? at : at);
    const delayed = event.observedAt && (Date.parse(event.observedAt) - at >= 60000 || causalAt > at);
    return { event, causalAt, phase, delayed, sequence: claims.get(event.attempt)?.sequence || event.sequence || 0 };
  }).sort((a, b) => a.causalAt - b.causalAt || a.sequence - b.sequence || a.phase - b.phase
    || String(a.event.identity).localeCompare(String(b.event.identity))).map(({ event, delayed }) => ({
    ...event, ...(event.observedAt ? { delayed: !!delayed } : {}),
  }));
}

module.exports = { notificationTimeline };
