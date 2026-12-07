'use strict';

const { randomBytes } = require('node:crypto');

const ISOLATION = 'b09a-loopback-synthetic';
const STAFF = Object.freeze({
  dispatch: 'staff_syn_7d9012b5af', owner: 'staff_syn_397d615b7c', second: 'staff_syn_7bae06532f',
  kevin: 'staff_syn_b5cc792a19', fallback: 'staff_syn_219f4e1aa1', unverified: 'staff_syn_649ac410ee',
  revoked: 'staff_syn_40502fdc71',
});

const CASE_OPERATIONS = ['note', 'evidence', 'acknowledge', 'transition', 'safety-interrupt'];
const profiles = [
  [STAFF.dispatch, 'Queue coordinator', 'all', ['case', 'context', 'assign', 'registration', 'recovery', 'receipt', 'acknowledge']],
  [STAFF.owner, 'Case owner', 'assigned', ['case', 'context', 'receipt', 'restricted', ...CASE_OPERATIONS]],
  [STAFF.second, 'Second case owner', 'assigned', ['case', 'context', 'receipt', ...CASE_OPERATIONS]],
  [STAFF.kevin, 'Kevin authority fixture', 'all', ['case', 'context', 'receipt', 'restricted', 'registration', 'recovery', 'evidence', 'reopen', 'safety-disposition'], 'fixture_kev_19448c19'],
  [STAFF.fallback, 'Warehouse fallback', 'safety', ['case']],
  [STAFF.unverified, 'Authority evidence missing', 'all', ['case', 'reopen', 'safety-disposition']],
  [STAFF.revoked, 'Revoked fixture', 'all', ['case'], null, true],
].map(([id, label, scope, grants, evidence, revoked]) => Object.freeze({
  id, label, scope, grants: Object.freeze(grants), evidence, revoked: !!revoked,
}));

class StaffError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

function createStaffAuthorization(mode) {
  if (mode !== ISOLATION || process.env.NODE_ENV === 'production') {
    throw new StaffError(403, 'SYNTHETIC_ISOLATION_REQUIRED', 'This workspace requires loopback synthetic isolation.');
  }
  const subjects = new Map(profiles.map((profile) => [profile.id, profile]));
  const sessions = new Map();
  const bound = new WeakMap();
  function issue(subject, priorToken) {
    const identity = subjects.get(subject);
    if (!identity || identity.revoked) throw new StaffError(403, 'IDENTITY_DENIED', 'The synthetic identity is unknown or revoked.');
    sessions.delete(priorToken);
    const now = Date.now();
    for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
    if (sessions.size >= 128) throw new StaffError(429, 'SESSION_LIMIT', 'Sign out of another local session and retry.');
    const token = randomBytes(32).toString('base64url');
    sessions.set(token, { subject, expiresAt: now + 2 * 60 * 60 * 1000 });
    return token;
  }
  function authenticate(token) {
    const session = sessions.get(token);
    const identity = subjects.get(session?.subject);
    if (!identity || identity.revoked || session.expiresAt <= Date.now()) {
      sessions.delete(token);
      throw new StaffError(401, 'SESSION_REQUIRED', 'Choose an active synthetic staff identity.');
    }
    if (!session.principal) {
      session.principal = Object.freeze({ ...identity });
      bound.set(session.principal, token);
    }
    return session.principal;
  }
  function can(actor, operation, record) {
    const session = sessions.get(bound.get(actor));
    if (!session || session.expiresAt <= Date.now() || !actor.grants.includes(operation)) return false;
    if (!record) return true;
    if (actor.scope === 'all') return true;
    if (actor.scope === 'assigned') return record.data.assignedOwnerReference === actor.id;
    return actor.scope === 'safety' && record.data.safetyHoldActive === true;
  }
  function requireAllowed(actor, operation, record) {
    if (!can(actor, operation, record)) throw new StaffError(403, 'STAFF_PERMISSION_DENIED', 'The selected staff identity cannot perform this operation.');
  }
  function authorityEvidence(actor, operation, record) {
    requireAllowed(actor, operation, record);
    if (!actor.evidence) throw new StaffError(403, 'AUTHORITY_EVIDENCE_REQUIRED', 'A verified synthetic decision-authority binding is required.');
    return actor.evidence;
  }
  return {
    issue, authenticate, can, requireAllowed, authorityEvidence, revoke: (token) => sessions.delete(token),
    roster: () => profiles.filter((p) => !p.revoked).map(({ id, label }) => ({ id, label })),
    assignees: () => profiles.filter((p) => !p.revoked && p.grants.includes('transition')).map(({ id, label }) => ({ id, label })),
    label: (id) => subjects.get(id)?.label || 'Unassigned',
  };
}

module.exports = { createStaffAuthorization, ISOLATION, STAFF, StaffError, profiles: Object.freeze(profiles) };
