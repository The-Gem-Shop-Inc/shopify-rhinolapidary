import { randomUUID } from 'node:crypto';
import staffing from '../../../server/epic-l-policy2-staff/responsibilities.js';
import identities from '../../../server/epic-l-policy2-staff/identity-registry.js';
import provider from '../../../server/epic-l-policy2-staff/provider.js';
import persistence from '../../../server/epic-l-policy2-staff/d1-administration.js';
import identity from '../../../server/epic-l-policy2-staff/synthetic-identity.js';

const { individuals, revision, authorizationRevision, roleForProof, approveProofAdministrators } = staffing;
const { createStaffProvider } = provider;
const { createIdentityRegistry } = identities;
const { createD1StaffStore } = persistence;
const { LOCAL_ISSUER, LOCAL_AUDIENCE, C1, responsibilityFixtures, signFixture } = identity;

export async function initializeC1(database, scopedProof = false, seedStaff = true) {
  const guard = await database.prepare('SELECT * FROM staff_workspace_guard WHERE singleton = 1').first();
  if (guard?.purpose === 'LOCAL_SYNTHETIC' && guard.policy_revision === revision
    && (guard.authorization_revision || null) === (scopedProof ? authorizationRevision : null)) return;
  if (guard) throw new Error('This proof requires its own synthetic dataset.');
  const store = createD1StaffStore(database, undefined, true, scopedProof);
  if (!await store.get('SELECT revision FROM staff_responsibility_policy WHERE singleton = 1')) {
    const rules = [['INSERT INTO staff_responsibility_policy VALUES (1,?)', revision],
      ['INSERT INTO staff_departments VALUES (?)', 'warehouse']];
    for (const original of individuals) {
      const role = roleForProof(original, scopedProof);
      rules.push(['INSERT INTO staff_individual_roles VALUES (?,?)', role.id, role.administrative?.includes('offboard') ? 1 : 0]);
      for (const [operation, scope] of Object.entries(role.grants)) {
        rules.push(['INSERT INTO staff_role_permissions VALUES (?,?,?,?)', role.id, operation, scope, role.departmentReads?.includes(operation) ? 1 : 0]);
      }
      for (const [operation, responsibility] of Object.entries(role.responsibilities || {})) {
        if (scopedProof && role.id === 'kevin') rules.push(['INSERT INTO staff_role_responsibility_scopes VALUES (?,?,?)', role.id, operation, responsibility]);
      }
    }
    await store.batch(rules);
  }
  const fixtures = seedStaff ? responsibilityFixtures.filter(({ state }) => state !== 'UNBOUND') : [];
  for (const fixture of fixtures) {
    if (await store.get('SELECT staff_ref FROM staff_bindings WHERE staff_ref = ?', fixture.id)) continue;
    const active = fixture.state === 'ACTIVE';
    const evidence = active ? 'fixture_identity_' + randomUUID() : null;
    const approved = active ? 'fixture_approval_' + randomUUID() : null;
    const writes = [
      ['INSERT INTO staff_bindings (staff_ref,issuer,subject,principal_type,role_label,state,verification,identity_evidence,approval_evidence)'
        + " VALUES (?,?,?,'human',?,?,?,?,?)",
      fixture.id, LOCAL_ISSUER, fixture.id, fixture.label, fixture.state, active ? 'VERIFIED' : 'UNVERIFIED', evidence, approved],
      ['INSERT INTO staff_individual_accounts VALUES (?,?,?,?)',
        fixture.id, fixture.role, 'fixture_individual_' + randomUUID(), fixture.automatic ? 1 : 0],
    ];
    if (fixture.department) writes.push(['INSERT INTO staff_department_members VALUES (?,?,1,?)',
      fixture.id, fixture.department, 'fixture_department_' + randomUUID()]);
    const role = roleForProof(individuals.find(({ id }) => id === fixture.role), scopedProof);
    for (const [operation, scope] of Object.entries(role.grants)) {
      writes.push(['INSERT INTO staff_grants (staff_ref,operation,record_scope,state,decision_evidence) VALUES (?,?,?,?,?)',
        fixture.id, operation, scope, active ? 'ACTIVE' : 'PROPOSED',
        ['reopen','safety-disposition'].includes(operation) ? 'fixture_decision_' + randomUUID() : null]);
    }
    await store.batch(writes);
  }
  if (scopedProof) {
    await database.prepare("INSERT INTO staff_workspace_guard (singleton,purpose,policy_revision,authorization_revision) VALUES (1,'LOCAL_SYNTHETIC',?,?)")
      .bind(revision, authorizationRevision).run();
  } else {
    await database.prepare("INSERT INTO staff_workspace_guard (singleton,purpose,policy_revision) VALUES (1,'LOCAL_SYNTHETIC',?)").bind(revision).run();
  }
}

export function fixtureVerifier(publicJwk, includeEmail = false) {
  return createStaffProvider({ issuer: LOCAL_ISSUER, audience: LOCAL_AUDIENCE,
    includeEmail, fetchKeys: async () => Response.json({ keys: [publicJwk] }) });
}

export async function prepareProofAdministrators(runtime) {
  const store = createD1StaffStore(runtime.db, undefined, true);
  if (await store.get('SELECT target_ref FROM staff_administrator_approvals LIMIT 1')) return;
  const verify = fixtureVerifier(runtime.publicJwk);
  const registry = createIdentityRegistry(store);
  const avery = await signFixture(runtime.privateJwk, C1.avery);
  const veronica = await signFixture(runtime.privateJwk, C1.veronica);
  await registry.observe(await verify(avery));
  await registry.observe(await verify(veronica));
  await approveProofAdministrators({ store, verify, approvals: [
    { assertion: veronica, target: C1.avery, evidence: 'approval_' + randomUUID() },
    { assertion: avery, target: C1.veronica, evidence: 'approval_' + randomUUID() },
  ] });
}
