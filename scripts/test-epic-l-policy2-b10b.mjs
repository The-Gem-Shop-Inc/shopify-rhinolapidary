import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import discord from '../server/epic-l-policy2-staff/discord-transport.js';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import { startDiscordProof, runDiscordProof, discordProofStatus } from './lib/epic-l-policy2/b10b-proof.mjs';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import { channel, hook, message, discordFixture } from '../tests/fixtures/epic-l-policy2-b10b-fixture.mjs';

const { C1, signFixture } = identity;
const source = 'DISCORD_FIXTURE';
const projection = { caseReference: 'case_SYNTHETIC_0001', severity: 'serious', state: 'SAFETY_HOLD' };
const endpoint = 'https://discord.com/api/webhooks/' + hook + '/' + 'fixture_'.repeat(5);

test('templates project only approved fields and accept only exact allowlisted HTTPS links outside proof', () => {
  const kinds = { safety: 'serious', attention: 'ordinary', assignment: 'ordinary', recovery: 'safety_review' };
  for (const [kind, severity] of Object.entries(kinds)) {
    const result = discord.discordTemplate(kind, { ...projection, severity, narrative: '@everyone private', serial: 'secret' });
    assert.deepEqual(Object.keys(result), ['embeds', 'allowed_mentions']);
    assert.deepEqual(result.allowed_mentions, { parse: [], users: [], roles: [], replied_user: false });
    assert.deepEqual(result.embeds[0].fields.map(({ name }) => name), ['Case reference','Severity','Case state']);
    assert.doesNotMatch(JSON.stringify(result), /everyone|private|secret/);
  }
  const origin = 'https://staff.example.com';
  assert.equal(discord.discordTemplate('safety', projection, { origin, allowedOrigins: [origin] }).embeds[0].url,
    origin + '/?request=' + projection.caseReference);
  for (const disallowed of ['http://127.0.0.1:4197', 'https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev', origin + '/login']) {
    assert.throws(() => discord.discordTemplate('safety', projection, { origin: disallowed, allowedOrigins: [disallowed] }), /ORIGIN_DENIED/);
  }
  assert.throws(() => discord.discordTemplate('attention', projection, { proof: true }), /ALERT_INVALID/);
  assert.throws(() => discord.discordTemplate('safety', { ...projection, state: '<@everyone>' }), /ALERT_INVALID/);
  assert.throws(() => discord.discordTemplate('safety', projection, { proof: true, origin }), /PROOF_LINK_DISABLED/);
});

test('strict endpoint and destination validation blocks unauthorized requests and redirects', async () => {
  for (const invalid of [endpoint + '?wait=true', endpoint + '/messages', endpoint.replace('discord.com','discord.com.example.invalid'),
    endpoint.replace('https:', 'http:'), endpoint.replace('discord.com','name@discord.com'), endpoint + '#secret']) {
    assert.throws(() => discord.createDiscordTransport({ endpoint: invalid, channelId: channel }), { message: 'DISCORD_CONFIGURATION_DENIED' });
  }
  const wrong = discordFixture('wrong-channel');
  assert.equal(await wrong.transport.preflight(), null);
  assert.equal((await wrong.transport.deliver(projection)).reason, 'DISCORD_DESTINATION_UNVERIFIED');
  assert.equal(wrong.counts().posts, 0);
  const safe = discordFixture('redirect');
  assert.deepEqual(await safe.transport.preflight(), { channelId: channel, webhookId: hook });
  assert.deepEqual(await safe.transport.deliver(projection), { reason: 'DISCORD_REDIRECT_DENIED' });
  assert.equal(safe.counts().posts, 1);
});

test('explicit rejections and fractional throttling are distinct from ambiguous provider responses', async () => {
  const expected = {
    lost: 'DISCORD_RESPONSE_LOST', 'server-error': 'DISCORD_SERVER_OUTCOME_UNKNOWN',
    rejected: 'DISCORD_REJECTED', 'wrong-message': 'DISCORD_RESPONSE_INVALID', timeout: 'DISCORD_TIMEOUT',
  };
  for (const [outcome, reason] of Object.entries(expected)) {
    const fixture = discordFixture(outcome);
    assert.ok(await fixture.transport.preflight());
    assert.deepEqual(await fixture.transport.deliver(projection), { reason });
  }
  const limited = discordFixture('rate');
  await limited.transport.preflight();
  assert.deepEqual(await limited.transport.deliver(projection), { reason: 'DISCORD_RATE_LIMITED', delayMs: 1200750 });
});

test('the committed D1 permit enforces a single POST across restarts and separates observed evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rhino-b10b-persistence-'));
  const options = { directory: join(directory, 'proof') };
  let runtime;
  try {
    runtime = await startDiscordProof(options);
    const fixture = discordFixture('created', async (payload) => {
      const row = await runtime.db.prepare('SELECT * FROM notification_ledger').first();
      assert.equal(row.state, 'DELIVERY_ATTEMPTED');
      assert.equal(row.attempt_count, 1);
      assert.match(payload.embeds[0].title, /^Synthetic test/);
      assert.equal(payload.embeds[0].url, undefined);
    });
    await runtime.tick();
    assert.equal(await runtime.db.prepare('SELECT count(*) AS total FROM notification_ledger').first('total'), 0);
    const result = await runDiscordProof(runtime, fixture.transport, { source });
    assert.equal(result.result, 'DISCORD_MESSAGE_CREATED');
    const stored = await runtime.db.prepare('SELECT source,message_id,channel_id,observed_via FROM discord_provider_evidence').first();
    assert.deepEqual(stored, { source, message_id: message, channel_id: channel, observed_via: 'POST_RESPONSE' });
    assert.deepEqual(await discordProofStatus(runtime), { caseReference: result.caseReference, state: 'DELIVERY_CONFIRMED',
      attempts: 1, source, templateRevision: 'B10B_DISCORD_V1', latestOutcome: 'DISCORD_MESSAGE_CREATED', evidenceSource: 'POST_RESPONSE' });
    assert.equal(await runtime.db.prepare('SELECT count(*) AS total FROM synthetic_notification_observations').first('total'), 0);
    assert.equal(await runtime.db.prepare('SELECT state FROM private_support_cases').first('state'), 'SAFETY_HOLD');
    await assert.rejects(runtime.db.prepare('DELETE FROM discord_provider_evidence').run(), /APPEND_ONLY/);
    await runtime.close();
    runtime = await startDiscordProof(options);
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source })).result, 'PROOF_ALREADY_ATTEMPTED');
    assert.equal(fixture.counts().posts, 1);
    await assert.rejects(runDiscordProof(runtime, fixture.transport, { source: 'DISCORD_ACTUAL' }), /DESTINATION_MISMATCH/);
  } finally { await runtime?.close(); await rm(directory, { recursive: true, force: true }); }
});

test('ambiguous POST is recovered by a verified GET and revocation still blocks staff reconciliation', async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const runtime = await startDiscordProof({ testControl: async () => {
    entered.resolve();
    await release.promise;
    return new Response(null, { status: 204 });
  } });
  try {
    const fixture = discordFixture('lost');
    const value = await runDiscordProof(runtime, fixture.transport, { source });
    assert.equal(value.result, 'DISCORD_RESPONSE_LOST');
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source })).result, 'PROOF_ALREADY_ATTEMPTED');
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source, messageId: channel })).result, 'DISCORD_MESSAGE_NOT_VERIFIED');
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source, messageId: message })).result, 'EVIDENCE_READY_FOR_STAFF_REVIEW');
    assert.deepEqual(fixture.counts(), { posts: 1, lookups: 2 });
    const row = await runtime.db.prepare('SELECT * FROM notification_ledger').first();
    assert.equal(row.state, 'RECOVERY_REQUIRED');
    const headers = { Origin: runtime.url, 'Content-Type': 'application/json' };
    const url = runtime.url + '/api/cases/' + value.caseReference;
    const body = JSON.stringify({ id: row.notification_id, version: row.version, action: 'reconcile', commandId: randomUUID() });
    const mutate = async (id, extras = {}) => fetch(url + '/notifications', { method: 'POST',
      headers: { ...headers, 'Cf-Access-Jwt-Assertion': await signFixture(runtime.privateJwk, id), ...extras }, body });
    assert.equal((await mutate(C1.sarah)).status, 403);
    const mutation = mutate(C1.stephanie, { 'X-B09B-Fixture': 'pause' });
    await entered.promise;
    await runtime.db.prepare('UPDATE notification_recovery_grants SET active=0,version=version+1 WHERE staff_ref=?').bind(C1.stephanie).run();
    release.resolve();
    assert.equal((await mutation).status, 403);
    await runtime.db.prepare('UPDATE notification_recovery_grants SET active=1,version=version+1 WHERE staff_ref=?').bind(C1.stephanie).run();
    assert.equal((await mutate(C1.stephanie)).status, 200);
    assert.equal((await mutate(C1.stephanie)).status, 200);
    const response = await fetch(url, { headers: { 'Cf-Access-Jwt-Assertion': await signFixture(runtime.privateJwk, C1.stephanie) } });
    const view = await response.json();
    assert.equal(view.safetyHold, true);
    assert.equal(view.notificationPending, true);
    assert.equal(view.notifications.items[0].state, 'DELIVERY_CONFIRMED');
    assert.equal(view.notifications.items[0].events[0].messageId, null);
  } finally { release.resolve(); await runtime.close(); }
});

test('a provider delay above the old 900-second cap is durably recorded without another request', async () => {
  const runtime = await startDiscordProof();
  try {
    const fixture = discordFixture('rate');
    const before = Date.now();
    const rate = await runDiscordProof(runtime, fixture.transport, { source });
    assert.equal(rate.result, 'DISCORD_RATE_LIMITED');
    const row = await runtime.db.prepare('SELECT state,eligible_at,attempt_count FROM notification_ledger').first();
    assert.equal(row.state, 'RECOVERY_REQUIRED');
    assert.equal(row.attempt_count, 1);
    assert.equal(Date.parse(rate.reviewNotBeforeUtc), row.eligible_at * 1000);
    assert.ok(row.eligible_at * 1000 >= before + 1200750);
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source })).result, 'PROOF_ALREADY_ATTEMPTED');
    assert.equal((await runDiscordProof(runtime, fixture.transport, { source, messageId: message })).result, 'DISCORD_REVIEW_DEFERRED');
    assert.deepEqual(fixture.counts(), { posts: 1, lookups: 0 });
  } finally { await runtime.close(); }
});

test('migration leaves legacy lifecycle rows and synthetic evidence classification intact', async () => {
  const runtime = await startB09B({ responsibilities: true, scopedProof: true, notifications: true });
  try {
    await submitB09B(runtime.url, { safety: 'YES' });
    await runtime.tick();
    const sql = 'SELECT * FROM notification_ledger ORDER BY notification_id';
    const before = (await runtime.db.prepare(sql).all()).results;
    const migration = await readFile(new URL('../migrations/epic-l-policy2-staff/0010_discord_connectivity_proof.sql', import.meta.url));
    await runtime.db.batch(splitSql(migration.toString()).map((statement) => runtime.db.prepare(statement)));
    assert.deepEqual((await runtime.db.prepare(sql).all()).results, before);
    assert.ok(before.some(({ required, state }) => required && state === 'RECOVERY_REQUIRED'));
    assert.deepEqual((await runtime.db.prepare('SELECT DISTINCT source FROM notification_delivery_evidence').all()).results, [{ source: 'SYNTHETIC' }]);
    assert.equal(await runtime.db.prepare('SELECT count(*) AS count FROM discord_provider_evidence').first('count'), 0);
  } finally { await runtime.close(); }
});
