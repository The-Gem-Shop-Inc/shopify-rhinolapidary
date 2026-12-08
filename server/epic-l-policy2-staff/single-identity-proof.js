'use strict';

const { randomUUID } = require('node:crypto');
const { StaffError } = require('./authorization');
const { proofAddressDigest } = require('./proof-enrollment');

const SINGLE_IDENTITY_MODE = 'hosted-synthetic-identity-proof';
const eligible = `SELECT p.staff_ref,p.case_reference,p.approval_evidence,p.expires_at
  FROM staff_single_identity_proof p WHERE p.singleton = 1 AND p.address_digest = ?
    AND p.expires_at > unixepoch() AND NOT EXISTS (SELECT 1 FROM staff_single_identity_proof_revocation r WHERE r.singleton = p.singleton)`;
const denied = () => new StaffError(403, 'STAFF_SINGLE_PROOF_DENIED', 'This identity has no current approval for the synthetic proof.');

function createSingleIdentityProof(store, key) {
  async function reservation(principal) {
    if (principal.type !== 'human') throw denied();
    const digest = proofAddressDigest(key, principal.email);
    const approved = await store.get(`${eligible} AND ? > unixepoch()`, digest, principal.expiresAt);
    if (!approved) throw denied();
    return { digest, approved };
  }

  async function status(principal) {
    const { digest, approved } = await reservation(principal);
    const own = await store.get('SELECT state,issuer,subject FROM staff_bindings WHERE staff_ref = ?', approved.staff_ref);
    if (!own) return null;
    if (own.state !== 'ACTIVE' || own.issuer !== principal.issuer || own.subject !== principal.subject) throw denied();
    const record = await store.get(`SELECT c.case_reference,c.state FROM (${eligible}) p
      JOIN private_support_cases c ON c.case_reference = p.case_reference JOIN staff_bindings b ON b.staff_ref = p.staff_ref
      WHERE b.state = 'ACTIVE' AND b.issuer = ? AND b.subject = ? AND ? > unixepoch()
        AND COALESCE(json_extract(c.record_json,'$.data.safetyHoldActive'),0) = 0`, digest, principal.issuer, principal.subject, principal.expiresAt);
    if (!record) throw denied();
    return record;
  }

  async function register(principal) {
    const current = await status(principal);
    if (current) return current;
    const { digest, approved } = await reservation(principal);
    const identityEvidence = 'identity_' + randomUUID();
    const now = new Date().toISOString();
    try {
      await store.batch([
        [`INSERT INTO staff_bindings (staff_ref,issuer,subject,principal_type,role_label,state,verification)
          SELECT p.staff_ref,?,?,'human','Single-identity synthetic proof','PENDING','UNVERIFIED'
          FROM (${eligible}) p WHERE ? > unixepoch()`, principal.issuer, principal.subject, digest, principal.expiresAt],
        [`INSERT INTO staff_authorization_events (event_id,actor_ref,target_ref,actor_version,target_version,action,operation,
          evidence_ref,reason,occurred_at,session_expires) VALUES (?,?,?,1,1,'IDENTITY_VERIFIED',NULL,?,?,?,?)`,
        'auth_evt_' + randomUUID(), approved.staff_ref, approved.staff_ref, identityEvidence,
        'Verified proof sign-in against the operator-approved reservation', now, principal.expiresAt],
        [`UPDATE staff_bindings SET state = 'ACTIVE',verification = 'VERIFIED',identity_evidence = ?,approval_evidence = ?,version = version + 1
          WHERE staff_ref = ? AND state = 'PENDING' AND version = 1`, identityEvidence, approved.approval_evidence, approved.staff_ref],
      ]);
    } catch (error) {
      const replay = await status(principal);
      if (!replay) throw error;
      return replay;
    }
    return status(principal);
  }
  return { status, register };
}

function renderSingleIdentityProof(record) {
  const intro = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + '<title>Rhino staff identity proof</title><main><h1>Rhino staff identity proof</h1>';
  if (!record) return intro + '<form method="post" action="/proof/register"><button>Verify my approved sign-in</button></form></main></html>';
  const safe = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, '');
  return intro + '<p>Your sign-in is verified and the approved read-only binding is active.</p><h2>Synthetic support request</h2>'
    + '<p>Reference ' + safe(record.case_reference) + '</p><p>Status ' + safe(record.state) + '</p></main></html>';
}

module.exports = { SINGLE_IDENTITY_MODE, createSingleIdentityProof, renderSingleIdentityProof };
