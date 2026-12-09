import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Webhook } from 'standardwebhooks';
import { startB10C, consolidatedFixture } from './lib/epic-l-policy2/b10c-local.mjs';
import { submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import schedule from '../server/epic-l-policy2-staff/notification-schedule.js';
import { ORIGIN, createNotificationWorker } from '../server/epic-l-policy2-staff/notification-worker.mjs';
import timeline from '../server/epic-l-policy2-staff/notification-timeline.js';
import audiences from '../server/epic-l-policy2-staff/notification-audiences.js';
import warnings from '../server/epic-l-policy2-staff/warning-evidence.js';
import persistence from '../server/epic-l-policy2-staff/d1-administration.js';
import intake from '../server/epic-l-policy2-intake/d1-store.js';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import policy from '../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };

const { C1, signFixture } = identity;
const db = (app, sql, ...params) => app.db.prepare(sql).bind(...params);
async function submit(app, safety = 'YES') {
  const { receipt, receiptToken } = await submitB09B(app.url, { safety });
  assert.equal(receipt.state, 'COMPLETED');
  const row = await db(app, 'SELECT * FROM private_support_cases WHERE receipt_id=?', receipt.receiptId).first();
  return { ...row, capability: receiptToken };
}
async function staff(app, actor, reference, path = '', body) {
  return fetch(app.url + '/api/cases/' + reference + path, { method: body ? 'POST' : 'GET',
    headers: { 'Cf-Access-Jwt-Assertion': await signFixture(app.privateJwk, actor),
      ...(body ? { Origin: app.url, 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}
const warning = (app, row) => db(app, "SELECT * FROM notification_ledger WHERE case_reference=? AND required=1", row.case_reference).first();

test('three roles route separately from staff authority and defer only ordinary work at Chicago boundaries', () => {
  const config = consolidatedFixture();
  const engine = () => audiences.consolidatedRouting(config, 'LOCAL_SYNTHETIC');
  const projection = { caseReference: 'case_fixture_001', severity: 'ordinary', state: 'SUBMITTED', assignee: 'kevin', text: '@everyone' };
  const render = (route, actor) => engine().payload(route, 'assignment', projection, actor);
  assert.equal(render('TECHNICAL_GUIDANCE').route.reference, 'inspector');
  assert.equal(render('WARRANTY_DECISION').route.reference, 'service');
  assert.equal(render('ASSIGNMENT', 'veronica').route.reference, 'delegator');
  assert.deepEqual(render('WARRANTY_DECISION').payload.allowed_mentions.roles, [config.roles.service.id]);
  assert.equal(render('PARTS_QUESTION').route.roleId, render('SHIPPING_CLAIM').route.roleId);
  config.roles.inspector.mentionable = false;
  assert.equal(render('TECHNICAL_GUIDANCE').route.reference, 'service');
  config.roles.service.approved = false;
  assert.equal(render('TECHNICAL_GUIDANCE'), null);
  delete config.roles.inspector;
  assert.throws(() => engine(), /CONFIGURATION_DENIED/);
  const due = (at, urgent = false, holidays) => new Date(schedule.staffEligibleAt(at, urgent, holidays) * 1000).toISOString();
  assert.equal(due('2026-03-06T23:00:00Z'), '2026-03-09T14:00:00.000Z');
  assert.equal(due('2026-03-07T15:00:00Z', true), '2026-03-07T15:00:00.000Z');
  assert.equal(due('2026-11-01T16:00:00Z'), '2026-11-02T15:00:00.000Z');
  assert.equal(due('2026-11-02T14:59:59Z'), '2026-11-02T15:00:00.000Z');
  assert.equal(due('2026-11-02T15:00:00Z'), '2026-11-02T15:00:00.000Z');
  assert.equal(due('2026-11-02T23:00:00Z'), '2026-11-03T15:00:00.000Z');
  assert.equal(due('2026-11-02T15:00:00Z', false, ['2026-11-02']), '2026-11-03T15:00:00.000Z');
});

test('timeline preserves causal order, original provider times, delays, and staff reconciliation', () => {
  const at = '2026-04-01T15:00:00.000Z';
  const seconds = Date.parse(at) / 1000;
  const history = [
    { reason: 'ACCEPTED_AWAITING_DELIVERY', action: 'OUTCOME', at, attempt: 'a', sequence: 2, identity: 'h2' },
    { reason: 'RESERVED', action: 'CLAIM', at, attempt: 'a', sequence: 1, identity: 'h1' },
    { reason: 'SYNTHETIC_EVIDENCE_RECONCILED', action: 'RECONCILE', at: new Date((seconds + 121) * 1000).toISOString(), identity: 'h3' },
  ];
  const signed = ['DELIVERED','SENT','BOUNCED','DELIVERED'].map((kind, i) => ({
    kind, event_id: 's' + i, attempt_id: 'a', occurred_epoch: seconds - (kind === 'BOUNCED' ? 0 : 1), received_epoch: seconds + 120,
  }));
  const result = timeline.notificationTimeline(history, signed, true);
  assert.deepEqual(result.map(({ reason }) => reason), ['RESERVED','EMAIL_SENT','EMAIL_DELIVERED','EMAIL_BOUNCED','SYNTHETIC_EVIDENCE_RECONCILED']);
  assert.equal(result[2].at, new Date((seconds - 1) * 1000).toISOString());
  assert.equal(result[2].observedAt, new Date((seconds + 120) * 1000).toISOString());
  assert.equal(result[2].delayed, true);
});

test('required safety alert bypasses the ordinary queue and a known failure creates one Warehouse fallback', async () => {
  const app = await startB10C({ b10d: true, onDiscord: () => new Response(null, { status: 403 }) });
  try {
    const ordinary = await submit(app, 'NO');
    await db(app, "UPDATE notification_ledger SET eligible_at=unixepoch()+86400 WHERE case_reference=? AND channel='SYNTHETIC_DISCORD'", ordinary.case_reference).run();
    const held = await submit(app);
    await app.tick();
    await app.tick();
    await app.tick();
    assert.equal(app.discordCalls.length, 1);
    assert.equal(app.warehouseCalls.length, 1);
    assert.equal(app.warehouseCalls[0].caseReference, held.case_reference);
    assert.equal(await db(app, 'SELECT reason FROM b10d_fallbacks').first('reason'), 'CONFIRMED_UNAVAILABLE');
    assert.equal((await warning(app, held)).state, 'RECOVERY_REQUIRED');
  } finally { await app.close(); }
});

test('authorized new hazard on the same case creates an immediate safety alert while ordinary review is deferred', async () => {
  const app = await startB10C({ b10d: true });
  try {
    const row = await submit(app, 'NO');
    const review = await db(app, `SELECT n.notification_id,i.route_key FROM notification_ledger n
      JOIN b10c_notification_intents i USING(notification_id) WHERE n.case_reference=? AND n.message_class='REVIEW_ALERT'`, row.case_reference).first();
    assert.equal(review.route_key, 'TECHNICAL_GUIDANCE');
    await db(app, 'UPDATE notification_ledger SET eligible_at=unixepoch()+86400 WHERE notification_id=?', review.notification_id).run();
    // Exercise the established operation with a dedicated grant in this temporary local fixture.
    await app.db.batch([
      db(app, "INSERT INTO staff_role_permissions VALUES ('stephanie','safety-interrupt','all',0)"),
      db(app, "INSERT INTO staff_grants (staff_ref,operation,record_scope,state) VALUES (?,'safety-interrupt','all','ACTIVE')", C1.stephanie),
    ]);
    const view = await (await staff(app, C1.stephanie, row.case_reference)).json();
    const interruption = await staff(app, C1.stephanie, row.case_reference, '/commands', {
      operation: 'safety-interrupt', commandId: randomUUID(), expectedVersion: view.version, text: 'Synthetic hazard reported',
    });
    assert.equal(interruption.status, 200, JSON.stringify(await interruption.json()));
    await app.tick();
    assert.equal(app.discordCalls.length, 1);
    assert.deepEqual(app.discordCalls[0].allowed_mentions.roles, [consolidatedFixture().roles.inspector.id]);
    assert.equal(await db(app, 'SELECT state FROM private_support_cases WHERE case_reference=?', row.case_reference).first('state'), 'SAFETY_HOLD');
    assert.equal(await db(app, 'SELECT state FROM notification_ledger WHERE notification_id=?', review.notification_id).first('state'), 'PENDING');
  } finally { await app.close(); }
});

test('an uncertain safety alert is escalated only after the configured wait and stays uncertain', async () => {
  const app = await startB10C({ b10d: true, onDiscord: () => new Response(null, { status: 503 }) });
  try {
    const row = await submit(app);
    await app.tick();
    const alert = await db(app, "SELECT * FROM notification_ledger WHERE message_class='INCIDENT_ALERT'").first();
    assert.equal(alert.state, 'RECOVERY_REQUIRED');
    assert.equal(await db(app, 'SELECT count(*) n FROM b10d_fallbacks').first('n'), 0);
    await db(app, 'DROP TRIGGER notification_history_immutable').run();
    await db(app, "UPDATE notification_history SET occurred_at=datetime('now','-6 minutes') WHERE notification_id=? AND action='OUTCOME'", alert.notification_id).run();
    await app.tick();
    await app.tick();
    assert.equal(app.warehouseCalls[0].caseReference, row.case_reference);
    assert.equal(await db(app, 'SELECT reason FROM b10d_fallbacks').first('reason'), 'URGENT_UNCERTAIN_ESCALATION');
    assert.equal(await db(app, 'SELECT state FROM notification_ledger WHERE notification_id=?', alert.notification_id).first('state'), 'RECOVERY_REQUIRED');
  } finally { await app.close(); }
});

test('attributable, exact revision customer acknowledgement and staff contact leave safety holds in place', async () => {
  const app = await startB10C({ b10d: true });
  try {
    const row = await submit(app);
    const store = persistence.createD1StaffStore(app.db);
    const intakeStore = new intake.D1IntakeStore(app.db);
    const verify = async (id, value) => {
      await intakeStore.readPublicReceipt(id, value);
      return { receiptId: id, customerReference: (await intakeStore.getReceiptRow(id)).customer_reference };
    };
    const input = { caseReference: row.case_reference, revision: policy.warningEvidence.revision, receiptId: row.receipt_id,
      capability: row.capability, acknowledged: true };
    await assert.rejects(warnings.recordSyntheticCustomerAcknowledgement(store, verify, { ...input, revision: 'unrelated' }), /revision/);
    await assert.rejects(warnings.recordSyntheticCustomerAcknowledgement(store, verify, { ...input, capability: 'invalid' }));
    assert.equal((await warnings.recordSyntheticCustomerAcknowledgement(store, verify, input)).satisfiesWarning, true);
    assert.equal((await warning(app, row)).state, 'DELIVERY_CONFIRMED');
    assert.equal(await db(app, 'SELECT state FROM private_support_cases WHERE case_reference=?', row.case_reference).first('state'), 'SAFETY_HOLD');
    const second = await submit(app);
    const response = await staff(app, C1.kevin, second.case_reference);
    const view = await response.json();
    assert.ok(view.allowed.includes('evidence'));
    assert.equal((await staff(app, C1.kevin, second.case_reference, '/commands', {
      operation: 'evidence', commandId: randomUUID(), expectedVersion: view.version, text: 'Synthetic call record',
    })).status, 200);
    const supporting = await db(app, "SELECT json_extract(details_json,'$.reference') r FROM private_events WHERE domain_reference=? AND event_type='STAFF_EVIDENCE_REFERENCE'", second.case_reference).first('r');
    const contact = { commandId: randomUUID(), revision: policy.warningEvidence.revision, method: 'PHONE', outcome: 'UNSUCCESSFUL',
      occurredAt: new Date().toISOString(), supporting };
    assert.equal((await staff(app, C1.sarah, second.case_reference, '/warning-contact', contact)).status, 403);
    const failure = await staff(app, C1.kevin, second.case_reference, '/warning-contact', contact);
    assert.equal(failure.status, 200);
    assert.equal((await failure.json()).satisfiesWarning, false);
    assert.notEqual((await warning(app, second)).state, 'DELIVERY_CONFIRMED');
    const success = await staff(app, C1.kevin, second.case_reference, '/warning-contact', {
      ...contact, commandId: randomUUID(), outcome: 'COMMUNICATED',
    });
    assert.equal(success.status, 200);
    assert.equal((await success.json()).satisfiesWarning, true);
    assert.equal(await db(app, 'SELECT state FROM private_support_cases WHERE case_reference=?', second.case_reference).first('state'), 'SAFETY_HOLD');
  } finally { await app.close(); }
});

test('late adverse evidence after closure opens recovery review without reopening the case', async () => {
  const app = await startB10C({ b10d: true });
  try {
    const row = await submit(app, 'NO');
    await app.tick();
    assert.equal((await app.event(app.emailCalls[0], 'delivered')).status, 200);
    const record = JSON.parse(row.record_json);
    record.state = 'CLOSED';
    record.version++;
    await db(app, "UPDATE private_support_cases SET state='CLOSED',record_json=? WHERE case_reference=?", JSON.stringify(record), row.case_reference).run();
    assert.equal((await app.event(app.emailCalls[0], 'bounced')).status, 200);
    assert.equal(await db(app, 'SELECT original_case_state FROM b10d_completed_case_reviews').first('original_case_state'), 'CLOSED');
    const view = await (await staff(app, C1.stephanie, row.case_reference)).json();
    assert.equal(view.state, 'CLOSED');
    assert.equal(view.notificationPending, true);
    assert.ok(view.notifications.items.some((item) => item.completedReview));
    assert.ok(!view.allowed.includes('reopen'));
  } finally { await app.close(); }
});

test('inactive hosted Worker has no send endpoint and suspended scoped D1 still accepts verified callbacks', async () => {
  const app = await startB10C({ b10d: true });
  try {
    const row = await submit(app);
    const route = { ...consolidatedFixture(), mode: 'HOSTED_SYNTHETIC' };
    const config = JSON.stringify(route);
    const secret = 'whsec_' + randomBytes(32).toString('base64');
    const signer = new Webhook(secret);
    const env = { NOTIFICATION_MODE: 'hosted-synthetic-notifications', NOTIFICATION_ORIGIN: ORIGIN,
      NOTIFICATION_POLICY_REVISION: policy.revision, NOTIFICATION_DB: app.db, NOTIFICATION_ROUTING_CONFIG: config,
      RESEND_WEBHOOK_SECRET: secret, RESEND_CORRELATION_KEY: 'synthetic-correlation-key', RESEND_PROOF_SENDER: 'onboarding@resend.dev',
      RESEND_API_KEY: 'synthetic-fixture', RHINO_DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/'
        + route.webhookId + '/' + 'fixture_'.repeat(5) };
    const emailId = randomUUID();
    const posts = [];
    const alerts = [];
    const worker = createNotificationWorker({ fetcher: async (url, options) => {
      if (String(url) === 'https://api.resend.com/emails') {
        posts.push(JSON.parse(options.body));
        return Response.json({ id: emailId });
      }
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, 'https://discord.com');
      if (options.method === 'GET') return Response.json({ type: 1, id: route.webhookId,
        guild_id: route.guildId, channel_id: route.channelId, name: 'HRDE' });
      assert.equal(endpoint.search, '?wait=true');
      const payload = JSON.parse(options.body);
      alerts.push(payload);
      return Response.json({ id: '100000000000000000', channel_id: route.channelId, webhook_id: route.webhookId,
        content: payload.content, embeds: payload.embeds, mention_roles: payload.allowed_mentions.roles });
    } });
    const callback = ORIGIN + '/provider/resend/events';
    assert.equal((await worker.fetch(new Request(ORIGIN + '/dispatch', { method: 'POST' }), env)).status, 404);
    assert.equal((await worker.fetch(new Request(callback, { method: 'POST' }), { ...env, NOTIFICATION_MODE: 'inactive' })).status, 404);
    await db(app, 'INSERT INTO b10d_processor_scope VALUES (1,?,?,?,?,?,1)', 'HOSTED_SYNTHETIC_NOTIFICATIONS', policy.revision,
      'b10d-fixture-config', createHash('sha256').update(config).digest('hex'), Math.floor(Date.now() / 1000) + 900).run();
    await worker.scheduled({}, env);
    assert.equal(posts.length, 0);
    await db(app, "UPDATE staff_workspace_guard SET purpose='HOSTED_SYNTHETIC'").run();
    await worker.scheduled({}, env);
    assert.equal(posts.length, 0);
    const email = await warning(app, row);
    const historical = 'ntf_' + randomUUID().replaceAll('-', '');
    await app.db.batch([
      db(app, `INSERT INTO notification_ledger (notification_id,case_reference,event_id,message_class,content_revision,
        destination_ref,channel,required,created_at) VALUES (?,?,?,'HISTORICAL_FIXTURE','B10A_SYNTHETIC_V1',?,'SYNTHETIC_EMAIL',1,?)`,
      historical, row.case_reference, email.event_id, email.destination_ref, email.created_at),
      db(app, "INSERT INTO b10c_notification_intents VALUES (?,'CUSTOMER','B10C_EMAIL_FIXTURE_V1',NULL)", historical),
    ]);
    await assert.rejects(db(app, "INSERT INTO b10d_send_permits VALUES (?,'RESEND','delivered','synthetic-approval')", historical).run(), /FOREIGN KEY/);
    await db(app, "INSERT INTO b10d_send_permits VALUES (?,'RESEND','delivered','synthetic-approval')", email.notification_id).run();
    const alert = await db(app, "SELECT notification_id FROM notification_ledger WHERE message_class='INCIDENT_ALERT'").first('notification_id');
    await db(app, "INSERT INTO b10d_send_permits VALUES (?,'DISCORD',NULL,'synthetic-approval')", alert).run();
    await db(app, 'UPDATE b10d_processor_scope SET suspended=0').run();
    await worker.scheduled({}, { ...env, NOTIFICATION_POLICY_REVISION: 'incorrect' });
    assert.equal(posts.length, 0);
    await worker.scheduled({}, env);
    assert.equal(posts.length + alerts.length, 1);
    await worker.scheduled({}, env);
    assert.deepEqual(posts[0].to, ['delivered@resend.dev']);
    assert.match(alerts[0].embeds[0].title, /^Synthetic test/);
    assert.deepEqual(alerts[0].allowed_mentions, { parse: [], users: [], roles: [route.roles.inspector.id], replied_user: false });
    assert.equal(await db(app, 'SELECT count(*) n FROM b10c_staff_receipts WHERE notification_id=?', alert).first('n'), 1);
    await db(app, 'UPDATE b10d_processor_scope SET suspended=1').run();
    const payload = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(),
      data: { email_id: emailId, from: posts[0].from, to: posts[0].to, tags: { rhino_attempt: posts[0].tags[0].value } } });
    const at = new Date();
    const id = 'msg_' + randomUUID();
    const signed = (signature) => new Request(callback, { method: 'POST', body: payload, headers: { 'Content-Type': 'application/json',
      'Svix-Id': id, 'Svix-Timestamp': String(Math.floor(at.getTime() / 1000)), 'Svix-Signature': signature } });
    assert.equal((await worker.fetch(signed('wrong'), env)).status, 401);
    assert.equal((await worker.fetch(signed(signer.sign(id, at, payload)), env)).status, 200);
    await worker.scheduled({}, env);
    assert.equal(posts.length, 1);
    assert.equal(alerts.length, 1);
    assert.equal(await db(app, 'SELECT kind FROM b10c_email_events').first('kind'), 'DELIVERED');
    assert.equal(await db(app, 'SELECT state FROM notification_ledger WHERE notification_id=?', email.notification_id).first('state'), 'RECOVERY_REQUIRED');
  } finally { await app.close(); }
});
