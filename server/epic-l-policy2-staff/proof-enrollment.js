'use strict';

const { createHmac, randomUUID } = require('node:crypto');
const { StaffError } = require('./authorization');
const { individuals, roleForProof, commitProofAdministratorApprovals } = require('./responsibilities');

const slots = 'staff_proof_enrollment_slots';
const bindings = 'staff_bindings';
const unavailable = () => new StaffError(403, 'STAFF_ENROLLMENT_DENIED', 'This sign-in is outside the approved proof enrollment.');

function proofAddressDigest(key, address) {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(key || '') || typeof address !== 'string'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) throw unavailable();
  return createHmac('sha256', Buffer.from(key, 'base64url'))
    .update('rhino-b09c2-testers\0' + address.trim().toLowerCase()).digest('hex');
}

function createProofEnrollment({ store, registry, key, clock = () => new Date().toISOString() }) {
  const nowEpoch = () => Math.floor(Date.parse(clock()) / 1000);

  async function locate(principal) {
    if (!store.scopedProof || principal?.type !== 'human' || principal.expiresAt <= nowEpoch()) throw unavailable();
    const slot = await store.get('SELECT * FROM ' + slots + ' WHERE address_digest = ? AND expires_at > unixepoch()',
      proofAddressDigest(key, principal.email));
    if (!slot) throw unavailable();
    const own = await store.get('SELECT * FROM ' + bindings + ' WHERE staff_ref = ?', slot.staff_ref);
    if (own && (own.issuer !== principal.issuer || own.subject !== principal.subject || own.state === 'REVOKED')) throw unavailable();
    const other = await store.get('SELECT s.staff_ref,s.expires_at,b.version,b.state,b.verification FROM ' + slots + ' s'
      + ' LEFT JOIN ' + bindings + ' b ON b.staff_ref = s.staff_ref WHERE s.role_key <> ? AND s.expires_at > unixepoch()', slot.role_key);
    return { slot, own, other };
  }

  async function status(principal) {
    const { own, other } = await locate(principal);
    if (own?.state === 'ACTIVE') return 'ACTIVE';
    if (!own || own.verification !== 'VERIFIED') return 'REGISTER';
    if (!other || other.verification !== 'VERIFIED' || other.state !== 'PENDING') return 'WAIT_FOR_TESTER';
    const consent = await store.get('SELECT 1 FROM staff_proof_enrollment_consents WHERE approver_ref = ? AND target_ref = ?'
      + ' AND approver_version = ? AND target_version = ? AND expires_at > unixepoch()', own.staff_ref, other.staff_ref, own.version, other.version);
    return consent ? 'WAIT_FOR_APPROVAL' : 'APPROVE';
  }

  async function register(principal) {
    const { slot, own } = await locate(principal);
    if (!own) {
      const alreadyEnrolled = () => store.get('SELECT staff_ref FROM staff_bindings WHERE issuer = ? AND subject = ?',
        principal.issuer, principal.subject);
      if (await alreadyEnrolled()) throw unavailable();
      const role = roleForProof(individuals.find((item) => item.id === slot.role_key), true);
      try {
        await store.batch([
          ['INSERT INTO staff_bindings (staff_ref,issuer,subject,principal_type,role_label,state,verification)'
            + " SELECT staff_ref,?,?,'human',?,'PENDING','UNVERIFIED' FROM " + slots
            + ' WHERE staff_ref = ? AND address_digest = ? AND expires_at > unixepoch()',
          principal.issuer, principal.subject, role.label, slot.staff_ref, slot.address_digest],
          ['INSERT INTO staff_individual_accounts VALUES (?,?,?,1)', slot.staff_ref, slot.role_key, slot.individual_evidence],
          ...Object.entries(role.grants).map(([operation, scope]) => [
            "INSERT INTO staff_grants (staff_ref,operation,record_scope,state) VALUES (?,?,?,'PROPOSED')", slot.staff_ref, operation, scope,
          ]),
        ]);
      } catch (error) {
        // A concurrent repeat is safe only for the exact previously recorded identity.
        if (!(await locate(principal)).own) {
          if (await alreadyEnrolled()) throw unavailable();
          throw error;
        }
      }
    }
    await registry.observe(principal);
    return status(principal);
  }

  async function approve(principal) {
    const { slot, own, other } = await locate(principal);
    if (own?.state === 'ACTIVE') return 'ACTIVE';
    if (own?.verification !== 'VERIFIED' || other?.state !== 'PENDING' || other.verification !== 'VERIFIED') throw unavailable();
    const expiresAt = Math.min(principal.expiresAt, slot.expires_at, other.expires_at, nowEpoch() + 1800);
    try {
      await store.batch([[
        'INSERT INTO staff_proof_enrollment_consents SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS ('
          + 'SELECT 1 FROM staff_proof_enrollment_consents WHERE approver_ref = ? AND target_ref = ?'
          + ' AND approver_version = ? AND target_version = ? AND expires_at > unixepoch())',
        'approval_' + randomUUID(), own.staff_ref, other.staff_ref, own.version, other.version, expiresAt, clock(),
        own.staff_ref, other.staff_ref, own.version, other.version,
      ]]);
    } catch (error) {
      if (await status(principal) === 'ACTIVE') return 'ACTIVE';
      if (String(error.message).includes('B09C2_CONSENT_DENIED')) throw unavailable();
      throw error;
    }
    const pair = await store.all('SELECT c.*,b.issuer,b.subject FROM staff_proof_enrollment_consents c '
      + 'JOIN staff_bindings b ON b.staff_ref = c.approver_ref AND b.version = c.approver_version '
      + 'JOIN staff_bindings t ON t.staff_ref = c.target_ref AND t.version = c.target_version '
      + 'JOIN ' + slots + ' a ON a.staff_ref = c.approver_ref JOIN ' + slots + ' s ON s.staff_ref = c.target_ref '
      + 'WHERE a.expires_at > unixepoch() AND s.expires_at > unixepoch() AND c.expires_at > unixepoch() ORDER BY c.approver_ref LIMIT 3');
    if (pair.length !== 2) return status(principal);
    try {
      await commitProofAdministratorApprovals({ store, clock, approvals: pair.map((item) => ({
        target: item.target_ref, evidence: item.evidence, actorVersion: item.approver_version, targetVersion: item.target_version,
        principal: { type: 'human', issuer: item.issuer, subject: item.subject, expiresAt: item.expires_at },
      })) });
    } catch (error) {
      if (await status(principal) !== 'ACTIVE') throw error;
    }
    return 'ACTIVE';
  }

  return { status, register, approve };
}

function renderEnrollment(stage) {
  const messages = {
    REGISTER: ['Enroll my approved sign-in', '/proof/register', 'Link your verified sign-in to your approved synthetic proof role.'],
    WAIT_FOR_TESTER: ['Check status', '/proof/enrollment', 'Your sign-in is recorded. Wait for the other approved tester to enroll.'],
    APPROVE: ['Approve the other tester', '/proof/approve', 'Confirm the other tester’s preapproved role. This approval does not approve your own access.'],
    WAIT_FOR_APPROVAL: ['Check approval status', '/proof/approve', 'Your approval is recorded. Wait for the other tester’s independent approval.'],
    ACTIVE: ['Open staff workspace', '/', 'Both independent approvals are complete.'],
  };
  const [button, path, detail] = messages[stage];
  const method = ['REGISTER', 'APPROVE', 'WAIT_FOR_APPROVAL'].includes(stage) ? 'post' : 'get';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Rhino staff proof enrollment</title><main><h1>Rhino staff proof enrollment</h1><p>' + detail
    + '</p><form method="' + method + '" action="' + path + '"><button type="submit">' + button + '</button></form></main></html>';
}

module.exports = { proofAddressDigest, createProofEnrollment, renderEnrollment };
