import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import { prepareProofAdministrators, fixtureVerifier } from './lib/epic-l-policy2/b09c1-local.mjs';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
import staffing from '../server/epic-l-policy2-staff/responsibilities.js';
import persistence from '../server/epic-l-policy2-staff/d1-administration.js';

const { C1, signFixture, LOCAL_ISSUER } = identity;
const { evaluateRouting, approveProofAdministrators } = staffing;
const { createD1StaffStore } = persistence;
const tokens = new Map();
let runtime;
let pause;
let release;

before(async () => {
  runtime = await startB09B({ responsibilities: true, testControl: async () => {
    pause.resolve();
    await release.promise;
    return new Response(null, { status: 204 });
  } });
  for (const id of Object.values(C1)) tokens.set(id, await signFixture(runtime.privateJwk, id));
});
after(async () => { await runtime?.close(); });

function query(sql, ...values) { return runtime.db.prepare(sql).bind(...values); }
const row = (sql, ...values) => query(sql, ...values).first();
const all = async (sql, ...values) => (await query(sql, ...values).all()).results;
async function api(actor, path, body, fault) {
  const response = await fetch(runtime.url + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(actor ? { 'Cf-Access-Jwt-Assertion': tokens.get(actor) } : {}),
      ...(body ? { 'Content-Type': 'application/json', Origin: runtime.url } : {}),
      ...(fault ? { 'X-B09B-Fixture': fault } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
function expectResponse(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  if (code) assert.equal(response.data.error?.code, code);
  return response.data;
}
async function support(category, options = {}) {
  const submission = await submitB09B(runtime.url, { category, ...options });
  const result = await row('SELECT * FROM private_support_cases WHERE receipt_id = ?', submission.receipt.receiptId);
  assert.ok(result);
  return { id: result.case_reference, receipt: submission.receipt.receiptId, record: JSON.parse(result.record_json),
    route: await row('SELECT * FROM staff_case_routing_intents WHERE case_reference = ?', result.case_reference) };
}
const caseUrl = (id) => '/api/cases/' + id;
const command = (actor, id, version, operation, fields, fault) => api(actor, caseUrl(id) + '/commands',
  { commandId: randomUUID(), expectedVersion: version, operation, ...fields }, fault);
const action = async (actor, target, operation, extra = {}) => {
  const binding = await row('SELECT version FROM staff_bindings WHERE staff_ref = ?', target);
  return api(actor, '/api/identities/' + target + '/actions', {
    action: operation, expectedVersion: binding.version, reason: 'Synthetic authorization exercise', ...extra,
  });
};

test('business contract orders routing, keeps missing targets safely queued and records failed-contact fallback', () => {
  const available = { id: C1.sarah, version: 3, role: 'sarah' };
  assert.equal(evaluateRouting('PARTS_QUESTION', [available]).disposition, 'DEPARTMENT_QUEUE');
  assert.equal(evaluateRouting('PARTS_QUESTION', [available]).fallback, 'sarah');
  assert.equal(evaluateRouting('SERIOUS_SAFETY', [{ role: 'warehouse' }]).fallbackDestination, 'warehouse_support');
  assert.equal(evaluateRouting('SERIOUS_SAFETY', [{ role: 'warehouse' }]).target, null);
  assert.equal(evaluateRouting('TECHNICAL_GUIDANCE', []).department, 'warehouse');
  assert.equal(evaluateRouting('MANUFACTURER_REFERRAL', []).disposition, 'COORDINATION_QUEUE');
  assert.equal(evaluateRouting('CONTACT_FAILURE', [{ id: C1.stephanie, version: 2, role: 'stephanie' }]).target.id, C1.stephanie);
  assert.equal(evaluateRouting('CONTACT_FAILURE', [], available).target.id, C1.sarah);
  assert.throws(() => evaluateRouting('UNKNOWN', []), /Unrecognized/);
});

test('two verified distinct proof actors approve each other once and retain independent case grants', async () => {
  expectResponse(await api(C1.avery, '/api/identities'), 403, 'STAFF_BINDING_REQUIRED');
  expectResponse(await api(C1.veronica, '/api/cases'), 403, 'STAFF_BINDING_REQUIRED');
  const store = createD1StaffStore(runtime.db, undefined, true);
  const verify = fixtureVerifier(runtime.publicJwk);
  const selfApproval = [
    { assertion: tokens.get(C1.avery), target: C1.avery, evidence: 'approval_' + randomUUID() },
    { assertion: tokens.get(C1.veronica), target: C1.veronica, evidence: 'approval_' + randomUUID() },
  ];
  await assert.rejects(approveProofAdministrators({ store, verify, approvals: selfApproval }), { code: 'ADMIN_PROOF_APPROVAL_INVALID' });
  const pair = [
    { assertion: tokens.get(C1.veronica), target: C1.avery, evidence: 'approval_' + randomUUID() },
    { assertion: tokens.get(C1.avery), target: C1.veronica, evidence: 'approval_' + randomUUID() },
  ];
  await assert.rejects(approveProofAdministrators({ store, verify, approvals: pair }), { code: 'ADMIN_PROOF_APPROVAL_INVALID' });
  assert.equal((await row('SELECT COUNT(*) AS n FROM staff_administrator_approvals')).n, 0);
  await prepareProofAdministrators(runtime);
  const approvals = await all('SELECT target_ref,approver_ref FROM staff_administrator_approvals ORDER BY target_ref');
  assert.deepEqual(approvals, [
    { target_ref: C1.avery, approver_ref: C1.veronica }, { target_ref: C1.veronica, approver_ref: C1.avery },
  ]);
  await assert.rejects(approveProofAdministrators({ store, verify, approvals: pair }));
  await assert.rejects(query("UPDATE staff_administrator_approvals SET approval_evidence = 'fixture_fake_approval' WHERE target_ref = ?", C1.avery).run(), /B09C_PRESERVE_APPROVAL/);
  expectResponse(await api(C1.avery, '/api/identities'), 200);
  expectResponse(await api(C1.avery, '/api/cases'), 403, 'STAFF_PERMISSION_DENIED');
  expectResponse(await api(C1.veronica, '/api/identities'), 200);
  expectResponse(await api(C1.veronica, '/api/cases'), 200);
  expectResponse(await api(null, '/api/session', { identity: C1.pending }), 200);
  expectResponse(await action(C1.avery, C1.pending, 'approve'), 200);
  const employee = expectResponse(await api(C1.pending, '/api/session'), 200).actor;
  assert.deepEqual(employee.departments, ['Warehouse']);
  assert.equal(employee.registry, false);
  expectResponse(await action(C1.veronica, C1.veronica, 'revoke-binding'), 403, 'SELF_ADMINISTRATION_DENIED');
  expectResponse(await action(C1.avery, C1.stephanie, 'revoke-binding'), 403, 'STAFF_PERMISSION_DENIED');

  const extra = 'staff_syn_c100099999';
  await query("INSERT INTO staff_bindings (staff_ref,issuer,subject,principal_type,role_label,state,verification,identity_evidence)"
    + " VALUES (?,?,?,'human','Extra approval fixture','PENDING','VERIFIED','fixture_verified_approval')", extra, LOCAL_ISSUER, extra).run();
  await query("INSERT INTO staff_individual_accounts VALUES (?,'avery','fixture_individual_approval',0)", extra).run();
  await query("INSERT INTO staff_grants (staff_ref,operation,record_scope,state) VALUES (?,'identity-admin','all','PROPOSED')", extra).run();
  expectResponse(await action(C1.veronica, extra, 'approve'), 409, 'BINDING_CHANGED');
  await assert.rejects(query("UPDATE staff_grants SET state = 'ACTIVE',version = version + 1 WHERE staff_ref = ?", extra).run(), /B09C_BOOTSTRAP_INVALID/);
});

test('shared notification identity and manufacturer backup have no interactive access or assignment', async () => {
  await query("INSERT INTO staff_bindings (staff_ref,issuer,subject,principal_type,role_label,state,verification,identity_evidence,approval_evidence)"
    + " VALUES (?,?,?,'human','Shared sign-in fixture','ACTIVE','VERIFIED','fixture_verified','fixture_approval')",
  C1.warehouse_shared, LOCAL_ISSUER, C1.warehouse_shared).run();
  await assert.rejects(query("INSERT INTO staff_grants (staff_ref,operation,record_scope,state) VALUES (?,'case','all','ACTIVE')",
    C1.warehouse_shared).run(), /B09C_INDIVIDUAL_GRANT_REQUIRED/);
  for (const id of [C1.warehouse_shared, C1.vejdi]) {
    expectResponse(await api(id, '/api/cases'), 403, 'STAFF_BINDING_REQUIRED');
    expectResponse(await api(null, '/api/session', { identity: id }), 400, 'FIXTURE_UNKNOWN');
    assert.equal(await row('SELECT * FROM staff_assignable WHERE staff_ref = ?', id), null);
  }
  const entry = await support('MANUFACTURER_REFERRAL');
  assert.equal(entry.route.fallback_role, 'vejdi');
  assert.equal(entry.route.initial_assignee, null);
  expectResponse(await command(C1.warehouse_shared, entry.id, entry.record.version, 'note', { text: 'Attempt from a shared account' }), 403, 'STAFF_BINDING_REQUIRED');
  expectResponse(await command(C1.veronica, entry.id, entry.record.version, 'assign',
    { owner: C1.warehouse_shared, reason: 'Invalid shared assignment' }), 422, 'INVALID_ASSIGNEE');
});

test('governed intake commits its intent and assignment together and department reads stay limited', async () => {
  const technical = await support('TECHNICAL_GUIDANCE', { submissionKey: 'technical-proof' });
  const repeated = await support('TECHNICAL_GUIDANCE', { submissionKey: 'technical-proof' });
  assert.equal(technical.id, repeated.id);
  assert.deepEqual(technical.route, repeated.route);
  assert.equal(technical.route.initial_assignee, C1.kevin);
  assert.equal(technical.record.data.assignedOwnerReference, C1.kevin);
  assert.equal(technical.route.fallback_destination, 'warehouse_support');
  const warranty = await support('WARRANTY_DECISION');
  assert.equal(warranty.route.primary_role, 'avery');
  assert.equal(warranty.route.initial_assignee, C1.veronica);
  const parts = await support('PARTS_QUESTION');
  assert.equal(parts.route.department_key, 'warehouse');
  assert.equal(parts.record.data.assignedOwnerReference, C1.warehouse_employee);
  expectResponse(await api(C1.warehouse_second, caseUrl(technical.id)), 404, 'WORKSPACE_RECORD_NOT_FOUND');
  const listed = expectResponse(await api(C1.warehouse_second, '/api/cases?work=department'), 200).items;
  assert.ok(listed.some((item) => item.id === parts.id));
  assert.ok(!listed.some((item) => item.id === technical.id));
  assert.deepEqual(expectResponse(await api(C1.warehouse_second, '/api/cases?search=TECHNICAL_GUIDANCE'), 200).items, []);
  const detail = expectResponse(await api(C1.warehouse_second, caseUrl(parts.id)), 200);
  assert.equal(detail.department, 'Warehouse');
  assert.equal(detail.routing.fallback, 'Sarah');
  assert.equal(detail.receipt, null);
  assert.equal(detail.version, null);
  assert.equal(detail.machineIdentity, null);
  assert.deepEqual(detail.originalEvidence, []);
  assert.equal(detail.mayViewEvidence, false);
  expectResponse(await command(C1.warehouse_second, parts.id, parts.record.version, 'note', { text: 'Department-only write' }), 403, 'STAFF_PERMISSION_DENIED');
  const actor = await row('SELECT version FROM staff_bindings WHERE staff_ref = ?', C1.warehouse_second);
  const grant = await row("SELECT version FROM staff_grants WHERE staff_ref = ? AND operation = 'note'", C1.warehouse_second);
  await assert.rejects(query('INSERT INTO staff_commands (command_id,case_reference,actor_reference,fingerprint,expected_version,committed_version,operation,committed_at,binding_version,grant_version,session_expires)'
    + " VALUES (?,?,?,?,?,?,'note',?,?,?,?)",
  'staff_cmd_' + randomUUID(), parts.id, C1.warehouse_second, 'fixture_fingerprint', parts.record.version, parts.record.version + 1,
  new Date().toISOString(), actor.version, grant.version, Math.floor(Date.now() / 1000) + 300).run(), /B09B_AUTHORIZATION_CHANGED/);

  for (const id of [C1.veronica, C1.sarah, C1.stephanie]) {
    expectResponse(await api(id, caseUrl(technical.id)), 200);
    expectResponse(await command(id, parts.id, parts.record.version, 'safety-disposition',
      { reason: 'Wrong authority', evidence: 'evidence_123456789' }), 403, 'STAFF_PERMISSION_DENIED');
    expectResponse(await command(id, parts.id, parts.record.version, 'reopen',
      { reason: 'Wrong authority', evidence: 'evidence_123456789' }), 403, 'STAFF_PERMISSION_DENIED');
  }
  expectResponse(await api(C1.stephanie, '/api/recovery'), 200);
  expectResponse(await api(C1.sarah, '/api/recovery'), 403, 'STAFF_PERMISSION_DENIED');
  const assigned = expectResponse(await command(C1.sarah, parts.id, parts.record.version, 'assign', {
    owner: C1.warehouse_second, reason: 'Personal assignment after a department review',
  }), 200);
  const saved = expectResponse(await command(C1.warehouse_second, parts.id, assigned.version, 'note', { text: 'Individual staff observation' }), 200);
  assert.equal((await row('SELECT initial_assignee FROM staff_case_routing_intents WHERE case_reference = ?', parts.id)).initial_assignee, C1.warehouse_employee);
  assert.equal((await row("SELECT staff_actor_reference FROM private_events WHERE domain_reference = ? AND event_type = 'STAFF_PRIVATE_NOTE'", parts.id)).staff_actor_reference, C1.warehouse_second);
  const current = expectResponse(await api(C1.veronica, caseUrl(parts.id)), 200);
  assert.equal(current.version, saved.version);
  assert.ok(current.events.some((event) => event.actor === 'Sarah' && event.owner?.startsWith('Warehouse employee')));
  await assert.rejects(query("UPDATE staff_case_routing_intents SET disposition = 'COORDINATION_QUEUE' WHERE case_reference = ?", parts.id).run(), /B09C_PRESERVE_ROUTING_INTENT/);

  const customer = await fetch(runtime.url + '/v1/receipts/' + parts.receipt);
  assert.equal(customer.status, 404);
  const entry = await submitB09B(runtime.url, { category: 'PARTS_QUESTION' });
  const receipt = await fetch(runtime.url + '/v1/receipts/' + entry.receipt.receiptId, { headers: { Authorization: 'Receipt ' + entry.receiptToken } });
  assert.equal(receipt.status, 200);
  assert.doesNotMatch(JSON.stringify(await receipt.json()), /Warehouse|department_key|initial_assignee|destination|STAFF_INITIAL_ROUTING/);
});

test('binding revocation during a command aborts it and subsequent routing handles unavailable targets', async () => {
  const parts = await support('PARTS_QUESTION');
  const assigned = expectResponse(await command(C1.veronica, parts.id, parts.record.version, 'assign', {
    owner: C1.warehouse_second, reason: 'Demonstrate verified offboarding',
  }), 200);
  const recorded = expectResponse(await command(C1.warehouse_second, parts.id, assigned.version, 'note',
    { text: 'Verified employee note before offboarding' }), 200);
  pause = Promise.withResolvers();
  release = Promise.withResolvers();
  const pending = command(C1.warehouse_second, parts.id, recorded.version, 'note', { text: 'Do not persist this note' }, 'pause');
  try {
    await Promise.race([pause.promise, pending.then((response) => assert.fail(JSON.stringify(response)))]);
    expectResponse(await action(C1.veronica, C1.warehouse_second, 'revoke-binding'), 200);
  } finally {
    release.resolve();
  }
  expectResponse(await pending, 403, 'AUTHORIZATION_CHANGED');
  expectResponse(await api(C1.warehouse_second, caseUrl(parts.id)), 403, 'STAFF_BINDING_REQUIRED');
  const afterRevocation = expectResponse(await api(C1.veronica, caseUrl(parts.id)), 200);
  const notes = afterRevocation.events.filter((event) => event.type === 'STAFF_PRIVATE_NOTE');
  assert.deepEqual(notes.map(({ actor, text }) => [actor, text]), [
    ['Warehouse employee · second individual', 'Verified employee note before offboarding'],
  ]);
  assert.equal(afterRevocation.version, recorded.version);
  assert.ok(expectResponse(await api(C1.veronica, '/api/cases?work=awaiting'), 200).items.some((item) => item.id === parts.id));
  assert.equal((await row('SELECT role_label FROM staff_bindings WHERE staff_ref = ?', C1.warehouse_second)).role_label, 'Warehouse employee · second individual');
  assert.ok(await row("SELECT 1 FROM staff_commands WHERE case_reference = ? AND actor_reference = ? AND operation = 'assign'", parts.id, C1.veronica));

  expectResponse(await action(C1.veronica, C1.kevin, 'revoke-binding'), 200);
  const fallback = await support('TECHNICAL_GUIDANCE');
  assert.equal(fallback.route.disposition, 'FALLBACK_ASSIGNED');
  assert.equal(fallback.route.initial_assignee, C1.warehouse_employee);
  const safety = await support('TECHNICAL_GUIDANCE', { safety: 'YES' });
  assert.equal(safety.route.route_key, 'SERIOUS_SAFETY');
  assert.equal(safety.route.fallback_destination, 'warehouse_support');
  assert.equal(safety.route.initial_assignee, null);
  assert.equal(safety.route.department_key, null);
  expectResponse(await api(C1.warehouse_employee, caseUrl(safety.id)), 404, 'WORKSPACE_RECORD_NOT_FOUND');

  expectResponse(await action(C1.veronica, C1.warehouse_employee, 'revoke-binding'), 200);
  const unassigned = await support('PARTS_QUESTION');
  assert.equal(unassigned.route.department_key, 'warehouse');
  assert.equal(unassigned.route.disposition, 'DEPARTMENT_QUEUE');
  assert.equal(unassigned.route.initial_assignee, null);
  assert.equal(unassigned.route.fallback_role, 'sarah');
  const failed = await support('TECHNICAL_GUIDANCE');
  assert.equal(failed.route.disposition, 'DEPARTMENT_QUEUE');
  assert.equal(failed.route.initial_assignee, null);
});

test('offboarding retains at least one verified administrator at the database boundary', async () => {
  expectResponse(await action(C1.veronica, C1.avery, 'revoke-grant', { operation: 'identity-admin' }), 200);
  expectResponse(await api(C1.avery, '/api/identities'), 403, 'STAFF_PERMISSION_DENIED');
  expectResponse(await api(C1.veronica, '/api/identities'), 200);
  expectResponse(await action(C1.veronica, C1.veronica, 'revoke-binding'), 403, 'SELF_ADMINISTRATION_DENIED');
  await assert.rejects(query("UPDATE staff_grants SET state = 'REVOKED',version = version + 1 WHERE staff_ref = ? AND operation = 'identity-admin'", C1.veronica).run(), /B09C_LAST_ADMIN/);
  await assert.rejects(query("UPDATE staff_bindings SET state = 'REVOKED',version = version + 1 WHERE staff_ref = ?", C1.veronica).run(), /B09C_LAST_ADMIN/);
  assert.equal((await row("SELECT COUNT(*) AS n FROM staff_effective_grants WHERE operation = 'identity-admin'")).n, 1);
});
