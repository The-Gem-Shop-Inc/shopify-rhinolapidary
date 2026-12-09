'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { StaffError } = require('./authorization');
const { warningEvidence } = require('../../data/epic-l-policy2-b10d-notification-decisions.json');
const methods = ['PHONE','IN_PERSON','DIRECT_REPLY'];
const reject = (status, code, message) => new StaffError(status, code, message);

async function current(store, caseReference, revision) {
  if (revision !== warningEvidence.revision) throw reject(422, 'WARNING_REVISION_MISMATCH', 'Review the applicable warning revision.');
  const row = await store.get(`SELECT n.notification_id,c.customer_reference,c.receipt_id FROM private_support_cases c
    JOIN notification_ledger n ON n.case_reference=c.case_reference AND n.notification_id=json_extract(c.record_json,'$.data.warningNotificationId')
    JOIN b10d_warning_revisions w ON w.notification_id=n.notification_id
    WHERE c.case_reference=? AND w.revision=? AND c.state='SAFETY_HOLD' AND n.message_class='STATIC_APPROVED_STOP_USE_WARNING_REQUIRED'`, caseReference, revision);
  if (!row) throw reject(404, 'WARNING_EVIDENCE_UNAVAILABLE', 'This warning is unavailable.');
  return row;
}
async function persist(store, row, { id, caseReference, revision, method, outcome, actor, supporting, at, binding, grant, expires }) {
  const fingerprint = createHash('sha256').update(JSON.stringify([caseReference,revision,method,outcome,actor,supporting,at])).digest('hex');
  const prior = async () => {
    const saved = await store.get('SELECT fingerprint,satisfies FROM b10d_warning_evidence WHERE evidence_id=?', id);
    if (saved && saved.fingerprint !== fingerprint) throw reject(409, 'WARNING_EVIDENCE_CONFLICT', 'Review the existing warning evidence.');
    return saved ? { recorded: true, satisfiesWarning: !!saved.satisfies } : null;
  };
  const saved = await prior();
  if (saved) return saved;
  const satisfies = outcome !== 'UNSUCCESSFUL';
  try {
    await store.batch([['INSERT INTO b10d_warning_evidence VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, row.notification_id, caseReference, revision, method, outcome, Number(satisfies), actor, supporting, at,
      new Date().toISOString(), fingerprint, binding ?? null, grant ?? null, expires ?? null]]);
  } catch (error) {
    const replay = await prior();
    if (replay) return replay;
    if (String(error.message).includes('B10D_WARNING_EVIDENCE_DENIED')) throw reject(403, 'WARNING_EVIDENCE_DENIED', 'Warning evidence could not be authorized.');
    if (String(error.message).includes('UNIQUE')) throw reject(409, 'WARNING_EVIDENCE_EXISTS', 'Review the warning evidence already recorded.');
    throw error;
  }
  return { recorded: true, satisfiesWarning: satisfies };
}

async function recordStaffWarningContact(store, actor, caseReference, input) {
  const { commandId, revision, method, outcome, supporting, occurredAt } = input || {};
  if (!/^[a-f0-9-]{36}$/i.test(commandId || '') || !methods.includes(method) || !['COMMUNICATED','UNSUCCESSFUL'].includes(outcome)
    || !/^evidence_[a-z0-9_-]{8,80}$/i.test(supporting || '') || typeof occurredAt !== 'string'
    || !Number.isFinite(Date.parse(occurredAt)) || Date.parse(occurredAt) > Date.now()) {
    throw reject(422, 'WARNING_CONTACT_INVALID', 'Select the contact method, result, date and case evidence.');
  }
  const row = await current(store, caseReference, revision);
  const grant = await store.get('SELECT version FROM notification_recovery_grants WHERE staff_ref=? AND active=1', actor.id);
  if (!grant) throw reject(403, 'WARNING_EVIDENCE_DENIED', 'An authorized recovery employee must record this contact.');
  return persist(store, row, { id: 'warning_' + commandId, caseReference, revision, method, outcome, actor: actor.id, supporting,
    at: new Date(occurredAt).toISOString(), binding: actor.version, grant: grant.version, expires: actor.expiresAt });
}

// Private synthetic service entry. The verifier must verify the receipt capability and bind it to the same subject and receipt.
async function recordSyntheticCustomerAcknowledgement(store, verifyReceipt, input) {
  const { caseReference, revision, receiptId, capability, acknowledged } = input;
  if (acknowledged !== true) throw reject(422, 'WARNING_ACK_REQUIRED', 'Explicit warning acknowledgement is required.');
  const row = await current(store, caseReference, revision);
  const verified = await verifyReceipt(receiptId, capability);
  if (row.receipt_id !== receiptId || verified?.receiptId !== receiptId || verified.customerReference !== row.customer_reference) {
    throw reject(403, 'WARNING_EVIDENCE_DENIED', 'Warning evidence could not be authorized.');
  }
  return persist(store, row, { id: 'warning_' + randomUUID(), caseReference, revision, method: 'RECEIPT_ACKNOWLEDGEMENT',
    outcome: 'ACKNOWLEDGED', actor: row.customer_reference, supporting: row.receipt_id, at: new Date().toISOString() });
}

module.exports = { recordStaffWarningContact, recordSyntheticCustomerAcknowledgement };
