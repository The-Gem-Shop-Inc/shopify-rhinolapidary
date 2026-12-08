'use strict';

const { randomUUID } = require('node:crypto');
const policy = require('../../data/epic-l-policy2-b09c1-staff-responsibilities.json');
const scopedProofDecision = require('../../data/epic-l-policy2-b09c2-staff-authorization.json');
const { assignRoutedIntakeCase } = require('../epic-l-policy2-intake/domain-adapter');
const { StaffError } = require('./authorization');

const individuals = policy.roles.filter(({ principal }) => principal === 'individual');
const roles = new Map(policy.roles.map((role) => [role.id, role]));
const scopeLabel = (key) => roles.get(key)?.label || 'Assigned employee';
const revision = policy.decisionId;
const authorizationRevision = scopedProofDecision.decisionId;

function roleForProof(role, scopedProof) {
  return scopedProof ? { ...role, ...scopedProofDecision.roleChanges[role.id] } : role;
}

function evaluateRouting(key, approvedTargets, owner = null) {
  const route = policy.routes[key];
  if (!route) throw new Error('Unrecognized staff routing responsibility');
  // Only an exact, approved eligible match can become an automatic personal assignment.
  const eligible = (role) => {
    if (role === 'assigned_employee') return owner;
    const matches = approvedTargets.filter((row) => row.role === role);
    return matches.length === 1 ? matches[0] : null;
  };
  const primary = eligible(route.primary);
  // Department-owned work stays in its department when no approved employee is available.
  const fallback = route.fallbackNoticeOnly || route.department ? null : eligible(route.fallback);
  const target = primary || fallback;
  const department = route.department || (!primary && route.fallbackDepartment) || null;
  return {
    key, primary: route.primary, fallback: route.fallback, department,
    primaryDestination: roles.get(route.primary)?.destination || null,
    fallbackDestination: roles.get(route.fallback)?.destination || null,
    disposition: primary ? 'PRIMARY_ASSIGNED' : fallback ? 'FALLBACK_ASSIGNED' : department ? 'DEPARTMENT_QUEUE' : 'COORDINATION_QUEUE',
    target,
  };
}

function createRoutingIntent(db, clock = () => new Date().toISOString()) {
  return async (item) => {
    const intake = item.record.data.syntheticFacts.supportIntake;
    const key = item.record.data.safetyHoldActive || intake.safetyDisclosure === 'AMBIGUOUS_REVIEW_REQUIRED'
      ? 'SERIOUS_SAFETY' : intake.category;
    const { results } = await db.prepare(
      "SELECT i.staff_ref AS id,b.version,CASE WHEN i.role_key = 'warehouse_employee' THEN 'warehouse' ELSE i.role_key END AS role"
      + ' FROM staff_individual_accounts i JOIN staff_assignable a ON a.staff_ref = i.staff_ref JOIN staff_bindings b ON b.staff_ref = i.staff_ref'
      + " WHERE i.automatic_target = 1 AND (i.role_key <> 'warehouse_employee' OR EXISTS (SELECT 1 FROM staff_department_members d"
      + " WHERE d.staff_ref = i.staff_ref AND d.department_key = 'warehouse' AND d.active = 1))"
    ).all();
    const intent = evaluateRouting(key, results);
    if (intent.target) {
      assignRoutedIntakeCase(item, intent.target.id, 'routing_' + randomUUID(), clock);
    }
    return [
      db.prepare('INSERT INTO staff_case_routing_intents (case_reference,policy_revision,route_key,primary_role,fallback_role,'
        + 'primary_destination,fallback_destination,department_key,disposition,initial_assignee,assignee_version,recorded_at)'
        + ' VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(item.targetReference, revision, intent.key, intent.primary, intent.fallback, intent.primaryDestination,
          intent.fallbackDestination, intent.department, intent.disposition, intent.target?.id || null, intent.target?.version || null, clock()),
      db.prepare("INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json)"
        + " SELECT ?,receipt_id,case_reference,'STAFF_INITIAL_ROUTING',?,? FROM private_support_cases WHERE case_reference = ?")
        .bind('evt_' + randomUUID(), clock(), JSON.stringify({ disposition: intent.disposition, department: intent.department }), item.targetReference),
    ];
  };
}

// This ceremony is called by isolated fixture setup, never by a Worker route.
// The approved operator controls the scoped database and the pinned assertion verifier.
async function commitProofAdministratorApprovals({ store, approvals, clock = () => new Date().toISOString() }) {
  const invalid = () => new StaffError(403, 'ADMIN_PROOF_APPROVAL_INVALID', 'Two independent verified approvals are required.');
  if (!store.responsibilities || !Array.isArray(approvals) || approvals.length !== 2
    || new Set(approvals.map(({ target }) => target)).size !== 2
    || new Set(approvals.map(({ evidence }) => evidence)).size !== 2) throw invalid();
  const writes = [];
  const activations = [];
  for (const { principal, target, evidence, actorVersion, targetVersion } of approvals) {
    if (!/^approval_[A-Za-z0-9_-]{12,100}$/.test(evidence || '')) throw invalid();
    if (principal?.type !== 'human') throw invalid();
    const actor = await store.get('SELECT b.staff_ref,b.version FROM staff_bindings b JOIN staff_individual_accounts i ON i.staff_ref = b.staff_ref'
      + ' WHERE b.issuer = ? AND b.subject = ?', principal.issuer, principal.subject);
    const recipient = await store.get('SELECT b.version,i.role_key FROM staff_bindings b JOIN staff_individual_accounts i ON i.staff_ref = b.staff_ref'
      + ' WHERE b.staff_ref = ?', target);
    if (!actor || !recipient || actor.staff_ref === target || !approvals.some((item) => item.target === actor.staff_ref)) throw invalid();
    if ((actorVersion !== undefined && actor.version !== actorVersion)
      || (targetVersion !== undefined && recipient.version !== targetVersion)) throw invalid();
    writes.push(['INSERT INTO staff_administrator_approvals VALUES (?,?,?,?,?,?,?,?)',
      target, recipient.role_key, actor.staff_ref, recipient.version, actor.version, evidence, principal.expiresAt, clock()]);
    activations.push(
      ['INSERT INTO staff_authorization_events (event_id,actor_ref,target_ref,actor_version,target_version,action,operation,evidence_ref,reason,occurred_at,session_expires)'
        + " VALUES (?,?,?,?,?,'BOOTSTRAP','identity-admin',?,'Independent proof administrator approval',?,?)",
      'auth_evt_' + randomUUID(), actor.staff_ref, target, actor.version, recipient.version, evidence, clock(), principal.expiresAt],
      ["UPDATE staff_bindings SET state = 'ACTIVE',approval_evidence = ?,version = version + 1 WHERE staff_ref = ?", evidence, target],
      ["UPDATE staff_grants SET state = 'ACTIVE',version = version + 1 WHERE staff_ref = ? AND state = 'PROPOSED'", target],
    );
  }
  await store.batch([...writes, ...activations]);
}

async function approveProofAdministrators({ store, verify, approvals, clock }) {
  const verified = Array.isArray(approvals) ? await Promise.all(approvals.map(async (item) => ({
    ...item, principal: await verify(item.assertion),
  }))) : null;
  return commitProofAdministratorApprovals({ store, approvals: verified, clock });
}

module.exports = {
  policy, revision, scopedProofDecision, authorizationRevision, roleForProof, individuals, scopeLabel,
  evaluateRouting, createRoutingIntent, approveProofAdministrators, commitProofAdministratorApprovals,
};
