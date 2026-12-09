import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { Webhook } from 'standardwebhooks';
import Ajv from 'ajv/dist/2020.js';
import { startB10C, consolidatedFixture } from './lib/epic-l-policy2/b10c-local.mjs';
import { submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import audiences from '../server/epic-l-policy2-staff/notification-audiences.js';
import notifications from '../server/epic-l-policy2-staff/b10c-notifications.js';
import persistence from '../server/epic-l-policy2-staff/d1-administration.js';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import { callback, callbackConfiguration, channelId, exportSql, prepareSeed, routingConfiguration } from './lib/epic-l-policy2/b10e-proof.mjs';
import { ORIGIN, createNotificationWorker } from '../server/epic-l-policy2-staff/notification-worker.mjs';
import policy from '../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };
import successor from '../data/epic-l-policy2-b10e-discord-audiences.json' with { type: 'json' };
import schema from '../schemas/epic-l-policy2-b10d-routing.schema.json' with { type: 'json' };

const metadata = { guildId: '100000000000000001', webhookId: '100000000000000002', restrictedChannelConfirmed: true,
  roleIds: { inspector: '100000000000000003', service: '100000000000000004', delegator: '100000000000000005', policy: '100000000000000007' },
  mentionable: { inspector: true, service: true, delegator: true, policy: true } };
const mockEndpoint = 'https://discord.com/api/webhooks/' + metadata.webhookId + '/' + 'fixture_'.repeat(5);

test('private proof configuration pins channel, Worker, and D1 boundaries', async () => {
  assert.throws(() => routingConfiguration({ ...metadata, restrictedChannelConfirmed: false }));
  assert.throws(() => routingConfiguration({ ...metadata, mentionable: { ...metadata.mentionable, inspector: false } }));
  assert.throws(() => routingConfiguration({ ...metadata, roleIds: { ...metadata.roleIds, policy: metadata.roleIds.service } }));
  assert.throws(() => routingConfiguration({ ...metadata, roleIds: { ...metadata.roleIds, unrelated: '100000000000000008' } }));
  await assert.rejects(callbackConfiguration('6e0147a4-8a69-426a-ad61-a7918ecef357'));
  const config = await callbackConfiguration(randomUUID());
  assert.equal(config.preview_urls, false);
  assert.equal(config.workers_dev, true);
  assert.equal(config.triggers, undefined);
  assert.equal(config.keep_vars, true);
  assert.equal(config.vars.NOTIFICATION_AUDIENCE_REVISION, successor.revision);
  assert.equal(config.d1_databases[0].database_name, 'rhino-policy2-notifications-proof-d1');
});

test('successor membership selects one contextual audience and preserves historical routing', () => {
  const validate = new Ajv({ strictRequired: false }).compile(schema);
  const legacy = consolidatedFixture();
  const config = { ...routingConfiguration(metadata).config, mode: 'LOCAL_SYNTHETIC' };
  assert.ok(validate(legacy));
  assert.ok(validate(config));
  assert.deepEqual(config.membership, { avery: ['policy'], veronica: ['delegator','policy'], kevin: ['inspector'],
    stephanie: ['service','delegator'], sarah: ['service','delegator'], warehouse_employee: ['service'] });
  const projection = { caseReference: 'case_fixture_001', severity: 'ordinary', state: 'SUBMITTED' };
  const route = (key, person, category) => audiences.consolidatedRouting(config, config.mode)
    .payload(key, 'assignment', projection, person, category);
  for (const [key, person, category, target] of [
    ['WARRANTY_DECISION', null, null, 'policy'], ['COORDINATION', null, null, 'delegator'],
    ['ASSIGNMENT','avery','WARRANTY_DECISION','policy'], ['ASSIGNMENT','veronica','WARRANTY_DECISION','policy'],
    ['ASSIGNMENT','veronica','COORDINATION','delegator'], ['ASSIGNMENT','stephanie','SHIPPING_CLAIM','service'],
    ['ASSIGNMENT','sarah','PARTS_QUESTION','service'], ['ASSIGNMENT','sarah','COORDINATION','delegator'],
    ['ASSIGNMENT','kevin','TECHNICAL_GUIDANCE','inspector'], ['ASSIGNMENT','warehouse_employee','PARTS_QUESTION','service'],
  ]) {
    const result = route(key, person, category);
    assert.equal(result.route.reference, target);
    assert.deepEqual(result.payload.allowed_mentions, { parse: [], roles: [metadata.roleIds[target]], users: [], replied_user: false });
  }
  config.roles.policy.mentionable = false;
  assert.equal(route('WARRANTY_DECISION').route.reference, 'delegator');
  config.roles.delegator.mentionable = false;
  assert.equal(route('ASSIGNMENT', 'sarah', 'COORDINATION'), null);
  assert.equal(route('WARRANTY_DECISION'), null);
  const safety = { ...projection, severity: 'serious', state: 'SAFETY_HOLD' };
  const incident = (mode) => audiences.consolidatedRouting({ ...config, mode }, mode).payload('SERIOUS_SAFETY', 'safety', safety);
  assert.equal(incident('HOSTED_SYNTHETIC').route.reference, 'inspector');
  config.roles.inspector.mentionable = false;
  assert.equal(incident('HOSTED_SYNTHETIC'), null);
  assert.equal(incident('LOCAL_SYNTHETIC').route.reference, 'service');
  for (const bad of [{ ...config, audienceRevision: 'unknown' },
    { ...config, membership: { ...config.membership, sarah: ['service','service'] } },
    { ...config, membership: { ...config.membership, avery: ['unknown'] } }]) {
    assert.equal(validate(bad), false);
    assert.throws(() => audiences.consolidatedRouting(bad, 'LOCAL_SYNTHETIC'), /CONFIGURATION_DENIED/);
  }
  assert.equal(audiences.consolidatedRouting(legacy, 'LOCAL_SYNTHETIC').payload('WARRANTY_DECISION', 'assignment', projection).route.reference, 'service');
});

test('assignment notices use the persisted case category and original assignment event without granting staff access', async () => {
  const config = { ...routingConfiguration(metadata).config, mode: 'LOCAL_SYNTHETIC' };
  const app = await startB10C({ b10d: true, routing: config });
  const { C1, signFixture } = identity;
  try {
    const store = persistence.createD1StaffStore(app.db);
    let rendered;
    const transport = notifications.createB10CSimulation({ store, config, b10d: true, binding: {},
      digestKey: 'local-fixture', signingSecret: 'whsec_' + randomBytes(32).toString('base64'),
      postDiscord: async (message) => { rendered = message; return { reason: 'DISCORD_RESPONSE_INVALID' }; },
    });
    const request = async (reference, actor, command) => fetch(app.url + '/api/cases/' + reference + (command ? '/commands' : ''), {
      method: command ? 'POST' : 'GET', headers: { 'Cf-Access-Jwt-Assertion': await signFixture(app.privateJwk, actor),
        ...(command ? { 'Content-Type': 'application/json', Origin: app.url } : {}) },
      ...(command ? { body: JSON.stringify(command) } : {}),
    });
    for (const [category, actor, owner] of [
      ['SHIPPING_CLAIM', C1.stephanie, C1.sarah], ['PARTS_QUESTION', C1.sarah, C1.stephanie],
    ]) {
      const { receipt } = await submitB09B(app.url, { category });
      const row = await store.get('SELECT case_reference, state FROM private_support_cases WHERE receipt_id=?', receipt.receiptId);
      assert.equal((await request(row.case_reference, C1.avery)).status, 403);
      const view = await (await request(row.case_reference, actor)).json();
      const assigned = await request(row.case_reference, actor, { commandId: randomUUID(), expectedVersion: view.version,
        operation: 'assign', owner, reason: 'Synthetic assignment routing verification' });
      assert.equal(assigned.status, 200, await assigned.text());
      const notice = await store.get("SELECT * FROM notification_ledger WHERE case_reference=? AND message_class='ASSIGNMENT_ALERT'", row.case_reference);
      assert.ok(notice);
      rendered = undefined;
      await transport.deliver({ ...notice, case_state: row.state }, 'fixture-not-sent');
      assert.equal(rendered.route.reference, 'service');
      assert.deepEqual(rendered.payload.allowed_mentions.roles, [metadata.roleIds.service]);
    }
  } finally { await app.close(); }
});

test('fresh migrated D1 imports the synthetic seed atomically and caps hosted sends across suspensions', async () => {
  const routing = routingConfiguration(metadata);
  const seed = await prepareSeed(routing, Math.floor(Date.now() / 1000) + 3600);
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: [{ type: 'ESModule', path: 'b10e-empty.mjs',
    contents: 'export default {fetch(){return new Response(null);}}' }], d1Databases: ['PROOF_DB'] }));
  try {
    const db = await runtime.getD1Database('PROOF_DB');
    const migrationRoot = new URL('../migrations/', import.meta.url);
    const migrations = (await Promise.all(['epic-l-policy2-intake','epic-l-policy2-staff'].map(async (directory) =>
      (await readdir(new URL(directory + '/', migrationRoot))).map((file) => ({ directory, file }))))).flat()
      .filter(({ file }) => /^00(?:0[1-9]|1[0-2])_.+\.sql$/.test(file)).sort((a, b) => a.file.localeCompare(b.file));
    assert.equal(migrations.length, 12);
    for (const { file, directory } of migrations) {
      const text = await readFile(new URL(`${directory}/${file}`, migrationRoot), 'utf8');
      await db.batch(splitSql(text).filter((part) => !/^PRAGMA foreign_keys\b/i.test(part)).map((part) => db.prepare(part)));
    }
    const count = (table) => db.prepare('SELECT count(*) n FROM ' + table).first('n');
    const writes = splitSql(exportSql(seed.statements)).map((part) => db.prepare(part));
    await assert.rejects(db.batch([...writes, writes[0]]), /UNIQUE/);
    assert.equal(await count('private_support_cases'), 0);
    assert.equal(await count('b10d_send_permits'), 0);
    await db.batch(writes);
    assert.equal(await count('intake_receipts'), 4);
    assert.equal(await count('private_support_cases'), 4);
    assert.equal(await count('staff_bindings'), 0);
    assert.equal(await count('b10d_send_permits'), 4);
    assert.equal(await count('notification_history'), 0);
    const payloads = new Map();
    let discordPosts = 0;
    const worker = createNotificationWorker({ async fetcher(url, options) {
      const endpoint = new URL(url);
      if (endpoint.href === 'https://api.resend.com/emails') {
        const body = JSON.parse(options.body);
        assert.match(options.headers['Idempotency-Key'], /^rhino-b10c\/ntf_/);
        assert.equal(payloads.has(body.to[0]), false);
        const id = randomUUID();
        payloads.set(body.to[0], { id, body });
        return Response.json({ id });
      }
      assert.equal(endpoint.origin, 'https://discord.com');
      if (options.method === 'GET') return Response.json({ type: 1, id: metadata.webhookId, name: 'HRDE', guild_id: metadata.guildId, channel_id: channelId });
      assert.equal(endpoint.search, '?wait=true');
      discordPosts++;
      const body = JSON.parse(options.body);
      assert.match(body.embeds[0].title, /^Synthetic test/);
      assert.deepEqual(body.allowed_mentions.roles, [metadata.roleIds.inspector]);
      assert.deepEqual(body.allowed_mentions.parse, []);
      assert.equal(body.embeds[0].url, undefined);
      return Response.json({ id: '100000000000000006', channel_id: channelId, webhook_id: metadata.webhookId,
        content: body.content, embeds: body.embeds, mention_roles: body.allowed_mentions.roles });
    } });
    const signingSecret = 'whsec_' + randomBytes(32).toString('base64');
    const signer = new Webhook(signingSecret);
    const env = { NOTIFICATION_MODE: 'hosted-synthetic-notifications', NOTIFICATION_ORIGIN: ORIGIN, NOTIFICATION_POLICY_REVISION: policy.revision,
      NOTIFICATION_AUDIENCE_REVISION: successor.revision,
      NOTIFICATION_DB: db, NOTIFICATION_ROUTING_CONFIG: routing.bytes, RESEND_PROOF_SENDER: 'onboarding@resend.dev',
      RHINO_DISCORD_WEBHOOK_URL: mockEndpoint, RESEND_API_KEY: 'fixture', RESEND_WEBHOOK_SECRET: signingSecret,
      RESEND_CORRELATION_KEY: randomBytes(32).toString('hex') };
    const post = (body, headers = {}, bindings = env) => worker.fetch(new Request(callback, { method: 'POST', body,
      headers: { 'Content-Type': 'application/json', ...headers } }), bindings);
    for (const path of ['/', '/dispatch', '/api/cases', '/proof/enrollment']) {
      assert.equal((await worker.fetch(new Request(ORIGIN + path, { method: 'POST' }), env)).status, 404);
    }
    assert.equal((await post('{}')).status, 401);
    const request = new Request(callback, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    assert.equal((await worker.fetch(request, { ...env, NOTIFICATION_ROUTING_CONFIG: routing.bytes + ' ' })).status, 404);
    assert.equal((await post('x'.repeat(17000))).status, 413);
    const now = new Date();
    const signed = (body, id, date = now) => ({ 'Svix-Id': id, 'Svix-Timestamp': String(Math.floor(date.getTime() / 1000)),
      'Svix-Signature': signer.sign(id, date, body) });
    assert.equal((await post('{', signed('{', 'msg_' + randomUUID()))).status, 422);
    await worker.scheduled({}, env);
    assert.equal(await count('notification_history'), 0);
    await db.prepare('UPDATE b10d_processor_scope SET suspended=0 WHERE singleton=1').run();
    for (let pass = 1; pass <= 4; pass++) {
      await worker.scheduled({}, env);
      assert.equal(discordPosts + payloads.size, pass);
    }
    await worker.scheduled({}, env);
    assert.equal(discordPosts, 1);
    assert.equal(payloads.size, 3);
    assert.equal(await count('b10c_staff_receipts'), 1);
    assert.equal(await count('b10c_email_provider_links'), 3);
    await db.prepare('UPDATE b10d_processor_scope SET suspended=1 WHERE singleton=1').run();
    const { RESEND_API_KEY, RHINO_DISCORD_WEBHOOK_URL, ...callbackBindings } = env;
    for (const [recipient, { id, body }] of payloads) {
      const event = JSON.stringify({ type: 'email.' + recipient.split('@')[0], created_at: new Date().toISOString(),
        data: { email_id: id, to: [recipient], from: body.from } });
      const eventId = 'msg_' + randomUUID();
      const headers = signed(event, eventId);
      assert.equal((await post(event, { ...headers, 'Svix-Signature': 'invalid' })).status, 401);
      const receipt = await post(event, headers, callbackBindings);
      assert.equal(receipt.status, 200);
      assert.deepEqual(await receipt.json(), { received: true });
      assert.equal((await post(event, headers)).status, 200);
    }
    assert.equal(await count('b10c_email_events'), 3);
    assert.equal(await count('b10d_warning_evidence'), 0);
    assert.equal(await db.prepare("SELECT count(*) n FROM private_support_cases WHERE state='SAFETY_HOLD'").first('n'), 1);
    assert.equal(await db.prepare(`SELECT count(*) n FROM notification_history WHERE action='CLAIM'`).first('n'), 4);
    assert.equal(await db.prepare(`SELECT count(*) n FROM notification_ledger WHERE required=1 AND state='DELIVERY_CONFIRMED'`).first('n'), 1);
    const queries = splitSql(await readFile(new URL('./read-epic-l-policy2-b10e-evidence.sql', import.meta.url), 'utf8'));
    const [scope, attempts, events, warnings] = await db.batch(queries.map((sql) => db.prepare(sql)));
    assert.equal(scope.results[0].suspended, 1);
    assert.equal(attempts.results.length, 4);
    assert.equal(events.results.length, 3);
    assert.equal(warnings.results[0].attempt_count, 0);
    await worker.scheduled({}, env);
    assert.equal(discordPosts + payloads.size, 4);
  } finally { await runtime.dispose(); }
});
