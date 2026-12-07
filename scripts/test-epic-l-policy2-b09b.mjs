import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import fixture from '../server/epic-l-policy2-staff/synthetic-identity.js';

const { ADMIN, PENDING, SERVICE, STAFF, UNBOUND, LOCAL_AUDIENCE, signFixture } = fixture;
let runtime;
let directory;
let entered;
let proceed;
const tokens = {};

before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'rhino-policy2-b09b-test-'));
  runtime = await startB09B({
    directory: path.join(directory, 'd1-fixture'),
    testControl: async () => {
      entered.resolve();
      await proceed.promise;
      return new Response(null, { status: 204 });
    },
  });
  await Promise.all(Object.values({ ...STAFF, ADMIN, PENDING, SERVICE, UNBOUND }).map(async (id) => {
    tokens[id] = await signFixture(runtime.privateJwk, id);
  }));
});

after(async () => {
  await runtime?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function api(url, { id, assertion = tokens[id], body, fault } = {}) {
  const response = await fetch(runtime.url + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(assertion ? { 'Cf-Access-Jwt-Assertion': assertion } : {}),
      ...(body ? { 'Content-Type': 'application/json', Origin: runtime.url } : {}),
      ...(fault ? { 'X-B09B-Fixture': fault } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

function expectStatus(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.body));
  if (code) assert.equal(result.body.error?.code, code);
  return result.body;
}

async function intakeCase(options) {
  const result = await submitB09B(runtime.url, options);
  const row = await runtime.db.prepare('SELECT * FROM private_support_cases WHERE receipt_id = ?')
    .bind(result.receipt.receiptId).first();
  assert.ok(row);
  return { ...result, reference: row.case_reference, command: row.command_id, version: JSON.parse(row.record_json).version };
}

const detail = (id, reference) => api(`/api/cases/${reference}`, { id }).then((r) => expectStatus(r, 200));
const bodyFor = (version, operation, fields) => ({ expectedVersion: version, commandId: randomUUID(), operation, ...fields });
const command = (id, reference, body, fault) => api(`/api/cases/${reference}/commands`, { id, body, fault });
const assignment = (version, owner) => bodyFor(version, 'assign', { owner, reason: 'Synthetic eligible owner assignment' });
const registry = async (id) => expectStatus(await api('/api/identities', { id: ADMIN }), 200).items.find((row) => row.id === id);
const admin = (id, target, action, version, operation) => api(`/api/identities/${target}/actions`, {
  id, body: { action, expectedVersion: version, reason: 'Synthetic authority review', ...(operation ? { operation } : {}) },
});
const row = (query, ...args) => runtime.db.prepare(query).bind(...args).first();
const all = async (query, ...args) => (await runtime.db.prepare(query).bind(...args).all()).results;

test('Worker verifies pinned signed identity, validity, exact audience and interactive binding', async () => {
  expectStatus(await api('/api/cases', { id: STAFF.dispatch }), 200);
  expectStatus(await api('/api/cases'), 401, 'STAFF_ASSERTION_INVALID');
  const parts = tokens[STAFF.dispatch].split('.');
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  expectStatus(await api('/api/cases', { assertion: parts.join('.') }), 401, 'STAFF_ASSERTION_INVALID');
  const now = Math.floor(Date.now() / 1000);
  for (const claims of [
    { iss: 'https://other.cloudflareaccess.com' },
    { aud: ['some-other-application'] },
    { aud: [LOCAL_AUDIENCE, 'other'] },
    { exp: now - 1, iat: now - 120 },
    { nbf: now + 300 },
    { iat: now + 300 },
    { sub: undefined },
    { sub: '' },
  ]) {
    const assertion = await signFixture(runtime.privateJwk, STAFF.dispatch, claims);
    expectStatus(await api('/api/cases', { assertion }), 401, 'STAFF_ASSERTION_INVALID');
  }
  for (const id of [UNBOUND, PENDING, STAFF.revoked]) expectStatus(await api('/api/cases', { id }), 403, 'STAFF_BINDING_REQUIRED');
  expectStatus(await api('/api/cases', { id: SERVICE }), 403, 'INTERACTIVE_HUMAN_REQUIRED');
  expectStatus(await api('/api/cases', { id: ADMIN }), 403, 'STAFF_PERMISSION_DENIED');
});

test('separate synthetic administration verifies pending bindings and revokes individual grants immediately', async () => {
  let binding = await registry(PENDING);
  assert.equal(binding.verification, 'UNVERIFIED');
  expectStatus(await admin(STAFF.dispatch, PENDING, 'approve', binding.version), 403, 'STAFF_PERMISSION_DENIED');
  expectStatus(await admin(ADMIN, PENDING, 'approve', binding.version), 409, 'BINDING_CHANGED');
  expectStatus(await admin(ADMIN, ADMIN, 'approve', (await registry(ADMIN)).version), 403, 'SELF_ADMINISTRATION_DENIED');
  const observed = expectStatus(await api('/api/session', { body: { identity: PENDING } }), 200);
  assert.equal(observed.actor, null);
  binding = await registry(PENDING);
  assert.equal(binding.verification, 'VERIFIED');
  const version = binding.version;
  expectStatus(await admin(ADMIN, PENDING, 'approve', version), 200);
  expectStatus(await admin(ADMIN, PENDING, 'approve', version), 409, 'BINDING_CHANGED');
  const pendingToken = tokens[PENDING];
  expectStatus(await api('/api/cases', { assertion: pendingToken }), 200);
  const support = await intakeCase();
  const assigned = expectStatus(await command(STAFF.dispatch, support.reference, assignment(support.version, PENDING)), 200);
  expectStatus(await command(PENDING, support.reference, bodyFor(assigned.version, 'note', { text: 'Before the grant was revoked' })), 200);
  binding = await registry(PENDING);
  expectStatus(await admin(ADMIN, PENDING, 'revoke-grant', binding.version, 'note'), 200);
  assert.equal(tokens[PENDING], pendingToken);
  const current = await detail(PENDING, support.reference);
  expectStatus(await command(PENDING, support.reference, bodyFor(current.version, 'note', { text: 'Blocked by operation revocation' })), 403, 'STAFF_PERMISSION_DENIED');
  const history = expectStatus(await api(`/api/identities/${PENDING}`, { id: ADMIN }), 200);
  assert.deepEqual(history.map((event) => event.action), ['REVOKE_GRANT', 'APPROVE', 'IDENTITY_VERIFIED', 'BOOTSTRAP']);
  await assert.rejects(runtime.db.prepare('UPDATE staff_authorization_events SET reason = ? WHERE event_id = ?')
    .bind('Invalid overwrite', history[0].id).run(), /append-only/i);
});

test('B08 intake and staff commands share authoritative D1 while customer receipts exclude staff history', async () => {
  const support = await intakeCase({ summary: 'Staff review integration case' });
  const receipt = support.receipt.receiptId;
  const registration = await submitB09B(runtime.url, { kind: 'registration' });
  const registered = await row('SELECT registration_id FROM private_registrations WHERE receipt_id = ?', registration.receipt.receiptId);
  expectStatus(await api(`/api/registrations/${registered.registration_id}`, { id: STAFF.dispatch }), 200);
  const original = await Promise.all([
    row('SELECT * FROM intake_receipts WHERE receipt_id = ?', receipt),
    row('SELECT * FROM domain_commands WHERE command_id = ?', support.command),
    row('SELECT * FROM private_submission_payloads WHERE receipt_id = ?', receipt),
    all('SELECT * FROM private_events WHERE receipt_id = ? AND staff_actor_reference IS NULL ORDER BY rowid', receipt),
  ]);
  assert.equal(original[0].state, 'COMPLETED');
  assert.ok(original[3].length);
  const listed = expectStatus(await api(`/api/cases?search=${support.reference}`, { id: STAFF.dispatch }), 200).items;
  assert.deepEqual(listed.map((item) => item.id), [support.reference]);
  expectStatus(await api(`/api/cases/${support.reference}`, { id: STAFF.owner }), 404, 'WORKSPACE_RECORD_NOT_FOUND');
  let saved = expectStatus(await command(STAFF.dispatch, support.reference, assignment(support.version, STAFF.owner)), 200);
  expectStatus(await api(`/api/cases/${support.reference}`, { id: STAFF.second }), 404, 'WORKSPACE_RECORD_NOT_FOUND');
  saved = expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'note', { text: 'Private staff finding for integration' })), 200);
  saved = expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'evidence', { text: 'Synthetic physical inspection' })), 200);
  saved = expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'acknowledge')), 200);
  saved = expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'transition', { toState: 'TRIAGED' })), 200);
  const current = await detail(STAFF.owner, support.reference);
  assert.equal(current.version, saved.version);
  assert.equal(current.state, 'TRIAGED');
  assert.equal(current.notificationPending, true);
  assert.ok(current.evidence[0].id.startsWith('evidence_'));
  assert.equal((await row('SELECT count(*) AS total FROM staff_notification_obligations WHERE case_reference = ?', support.reference)).total, 1);
  expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'transition', { toState: 'RESOLVED', evidence: current.evidence[0].id })),
    422, 'UNRESOLVED_NOTIFICATION_BLOCKS_CASE_COMPLETION');
  expectStatus(await command(STAFF.owner, support.reference, bodyFor(saved.version, 'reopen', { reason: 'No decision authority', evidence: current.evidence[0].id })), 403, 'STAFF_PERMISSION_DENIED');
  const customer = await fetch(`${runtime.url}/v1/receipts/${receipt}`, { headers: { Authorization: `Receipt ${support.receiptToken}` } });
  assert.equal(customer.status, 200);
  const visible = await customer.json();
  assert.deepEqual(visible.receipt, support.receipt);
  assert.doesNotMatch(JSON.stringify(visible), /private staff|TRIAGED|evidence_|timeline/i);
  assert.equal((await fetch(`${runtime.url}/v1/receipts/${receipt}`)).status, 404);
  assert.deepEqual(await Promise.all([
    row('SELECT * FROM intake_receipts WHERE receipt_id = ?', receipt),
    row('SELECT * FROM domain_commands WHERE command_id = ?', support.command),
    row('SELECT * FROM private_submission_payloads WHERE receipt_id = ?', receipt),
    all('SELECT * FROM private_events WHERE receipt_id = ? AND staff_actor_reference IS NULL ORDER BY rowid', receipt),
  ]), original);
  const staffEvent = await row("SELECT event_id FROM private_events WHERE domain_reference = ? AND event_type = 'STAFF_PRIVATE_NOTE'", support.reference);
  await assert.rejects(runtime.db.prepare('DELETE FROM private_events WHERE event_id = ?').bind(staffEvent.event_id).run(), /append-only/i);
});

test('D1 rejects concurrent versions, rolls back all writes and recovers a lost commit response once', async () => {
  const support = await intakeCase();
  const assigned = expectStatus(await command(STAFF.dispatch, support.reference, assignment(support.version, STAFF.second)), 200);
  const pending = bodyFor(assigned.version, 'acknowledge');
  const counts = async () => Promise.all(['staff_commands', 'private_events', 'staff_notification_obligations']
    .map((table) => row(`SELECT count(*) AS total FROM ${table}`)));
  const initial = await counts();
  expectStatus(await command(STAFF.second, support.reference, pending, 'rollback'), 500, 'WORKSPACE_UNAVAILABLE');
  assert.deepEqual(await counts(), initial);
  assert.equal((await detail(STAFF.second, support.reference)).version, assigned.version);
  const completed = expectStatus(await command(STAFF.second, support.reference, pending, 'ambiguous'), 200);
  assert.equal(completed.replayed, true);
  assert.deepEqual(expectStatus(await command(STAFF.second, support.reference, pending), 200), completed);
  const persisted = await counts();
  assert.deepEqual(persisted.map(({ total }, i) => total - initial[i].total), [1, 4, 1]);
  expectStatus(await command(STAFF.second, support.reference, { ...pending, operation: 'note', text: 'Different command' }), 409, 'STAFF_COMMAND_REUSE');
  expectStatus(await command(STAFF.second, support.reference, bodyFor(assigned.version, 'note', { text: 'Stale version' })), 409);
  entered = Promise.withResolvers();
  proceed = Promise.withResolvers();
  const concurrentlyStale = command(STAFF.second, support.reference, bodyFor(completed.version, 'note', { text: 'First' }), 'pause');
  try {
    await Promise.race([entered.promise, concurrentlyStale.then((result) => assert.fail(JSON.stringify(result)))]);
    expectStatus(await command(STAFF.second, support.reference, bodyFor(completed.version, 'note', { text: 'Second' })), 200);
  } finally {
    proceed.resolve();
  }
  expectStatus(await concurrentlyStale, 409, 'RECORD_VERSION_CONFLICT');
});

test('private safety guards survive D1 hydration and authority remains evidence-bound', async () => {
  const held = await intakeCase({ safety: 'YES' });
  assert.equal((await detail(STAFF.fallback, held.reference)).state, 'SAFETY_HOLD');
  const saved = expectStatus(await command(STAFF.dispatch, held.reference, assignment(held.version, STAFF.second)), 200);
  expectStatus(await command(STAFF.second, held.reference, bodyFor(saved.version, 'transition', { toState: 'TRIAGED' })), 422);
  const review = { reason: 'Synthetic review reason', evidence: 'evidence_0123456789' };
  expectStatus(await command(STAFF.fallback, held.reference, bodyFor(saved.version, 'safety-disposition', review)), 403, 'STAFF_PERMISSION_DENIED');
  expectStatus(await command(STAFF.unverified, held.reference, bodyFor(saved.version, 'safety-disposition', review)), 403, 'AUTHORITY_EVIDENCE_REQUIRED');
  expectStatus(await command(STAFF.kevin, held.reference, bodyFor(saved.version, 'safety-disposition', review)), 422, 'CASE_EVIDENCE_REQUIRED');
  const proof = expectStatus(await command(STAFF.kevin, held.reference, bodyFor(saved.version, 'evidence', { text: 'Reported warning remains unresolved' })), 200);
  const current = await detail(STAFF.kevin, held.reference);
  expectStatus(await command(STAFF.kevin, held.reference, bodyFor(proof.version, 'safety-disposition', { ...review, evidence: current.evidence[0].id })),
    422, 'WARNING_DELIVERY_UNRESOLVED');
});

test('revocation during command commit rolls back, exposes reassignment and survives workerd restart', async () => {
  const support = await intakeCase();
  const assigned = expectStatus(await command(STAFF.dispatch, support.reference, assignment(support.version, STAFF.owner)), 200);
  const activeToken = tokens[STAFF.owner];
  const beforeRows = await all('SELECT event_id FROM private_events WHERE domain_reference = ? ORDER BY rowid', support.reference);
  entered = Promise.withResolvers();
  proceed = Promise.withResolvers();
  const note = bodyFor(assigned.version, 'note', { text: 'Should be rejected after revocation' });
  const paused = command(STAFF.owner, support.reference, note, 'pause');
  try {
    await Promise.race([entered.promise, paused.then((result) => assert.fail(JSON.stringify(result)))]);
    const binding = await registry(STAFF.owner);
    expectStatus(await admin(ADMIN, STAFF.owner, 'revoke-binding', binding.version), 200);
  } finally {
    proceed.resolve();
  }
  expectStatus(await paused, 403, 'AUTHORIZATION_CHANGED');
  expectStatus(await api('/api/cases', { assertion: activeToken }), 403, 'STAFF_BINDING_REQUIRED');
  assert.deepEqual(await all('SELECT event_id FROM private_events WHERE domain_reference = ? ORDER BY rowid', support.reference), beforeRows);
  assert.equal(await row('SELECT 1 FROM staff_commands WHERE command_id = ?', note.commandId), null);
  const attention = expectStatus(await api('/api/cases?assignment=unavailable', { id: STAFF.dispatch }), 200);
  assert.ok(attention.items.some((item) => item.id === support.reference && item.unavailableOwner));
  expectStatus(await api(`/api/cases/${support.reference}`, { id: STAFF.second }), 404);
  const reassigned = expectStatus(await command(STAFF.dispatch, support.reference, assignment(assigned.version, STAFF.second)), 200);
  assert.equal((await detail(STAFF.second, support.reference)).unavailableOwner, false);
  assert.equal((await row("SELECT count(*) AS total FROM private_events WHERE domain_reference = ? AND event_type = 'SUPPORT_CASE_OWNER_ASSIGNED'", support.reference)).total, 2);

  await runtime.close();
  runtime = await startB09B({ directory: path.join(directory, 'd1-fixture') });
  tokens[STAFF.owner] = await signFixture(runtime.privateJwk, STAFF.owner);
  tokens[STAFF.second] = await signFixture(runtime.privateJwk, STAFF.second);
  expectStatus(await api('/api/cases', { id: STAFF.owner }), 403, 'STAFF_BINDING_REQUIRED');
  assert.equal((await detail(STAFF.second, support.reference)).version, reassigned.version);
});

test('production rejects synthetic credentials and intake routes', async () => {
  const inactive = await startB09B({ mode: 'production' });
  try {
    const assertion = await signFixture(inactive.privateJwk, STAFF.dispatch);
    for (const route of ['/', '/api/cases', '/v1/catalog']) {
      const response = await fetch(inactive.url + route, { headers: { 'Cf-Access-Jwt-Assertion': assertion } });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'STAFF_WORKSPACE_DISABLED');
    }
  } finally {
    await inactive.close();
  }
});
