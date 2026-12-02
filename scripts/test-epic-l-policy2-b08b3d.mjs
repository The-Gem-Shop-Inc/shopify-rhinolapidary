import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import d1 from '../server/epic-l-policy2-intake/d1-store.js';
import adapter from '../server/epic-l-policy2-intake/domain-adapter.js';
import { consumeRecovery, dispatchRecovery, requireQueueProof } from '../server/epic-l-policy2-intake/queue-recovery.mjs';

const sql = new DatabaseSync(':memory:');
for (const name of ['0001_private_intake', '0002_hosted_recovery', '0003_queue_recovery']) {
  sql.exec(readFileSync(new URL(`../migrations/epic-l-policy2-intake/${name}.sql`, import.meta.url), 'utf8'));
}
class Statement {
  constructor(query, args = []) { this.query = query; this.args = args; }
  bind(...args) { return new Statement(this.query, args); }
  first() { return sql.prepare(this.query).get(...this.args) ?? null; }
  all() {
    const results = sql.prepare(this.query).all(...this.args);
    return { results, meta: { rows_read: results.length, rows_written: results.length } };
  }
  run() {
    const statement = sql.prepare(this.query);
    const results = statement.columns().length ? statement.all(...this.args) : [];
    const changes = results.length || (statement.columns().length ? 0 : statement.run(...this.args).changes);
    return { results, meta: { changes, rows_read: 0, rows_written: changes } };
  }
}
const db = {
  prepare: (query) => new Statement(query),
  async batch(statements) {
    sql.exec('BEGIN');
    try {
      const results = statements.map((statement) => statement.run());
      sql.exec('COMMIT');
      return results;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  },
};
let now = Date.parse('2026-12-02T21:00:00Z');
const epoch = () => now;
const clock = () => new Date(now).toISOString();
const advance = (ms) => { now += ms; };
const options = { epoch, clock };
let store = new d1.D1IntakeStore(db, options);
const queue = [];
const producer = { async sendBatch(items) { queue.push(...items.map(({ body }) => body)); } };
const machineKey = adapter.listActiveMachineOptions()[0].machineKey;
const registration = { kind: 'REGISTRATION', machines: [{ machineKey, firstUseState: 'UNKNOWN' }] };
const support = { kind: 'SUPPORT', machineKey, category: 'TECHNICAL_GUIDANCE', summary: 'SYNTHETIC: recovery', safetyConcern: 'YES' };
const row = (id) => store.getReceiptRow(id);
let sequence = 0;
function seed(payload = registration) {
  const id = `rcpt_test_${String(++sequence).padStart(20, '0')}`;
  sql.prepare(`INSERT INTO intake_receipts (receipt_id,idempotency_key,payload_digest,submission_kind,state,command_id,
    correlation_id,customer_reference,notification_destination_reference,contact_reference,receipt_token_hash,received_at,updated_at)
    VALUES (?,?,?,?,'RECEIVED',?,?,?,?,?,?,?,?)`).run(id, id, 'synthetic', payload.kind, id, id,
      `cus_${id}`, `dst_${id}`, id, 'unusable-fixture', clock(), clock());
  sql.prepare("INSERT INTO private_submission_payloads VALUES (?,?,'1.0.0',?)").run(id, JSON.stringify(payload), clock());
  return id;
}
function delivery(body) {
  let decision;
  return {
    body, timestamp: new Date(now), attempts: 3,
    ack() { assert.equal(decision, undefined); decision = 'ack'; },
    retry() { assert.equal(decision, undefined); decision = 'retry'; },
    get decision() { return decision; },
  };
}
async function process(opened) {
  const claim = await store.claim(opened.receipt.receiptId, 30_000, opened.row);
  if (claim.busy || claim.alreadyFinal) return;
  try {
    return await store.finalize(opened.receipt, claim.attemptId,
      adapter.processGovernedSubmission({ ...opened, clock }));
  } catch (error) {
    await store.markRetry(opened.receipt.receiptId, claim.attemptId, 'DOMAIN_PROCESSING_RETRY_REQUIRED', 5);
    throw error;
  }
}
async function deliver(body, expected, handler = process) {
  const message = delivery(body);
  const result = await consumeRecovery(message, store, handler, 5);
  assert.equal(message.decision, expected);
  return result.outcome;
}

assert.throws(() => requireQueueProof({ EXECUTION_MODE: 'isolated-synthetic' }), /NOT_AUTHORIZED/);
assert.equal((await dispatchRecovery(store, producer, 1)).leased, 0);
const failedSend = seed();
assert.equal((await dispatchRecovery(store, { async sendBatch() { throw new Error('quota'); } }, 1)).sent, 0);
assert.equal((await dispatchRecovery(store, producer, 1)).leased, 0);
advance(300_001);
assert.equal((await dispatchRecovery(store, producer, 1)).recorded, 1);
assert.equal(queue[0].receiptReference, failedSend);
assert.equal(await deliver(queue.shift(), 'ack'), 'COMPLETED');

const lostAck = seed(support);
const faultyStore = Object.create(store);
faultyStore.recordRecoveryDispatch = async () => { throw new Error('D1 unavailable after enqueue'); };
assert.equal((await dispatchRecovery(faultyStore, producer, 1)).recorded, 0);
const olderMessage = queue.shift();
assert.deepEqual(Object.keys(olderMessage).sort(), ['dispatchEpoch', 'receiptReference', 'version']);
assert.equal((await row(lostAck)).dispatched_at_epoch, null);
advance(300_001);
assert.equal((await dispatchRecovery(store, producer, 1)).sent, 1);
assert.equal(await deliver(queue.shift(), 'ack'), 'COMPLETED');
assert.equal(await deliver(olderMessage, 'ack'), 'COMPLETED');
assert.equal((await row(lostAck)).attempt_count, 1);
assert.equal(sql.prepare("SELECT count(*) AS count FROM private_support_cases WHERE state='SAFETY_HOLD'").get().count, 1);

for (const loss of ['expired message', 'queue retries exhausted', 'crash before send']) {
  const id = seed();
  if (loss === 'crash before send') await store.leaseRecoveryDispatch(now, now + 300_000, 1);
  else {
    assert.equal((await dispatchRecovery(store, producer, 1)).sent, 1);
    queue.shift();
  }
  advance(300_001);
  assert.equal((await dispatchRecovery(store, producer, 1)).sent, 1, loss);
  assert.equal(queue[0].receiptReference, id);
  assert.equal(await deliver(queue.shift(), 'ack'), 'COMPLETED');
}

const interrupted = seed();
await dispatchRecovery(store, producer, 1);
const interruptedMessage = queue.shift();
await store.claim(interrupted, 30_000);
assert.equal(await deliver(interruptedMessage, 'ack'), 'PROCESSING_LEASE');
advance(300_001);
store = new d1.D1IntakeStore(db, options);
await dispatchRecovery(store, producer, 1);
assert.equal(await deliver(queue.shift(), 'ack'), 'COMPLETED');
assert.equal((await row(interrupted)).attempt_count, 2);

const permanent = seed({ ...registration, machines: null });
for (let attempt = 1; attempt <= 5; attempt += 1) {
  await dispatchRecovery(store, producer, 1);
  assert.equal(await deliver(queue.shift(), 'ack'), attempt === 5 ? 'STAFF_ATTENTION' : 'DURABLE_RETRY');
  assert.equal((await row(permanent)).attempt_count, attempt);
  advance(300_001);
}
assert.equal((await dispatchRecovery(store, producer, 1)).leased, 0);

const finalLease = seed();
sql.prepare('UPDATE intake_receipts SET attempt_count=4 WHERE receipt_id=?').run(finalLease);
await store.claim(finalLease, 30_000);
advance(30_001);
await dispatchRecovery(store, producer, 1);
assert.equal(await deliver(queue.shift(), 'ack'), 'STAFF_ATTENTION');
assert.equal((await row(finalLease)).attempt_count, 5);

const pending = [seed(), seed(support), seed({ ...registration, machines: adapter.listActiveMachineOptions().slice(0, 5).map(
  ({ machineKey: key }) => ({ machineKey: key, firstUseState: 'UNKNOWN' })) })];
const d1Down = delivery({ version: 1, receiptReference: pending[0], dispatchEpoch: now });
await assert.rejects(consumeRecovery(d1Down, { epoch, async getReceiptRow() { throw new Error('D1 unavailable'); } }, process, 5));
assert.equal(d1Down.decision, undefined);
assert.equal((await dispatchRecovery(store, producer, 3)).sent, 3);
for (const body of queue.splice(0).reverse()) assert.equal(await deliver(body, 'ack'), 'COMPLETED');
assert.equal((await row(pending[2])).target_count, 5);
assert.equal(await deliver({ version: 1, receiptReference: 'rcpt_missing0000000000', dispatchEpoch: now }, 'retry'), 'QUEUE_RETRY');
assert.equal(await deliver({ unexpected: true }, 'ack'), 'INVALID_MESSAGE');
assert.equal((await dispatchRecovery(store, producer, 3)).leased, 0);
for (let i = 1; i <= 64; i += 1) assert.equal((await store.reserveImmediateDispatch()).reserved, i);
assert.equal(await store.reserveImmediateDispatch(), null);
advance(86_400_000);
assert.equal((await store.reserveImmediateDispatch()).reserved, 1);
console.log('B08B-3D SQLite and simulated Queue integration passed: bounded backlog, duplicate/reordered delivery, lost messages, interrupted consumers, quota failure, D1 unavailable, five attempts, and private safety hold.');
