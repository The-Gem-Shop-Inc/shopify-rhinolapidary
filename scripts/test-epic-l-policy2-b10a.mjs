import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import notifications from '../server/epic-l-policy2-staff/notification-processing.js';

const { C1, signFixture } = identity;
const { ACK, WARNING, discordPayload } = notifications;
let runtime, directory, outcome, paused, release;
const deliveries = [];
let internalOutcome = 'ACCEPTED';
const read = (sql, ...args) => runtime.db.prepare(sql).bind(...args).first();
const write = (sql, ...args) => runtime.db.prepare(sql).bind(...args).run();
const all = async (sql, ...args) => (await runtime.db.prepare(sql).bind(...args).all()).results;
const options = () => ({
  directory: join(directory, 'd1'), responsibilities: true, scopedProof: true, notifications: true,
  notificationOutcome: async (row, payload) => {
    deliveries.push(row.message_class);
    if (row.channel === 'SYNTHETIC_DISCORD') {
      assert.deepEqual(Object.keys(payload), ['content', 'allowed_mentions']);
      assert.deepEqual(payload.allowed_mentions.parse, []);
      assert.match(payload.content, new RegExp(runtime.url.replaceAll('.', '\\.') + '/\\?request=case_'));
      assert.doesNotMatch(payload.content, /narrative|token|customer|@/i);
      return 'ACCEPTED';
    }
    return row.channel === 'SYNTHETIC_INTERNAL' ? internalOutcome : outcome;
  },
  testControl: async () => {
    paused.resolve();
    await release.promise;
    return new Response(null, { status: 204 });
  },
});
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rhino-b10a-'));
  runtime = await startB09B(options());
});
after(async () => { await runtime?.close(); if (directory) await rm(directory, { recursive: true, force: true }); });

async function request(actor, path, body, fault) {
  const response = await fetch(runtime.url + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Cf-Access-Jwt-Assertion': await signFixture(runtime.privateJwk, actor),
      ...(body ? { Origin: runtime.url, 'Content-Type': 'application/json' } : {}),
      ...(fault ? { 'X-B09B-Fixture': fault } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, value: await response.json() };
}
async function submit(input = {}) {
  const { receipt } = await submitB09B(runtime.url, { ...input, summary: 'Synthetic intake private narrative' });
  assert.equal(receipt.state, 'COMPLETED', JSON.stringify(receipt));
  return (await read('SELECT case_reference FROM private_support_cases WHERE receipt_id = ?', receipt.receiptId)).case_reference;
}
const casePath = (reference) => '/api/cases/' + reference;
const ledger = (reference, cls = ACK) => read('SELECT * FROM notification_ledger WHERE case_reference = ? AND message_class = ?', reference, cls);
const terminal = (row, action = 'reconcile') => ({ id: row.notification_id, version: row.version, action, commandId: randomUUID() });

test('case, routing, event and obligations commit together; intake replay and concurrent dispatch stay unique', async () => {
  outcome = 'LOST_AFTER_ACCEPTANCE';
  const key = randomUUID();
  const reference = await submit({ submissionKey: key });
  assert.equal(await submit({ submissionKey: key }), reference);
  assert.equal(deliveries.length, 0);
  const entries = await all(`SELECT n.message_class,e.event_type FROM notification_ledger n
    JOIN private_events e ON e.event_id = n.event_id JOIN staff_case_routing_intents r ON r.case_reference = n.case_reference
    WHERE n.case_reference = ?`, reference);
  assert.deepEqual(entries.map((entry) => entry.event_type).sort(), ['SUPPORT_ACKNOWLEDGEMENT_CREATED', 'SUPPORT_CASE_OWNER_ASSIGNED']);
  await Promise.all([runtime.tick(), runtime.tick()]);
  const uncertain = await ledger(reference);
  assert.equal(uncertain.state, 'RECOVERY_REQUIRED');
  assert.equal(uncertain.attempt_count, 1);
  assert.equal(deliveries.filter((value) => value === ACK).length, 1);
  await runtime.tick();
  assert.equal(deliveries.filter((value) => value === ACK).length, 1);
  assert.equal((await request(C1.kevin, casePath(reference))).value.notificationPending, true);
  assert.equal((await request(C1.sarah, casePath(reference))).value.notifications, null);
  assert.equal((await request(C1.sarah, casePath(reference) + '/notifications', terminal(uncertain))).status, 403);
  assert.equal((await request(C1.warehouse_second, casePath(reference) + '/notifications', terminal(uncertain))).status, 404);
  await runtime.close();
  runtime = await startB09B(options());
  assert.equal((await ledger(reference)).state, 'RECOVERY_REQUIRED');
  const body = terminal(uncertain);
  const other = await submit({ category: 'SHIPPING_CLAIM' });
  assert.equal((await request(C1.stephanie, casePath(other) + '/notifications', body)).status, 404);
  assert.equal((await request(C1.kevin, casePath(reference) + '/notifications', body, 'ambiguous')).status, 200);
  assert.equal((await request(C1.kevin, casePath(reference) + '/notifications', body)).status, 200);
  assert.equal((await ledger(reference)).state, 'DELIVERY_CONFIRMED');
  assert.equal((await request(C1.kevin, casePath(reference))).value.notificationPending, false);
  assert.equal((await read('SELECT count(*) AS count FROM notification_history WHERE notification_id = ? AND action = ?', uncertain.notification_id, 'RECONCILE')).count, 1);
  await assert.rejects(write('DELETE FROM notification_history WHERE notification_id = ?', uncertain.notification_id), /APPEND_ONLY/);
});

test('failed and ambiguous outcomes stay distinct and retries are bounded', async () => {
  outcome = 'RATE_LIMITED';
  const reference = await submit();
  await runtime.tick();
  const pending = await ledger(reference);
  assert.equal(pending.state, 'PENDING');
  assert.ok(pending.eligible_at >= Math.floor(Date.now() / 1000) + 55);
  outcome = 'TEMPORARY_REJECTION';
  for (let i = 0; i < 2; i++) {
    await write('UPDATE notification_ledger SET eligible_at = 0 WHERE notification_id = ?', pending.notification_id);
    await runtime.tick();
  }
  assert.equal((await ledger(reference)).state, 'DELIVERY_FAILED');
  assert.equal((await ledger(reference)).attempt_count, 3);
  assert.equal((await request(C1.kevin, casePath(reference))).value.notificationPending, true);
  for (const [simulated, state] of [['PERMANENT_REJECTION', 'DELIVERY_FAILED'], ['DESTINATION_UNAVAILABLE', 'DELIVERY_FAILED'],
    ['TIMEOUT', 'RECOVERY_REQUIRED'], ['MALFORMED_RESPONSE', 'RECOVERY_REQUIRED'], ['ACCEPTED', 'RECOVERY_REQUIRED'], ['CONFIRMED', 'DELIVERY_CONFIRMED']]) {
    outcome = simulated;
    const target = await submit();
    await runtime.tick();
    assert.equal((await ledger(target)).state, state);
  }
});

test('lease expiry retains uncertainty; safety alerts never replace customer warning evidence; revocation is checked at commit', async () => {
  outcome = 'LOST_AFTER_ACCEPTANCE';
  const reference = await submit({ safety: 'YES' });
  await runtime.tick();
  const warning = await ledger(reference, WARNING);
  assert.equal(warning.state, 'RECOVERY_REQUIRED');
  assert.equal((await ledger(reference, 'INCIDENT_ALERT')).state, 'DELIVERY_CONFIRMED');
  let view = (await request(C1.stephanie, casePath(reference))).value;
  assert.equal(view.safetyHold, true);
  assert.equal(view.notificationPending, true);
  paused = Promise.withResolvers();
  release = Promise.withResolvers();
  const mutation = request(C1.stephanie, casePath(reference) + '/notifications', terminal(warning), 'pause');
  await paused.promise;
  await write('UPDATE notification_recovery_grants SET active = 0,version = version + 1 WHERE staff_ref = ?', C1.stephanie);
  release.resolve();
  assert.equal((await mutation).status, 403);
  await write('UPDATE notification_recovery_grants SET active = 1,version = version + 1 WHERE staff_ref = ?', C1.stephanie);
  assert.equal((await request(C1.stephanie, casePath(reference) + '/notifications', terminal(warning))).status, 200);
  view = (await request(C1.stephanie, casePath(reference))).value;
  assert.equal(view.safetyHold, true);
  assert.equal(view.notificationPending, false);
  assert.ok(!view.allowed.includes('safety-disposition'));

  const pending = await submit();
  const row = await ledger(pending);
  await write(`INSERT INTO notification_history (event_id,notification_id,expected_version,action,state,attempt_id,reason_code,occurred_at)
    VALUES (?,?,?,'CLAIM','DELIVERY_ATTEMPTED','ntfatt_interrupted','RESERVED',datetime('now'))`, 'ntfevt_' + randomUUID(), row.notification_id, row.version);
  await write('UPDATE notification_ledger SET lease_until = 1 WHERE notification_id = ?', row.notification_id);
  await runtime.tick();
  const expired = await ledger(pending);
  assert.equal(expired.state, 'RECOVERY_REQUIRED');
  assert.equal(expired.attempt_count, 1);
  assert.equal((await request(C1.stephanie, casePath(pending) + '/notifications', terminal(expired))).status, 422);
});

test('synthetic alert allows only fixed redacted fields on the configured loopback origin', async () => {
  const base = { caseReference: 'case_abcdefgh', state: 'SAFETY_HOLD', severity: 'serious' };
  const payload = discordPayload({ ...base, testimony: '@everyone secret', email: 'private@example.invalid', token: 'secret' }, runtime.url);
  assert.equal(payload.content.split('\n').length, 4);
  assert.doesNotMatch(JSON.stringify(payload), /private|everyone|secret/);
  assert.throws(() => discordPayload({ ...base, state: '@everyone' }, runtime.url));
  assert.throws(() => discordPayload(base, 'https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev'));
  await assert.rejects(startB09B({ ...options(), mode: 'production' }), /isolated B10A/);
});

test('an outbox failure rolls back new cases and staff changes; replay adds only one assignment alert', async () => {
  outcome = 'CONFIRMED';
  const count = async (table) => (await read('SELECT count(*) AS count FROM ' + table)).count;
  const original = await count('private_support_cases');
  const originalObligations = await count('notification_ledger');
  await write(`CREATE TRIGGER b10a_test_fail_once BEFORE INSERT ON notification_ledger
    BEGIN SELECT RAISE(ABORT,'B10A_FIXTURE_OUTBOX_FAILURE'); END`);
  try {
    await assert.rejects(submit());
    assert.equal(await count('private_support_cases'), original);
    assert.equal(await count('notification_ledger'), originalObligations);
  } finally { await write('DROP TRIGGER b10a_test_fail_once'); }
  const reference = await submit();
  const view = (await request(C1.sarah, casePath(reference))).value;
  const body = { commandId: randomUUID(), expectedVersion: view.version, operation: 'assign',
    owner: C1.stephanie, reason: 'Synthetic coverage reassignment' };
  const assignmentCount = async () => (await read(`SELECT count(*) AS count FROM notification_ledger
    WHERE case_reference = ? AND message_class = 'ASSIGNMENT_ALERT'`, reference)).count;
  assert.equal((await request(C1.sarah, casePath(reference) + '/commands', body, 'rollback')).status, 500);
  assert.equal(await assignmentCount(), 1);
  assert.equal((await request(C1.sarah, casePath(reference))).value.version, view.version);
  assert.equal((await request(C1.sarah, casePath(reference) + '/commands', body, 'ambiguous')).status, 200);
  assert.equal((await request(C1.sarah, casePath(reference) + '/commands', body)).value.replayed, true);
  assert.equal(await assignmentCount(), 2);
  const assigned = (await request(C1.stephanie, casePath(reference))).value;
  const transition = { expectedVersion: assigned.version, operation: 'transition' };
  for (const toState of ['RESOLVED', 'CLOSED']) {
    const attempted = await request(C1.stephanie, casePath(reference) + '/commands', { ...transition, toState, commandId: randomUUID() });
    assert.equal(attempted.value.error?.code, 'UNRESOLVED_NOTIFICATION_BLOCKS_CASE_COMPLETION');
  }
});

test('optional alert disposition requires recorded rejection and delayed evidence can settle accepted delivery', async () => {
  outcome = 'ACCEPTED';
  internalOutcome = 'PERMANENT_REJECTION';
  try {
    const reference = await submit();
    await runtime.tick();
    const ack = await ledger(reference);
    const assignment = await ledger(reference, 'ASSIGNMENT_ALERT');
    assert.equal(ack.state, 'RECOVERY_REQUIRED');
    assert.equal(assignment.state, 'DELIVERY_FAILED');
    assert.equal((await request(C1.kevin, casePath(reference) + '/notifications', terminal(assignment, 'dispose'))).status, 200);
    assert.equal((await ledger(reference, 'ASSIGNMENT_ALERT')).state, 'TERMINAL_DISPOSITION');
    assert.equal((await request(C1.kevin, casePath(reference))).value.notificationPending, true);
    assert.equal((await request(C1.kevin, casePath(reference) + '/notifications', terminal(ack))).status, 422);
    const evidence = await read('SELECT attempt_id FROM synthetic_notification_observations WHERE notification_id = ?', ack.notification_id);
    await write('INSERT INTO synthetic_notification_observations VALUES (?,?,?,?)',
      evidence.attempt_id, ack.notification_id, 'ntfevidence_' + randomUUID(), 'CONFIRMED');
    assert.equal((await request(C1.kevin, casePath(reference) + '/notifications', terminal(ack))).status, 200);
    assert.equal((await request(C1.kevin, casePath(reference))).value.notificationPending, false);
  } finally { internalOutcome = 'ACCEPTED'; }
});

test('additive migration carries B09 staff obligations and B08 intake warning references forward unresolved', async () => {
  const legacy = await startB09B({ responsibilities: true, scopedProof: true });
  try {
    const ordinary = await submitB09B(legacy.url, { safety: 'NO' });
    const safety = await submitB09B(legacy.url, { safety: 'YES' });
    const row = async (receipt) => legacy.db.prepare('SELECT * FROM private_support_cases WHERE receipt_id = ?').bind(receipt.receiptId).first();
    const caseRow = await row(ordinary.receipt);
    const signed = await signFixture(legacy.privateJwk, C1.kevin);
    const response = await fetch(legacy.url + casePath(caseRow.case_reference) + '/commands', {
      method: 'POST', headers: { Origin: legacy.url, 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': signed },
      body: JSON.stringify({ commandId: randomUUID(), expectedVersion: JSON.parse(caseRow.record_json).version, operation: 'acknowledge' }),
    });
    assert.equal(response.status, 200);
    const migration = await readFile(new URL('../migrations/epic-l-policy2-staff/0009_notification_processing.sql', import.meta.url), 'utf8');
    await legacy.db.batch(splitSql(migration).map((sql) => legacy.db.prepare(sql)));
    const current = (await legacy.db.prepare('SELECT message_class,content_revision,state,attempt_count FROM notification_ledger ORDER BY message_class').all()).results;
    assert.deepEqual(current, [
      { message_class: WARNING, content_revision: 'LEGACY_UNAPPROVED', state: 'RECOVERY_REQUIRED', attempt_count: 0 },
      { message_class: ACK, content_revision: 'LEGACY_UNAPPROVED', state: 'PENDING', attempt_count: 0 },
    ]);
    assert.equal((await row(safety.receipt)).state, 'SAFETY_HOLD');
    assert.equal((await legacy.db.prepare('SELECT count(*) AS count FROM staff_notification_obligations').first()).count, 1);
  } finally { await legacy.close(); }
});
