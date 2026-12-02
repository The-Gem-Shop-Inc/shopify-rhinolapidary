// Emits synthetic SQL. The caller explicitly selects and verifies the proof D1 destination.
import adapter from '../server/epic-l-policy2-intake/domain-adapter.js';

const run = process.argv[2];
const group = process.argv[3];
if (!/^[a-z0-9]{6,16}$/.test(run || '') || !['first', 'second', 'third'].includes(group)) {
  throw new Error('Supply a unique run label and one of first, second, third');
}
const machines = adapter.listActiveMachineOptions().slice(0, 5).map(({ machineKey }) => ({ machineKey, firstUseState: 'UNKNOWN' }));
const registration = { kind: 'REGISTRATION', machines: machines.slice(0, 1) };
const support = { kind: 'SUPPORT', machineKey: machines[0].machineKey, category: 'TECHNICAL_GUIDANCE', summary: 'SYNTHETIC: queue recovery proof', safetyConcern: 'NO' };
const fixtures = {
  first: [['registration', registration], ['support', support], ['safety', { ...support, safetyConcern: 'YES' }]],
  second: [['max', { ...registration, machines }], ['expired', support, 'PROCESSING'], ['permanent', { ...registration, machines: null }, 'RETRY_REQUIRED']],
  third: [['registration2', registration], ['support2', support], ['safety2', { ...support, safetyConcern: 'YES' }]],
};
const received = new Date().toISOString();
const quote = (value) => value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`;
for (const [label, payload, state = 'RECEIVED'] of fixtures[group]) {
  const id = `rcpt_b08b3d_${run}_${label}`;
  const attempt = state === 'PROCESSING' ? `attempt_${id}` : null;
  const fields = [id, id, 'synthetic', payload.kind, state, id, id, `cus_${id}`, `dst_${id}`, id, 'unusable-fixture',
    received, received, state === 'RETRY_REQUIRED' ? 4 : attempt ? 1 : 0, attempt, attempt ? 1 : 0];
  console.log(`INSERT INTO intake_receipts(receipt_id,idempotency_key,payload_digest,submission_kind,state,command_id,
correlation_id,customer_reference,notification_destination_reference,contact_reference,receipt_token_hash,received_at,updated_at,
attempt_count,current_attempt_id,lease_expires_at) VALUES (${fields.map(quote).join(',')});`);
  console.log(`INSERT INTO private_submission_payloads VALUES (${[id, JSON.stringify(payload), '1.0.0', received].map(quote).join(',')});`);
  if (attempt) console.log(`INSERT INTO processing_attempts(attempt_id,receipt_id,sequence,state,started_at) VALUES (${quote(attempt)},${quote(id)},1,'STARTED',${quote(received)});`);
}
