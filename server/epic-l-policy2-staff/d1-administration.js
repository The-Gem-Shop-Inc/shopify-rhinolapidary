'use strict';

const { StaffError } = require('./authorization');

const COMMAND_COLUMNS = 'command_id,case_reference,actor_reference,fingerprint,expected_version,committed_version,operation,committed_at';

function databaseError(error) {
  const message = String(error?.message || '');
  if (message.includes('B09B_AUTHORIZATION_CHANGED')) return new StaffError(403, 'AUTHORIZATION_CHANGED', 'Staff authority changed before this operation could commit.');
  if (message.includes('B09B_CASE_CHANGED')) return new StaffError(409, 'RECORD_VERSION_CONFLICT', 'This case changed before the action could be saved.');
  if (message.includes('B09B_ASSIGNEE_CHANGED')) return new StaffError(409, 'ASSIGNEE_UNAVAILABLE', 'The replacement staff identity is no longer eligible.');
  if (message.includes('B09B_BINDING_CHANGED')) return new StaffError(409, 'BINDING_CHANGED', 'The identity or grant changed. Reload the registry.');
  if (message.includes('B09C_LAST_ADMIN')) return new StaffError(409, 'LAST_ADMINISTRATOR', 'Keep at least one active access administrator.');
  if (message.includes('B09C_BOOTSTRAP_INVALID')) return new StaffError(403, 'ADMIN_PROOF_APPROVAL_INVALID', 'The independent proof approvals were not accepted.');
  if (message.includes('B09C2_REVIEW_ALREADY_OPEN')) return new StaffError(409, 'REOPENING_REVIEW_PENDING', 'This case already has a current reopening review.');
  if (message.includes('B09C2_REVIEW_DENIED')) return new StaffError(403, 'REOPENING_REVIEW_DENIED', 'The reopening review is outside the approved scope.');
  return error;
}

function createD1StaffStore(db, executeBatch = (statements) => db.batch(statements), responsibilities = false, scopedProof = false) {
  const bind = (query, ...params) => db.prepare(query).bind(...params);
  async function batch(writes) {
    try {
      return await executeBatch(writes.map(([query, ...params]) => bind(query, ...params)));
    } catch (error) {
      throw databaseError(error);
    }
  }
  return {
    persistentIdentity: true,
    responsibilities,
    scopedProof,
    get: (query, ...params) => bind(query, ...params).first(),
    all: async (query, ...params) => (await bind(query, ...params).all()).results,
    batch,
    async commit({ command, updates, actor, operation, assignee }) {
      const grant = actor.operations.get(operation);
      await batch([[
        `INSERT INTO staff_commands (${COMMAND_COLUMNS},binding_version,grant_version,session_expires,assignee_reference,authority_evidence)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ...command, actor.version, grant.version, actor.expiresAt, assignee, grant.decision_evidence,
      ], ...updates]);
    },
  };
}

module.exports = { createD1StaffStore };
