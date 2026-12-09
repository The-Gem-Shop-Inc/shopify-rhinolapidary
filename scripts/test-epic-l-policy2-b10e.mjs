import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { Webhook } from 'standardwebhooks';
import { callback, callbackConfiguration, channelId, exportSql, prepareSeed, routingConfiguration } from './lib/epic-l-policy2/b10e-proof.mjs';
import { ORIGIN, createNotificationWorker } from '../server/epic-l-policy2-staff/notification-worker.mjs';
import policy from '../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };

const metadata = { guildId: '100000000000000001', webhookId: '100000000000000002', restrictedChannelConfirmed: true,
  roleIds: { inspector: '100000000000000003', service: '100000000000000004', delegator: '100000000000000005' },
  mentionable: { inspector: true, service: false, delegator: false }, assignmentAudiences: policy.assignmentAudienceFixture };
const mockEndpoint = 'https://discord.com/api/webhooks/' + metadata.webhookId + '/' + 'fixture_'.repeat(5);

test('private proof configuration pins channel, Worker, and D1 boundaries', async () => {
  assert.throws(() => routingConfiguration({ ...metadata, restrictedChannelConfirmed: false }));
  assert.throws(() => routingConfiguration({ ...metadata, mentionable: { ...metadata.mentionable, inspector: false } }));
  assert.throws(() => routingConfiguration({ ...metadata, assignmentAudiences: {} }));
  await assert.rejects(callbackConfiguration('6e0147a4-8a69-426a-ad61-a7918ecef357'));
  const config = await callbackConfiguration(randomUUID());
  assert.equal(config.preview_urls, false);
  assert.equal(config.workers_dev, true);
  assert.equal(config.triggers, undefined);
  assert.equal(config.keep_vars, true);
  assert.equal(config.d1_databases[0].database_name, 'rhino-policy2-notifications-proof-d1');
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
      NOTIFICATION_DB: db, NOTIFICATION_ROUTING_CONFIG: routing.bytes, RESEND_PROOF_SENDER: 'onboarding@resend.dev',
      RHINO_DISCORD_WEBHOOK_URL: mockEndpoint, RESEND_API_KEY: 'fixture', RESEND_WEBHOOK_SECRET: signingSecret,
      RESEND_CORRELATION_KEY: randomBytes(32).toString('hex') };
    const post = (body, headers = {}) => worker.fetch(new Request(callback, { method: 'POST', body,
      headers: { 'Content-Type': 'application/json', ...headers } }), env);
    for (const path of ['/', '/dispatch', '/api/cases', '/proof/enrollment']) {
      assert.equal((await worker.fetch(new Request(ORIGIN + path, { method: 'POST' }), env)).status, 404);
    }
    assert.equal((await post('{}')).status, 401);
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
    for (const [recipient, { id, body }] of payloads) {
      const event = JSON.stringify({ type: 'email.' + recipient.split('@')[0], created_at: new Date().toISOString(),
        data: { email_id: id, to: [recipient], from: body.from } });
      const eventId = 'msg_' + randomUUID();
      const headers = signed(event, eventId);
      assert.equal((await post(event, { ...headers, 'Svix-Signature': 'invalid' })).status, 401);
      const receipt = await post(event, headers);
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
