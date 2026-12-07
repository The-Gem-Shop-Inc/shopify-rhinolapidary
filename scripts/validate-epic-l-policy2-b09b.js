'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const Ajv = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.resolve(root, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const progressFile = 'data/epic-l-policy2-b09b-progress.json';
const progress = json(progressFile);
const register = json('data/epic-l-policy2-r3-engineering-progress.json');
const audit = json(progress.identity.historicalAudit);
const previousProof = json('data/epic-l-policy2-b08b3e-progress.json');
const validator = new Ajv({ allErrors: true, strict: false });
validator.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = validator.compile(json('schemas/epic-l-policy2-r3-engineering-progress.schema.json'));

assert.ok(validate(register), JSON.stringify(validate.errors));
assert.equal(register.m1OperationallyReady, false);
assert.deepEqual(progress.readinessBlockers, READINESS_BLOCKERS);
assert.equal(progress.publishedProductScope, 31);
assert.equal(progress.status, 'LOCAL_D1_SYNTHETIC_ENGINEERING_COMPLETE');
assert.deepEqual(register.continuations.filter(({ batchId }) => batchId === progress.batchId)
  .map(({ itemId, operationalStatus, evidence }) => [itemId, operationalStatus, evidence]), [
  ['R3-006', progress.r3['R3-006'], progressFile], ['R3-007', progress.r3['R3-007'], progressFile],
]);
assert.equal(progress.identity.liveStaffVerification, 'UNVERIFIED');
assert.equal(audit.operationalStatus, 'BLOCKED_EXTERNAL');
assert.equal(previousProof.correctedDeployment.versionId, '0e600400-f1fb-4aec-a650-75f0c0227165');
assert.equal(previousProof.correctedDeployment.deploymentId, 'f68f0f62-d92e-46fb-956f-84b4367b92ad');
for (const field of ['productionReady', 'historicalDecisionReceiptChanged', 'historicalBacklogChanged', 'b08HostedProofChanged']) {
  assert.equal(progress[field], false);
}
for (const value of [progress.identity.verifiedOperationalBindings, progress.identity.operationalGrants,
  progress.externalMutations, progress.newResources, progress.productionActivations]) assert.equal(value, 0);

const candidate = json(progress.acceptance.configuration);
assert.equal(candidate.workers_dev, false);
assert.equal(candidate.preview_urls, false);
assert.equal(candidate.assets.run_worker_first, true);
assert.deepEqual(candidate.vars, { STAFF_MODE: 'inactive', STAFF_ISSUER: '', STAFF_AUDIENCE: '', STAFF_ORIGIN: '' });
assert.deepEqual(candidate.d1_databases, [{
  binding: 'STAFF_DB', database_name: 'rhino-policy2-staff-unbound', database_id: '00000000-0000-0000-0000-000000000000',
}]);
for (const field of ['account_id', 'routes', 'route', 'env', 'queues', 'triggers', 'secrets']) assert.equal(candidate[field], undefined);

const migration = read(progress.storage.migration);
for (const guard of ['staff_command_commit_guard', 'staff_auth_admin_guard', 'staff_auth_event_no_update', 'staff_auth_event_no_delete',
  'staff_identity_observation_guard', 'staff_grant_changed', 'staff_assignable']) assert.ok(migration.includes(guard), guard);
assert.doesNotMatch(read('server/epic-l-policy2-staff/d1-administration.js'), /\b(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT)\b/);
for (const file of [progress.acceptance.integrationSuite, progress.acceptance.browserSuite, progress.acceptance.nextProposal]) assert.ok(read(file).length);
console.log('B09B successor, local evidence, migration guards and inactive candidate passed.');
