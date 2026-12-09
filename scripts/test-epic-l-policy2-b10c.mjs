import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { startB10C, routingFixture } from './lib/epic-l-policy2/b10c-local.mjs';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import routing from '../server/epic-l-policy2-staff/discord-routing.js';
import discord from '../server/epic-l-policy2-staff/discord-transport.js';
import resend from '../server/epic-l-policy2-staff/resend-simulation.js';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import { startDiscordProof, runDiscordProof } from './lib/epic-l-policy2/b10b-proof.mjs';
import { discordFixture } from '../tests/fixtures/epic-l-policy2-b10b-fixture.mjs';

const { C1, signFixture } = identity;
const approved = { caseReference: 'case_synthetic01', severity: 'ordinary', state: 'ACKNOWLEDGED' };
const q = (runtime, sql, ...params) => runtime.db.prepare(sql).bind(...params);
const one = (runtime, sql, ...params) => q(runtime, sql, ...params).first();
const rows = async (runtime, sql, ...params) => (await q(runtime, sql, ...params).all()).results;
const emailRow = (runtime, reference) => one(runtime, "SELECT * FROM notification_ledger WHERE case_reference=? AND channel='SYNTHETIC_EMAIL'", reference);
async function submit(runtime, args) {
  const { receipt } = await submitB09B(runtime.url, args);
  assert.equal(receipt.state, 'COMPLETED');
  return (await one(runtime, 'SELECT case_reference FROM private_support_cases WHERE receipt_id=?', receipt.receiptId)).case_reference;
}
async function staff(runtime, id, reference, body, action = '', fault) {
  const token = await signFixture(runtime.privateJwk, id);
  return fetch(runtime.url + '/api/cases/' + reference + action, { method: body ? 'POST' : 'GET',
    headers: { 'Cf-Access-Jwt-Assertion': token, ...(body ? { Origin: runtime.url, 'Content-Type': 'application/json' } : {}),
      ...(fault ? { 'X-B09B-Fixture': fault } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}

test('only configured roles appear in a redacted embed and response verification checks the exact role', () => {
  const config = routingFixture();
  assert.equal(routing.createDiscordRouting(config).resolve('TECHNICAL_GUIDANCE').reference, 'kevin');
  assert.equal(routing.createDiscordRouting(config).resolve('PARTS_QUESTION').reference, 'warehouse');
  assert.equal(routing.createDiscordRouting(config).resolve('WARRANTY_DECISION').reference, 'avery');
  assert.equal(routing.createDiscordRouting(config).resolve('SHIPPING_CLAIM').reference, 'stephanie');
  assert.equal(routing.createDiscordRouting(config).resolve('COORDINATION').reference, 'coordination');
  config.responsibilities.kevin.mentionable = false;
  const routes = routing.createDiscordRouting(config);
  assert.equal(routes.resolve('SERIOUS_SAFETY').reference, 'warehouse');
  assert.equal(routes.resolve('SERIOUS_SAFETY').fallback, true);
  const { payload, route } = routes.payload('TECHNICAL_GUIDANCE', 'attention', { ...approved, notes: '@everyone', roleId: '1', email: 'private@example.invalid' });
  assert.deepEqual(payload.allowed_mentions, { parse: [], users: [], roles: [route.roleId], replied_user: false });
  assert.equal(payload.content, '<@&' + route.roleId + '>');
  assert.doesNotMatch(JSON.stringify(payload), /everyone|private|@here/);
  const response = { id: '100000000000000005', channel_id: route.channelId, webhook_id: route.webhookId,
    embeds: payload.embeds, content: payload.content, mention_roles: [route.roleId], mentions: [] };
  assert.ok(discord.matchesDiscordMessage(response, payload, route.channelId, route.webhookId));
  for (const invalid of [{ mention_roles: [] }, { mention_everyone: true }, { mentions: [{}] },
    { channel_id: '100000000000000006' }, { content: '@here' }]) {
    assert.ok(!discord.matchesDiscordMessage({ ...response, ...invalid }, payload, route.channelId, route.webhookId));
  }
  assert.equal(routes.resolve('@everyone'), null);
  config.responsibilities.warehouse.roleId = config.guildId;
  assert.throws(() => routing.createDiscordRouting(config), /ROUTE_INVALID/);
  config.responsibilities.warehouse.roleId = '100000000000000006';
  config.responsibilities.warehouse.channelId = 'https://example.invalid/';
  assert.throws(() => routing.createDiscordRouting(config), /ROUTE_INVALID/);
  assert.throws(() => routing.createDiscordRouting({ ...config, mode: 'PRODUCTION' }), /DISABLED/);
});

test('D1 persists distinct staff posting and mail acceptance, handles replay, late bounce, and restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rhino-b10c-tests-'));
  const options = { directory: join(root, 'proof') };
  let app;
  try {
    app = await startB10C(options);
    const reference = await submit(app, { submissionKey: 'b10c-ordinary-case' });
    assert.equal(await submit(app, { submissionKey: 'b10c-ordinary-case' }), reference);
    await app.tick();
    assert.equal(app.emailCalls.length, 1);
    assert.equal(app.discordCalls.length, 1);
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
    assert.equal((await one(app, 'SELECT count(*) count FROM b10c_staff_receipts')).count, 1);
    const message = app.emailCalls[0];
    const id = 'msg_' + randomUUID();
    const date = new Date();
    const responses = await Promise.all([app.event(message, 'delivered', { id, date, omitTag: true }), app.event(message, 'delivered', { id, date, omitTag: true })]);
    assert.deepEqual((await Promise.all(responses.map((response) => response.json()))).map(({ duplicate }) => duplicate).sort(), [false, true]);
    assert.equal((await emailRow(app, reference)).state, 'DELIVERY_CONFIRMED');
    assert.equal((await app.event(message, 'delivery_delayed', { occurred: new Date(date - 500) })).status, 200);
    assert.equal((await emailRow(app, reference)).state, 'DELIVERY_CONFIRMED');
    assert.equal((await app.event(message, 'bounced')).status, 200);
    assert.equal((await app.event(message, 'delivered', { occurred: date })).status, 200);
    const recovery = await emailRow(app, reference);
    assert.equal(recovery.state, 'RECOVERY_REQUIRED');
    assert.equal((await staff(app, C1.sarah, reference, {
      id: recovery.notification_id, version: recovery.version, commandId: randomUUID(), action: 'reconcile',
    }, '/notifications')).status, 403);
    await app.close();
    app = await startB10C(options);
    assert.equal((await one(app, 'SELECT count(*) count FROM b10c_email_events')).count, 4);
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
    const body = { id: recovery.notification_id, version: recovery.version, commandId: randomUUID(), action: 'reconcile' };
    for (let i = 0; i < 2; i++) assert.equal((await staff(app, C1.stephanie, reference, body, '/notifications')).status, 200);
    assert.equal((await emailRow(app, reference)).state, 'DELIVERY_FAILED');
    assert.equal((await (await staff(app, C1.stephanie, reference)).json()).notificationPending, true);
    const raw = JSON.stringify(await rows(app, 'SELECT * FROM b10c_email_events'));
    assert.doesNotMatch(raw, /@|subject|tags/);
    await assert.rejects(q(app, 'DELETE FROM b10c_email_events').run(), /APPEND_ONLY/);
    await app.tick();
    await app.tick();
    assert.equal(app.emailCalls.length, 0);
    assert.equal(app.discordCalls.length, 1);
  } finally { await app?.close(); await rm(root, { recursive: true, force: true }); }
});

test('signed evidence can precede acceptance but mismatched, malformed, stale and other event types fail closed', async () => {
  let app;
  try {
    app = await startB10C({ onEmail: async (record) => {
      assert.equal((await app.event(record, 'delivered')).status, 200);
    } });
    const reference = await submit(app, { safety: 'YES' });
    await app.tick();
    const message = app.emailCalls[0];
    assert.equal((await one(app, 'SELECT observed_via FROM b10c_email_provider_links')).observed_via, 'SIGNED_EVENT');
    assert.equal((await app.event(message, 'delivered', { signature: 'v1,wrong' })).status, 401);
    assert.equal((await app.event(message, 'delivered', { date: new Date(Date.now() - 360_000) })).status, 401);
    assert.equal((await app.event(message, 'delivered', { payload: '{' })).status, 422);
    assert.equal((await app.event(message, 'opened')).status, 422);
    assert.equal((await app.event(message, 'delivered', { data: { to: ['other@example.invalid'] } })).status, 422);
    assert.equal((await app.event(message, 'delivered', { data: { email_id: randomUUID() } })).status, 422);
    assert.equal((await app.event(message, 'suppressed')).status, 200);
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
    const view = await (await staff(app, C1.stephanie, reference)).json();
    assert.equal(view.state, 'SAFETY_HOLD');
    assert.equal(view.notificationPending, true);
    assert.equal(view.notifications.items.find((item) => item.email).emailStatus.adverse, 'SUPPRESSED');
  } finally { await app?.close(); }
});

test('rate retry keeps the exact payload and key, while an expired window never permits a blind send', async () => {
  const app = await startB10C({ onEmail: async (_record, calls) => calls === 1
    ? new Response(null, { status: 429, headers: { 'Retry-After': '1.25' } }) : undefined });
  try {
    const reference = await submit(app);
    await app.tick();
    const first = await emailRow(app, reference);
    assert.equal(first.state, 'PENDING');
    assert.ok(first.eligible_at >= Math.floor(Date.now() / 1000) + 12);
    await q(app, 'UPDATE notification_ledger SET eligible_at=0 WHERE notification_id=?', first.notification_id).run();
    await app.tick();
    assert.deepEqual(app.emailCalls[0], app.emailCalls[1]);
    assert.equal((await emailRow(app, reference)).attempt_count, 2);
    assert.equal(resend.mayReuseEmailKey(100, 100 + 86_401), false);
    assert.equal(resend.mayReuseEmailKey(100, 110), true);
  } finally { await app.close(); }
});

test('failed internal recovery alerts do not recurse and the default workspace has no provider event route', async () => {
  const app = await startB10C({ onDiscord: async () => new Response(null, { status: 503 }) });
  try {
    await submit(app);
    for (let i = 0; i < 4; i++) await app.tick();
    assert.equal(app.discordCalls.length, 2);
    assert.equal((await one(app, 'SELECT count(*) count FROM b10c_notification_intents WHERE recovery_of IS NOT NULL')).count, 1);
  } finally { await app.close(); }
  const ordinary = await startB09B();
  try {
    const response = await fetch(ordinary.url + '/fixture/resend-events', { method: 'POST',
      headers: { Origin: ordinary.url, 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok([401, 404].includes(response.status));
  } finally { await ordinary.close(); }
});

test('a conflicting provider identity keeps earlier delivery evidence but restores the completion restriction', async () => {
  let app;
  try {
    app = await startB10C({ onEmail: async (record) => {
      assert.equal((await app.event(record, 'delivered')).status, 200);
      return Response.json({ id: randomUUID() });
    } });
    const reference = await submit(app);
    await app.tick();
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
    assert.equal((await one(app, 'SELECT count(*) AS count FROM b10c_email_conflicts')).count, 1);
    assert.equal((await one(app, "SELECT count(*) AS count FROM b10c_email_events WHERE kind='DELIVERED'")).count, 1);
    const { status } = await app.event(app.emailCalls[0], 'delivered');
    assert.equal(status, 200);
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
  } finally { await app?.close(); }
});

test('authoritative recovery rechecks revoked approval during commit', async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const app = await startB10C({ testControl: async () => {
    entered.resolve();
    await release.promise;
    return new Response(null, { status: 204 });
  } });
  try {
    const reference = await submit(app);
    await app.tick();
    assert.equal((await app.event(app.emailCalls[0], 'bounced')).status, 200);
    const notification = await emailRow(app, reference);
    const body = { id: notification.notification_id, version: notification.version, commandId: randomUUID(), action: 'reconcile' };
    const pending = staff(app, C1.stephanie, reference, body, '/notifications', 'pause');
    await entered.promise;
    await q(app, 'UPDATE notification_recovery_grants SET active=0, version=version+1 WHERE staff_ref=?', C1.stephanie).run();
    release.resolve();
    assert.equal((await pending).status, 403);
    assert.equal((await emailRow(app, reference)).state, 'RECOVERY_REQUIRED');
    const original = await one(app, 'SELECT record_json FROM private_support_cases WHERE case_reference=?', reference);
    const record = JSON.parse(original.record_json);
    record.version++;
    record.state = 'CLOSED';
    await assert.rejects(q(app, "UPDATE private_support_cases SET state='CLOSED',record_json=? WHERE case_reference=?",
      JSON.stringify(record), reference).run(), /NOTIFICATION_CASE_COMPLETION_DENIED/);
  } finally { release.resolve(); await app.close(); }
});

test('staff assignment and replay atomically create one new responsibility alert', async () => {
  const app = await startB10C();
  try {
    const reference = await submit(app);
    const view = await (await staff(app, C1.stephanie, reference)).json();
    const body = { operation: 'assign', commandId: randomUUID(), expectedVersion: view.version,
      owner: C1.stephanie, reason: 'Synthetic reassignment' };
    assert.equal((await staff(app, C1.stephanie, reference, body, '/commands')).status, 200);
    assert.equal((await staff(app, C1.stephanie, reference, body, '/commands')).status, 200);
    const data = await rows(app, `SELECT i.route_key,e.event_type FROM notification_ledger n
      JOIN b10c_notification_intents i USING(notification_id) JOIN private_events e ON e.event_id=n.event_id
      WHERE n.case_reference=? AND n.message_class='ASSIGNMENT_ALERT'`, reference);
    assert.equal(data.length, 2);
    assert.ok(data.every((row) => row.event_type === 'SUPPORT_CASE_OWNER_ASSIGNED' && row.route_key === 'TECHNICAL_GUIDANCE'));
  } finally { await app.close(); }
});

test('additive migration preserves B10B proof and provider history and does not enroll it in B10C', async () => {
  const app = await startDiscordProof();
  try {
    const fixture = discordFixture();
    await runDiscordProof(app, fixture.transport, { source: 'DISCORD_FIXTURE' });
    const before = await rows(app, 'SELECT * FROM discord_provider_evidence');
    const history = await rows(app, 'SELECT * FROM notification_history');
    const file = await readFile(new URL('../migrations/epic-l-policy2-staff/0011_customer_email_and_staff_routing.sql', import.meta.url), 'utf8');
    await app.db.batch(splitSql(file).map((statement) => app.db.prepare(statement)));
    assert.deepEqual(await rows(app, 'SELECT * FROM discord_provider_evidence'), before);
    assert.deepEqual(await rows(app, 'SELECT * FROM notification_history'), history);
    assert.equal((await one(app, 'SELECT count(*) count FROM b10c_notification_intents')).count, 0);
  } finally { await app.close(); }
});
