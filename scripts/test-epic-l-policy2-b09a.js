'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { get } = require('node:http');
const { mkdtempSync, rmSync, realpathSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openStaffDatabase } = require('../server/epic-l-policy2-staff/database');
const { createStaffAuthorization, ISOLATION, STAFF } = require('../server/epic-l-policy2-staff/authorization');
const { createStaffServer } = require('../server/epic-l-policy2-staff/app');

function client(origin) {
  let cookie;
  async function request(route, body, extra = {}) {
    const headers = { ...(cookie ? { Cookie: cookie } : {}), ...extra };
    if (body !== undefined) Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json' });
    const response = await fetch(`${origin}${route}`, {
      method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const next = response.headers.get('set-cookie');
    if (next) cookie = next.split(';')[0];
    return { status: response.status, body: await response.json() };
  }
  return {
    request, signIn: (identity) => request('/api/session', { identity }),
    async find(title) {
      const result = await request(`/api/cases?search=${encodeURIComponent(title)}`);
      const match = result.body.items?.find((entry) => entry.title === title);
      assert.ok(match, `Missing case fixture ${title}`);
      return match;
    },
    detail: (record) => request(`/api/cases/${record.id}`),
    command: (record, operation, input = {}) => request(`/api/cases/${record.id}/commands`, {
      operation, expectedVersion: record.version, commandId: randomUUID(), ...input,
    }),
  };
}
async function local(t, options = {}) {
  const sql = await openStaffDatabase({ mode: ISOLATION });
  const server = createStaffServer({ mode: ISOLATION, sql, ...options });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise((resolve) => server.close(() => { sql.close(); resolve(); })));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { sql, origin, newClient: () => client(origin) };
}
function rejects(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.equal(result.body.error.code, code);
}
async function signsIn(localServer, identity) {
  const browser = localServer.newClient();
  assert.equal((await browser.signIn(identity)).status, 200);
  return browser;
}

test('server identities, scope, permissions and synthetic boundaries fail closed', async (t) => {
  const fixture = await local(t);
  const anon = fixture.newClient();
  rejects(await anon.request('/api/cases', undefined, { 'X-Staff-Role': 'Kevin', 'CF-Access-Jwt-Assertion': 'synthetic-fake' }), 401, 'SESSION_REQUIRED');
  rejects(await anon.signIn('staff_syn_unknown000'), 403, 'IDENTITY_DENIED');
  rejects(await anon.signIn(STAFF.revoked), 403, 'IDENTITY_DENIED');
  rejects(await anon.request('/api/session', { identity: STAFF.owner, role: 'Kevin' }), 400, 'IDENTITY_INPUT_INVALID');
  const wrongHost = await new Promise((resolve, reject) => {
    get(`${fixture.origin}/health`, { headers: { Host: 'rebinding.example.invalid' } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(wrongHost, 403);
  rejects(await anon.request('/api/cases', undefined, { origin: 'https://other.example.invalid' }), 403, 'LOOPBACK_REQUIRED');
  const owner = await signsIn(fixture, STAFF.owner);
  const assigned = await owner.find('Assigned bench vibration');
  assert.equal((await owner.detail(assigned)).status, 200);
  assert.equal(assigned.issue, undefined);
  const second = await signsIn(fixture, STAFF.second);
  rejects(await second.detail(assigned), 404, 'WORKSPACE_RECORD_NOT_FOUND');
  rejects(await second.command(assigned, 'note', { text: 'Cross-case note' }), 404, 'WORKSPACE_RECORD_NOT_FOUND');
  rejects(await owner.command(assigned, 'assign', { owner: STAFF.second, reason: 'Unapproved assignment' }), 403, 'STAFF_PERMISSION_DENIED');
  rejects(await owner.request('/api/recovery'), 403, 'STAFF_PERMISSION_DENIED');
  const fallback = await signsIn(fixture, STAFF.fallback);
  const hold = await fallback.find('Private safety hold');
  const fallbackView = await fallback.detail(hold);
  assert.equal(fallbackView.body.receipt, null);
  assert.equal(fallbackView.body.issue, null);
  assert.deepEqual(fallbackView.body.originalEvidence, []);
  rejects(await fallback.command(hold, 'safety-disposition', { reason: 'Fallback is outside authority' }), 403, 'STAFF_PERMISSION_DENIED');
  rejects(await owner.command(hold, 'transition', { toState: 'TRIAGED' }), 422, 'ACTIVE_SAFETY_HOLD');
  assert.equal((await owner.request('/api/sign-out', {})).status, 200);
  rejects(await owner.detail(assigned), 401, 'SESSION_REQUIRED');
  assert.throws(() => createStaffAuthorization('production'), /requires loopback synthetic isolation/);
  await assert.rejects(openStaffDatabase({ mode: 'hosted-synthetic-acceptance' }), /local synthetic workspace/);
  const issuer = createStaffAuthorization(ISOLATION);
  const token = issuer.issue(STAFF.owner);
  const formerlyActive = issuer.authenticate(token);
  issuer.revoke(token);
  assert.equal(issuer.can(formerlyActive, 'case'), false);
});

test('workspace lists paginate and protect registration serials and recovery histories', async (t) => {
  const fixture = await local(t);
  const dispatch = await signsIn(fixture, STAFF.dispatch);
  const list = (await dispatch.request('/api/cases')).body;
  assert.equal(list.items.length, 8);
  assert.ok(list.next);
  const next = (await dispatch.request(`/api/cases?after=${list.next}`)).body;
  assert.equal(next.items.length, 2);
  assert.equal(new Set([...list.items, ...next.items].map(({ id }) => id)).size, 10);
  const held = (await dispatch.request('/api/cases?state=SAFETY_HOLD&attention=true')).body.items;
  assert.equal(held.length, 2);
  assert.ok(held.every(({ safetyHold }) => safetyHold));
  const registration = (await dispatch.request('/api/registrations')).body.items;
  assert.equal(registration.length, 3);
  const serialKey = fixture.sql.prepare(`SELECT registration_id FROM private_registrations
    WHERE json_extract(record_json, '$.data.legacyPhysicalSerialEvidence.value') IS NOT NULL`).get().registration_id;
  assert.equal((await dispatch.request(`/api/registrations/${serialKey}`)).body.historicSerial, null);
  const authorized = await signsIn(fixture, STAFF.kevin);
  const read = (await authorized.request(`/api/registrations/${serialKey}`)).body;
  assert.equal(read.historicSerial.value, 'SYN-DEMO-117');
  assert.equal(read.ownership, 'UNVERIFIED');
  const recovery = (await dispatch.request('/api/recovery')).body.items;
  assert.equal(recovery.length, 3);
  assert.equal(recovery.find(({ attention }) => attention === 1).history.length, 5);
  rejects(await dispatch.request(`/api/recovery/${recovery[0].id}/retry`, {}), 404, 'WORKSPACE_ROUTE_NOT_FOUND');
});

test('durable staff commands are atomic, versioned, scoped and idempotent', async (t) => {
  let inject = false;
  const fixture = await local(t, { beforeCommit() { if (inject) throw new Error('fixture rollback'); } });
  const dispatch = await signsIn(fixture, STAFF.dispatch);
  const owner = await signsIn(fixture, STAFF.owner);
  const unassigned = await dispatch.find('Unassigned intake');
  const result = await dispatch.command(unassigned, 'assign', { owner: STAFF.owner, reason: 'Assign the synthetic intake for initial review.' });
  assert.equal(result.status, 200, JSON.stringify(result));
  const mine = (await owner.detail(unassigned)).body;
  assert.equal(mine.owner, 'Case owner');
  assert.ok(mine.events.some((event) => event.type === 'SUPPORT_CASE_OWNER_ASSIGNED'));
  const acknowledgement = await owner.command(mine, 'acknowledge');
  assert.equal(acknowledgement.status, 200, JSON.stringify(acknowledgement));
  const ack = (await owner.detail(mine)).body;
  assert.equal(ack.state, 'ACKNOWLEDGED');
  assert.equal(ack.acknowledgement, 'NOTIFICATION_QUEUED');
  assert.equal(ack.notificationPending, true);
  assert.equal(fixture.sql.prepare('SELECT state FROM staff_notification_obligations WHERE case_reference = ?').get(ack.id).state, 'PENDING');

  const note = { text: 'Synthetic bench observation', commandId: randomUUID() };
  const saved = await owner.command(ack, 'note', note);
  assert.equal(saved.status, 200, JSON.stringify(saved));
  const replay = await owner.command(ack, 'note', note);
  assert.equal(replay.body.replayed, true);
  assert.equal(replay.body.version, saved.body.version);
  rejects(await owner.command(ack, 'note', { ...note, text: 'Conflicting note' }), 409, 'STAFF_COMMAND_REUSE');
  rejects(await owner.command(ack, 'note', { text: 'Stale note' }), 409, 'RECORD_VERSION_CONFLICT');
  const current = (await owner.detail(ack)).body;
  const race = await Promise.all([
    owner.command(current, 'evidence', { text: 'Synthetic evidence assertion' }),
    owner.command(current, 'evidence', { text: 'Concurrent evidence assertion' }),
  ]);
  assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
  const updated = (await owner.detail(ack)).body;
  assert.equal(updated.events.filter((event) => event.text === note.text).length, 1);
  assert.equal(updated.evidence.length, 1);
  const counts = () => Object.fromEntries(['staff_commands', 'private_events', 'staff_notification_obligations'].map((table) =>
    [table, fixture.sql.prepare(`SELECT count(*) AS total FROM ${table}`).get().total]));
  const before = counts();
  inject = true;
  rejects(await owner.command(updated, 'transition', { toState: 'TRIAGED' }), 500, 'WORKSPACE_UNAVAILABLE');
  inject = false;
  assert.deepEqual(counts(), before);
  assert.equal((await owner.detail(updated)).body.version, updated.version);
  assert.equal((await owner.command(updated, 'transition', { toState: 'TRIAGED' })).status, 200);
  assert.equal((await owner.detail(updated)).body.state, 'TRIAGED');
  assert.throws(() => fixture.sql.exec("UPDATE private_events SET event_type = 'CHANGED'"), /append-only/);
  assert.throws(() => fixture.sql.exec('DELETE FROM private_events'), /append-only/);
  assert.throws(() => fixture.sql.exec('DELETE FROM staff_commands'), /append-only/);
});

test('governed resolution, reopening and safety disposition require evidence and authority', async (t) => {
  const fixture = await local(t);
  const kevin = await signsIn(fixture, STAFF.kevin);
  const owner = await signsIn(fixture, STAFF.owner);
  const unverified = await signsIn(fixture, STAFF.unverified);
  const closed = await kevin.find('Closed setup question');
  rejects(await owner.command(closed, 'reopen', { reason: 'Owner cannot reopen' }), 403, 'STAFF_PERMISSION_DENIED');
  rejects(await unverified.command(closed, 'reopen', { reason: 'Missing authority' }), 403, 'AUTHORITY_EVIDENCE_REQUIRED');
  rejects(await kevin.command(closed, 'reopen', { reason: 'Missing evidence' }), 422, 'CASE_EVIDENCE_REQUIRED');
  assert.equal((await kevin.command(closed, 'evidence', { text: 'Synthetic reopening evidence' })).status, 200);
  const ready = (await kevin.detail(closed)).body;
  assert.equal((await kevin.command(ready, 'reopen', { reason: 'Review new synthetic evidence', evidence: ready.evidence[0].id })).status, 200);
  assert.equal((await kevin.detail(closed)).body.state, 'TRIAGED');

  const delivery = await owner.find('Unresolved notification obligation');
  rejects(await owner.command(delivery, 'transition', { toState: 'RESOLVED' }), 422, 'UNRESOLVED_NOTIFICATION_BLOCKS_CASE_COMPLETION');
  const resolution = await owner.find('Owner resolution exercise');
  rejects(await owner.command(resolution, 'transition', { toState: 'RESOLVED', evidence: ready.evidence[0].id }), 422, 'CASE_EVIDENCE_REQUIRED');
  assert.equal((await owner.command(resolution, 'evidence', { text: 'Synthetic explanation supporting resolution' })).status, 200);
  const readyForResolution = (await owner.detail(resolution)).body;
  assert.equal((await owner.command(readyForResolution, 'transition', { toState: 'RESOLVED', evidence: readyForResolution.evidence[0].id })).status, 200);
  const resolved = (await owner.detail(resolution)).body;
  assert.equal((await owner.command(resolved, 'transition', { toState: 'CLOSED' })).status, 200);
  assert.equal((await owner.detail(resolution)).body.state, 'CLOSED');

  const blocked = await kevin.find('Private safety hold');
  assert.equal((await kevin.command(blocked, 'evidence', { text: 'Synthetic safety review note' })).status, 200);
  const blockedView = (await kevin.detail(blocked)).body;
  rejects(await kevin.command(blockedView, 'safety-disposition', { reason: 'Warning remains unresolved', evidence: blockedView.evidence[0].id }), 422, 'WARNING_DELIVERY_UNRESOLVED');
  const exercise = await kevin.find('Safety review with synthetic warning evidence');
  assert.equal((await kevin.command(exercise, 'evidence', { text: 'Synthetic authority exercise' })).status, 200);
  const exerciseView = (await kevin.detail(exercise)).body;
  const disposition = await kevin.command(exerciseView, 'safety-disposition', { reason: 'Return to private triage in the exercise', evidence: exerciseView.evidence[0].id });
  assert.equal(disposition.status, 200, JSON.stringify(disposition));
  assert.equal((await kevin.detail(exercise)).body.state, 'TRIAGED');
  const waiting = await owner.find('Waiting for machine details');
  const interrupt = await owner.command(waiting, 'safety-interrupt', { text: 'Synthetic hazard reported by the fixture' });
  assert.equal(interrupt.status, 200, JSON.stringify(interrupt));
  const held = (await owner.detail(waiting)).body;
  assert.equal(held.state, 'SAFETY_HOLD');
  assert.equal(held.notificationPending, true);
  assert.equal(fixture.sql.prepare("SELECT count(*) AS total FROM staff_notification_obligations WHERE state = 'RECOVERY_REQUIRED'").get().total, 1);
});

async function startProcess(directory) {
  const proc = spawn(process.execPath, ['server/epic-l-policy2-staff/server.js', '--synthetic', '--port', '0', '--data-dir', directory], {
    cwd: path.resolve(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, NODE_ENV: 'test' },
  });
  return new Promise((resolve, reject) => {
    let stderr = '';
    let stdout = '';
    const timeout = setTimeout(() => { proc.kill(); reject(new Error('Local workspace did not start.')); }, 15_000);
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      const origin = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) {
        clearTimeout(timeout);
        resolve({ origin, async close() { if (proc.exitCode === null) { const exit = once(proc, 'exit'); proc.kill(); await exit; } } });
      }
    });
    proc.on('exit', (code) => { clearTimeout(timeout); reject(new Error(`Local workspace exited ${code}: ${stderr}`)); });
  });
}

test('real process restart keeps the case, version, commands and notes in isolated storage', async (t) => {
  const temporaryRoot = realpathSync(os.tmpdir());
  const directory = mkdtempSync(path.join(temporaryRoot, 'rhino-b09a-api-'));
  t.after(() => {
    const checked = realpathSync(directory);
    assert.equal(path.dirname(checked), temporaryRoot);
    assert.ok(path.basename(checked).startsWith('rhino-b09a-api-'));
    rmSync(checked, { recursive: true });
  });
  let proc = await startProcess(directory);
  try {
    const owner = client(proc.origin);
    await owner.signIn(STAFF.owner);
    const original = await owner.find('Assigned bench vibration');
    const input = { text: 'Synthetic observation survives restart', commandId: randomUUID() };
    const saved = await owner.command(original, 'note', input);
    assert.equal(saved.status, 200, JSON.stringify(saved));
    await proc.close();
    proc = await startProcess(directory);
    const resumed = client(proc.origin);
    await resumed.signIn(STAFF.owner);
    const reopened = (await resumed.detail(original)).body;
    assert.equal(reopened.version, saved.body.version);
    assert.ok(reopened.events.some(({ text }) => text === input.text));
    assert.equal((await resumed.command(original, 'note', input)).body.replayed, true);
    assert.equal((await resumed.detail(original)).body.events.filter(({ text }) => text === input.text).length, 1);
    const secondProcess = await startProcess(directory);
    try {
      const concurrent = client(secondProcess.origin);
      await concurrent.signIn(STAFF.owner);
      const writes = await Promise.all([
        resumed.command(reopened, 'note', { text: 'First process observation' }),
        concurrent.command(reopened, 'note', { text: 'Second process observation' }),
      ]);
      assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 409]);
    } finally { await secondProcess.close(); }
  } finally { await proc.close(); }
});
