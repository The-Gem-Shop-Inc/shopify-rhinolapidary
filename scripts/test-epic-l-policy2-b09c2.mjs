import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import { prepareProofAdministrators } from './lib/epic-l-policy2/b09c1-local.mjs';
import staffing from '../server/epic-l-policy2-staff/responsibilities.js';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import enrollment from '../server/epic-l-policy2-staff/proof-enrollment.js';
import provider from '../server/epic-l-policy2-staff/provider.js';
import hostedApproval from '../data/epic-l-policy2-b09c2-hosted-origin-approval.json' with { type: 'json' };

const { C1, LOCAL_ISSUER, LOCAL_AUDIENCE, signFixture } = identity;
const { revision, authorizationRevision, scopedProofDecision } = staffing;
let runtime;
let entered;
let release;
const tokens = new Map();
before(async () => {
  runtime = await startB09B({ responsibilities: true, scopedProof: true, testControl: async () => {
    entered.resolve();
    await release.promise;
    return new Response(null, { status: 204 });
  } });
  await prepareProofAdministrators(runtime);
  for (const id of Object.values(C1)) tokens.set(id, await signFixture(runtime.privateJwk, id));
});
after(async () => { await runtime?.close(); });

const stmt = (sql, ...args) => runtime.db.prepare(sql).bind(...args);
const row = (sql, ...args) => stmt(sql, ...args).first();
async function api(id, path, body, fault) {
  const response = await fetch(runtime.url + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Cf-Access-Jwt-Assertion': tokens.get(id),
      ...(body ? { Origin: runtime.url, 'Content-Type': 'application/json' } : {}),
      ...(fault ? { 'X-B09B-Fixture': fault } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
function expect(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  if (code) assert.equal(response.data.error?.code, code);
  return response.data;
}
async function createCase(category, safety = 'NO') {
  const submission = await submitB09B(runtime.url, { category, safety });
  const result = await row('SELECT case_reference FROM private_support_cases WHERE receipt_id = ?', submission.receipt.receiptId);
  assert.ok(result);
  return result.case_reference;
}
const path = (id) => '/api/cases/' + id;
const detail = async (actor, id) => expect(await api(actor, path(id)), 200);
const body = (version, operation, fields) => ({ commandId: randomUUID(), expectedVersion: version, operation, ...fields });
const command = (actor, id, payload, fault) => api(actor, path(id) + '/commands', payload, fault);

test('Avery handles personally assigned requests and Veronica retains separate comprehensive delegation', async () => {
  const warranty = await createCase('WARRANTY_DECISION');
  const unrelated = await createCase('SHIPPING_CLAIM');
  const veronica = await detail(C1.veronica, warranty);
  assert.ok(veronica.owners.some(({ id }) => id === C1.avery));
  assert.equal(veronica.owner, 'Avery · Product Owner');
  assert.ok(veronica.allowed.includes('assign'));
  assert.ok(!veronica.allowed.includes('note'));
  expect(await api(C1.avery, '/api/identities'), 200);
  expect(await api(C1.avery, path(unrelated)), 404);
  const own = expect(await api(C1.avery, '/api/cases'), 200).items;
  assert.deepEqual(own.map(({ id }) => id), [warranty]);
  const view = await detail(C1.avery, warranty);
  assert.ok(view.allowed.includes('acknowledge'));
  assert.ok(view.allowed.includes('evidence'));
  assert.ok(!view.allowed.includes('assign'));
  const saved = expect(await command(C1.avery, warranty, body(view.version, 'note', { text: 'Assigned request observation' })), 200);
  expect(await command(C1.avery, warranty, body(saved.version, 'warranty-decision')), 422, 'INVALID_STAFF_COMMAND');
  const session = expect(await api(C1.veronica, '/api/session'), 200).actor;
  assert.equal(session.registry, true);
  assert.equal(session.scope, 'all');
  assert.equal(session.offboarding, true);
  expect(await api(C1.veronica, path(unrelated)), 200);
});

test('Kevin can review technical and safety cases while unrelated records and evidence remain outside scope', async () => {
  const tech = await createCase('TECHNICAL_GUIDANCE');
  const parts = await createCase('PARTS_QUESTION');
  const safety = await createCase('SHIPPING_CLAIM', 'YES');
  const techVersion = (await detail(C1.veronica, tech)).version;
  expect(await command(C1.veronica, tech, body(techVersion, 'assign', { owner: C1.avery, reason: 'Synthetic workload review' })), 200);
  const mechanical = await detail(C1.kevin, tech);
  assert.equal(mechanical.owner, 'Avery · Product Owner');
  assert.equal(mechanical.mayViewEvidence, true);
  expect(await command(C1.kevin, tech, body(mechanical.version, 'note', { text: 'Outside personal assignment' })), 403);
  expect(await api(C1.kevin, path(parts)), 404);
  const safetyCase = await detail(C1.kevin, safety);
  assert.equal(safetyCase.safetyHold, true);
  assert.equal(safetyCase.mayViewEvidence, true);
  const recorded = expect(await command(C1.kevin, safety, body(safetyCase.version, 'evidence', { text: 'Evidence for synthetic safety exercise' })), 200);
  const evidence = (await detail(C1.kevin, safety)).evidence[0].id;
  expect(await command(C1.veronica, safety, body(recorded.version, 'safety-disposition', { evidence, reason: 'Outside decision scope' })), 403);
  expect(await command(C1.kevin, safety, body(recorded.version, 'safety-disposition', { evidence, reason: 'Review while warning is pending' })),
    422, 'WARNING_DELIVERY_UNRESOLVED');
  // Synthetic-only representation of an earlier evidenced warning reconciliation.
  const state = JSON.parse((await row('SELECT record_json FROM private_support_cases WHERE case_reference = ?', safety)).record_json);
  state.data.unresolvedNotificationIds = [];
  state.data.safetyInterruption.stopUseWarning.deliveryStatus = 'DELIVERY_CONFIRMED';
  state.data.safetyInterruption.stopUseWarning.deliveryEvidence = { fixture: true, reference: 'fixture_reconciliation' };
  state.version++;
  await stmt('UPDATE private_support_cases SET record_json = ? WHERE case_reference = ?', JSON.stringify(state), safety).run();
  expect(await command(C1.kevin, safety, body(state.version, 'safety-disposition', { evidence, reason: 'Documented synthetic safety outcome' })), 200);
  assert.equal((await detail(C1.veronica, safety)).state, 'TRIAGED');
  const department = await detail(C1.warehouse_second, parts);
  assert.equal(department.mayViewEvidence, false);
  expect(await command(C1.warehouse_second, parts, body((await detail(C1.veronica, parts)).version, 'note', { text: 'Department browsing only' })), 403);
  expect(await api(C1.warehouse_second, path(safety)), 404);
  expect(await api(C1.warehouse_shared, '/api/cases'), 403);
});

test('delegation opens one time-limited reopening review and consumes the scope when the case is reopened', async () => {
  const id = await createCase('MANUFACTURER_REFERRAL');
  const original = JSON.parse((await row('SELECT record_json FROM private_support_cases WHERE case_reference = ?', id)).record_json);
  original.state = 'CLOSED';
  original.version++;
  await stmt("UPDATE private_support_cases SET state = 'CLOSED', record_json = ? WHERE case_reference = ?", JSON.stringify(original), id).run();
  expect(await api(C1.kevin, path(id)), 404);
  assert.ok((await detail(C1.veronica, id)).allowed.includes('request-reopening-review'));
  const request = body(original.version, 'request-reopening-review', { reason: 'Review case-specific evidence before reopening' });
  const recorded = expect(await command(C1.veronica, id, request), 200);
  assert.equal(expect(await command(C1.veronica, id, request), 200).replayed, true);
  expect(await command(C1.veronica, id, body(recorded.version, 'request-reopening-review', { reason: 'Duplicate review' })), 409, 'REOPENING_REVIEW_PENDING');
  const active = await row('SELECT reviewer_reference,expires_at - unixepoch() AS ttl FROM staff_active_reopening_reviews WHERE case_reference = ?', id);
  assert.equal(active.reviewer_reference, C1.kevin);
  assert.ok(active.ttl > 0 && active.ttl <= 86400);
  expect(await api(C1.avery, path(id)), 404);
  expect(await command(C1.kevin, id, body(recorded.version, 'reopen', { reason: 'Missing evidence' })), 422, 'CASE_EVIDENCE_REQUIRED');
  const saved = expect(await command(C1.kevin, id, body(recorded.version, 'evidence', { text: 'Synthetic reopening evidence' })), 200);
  const evidence = (await detail(C1.kevin, id)).evidence[0].id;
  expect(await command(C1.kevin, id, body(saved.version, 'reopen', { reason: 'Review completed', evidence })), 200);
  assert.equal((await detail(C1.veronica, id)).state, 'TRIAGED');
  assert.equal(await row('SELECT 1 FROM staff_active_reopening_reviews WHERE case_reference = ?', id), null);
  expect(await api(C1.kevin, path(id)), 404);
  const closedAgain = JSON.parse((await row('SELECT record_json FROM private_support_cases WHERE case_reference = ?', id)).record_json);
  closedAgain.state = 'CLOSED';
  closedAgain.version++;
  await stmt("UPDATE private_support_cases SET state = 'CLOSED', record_json = ? WHERE case_reference = ?", JSON.stringify(closedAgain), id).run();
  expect(await api(C1.kevin, path(id)), 404);
  expect(await command(C1.veronica, id, body(closedAgain.version, 'request-reopening-review', { reason: 'Separate review after later closure' })), 200);
});

test('offboarding a case grant stops an in-flight mutation while the Access assertion remains valid', async () => {
  const id = await createCase('WARRANTY_DECISION');
  const before = await detail(C1.avery, id);
  entered = Promise.withResolvers();
  release = Promise.withResolvers();
  const saving = command(C1.avery, id, body(before.version, 'note', { text: 'Must not be written' }), 'pause');
  try {
    await Promise.race([entered.promise, saving.then((value) => assert.fail(JSON.stringify(value)))]);
    const binding = await row('SELECT version FROM staff_bindings WHERE staff_ref = ?', C1.avery);
    expect(await api(C1.veronica, '/api/identities/' + C1.avery + '/actions', {
      action: 'revoke-grant', expectedVersion: binding.version, operation: 'case', reason: 'Synthetic offboarding rehearsal',
    }), 200);
  } finally {
    release.resolve();
  }
  expect(await saving, 403, 'AUTHORIZATION_CHANGED');
  expect(await api(C1.avery, path(id)), 403, 'STAFF_PERMISSION_DENIED');
  expect(await api(C1.avery, '/api/identities'), 200);
  assert.equal((await detail(C1.veronica, id)).version, before.version);
});

async function hostedProof(t, keyResponse = (publicKey) => Response.json({ keys: [publicKey] })) {
  const directory = await mkdtemp(join(tmpdir(), 'rhino-staff-proof-test-'));
  t.after(() => rm(directory, { recursive: true }));
  const bundle = join(directory, 'worker.mjs');
  await build({ entryPoints: ['server/epic-l-policy2-staff/worker.mjs'], outfile: bundle, bundle: true,
    platform: 'node', format: 'esm', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { createStaffWorker } = await import(pathToFileURL(bundle));
  const proof = await startB09B({ responsibilities: true, scopedProof: true, seedStaff: false });
  t.after(() => proof.close());
  const worker = createStaffWorker({ proofKeys: async (url, options) => {
    assert.equal(url, LOCAL_ISSUER + '/cdn-cgi/access/certs');
    assert.equal(options.redirect, 'manual');
    return keyResponse(proof.publicJwk);
  } });
  return { proof, worker };
}

test('hosted-shaped enrollment verifies the proof assertion, restricts reserved sign-ins and commits reciprocal approvals once', async (t) => {
  const { proof, worker } = await hostedProof(t);
  const db = proof.db;
  await db.prepare("UPDATE staff_workspace_guard SET purpose = 'HOSTED_SYNTHETIC'").run();
  const key = randomBytes(32).toString('base64url');
  const addresses = { avery: 'avery-proof@example.invalid', veronica: 'veronica-proof@example.invalid' };
  for (const role of Object.keys(addresses)) {
    await db.prepare('INSERT INTO staff_proof_enrollment_slots VALUES (?,?,?,?,unixepoch()+3600)').bind(
      role, C1[role], enrollment.proofAddressDigest(key, addresses[role]), 'fixture_individual_' + randomUUID()).run();
  }
  const origin = hostedApproval.origin;
  const flags = { STAFF_DB: db, STAFF_MODE: 'hosted-synthetic-staff-proof', STAFF_ISSUER: LOCAL_ISSUER,
    STAFF_AUDIENCE: LOCAL_AUDIENCE, STAFF_ORIGIN: origin, STAFF_RESPONSIBILITIES_REVISION: revision,
    STAFF_AUTHORIZATION_REVISION: authorizationRevision, STAFF_PROOF_ENROLLMENT: 'reserved-testers', STAFF_PROOF_ROSTER_KEY: key };
  const request = (route, method = 'GET', token, env = flags, host = origin) => worker.fetch(new Request(host + route, {
    method, headers: { ...(token ? { 'Cf-Access-Jwt-Assertion': token } : {}), ...(method === 'POST' ? { Origin: host } : {}) },
  }), env);
  const avery = await signFixture(proof.privateJwk, C1.avery, { email: addresses.avery });
  const veronica = await signFixture(proof.privateJwk, C1.veronica, { email: addresses.veronica });
  const outsider = await signFixture(proof.privateJwk, C1.warehouse_shared);
  const sameSubject = await signFixture(proof.privateJwk, C1.avery, { email: addresses.veronica });
  const wrongAudience = await signFixture(proof.privateJwk, C1.avery, { aud: ['different-dedicated-audience'], email: addresses.avery });
  assert.equal((await request('/proof/enrollment')).status, 401);
  assert.equal((await request('/proof/enrollment', 'GET', wrongAudience)).status, 401);
  assert.equal((await request('/proof/enrollment', 'GET', avery, { ...flags, STAFF_MODE: 'inactive' })).status, 403);
  for (const unapproved of [scopedProofDecision.proof.origin, 'https://unapproved.example.invalid',
    'https://preview-rhino-policy2-staff-proof.mayhemmojomeister.workers.dev', origin.replace('https:', 'http:')]) {
    const response = await request('/proof/enrollment', 'GET', avery, { ...flags, STAFF_ORIGIN: unapproved }, unapproved);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'STAFF_WORKSPACE_DISABLED');
  }
  assert.equal((await request('/proof/enrollment', 'GET', avery, { ...flags, STAFF_ORIGIN: scopedProofDecision.proof.origin })).status, 403);
  assert.equal((await request('/proof/enrollment', 'GET', avery, { ...flags, STAFF_AUTHORIZATION_REVISION: 'wrong' })).status, 403);
  assert.equal((await request('/proof/enrollment', 'GET', avery, { ...flags, STAFF_RESPONSIBILITIES_REVISION: 'wrong' })).status, 403);
  await db.prepare("UPDATE staff_workspace_guard SET purpose = 'LOCAL_SYNTHETIC'").run();
  const wrongDatabase = await request('/proof/enrollment', 'GET', avery);
  assert.equal(wrongDatabase.status, 403);
  assert.equal((await wrongDatabase.json()).error.code, 'STAFF_DATABASE_DENIED');
  await db.prepare("UPDATE staff_workspace_guard SET purpose = 'HOSTED_SYNTHETIC'").run();
  assert.equal((await worker.fetch(new Request(origin + '/proof/register', {
    method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': avery, 'Origin': 'https://unapproved.example.invalid' },
  }), flags)).status, 403);
  assert.equal((await request('/proof/enrollment', 'GET', avery)).status, 200);
  assert.equal((await request('/proof/register', 'POST', outsider)).status, 403);
  for (const restrictedPath of ['/', '/workspace.js', '/api/session', '/api/cases', '/api/identities', '/proof/enrollment']) {
    assert.equal((await request(restrictedPath, 'GET', outsider)).status, 403);
  }
  assert.equal((await request('/proof/approve', 'POST', outsider)).status, 403);
  assert.equal((await request('/proof/register', 'POST', avery, { ...flags, STAFF_PROOF_ENROLLMENT: 'disabled' })).status, 404);
  assert.equal((await request('/proof/enrollment', 'GET', avery, flags, 'https://unapproved.example.invalid')).status, 403);
  assert.equal((await request('/v1/catalog', 'GET', avery)).status, 403);
  assert.match(await (await request('/proof/register', 'POST', avery)).text(), /other approved tester to enroll/);
  assert.equal((await request('/api/cases', 'GET', avery)).status, 403);
  assert.equal((await request('/proof/approve', 'POST', avery)).status, 403);
  assert.equal((await request('/proof/register', 'POST', sameSubject)).status, 403);
  assert.match(await (await request('/proof/register', 'POST', veronica)).text(), /Approve the other tester/);
  assert.match(await (await request('/proof/approve', 'POST', avery)).text(), /Your approval is recorded/);
  assert.equal((await db.prepare('SELECT count(*) AS total FROM staff_administrator_approvals').first()).total, 0);
  const completed = await request('/proof/approve', 'POST', veronica);
  assert.equal(completed.status, 200);
  const html = await completed.text();
  assert.match(html, /Both independent approvals are complete/);
  assert.doesNotMatch(html, /example\.invalid|staff_syn|eyJ/);
  assert.match(await (await request('/proof/approve', 'POST', veronica)).text(), /Both independent approvals are complete/);
  assert.equal((await db.prepare('SELECT count(*) AS total FROM staff_administrator_approvals').first()).total, 2);
  const shutdown = { ...flags, STAFF_PROOF_ENROLLMENT: 'disabled', STAFF_PROOF_ROSTER_KEY: '' };
  assert.equal((await request('/proof/enrollment', 'GET', avery, shutdown)).status, 404);
  const verifiedSession = await (await request('/api/session', 'GET', avery, shutdown)).json();
  assert.equal(verifiedSession.actor.scope, 'assigned');
  assert.equal(verifiedSession.actor.registry, true);
  assert.equal((await request('/api/cases', 'GET', veronica, shutdown)).status, 200);
});

test('single-identity approval binds one signed human, reads one synthetic case, and supports durable revocation', async (t) => {
  let keyRedirect = false;
  const { proof, worker } = await hostedProof(t, (publicKey) => keyRedirect
    ? Response.redirect('https://untrusted.example.invalid/keys', 302) : Response.json({ keys: [publicKey] }));
  await submitB09B(proof.url, { category: 'TECHNICAL_GUIDANCE' });
  await submitB09B(proof.url, { category: 'WARRANTY_DECISION' });
  const { db } = proof;
  const cases = (await db.prepare('SELECT case_reference FROM private_support_cases ORDER BY case_reference').all()).results;
  const [designated, other] = cases.map(c => c.case_reference);
  const migration = await readFile('migrations/epic-l-policy2-staff/0008_single_identity_proof.sql', 'utf8');
  await db.batch(splitSql(migration).map(sql => db.prepare(sql)));
  const secret = randomBytes(32).toString('base64url');
  const email = 'approved-owner@example.invalid';
  const ref = 'staff_syn_individual_proof';
  const reservation = db.prepare('INSERT INTO staff_single_identity_proof VALUES (1,?,?,?,?,?,unixepoch()+3600)')
    .bind(ref, enrollment.proofAddressDigest(secret, email), designated, 'approval_fixture_owner', new Date().toISOString());
  await assert.rejects(reservation.run(), /SINGLE_IDENTITY_PROOF_DENIED/);
  await db.prepare("UPDATE staff_workspace_guard SET purpose = 'HOSTED_SYNTHETIC'").run();
  await reservation.run();
  const origin = hostedApproval.origin;
  const flags = { STAFF_DB: db, STAFF_MODE: 'hosted-synthetic-identity-proof', STAFF_ISSUER: LOCAL_ISSUER,
    STAFF_AUDIENCE: LOCAL_AUDIENCE, STAFF_ORIGIN: origin, STAFF_RESPONSIBILITIES_REVISION: revision,
    STAFF_AUTHORIZATION_REVISION: authorizationRevision, STAFF_PROOF_ENROLLMENT: 'disabled', STAFF_PROOF_ROSTER_KEY: secret };
  const owner = await signFixture(proof.privateJwk, C1.avery, { email });
  const otherSubject = await signFixture(proof.privateJwk, C1.veronica, { email });
  const outsider = await signFixture(proof.privateJwk, C1.warehouse_shared, { email: 'other@example.invalid' });
  const request = (route, method = 'GET', token = owner, env = flags, host = origin) => worker.fetch(new Request(host + route, {
    method, headers: { ...(token ? { 'Cf-Access-Jwt-Assertion': token } : {}), ...(method === 'POST' ? { Origin: host } : {}) },
  }), env);
  const diagnosticEnv = { ...flags, STAFF_PROOF_ASSERTION_DIAGNOSTICS_UNTIL: new Date(Date.now() + 60_000).toISOString() };
  const claim = (overrides) => signFixture(proof.privateJwk, C1.avery, { email, ...overrides });
  const [header, payload, signature] = owner.split('.');
  const withHeader = (replacement) => [Buffer.from(JSON.stringify(replacement)).toString('base64url'), payload, signature].join('.');
  const now = Math.floor(Date.now() / 1000);
  const diagnosticCases = [
    ['', 'MISSING_ASSERTION'], ['not-a-token', 'TOKEN_STRUCTURE'],
    [withHeader({ alg: 'HS256', kid: proof.publicJwk.kid }), 'SIGNING_ALGORITHM'],
    [withHeader({ alg: 'RS256' }), 'MISSING_KEY_ID'],
    [await claim({ iss: 'https://other.cloudflareaccess.com' }), 'ISSUER_MISMATCH'],
    [await claim({ aud: [LOCAL_AUDIENCE, 'unexpected-audience'] }), 'AUDIENCE_MISMATCH'],
    [await claim({ exp: now - 1 }), 'TOKEN_EXPIRED'],
    [await claim({ nbf: now + 300 }), 'TOKEN_VALIDITY_TIME'],
    [withHeader({ alg: 'RS256', kid: 'unknown-key-id' }), 'UNKNOWN_SIGNING_KEY'],
    [[header, payload, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.'), 'INVALID_SIGNATURE'],
    [await claim({ type: 'org' }), 'TOKEN_TYPE'],
    [await claim({ sub: '[invalid]' }), 'SUBJECT_FORMAT'],
    [await claim({ email: null }), 'HUMAN_IDENTITY_CLAIMS'],
  ];
  for (const [assertion, stage] of diagnosticCases) {
    const response = await request('/proof/enrollment', 'GET', assertion, diagnosticEnv);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: { code: 'STAFF_ASSERTION_INVALID', message: 'A valid staff application assertion is required.' },
      diagnostic: { stage, assertionHeaderPresent: Boolean(assertion), accessCookiePresent: false },
    });
  }
  const cookieOnly = await worker.fetch(new Request(origin + '/proof/enrollment', {
    headers: { Cookie: 'CF_Authorization=do-not-return-this-value' },
  }), diagnosticEnv);
  assert.deepEqual((await cookieOnly.json()).diagnostic, { stage: 'MISSING_ASSERTION', assertionHeaderPresent: false, accessCookiePresent: true });
  const verifyUnavailable = provider.createStaffProvider({ issuer: LOCAL_ISSUER, audience: LOCAL_AUDIENCE,
    diagnostics: true, fetchKeys: async () => Response.json({}, { status: 503 }) });
  await assert.rejects(verifyUnavailable(owner), { code: 'STAFF_PROVIDER_UNAVAILABLE', assertionStage: 'SIGNING_KEY_RETRIEVAL' });
  keyRedirect = true;
  const redirectedKeys = await request('/proof/enrollment', 'GET', owner, diagnosticEnv);
  assert.equal(redirectedKeys.status, 503);
  assert.equal((await redirectedKeys.json()).diagnostic.stage, 'SIGNING_KEY_RETRIEVAL');
  keyRedirect = false;
  for (const env of [flags, { ...diagnosticEnv, STAFF_PROOF_ASSERTION_DIAGNOSTICS_UNTIL: new Date(Date.now() - 1000).toISOString() },
    { ...diagnosticEnv, STAFF_PROOF_ASSERTION_DIAGNOSTICS_UNTIL: new Date(Date.now() + 3 * 3_600_000).toISOString() }]) {
    assert.equal((await (await request('/proof/enrollment', 'GET', '', env)).json()).diagnostic, undefined);
  }
  assert.equal((await (await request('/proof/register', 'POST', '', diagnosticEnv)).json()).diagnostic, undefined);
  assert.equal((await request('/proof/enrollment', 'GET', '', flags)).status, 401);
  assert.equal((await request('/proof/enrollment', 'GET', outsider)).status, 403);
  assert.equal((await request('/proof/enrollment', 'GET', owner, { ...flags, STAFF_ORIGIN: 'https://invalid.example' }, 'https://invalid.example')).status, 403);
  const navigation = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
  const browserRequest = (route, { method = 'GET', headers = {}, token = owner } = {}) => worker.fetch(new Request(origin + route, {
    method, headers: { ...headers, ...(token ? { 'Cf-Access-Jwt-Assertion': token } : {}) },
  }), flags);
  const fromAccess = await browserRequest('/proof/enrollment', { headers: navigation });
  assert.equal(fromAccess.status, 200);
  assert.equal(fromAccess.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(await fromAccess.text(), /Verify my approved sign-in/);
  assert.equal((await browserRequest('/proof/enrollment', { headers: navigation, token: '' })).status, 401);
  assert.equal((await browserRequest('/proof/enrollment', { headers: navigation, token: outsider })).status, 403);
  for (const denied of [
    await browserRequest('/proof/enrollment', { headers: { ...navigation, Origin: 'https://unapproved.example.invalid' } }),
    await browserRequest('/proof/enrollment', { headers: { ...navigation, 'Sec-Fetch-Mode': 'cors' } }),
    await browserRequest('/proof/enrollment', { headers: { ...navigation, 'Sec-Fetch-Dest': 'iframe' } }),
    await browserRequest('/api/session', { headers: navigation }),
    await browserRequest('/proof/register', { method: 'POST', headers: { ...navigation, Origin: origin } }),
    await browserRequest('/proof/register', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', Origin: 'null' } }),
  ]) {
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'ORIGIN_DENIED');
  }
  assert.equal((await db.prepare('SELECT count(*) AS total FROM staff_bindings').first()).total, 0);
  const completed = await Promise.all([request('/proof/register', 'POST'), request('/proof/register', 'POST')]);
  for (const response of completed) {
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(designated));
    assert.ok(!html.includes(other) && !html.includes(email));
  }
  for (const route of ['/', '/api/session', '/api/identities', '/api/cases', '/api/cases/' + other, '/v1/catalog']) {
    assert.equal((await request(route)).status, 404);
  }
  assert.equal((await request('/proof/approve', 'POST')).status, 404);
  assert.equal((await request('/proof/register', 'POST', otherSubject)).status, 403);
  assert.equal((await request('/api/session', 'GET', owner, { ...flags, STAFF_MODE: 'hosted-synthetic-staff-proof' })).status, 403);
  assert.deepEqual(await db.prepare('SELECT state,verification,approval_evidence FROM staff_bindings WHERE staff_ref = ?').bind(ref).first(),
    { state: 'ACTIVE', verification: 'VERIFIED', approval_evidence: 'approval_fixture_owner' });
  await assert.rejects(db.prepare('INSERT INTO staff_individual_accounts VALUES (?,?,?,0)').bind(ref, 'avery', 'proof_evidence_fixture').run(), /SINGLE_IDENTITY_PROOF_READ_ONLY/);
  for (const [table, count] of [['staff_authorization_events', 1], ['staff_grants', 0], ['staff_administrator_approvals', 0]]) {
    assert.equal((await db.prepare('SELECT count(*) AS total FROM ' + table).first()).total, count);
  }
  await db.prepare('INSERT INTO staff_single_identity_proof_revocation VALUES (1,?,?)')
    .bind('revocation_fixture_1', new Date().toISOString()).run();
  assert.equal((await request('/proof/enrollment')).status, 403);
  assert.equal((await request('/proof/register', 'POST')).status, 403);
  assert.equal((await db.prepare('SELECT state FROM staff_bindings WHERE staff_ref = ?').bind(ref).first()).state, 'REVOKED');
  await assert.rejects(db.prepare('DELETE FROM staff_single_identity_proof_revocation').run(), /SINGLE_IDENTITY_PROOF_APPEND_ONLY/);
});
