'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const Ajv = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.join(root, file));
const json = (file) => JSON.parse(read(file));
const audit = json('data/epic-l-policy2-b09a-staff-audit.json');
const progress = json('data/epic-l-policy2-b09a-progress.json');
const accepted = json('data/epic-l-policy2-b08b3e-progress.json');
const successor = json('data/epic-l-policy2-r3-engineering-progress.json');
const registrySchema = json('schemas/epic-l-policy2-r3-engineering-progress.schema.json');
const ajv = new Ajv({ allErrors: true, strict: false });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const verifyRegistry = ajv.compile(registrySchema);
assert.ok(verifyRegistry(successor), JSON.stringify(verifyRegistry.errors));

assert.deepEqual(progress.readinessBlockers, READINESS_BLOCKERS);
assert.equal(progress.publishedProductScope, 31);
assert.equal(progress.workspace.syntheticOnly, true);
assert.equal(progress.operationalStatus, 'BLOCKED');
assert.equal(progress.identityAudit.status, 'BLOCKED_EXTERNAL');
assert.equal(progress.identityAudit.verifiedOperationalStaffBindings, 0);
assert.equal(progress.identityAudit.grantedOperationalPermissions, 0);
for (const field of ['historicalDecisionReceiptChanged', 'historicalBacklogChanged', 'b08HostedProofChanged']) assert.equal(progress[field], false);
assert.equal(progress.externalMutations, 0);
assert.equal(progress.productionActivations, 0);
assert.equal(accepted.status, 'HOSTED_SYNTHETIC_ACCEPTANCE_COMPLETE');
assert.equal(accepted.correctedDeployment.versionId, '0e600400-f1fb-4aec-a650-75f0c0227165');
assert.equal(accepted.correctedDeployment.deploymentId, 'f68f0f62-d92e-46fb-956f-84b4367b92ad');

assert.equal(audit.operationalStatus, 'BLOCKED_EXTERNAL');
assert.equal(audit.operationalStaffGrants, 0);
assert.equal(audit.externalMutations, 0);
assert.equal(audit.permissions.length, 9);
assert.ok(audit.permissions.every((entry) => entry.observedHumanPrivileges === 'UNVERIFIED'));
assert.equal(new Set(audit.identities.map(({ reference }) => reference)).size, 10);
for (const identity of audit.identities) {
  assert.match(identity.reference, /^principal_[0-9a-f]{12}$/);
  assert.deepEqual(identity.grantedWorkspaceOperations, []);
  assert.ok(identity.excludedOperations.length && identity.fallback && identity.approvalOwner && identity.offboarding);
}
assert.deepEqual(successor.continuations.filter(({ batchId }) => batchId === 'EPIC-L-POLICY2-B09A')
  .map(({ itemId, operationalStatus }) => [itemId, operationalStatus]), [
  ['R3-006', 'BLOCKED'], ['R3-007', 'BLOCKED_EXTERNAL'],
]);
assert.equal(successor.m1OperationallyReady, false);
assert.equal(successor.historicalBacklogModified, false);
assert.ok(read(progress.workspace.staffMigration).includes('staff_commands_no_update'));
assert.ok(read(progress.workspace.staffMigration).includes('private_cases_staff_projection_guard'));
assert.equal(json('package.json').scripts['demo:epic-l-policy2-b09a'], 'node server/epic-l-policy2-staff/server.js --synthetic');

for (const manifest of ['data/epic-l-policy2-b06-preserved-paths.json', 'data/epic-l-policy2-b08b3c-unrelated-paths.json']) {
  const records = json(manifest).paths;
  assert.equal(records.length, 39);
  for (const record of records) assert.equal(createHash('sha256').update(read(record.path)).digest('hex').toUpperCase(), record.sha256, record.path);
}

console.log('B09A evidence and successor schema passed. Operational staff grants and production activations are zero.');
