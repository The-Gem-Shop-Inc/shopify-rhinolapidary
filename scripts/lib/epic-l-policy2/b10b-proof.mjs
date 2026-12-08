import { randomUUID } from 'node:crypto';
import { startB09B, submitB09B } from './b09b-local.mjs';
import persistence from '../../../server/epic-l-policy2-staff/d1-administration.js';
import processing from '../../../server/epic-l-policy2-staff/notification-processing.js';
import templates from '../../../data/epic-l-policy2-b10b-discord-templates.json' with { type: 'json' };

const { createD1StaffStore } = persistence;
const { historyStatement } = processing;
const now = () => new Date().toISOString();
const proofRow = `SELECT n.*,p.source,p.channel_id,p.webhook_id,p.template_revision,c.state AS case_state
  FROM discord_connectivity_proof p JOIN notification_ledger n USING(notification_id)
  JOIN private_support_cases c USING(case_reference) WHERE p.singleton = 1`;
const projection = (row) => ({ caseReference: row.case_reference, severity: 'serious', state: row.case_state });

export function startDiscordProof(options = {}) {
  return startB09B({ ...options, notifications: true, discordProof: true, responsibilities: true, scopedProof: true });
}

export async function discordProofStatus(runtime) {
  const store = createD1StaffStore(runtime.db);
  const row = await store.get(proofRow);
  if (!row) return { result: 'DISCORD_PROOF_NOT_STARTED' };
  const history = await store.get(`SELECT reason_code FROM notification_history WHERE notification_id = ?
    ORDER BY expected_version DESC LIMIT 1`, row.notification_id);
  const evidence = await store.get('SELECT observed_via FROM discord_provider_evidence WHERE notification_id = ?', row.notification_id);
  return { caseReference: row.case_reference, state: row.state, attempts: row.attempt_count, source: row.source,
    templateRevision: row.template_revision, latestOutcome: history?.reason_code ?? null, evidenceSource: evidence?.observed_via ?? null };
}

function requirePin(row, pin, source) {
  if (!row || row.channel_id !== pin.channelId || row.webhook_id !== pin.webhookId || row.source !== source
    || row.template_revision !== templates.revision) {
    throw new Error('DISCORD_PROOF_DESTINATION_MISMATCH');
  }
}

async function seed(runtime, store, pin, source) {
  let caseRow = await store.get('SELECT case_reference,receipt_id,state FROM private_support_cases');
  if (!caseRow) {
    const { receipt } = await submitB09B(runtime.url, {
      submissionKey: 'b10b-hrde-connectivity-v1', safety: 'YES', summary: 'Synthetic HRDE connectivity test case',
    });
    caseRow = await store.get('SELECT case_reference,receipt_id,state FROM private_support_cases WHERE receipt_id = ?', receipt?.receiptId);
  }
  if (caseRow?.state !== 'SAFETY_HOLD') throw new Error('DISCORD_PROOF_CASE_INVALID');
  const timestamp = now();
  const event = 'evt_' + randomUUID();
  const notification = 'ntf_' + randomUUID();
  try {
    await store.batch([
      [`INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json)
        VALUES (?,?,?,'DISCORD_SYNTHETIC_CONNECTIVITY_PROOF',?,'{}')`, event, caseRow.receipt_id, caseRow.case_reference, timestamp],
      [`INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
        destination_ref,channel,required,created_at)
        VALUES (?,?,?,'INCIDENT_ALERT','B10A_SYNTHETIC_V1',?,'SYNTHETIC_DISCORD',0,?)`,
      notification, caseRow.case_reference, event, 'dst_' + randomUUID(), timestamp],
      ['INSERT INTO discord_connectivity_proof VALUES (1,?,?,?,?,?,?)', notification, source, templates.revision, pin.channelId, pin.webhookId, timestamp],
    ]);
  } catch (error) {
    if (!await store.get(proofRow)) throw error;
  }
  return store.get(proofRow);
}

const evidenceWrite = (row, attempt, evidence, observedVia, id) => [
  'INSERT INTO discord_provider_evidence VALUES (?,?,?,?,?,?,?,?)',
  id, row.notification_id, attempt, evidence.messageId, evidence.channelId, row.source, observedVia, now(),
];

async function expire(store, row) {
  if (row.state !== 'DELIVERY_ATTEMPTED' || row.lease_until > Math.floor(Date.now() / 1000)) return row;
  await store.batch([historyStatement(row, {
    action: 'EXPIRE', state: 'RECOVERY_REQUIRED', attempt: row.current_attempt, reason: 'LEASE_EXPIRED',
  })]);
  return store.get(proofRow);
}

export async function runDiscordProof(runtime, transport, { source, messageId } = {}) {
  if (!['DISCORD_FIXTURE', 'DISCORD_ACTUAL'].includes(source)) throw new Error('DISCORD_PROOF_SOURCE_REQUIRED');
  const store = createD1StaffStore(runtime.db);
  let row = await store.get(proofRow);
  if (row && row.source !== source) throw new Error('DISCORD_PROOF_DESTINATION_MISMATCH');
  if (row) {
    row = await expire(store, row);
    if (!messageId && row.attempt_count !== 0) return { caseReference: row.case_reference, result: 'PROOF_ALREADY_ATTEMPTED', state: row.state };
    if (messageId && row.eligible_at > Math.floor(Date.now() / 1000)) {
      return { caseReference: row.case_reference, result: 'DISCORD_REVIEW_DEFERRED', reviewNotBeforeUtc: new Date(row.eligible_at * 1000).toISOString() };
    }
  }
  const pin = await transport.preflight();
  if (!pin) throw new Error('DISCORD_DESTINATION_UNVERIFIED');
  if (!row && !messageId) row = await seed(runtime, store, pin, source);
  requirePin(row, pin, source);
  if (messageId) {
    if (row.state !== 'RECOVERY_REQUIRED') throw new Error('DISCORD_PROOF_LOOKUP_NOT_NEEDED');
    const claim = await store.get(`SELECT attempt_id FROM notification_history WHERE notification_id = ? AND action = 'CLAIM'`, row.notification_id);
    const prior = await store.get('SELECT message_id FROM discord_provider_evidence WHERE attempt_id = ?', claim.attempt_id);
    if (prior) return { caseReference: row.case_reference, result: 'EVIDENCE_READY_FOR_STAFF_REVIEW' };
    const evidence = await transport.lookup(messageId, projection(row));
    if (!evidence) return { caseReference: row.case_reference, result: 'DISCORD_MESSAGE_NOT_VERIFIED' };
    await store.batch([evidenceWrite(row, claim.attempt_id, evidence, 'MESSAGE_LOOKUP', 'ntfevidence_' + randomUUID())]);
    return { caseReference: row.case_reference, result: 'EVIDENCE_READY_FOR_STAFF_REVIEW' };
  }
  if (row.attempt_count !== 0) return { caseReference: row.case_reference, result: 'PROOF_ALREADY_ATTEMPTED', state: row.state };
  const attempt = 'ntfatt_' + randomUUID();
  await store.batch([historyStatement(row, { action: 'CLAIM', state: 'DELIVERY_ATTEMPTED', attempt, reason: 'DISCORD_PROOF_RESERVED' })]);
  const { reason, evidence, delayMs } = await transport.deliver(projection(row));
  const writes = [];
  const evidenceRef = evidence ? 'ntfevidence_' + randomUUID() : null;
  const deadline = Date.now() + delayMs;
  const eligibleAt = Number.isSafeInteger(delayMs) && delayMs >= 0 && deadline <= 8640000000000000
    ? Math.ceil(deadline / 1000) : 0;
  if (evidence) writes.push(evidenceWrite(row, attempt, evidence, 'POST_RESPONSE', evidenceRef));
  writes.push(historyStatement({ ...row, version: row.version + 1 }, {
    action: 'OUTCOME', attempt, reason, evidence: evidenceRef, eligibleAt,
    state: evidence ? 'DELIVERY_CONFIRMED' : reason === 'DISCORD_REJECTED' ? 'DELIVERY_FAILED' : 'RECOVERY_REQUIRED',
  }));
  await store.batch(writes);
  return { caseReference: row.case_reference, result: reason, source, ...(eligibleAt ? { reviewNotBeforeUtc: new Date(eligibleAt * 1000).toISOString() } : {}) };
}
