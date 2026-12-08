'use strict';

const { randomUUID } = require('node:crypto');
const { StaffError } = require('./authorization');

const EVENT_INSERT = `INSERT INTO staff_authorization_events
  (event_id,actor_ref,target_ref,actor_version,target_version,action,operation,evidence_ref,reason,occurred_at,session_expires)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`;
const ACTIVE_GRANTS = `SELECT b.staff_ref AS id, b.role_label AS label, b.version, b.state, b.verification, b.principal_type,
  g.operation, g.record_scope, g.state AS grant_state, g.version AS grant_version, g.decision_evidence
  FROM staff_bindings b LEFT JOIN staff_grants g ON g.staff_ref = b.staff_ref`;
const RESPONSIBILITY_GRANTS = `SELECT b.staff_ref AS id,b.role_label AS label,b.version,b.state,b.verification,
  p.may_offboard,i.role_key,g.operation,g.record_scope,'ACTIVE' AS grant_state,g.version AS grant_version,g.decision_evidence,g.department_read
  FROM staff_bindings b JOIN staff_individual_accounts i ON i.staff_ref = b.staff_ref
  JOIN staff_individual_roles p ON p.role_key = i.role_key LEFT JOIN staff_effective_grants g ON g.staff_ref = b.staff_ref`;
const administrativeActions = new Map([['approve', 'APPROVE'], ['revoke-grant', 'REVOKE_GRANT'], ['revoke-binding', 'REVOKE_BINDING']]);
const BINDING_FIELDS = `SELECT staff_ref AS id,role_label AS label,principal_type AS type,state,verification,
  version,identity_evidence AS identityEvidence,approval_evidence AS approvalEvidence FROM staff_bindings`;
const APPROVED_INDIVIDUAL = 'AND EXISTS (SELECT 1 FROM staff_individual_accounts i WHERE i.staff_ref = staff_bindings.staff_ref)';

function inScope(grant, actor, record, operation) {
  const scope = grant.scope;
  if (!record || scope === 'all') return true;
  if (scope === 'assigned') return record.data.assignedOwnerReference === actor.id
    || (actor.responsibility && record.responsibilityOperations?.includes(operation)) || (grant.departmentRead
    && !record.data.safetyHoldActive && actor.departments.includes(record.routingDepartment));
  return scope === 'safety' && record.data.safetyHoldActive === true;
}

function createIdentityRegistry(store, clock = () => new Date().toISOString()) {
  async function observe(principal) {
    if (principal.type !== 'human') return;
    const binding = await store.get(`SELECT staff_ref, version FROM staff_bindings
      WHERE issuer = ? AND subject = ? AND principal_type = 'human' AND state = 'PENDING' AND verification = 'UNVERIFIED'
      ${store.responsibilities ? APPROVED_INDIVIDUAL : ''}`,
    principal.issuer, principal.subject);
    if (!binding) return;
    const evidence = `identity_${randomUUID()}`;
    try {
      await store.batch([
        [EVENT_INSERT, `auth_evt_${randomUUID()}`, binding.staff_ref, binding.staff_ref, binding.version, binding.version,
          'IDENTITY_VERIFIED', null, evidence, 'Verified provider assertion', clock(), principal.expiresAt],
        [`UPDATE staff_bindings SET verification = 'VERIFIED', identity_evidence = ?, version = version + 1
          WHERE staff_ref = ? AND version = ?`, evidence, binding.staff_ref, binding.version],
      ]);
    } catch (error) {
      if (error.code !== 'BINDING_CHANGED') throw error;
    }
  }

  async function forPrincipal(principal) {
    if (principal.type !== 'human') throw new StaffError(403, 'INTERACTIVE_HUMAN_REQUIRED', 'This application requires a bound human identity.');
    const query = store.responsibilities ? RESPONSIBILITY_GRANTS : ACTIVE_GRANTS;
    const rows = await store.all(`${query} WHERE b.issuer = ? AND b.subject = ? AND b.principal_type = 'human'`,
      principal.issuer, principal.subject);
    if (!rows.length || rows[0].state !== 'ACTIVE' || rows[0].verification !== 'VERIFIED') {
      throw new StaffError(403, 'STAFF_BINDING_REQUIRED', 'This authenticated identity has no active staff binding.');
    }
    const operations = new Map(rows.filter((r) => r.operation && r.grant_state === 'ACTIVE').map((r) =>
      [r.operation, { version: r.grant_version, scope: r.record_scope, decision_evidence: r.decision_evidence, departmentRead: !!r.department_read }]));
    const memberships = store.responsibilities && operations.get('case')?.departmentRead
      ? await store.all('SELECT department_key FROM staff_department_members WHERE staff_ref = ? AND active = 1 ORDER BY department_key', rows[0].id)
      : [];
    const actor = {
      id: rows[0].id, label: rows[0].label, version: rows[0].version, expiresAt: principal.expiresAt,
      scope: operations.get('case')?.scope, operations, departments: memberships.map((row) => row.department_key),
      businessRole: rows[0].role_key,
      responsibility: !!store.scopedProof && rows[0].role_key === 'kevin',
      offboarding: !store.responsibilities || !!rows[0].may_offboard, evidence: ['reopen', 'safety-disposition']
        .some((operation) => operations.get(operation)?.decision_evidence),
    };
    const directory = await store.all(`SELECT b.staff_ref AS id, b.role_label AS label,
      EXISTS(SELECT 1 FROM staff_assignable a WHERE a.staff_ref = b.staff_ref) AS available
      FROM staff_bindings b ORDER BY b.staff_ref LIMIT 101`);
    if (directory.length > 100) throw new StaffError(503, 'STAFF_DIRECTORY_LIMIT', 'The isolated staff directory limit was reached.');
    const names = new Map(directory.map((row) => [row.id, row]));
    const can = (candidate, operation, record) => candidate === actor && Date.now() < actor.expiresAt * 1000
      && operations.has(operation) && inScope(operations.get(operation), actor, record, operation);
    const requireAllowed = (candidate, operation, record) => {
      if (!can(candidate, operation, record)) throw new StaffError(403, 'STAFF_PERMISSION_DENIED', 'The current staff grant does not permit this operation.');
    };
    return {
      actor, can, requireAllowed,
      authorityEvidence(candidate, operation, record) {
        requireAllowed(candidate, operation, record);
        const evidence = operations.get(operation).decision_evidence;
        if (!evidence) throw new StaffError(403, 'AUTHORITY_EVIDENCE_REQUIRED', 'Verified decision authority is required for this action.');
        return evidence;
      },
      commandEvidence: (candidate, operation) => candidate === actor ? operations.get(operation)?.decision_evidence : null,
      decisionAllowed: (candidate, operation) => candidate === actor && !!operations.get(operation)?.decision_evidence,
      assignees: () => directory.filter(({ available }) => available).map(({ id, label }) => ({ id, label })),
      unavailable: (id) => !names.get(id)?.available,
      label: (id) => id ? names.get(id)?.label || 'Unavailable identity' : 'Unassigned',
    };
  }

  async function withGrants(binding) {
    return { ...binding, grants: await store.all(`SELECT operation,record_scope AS scope,state,version,decision_evidence AS decisionEvidence
      FROM staff_grants WHERE staff_ref = ? ORDER BY operation`, binding.id) };
  }

  async function review(auth, after = '', state = '') {
    auth.requireAllowed(auth.actor, 'identity-admin');
    if (state && !['PENDING', 'ACTIVE', 'REVOKED'].includes(state)) throw new StaffError(422, 'AUTHORIZATION_INPUT_INVALID', 'Choose an access status.');
    const bindings = await store.all(`${BINDING_FIELDS} WHERE staff_ref > ? AND (? = '' OR state = ?)
      ${store.responsibilities ? APPROVED_INDIVIDUAL : ''} ORDER BY staff_ref LIMIT 21`,
      after, state, state);
    const items = await Promise.all(bindings.slice(0, 20).map(withGrants));
    return { items, next: bindings.length > 20 ? items.at(-1).id : null };
  }

  async function history(auth, id) {
    auth.requireAllowed(auth.actor, 'identity-admin');
    return store.all(`SELECT e.event_id AS id, e.actor_ref AS actor, b.role_label AS actorLabel, e.target_version AS priorVersion,
      e.action, e.operation, e.evidence_ref AS evidence, e.reason, e.occurred_at AS at
      FROM staff_authorization_events e JOIN staff_bindings b ON b.staff_ref = e.actor_ref
      WHERE e.target_ref = ? ORDER BY e.rowid DESC LIMIT 40`, id);
  }

  async function details(auth, id) {
    auth.requireAllowed(auth.actor, 'identity-admin');
    const binding = await store.get(`${BINDING_FIELDS} WHERE staff_ref = ? ${store.responsibilities ? APPROVED_INDIVIDUAL : ''}`, id);
    if (!binding) throw new StaffError(404, 'WORKSPACE_RECORD_NOT_FOUND', 'This employee record is unavailable.');
    const responsibilities = store.responsibilities ? await store.get(`SELECT role_key AS roleReference,
      individual_account_evidence AS individualAccountEvidence FROM staff_individual_accounts WHERE staff_ref = ?`, id) : {};
    return { ...await withGrants(binding), ...responsibilities, events: await history(auth, id) };
  }

  async function administer(auth, target, body) {
    const { actor } = auth;
    auth.requireAllowed(actor, 'identity-admin');
    if (actor.id === target) throw new StaffError(403, 'SELF_ADMINISTRATION_DENIED', 'An identity administrator cannot approve or change their own grants.');
    const action = administrativeActions.get(body.action);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!action || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1 || !reason || reason.length > 500
      || Object.keys(body).some((key) => !['action', 'reason', 'expectedVersion', ...(action === 'REVOKE_GRANT' ? ['operation'] : [])].includes(key))
      || (action === 'REVOKE_GRANT' && (typeof body.operation !== 'string' || !body.operation || body.operation.length > 40))) {
      throw new StaffError(422, 'AUTHORIZATION_INPUT_INVALID', 'Select an available registry action and supply a reason.');
    }
    if (action !== 'APPROVE' && !actor.offboarding) throw new StaffError(403, 'STAFF_PERMISSION_DENIED', 'The offboarding role must manage removals.');
    if (store.responsibilities && action === 'APPROVE') {
      const unsuitable = await store.get(`SELECT 1 FROM staff_grants g JOIN staff_individual_accounts i ON i.staff_ref = g.staff_ref
        WHERE g.staff_ref = ? AND g.state = 'PROPOSED' AND NOT EXISTS (
          SELECT 1 FROM staff_role_permissions p WHERE p.role_key = i.role_key AND p.operation = g.operation AND p.record_scope = g.record_scope
        )`, target);
      if (unsuitable) throw new StaffError(422, 'AUTHORIZATION_INPUT_INVALID', 'The proposed grants exceed the approved role.');
    }
    const evidence = `approval_${randomUUID()}`;
    const now = clock();
    const writes = [[EVENT_INSERT, `auth_evt_${randomUUID()}`, actor.id, target, actor.version, body.expectedVersion, action,
      body.operation || null, evidence, reason, now, actor.expiresAt]];
    if (action === 'APPROVE') {
      writes.push([`UPDATE staff_bindings SET state = 'ACTIVE', approval_evidence = ?, version = version + 1 WHERE staff_ref = ?`, evidence, target]);
      writes.push([`UPDATE staff_grants SET state = 'ACTIVE', version = version + 1 WHERE staff_ref = ? AND state = 'PROPOSED'`, target]);
    } else if (action === 'REVOKE_GRANT') {
      writes.push([`UPDATE staff_grants SET state = 'REVOKED', version = version + 1 WHERE staff_ref = ? AND operation = ?`, target, body.operation]);
    } else {
      writes.push([`UPDATE staff_bindings SET state = 'REVOKED', version = version + 1 WHERE staff_ref = ?`, target]);
      writes.push([`UPDATE staff_grants SET state = 'REVOKED', version = version + 1 WHERE staff_ref = ? AND state <> 'REVOKED'`, target]);
    }
    await store.batch(writes);
    return { saved: true };
  }
  return { observe, forPrincipal, review, history, administer, details };
}

module.exports = { createIdentityRegistry };
