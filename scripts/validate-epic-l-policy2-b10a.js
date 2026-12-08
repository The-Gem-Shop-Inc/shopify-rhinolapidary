'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');
const policy = require('../data/epic-l-policy2-b10a-notifications.json');
const progress = require('../data/epic-l-policy2-b10a-progress.json');
const b09 = require('../data/epic-l-policy2-b09c2-progress.json');
const roles = require('../data/epic-l-policy2-b09c1-staff-responsibilities.json');
const register = require('../data/epic-l-policy2-r3-engineering-progress.json');
const schema = require('../schemas/epic-l-policy2-r3-engineering-progress.schema.json');
const { ACK, WARNING } = require('../server/epic-l-policy2-staff/notification-processing');

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(schema);
assert.ok(validate(register), JSON.stringify(validate.errors));
assert.deepEqual(b09.readinessBlockers, READINESS_BLOCKERS);
assert.equal(b09.workersDevContinuation.hostedStatus, 'HOSTED_SINGLE_IDENTITY_PROOF_COMPLETE');
assert.equal(progress.b09Closure.effectiveMfa, 'PRODUCT_OWNER_CONFIRMED_API_VERIFICATION_UNAVAILABLE');
assert.equal(b09.workersDevContinuation.singleIdentityAcceptance.sameSessionDenial, 'STAFF_SINGLE_PROOF_DENIED');
assert.equal(b09.workersDevContinuation.singleIdentityRetirement.mode, 'inactive');
assert.equal(b09.workersDevContinuation.singleIdentityRetirement.rosterMatchingSecretPresent, false);
assert.equal(progress.b09Closure.operationalStaffGrants, 0);
for (const field of ['externalInfrastructureMutations','externalNotifications','productionActivations','newExpenditureUsd']) assert.equal(progress[field], 0);

assert.equal(policy.externalDelivery, false);
assert.equal(policy.contentApproval, 'SYNTHETIC_FIXTURES_ONLY');
assert.deepEqual(policy.retry, { maximumAttempts: 3, backoffSeconds: [15, 30], leaseSeconds: 30 });
assert.deepEqual(policy.recovery.automaticRetry, ['TEMPORARY_REJECTION','RATE_LIMITED']);
assert.deepEqual([policy.recovery.primary, policy.recovery.fallback], roles.decisions.failedContact);
assert.equal(policy.recovery.explicitGrantRequired, true);
for (const id of [ACK, WARNING]) {
  assert.equal(policy.classes[id].evidence, 'DELIVERY_CONFIRMED');
  assert.equal(policy.classes[id].blocksCompletion, true);
}
assert.equal(policy.classes[WARNING].safetyWarning, true);
assert.equal(policy.classes.INCIDENT_ALERT.primary, roles.routes.SERIOUS_SAFETY.primary);
assert.equal(policy.classes.INCIDENT_ALERT.fallback, roles.destinations.find(({ department }) => department === roles.routes.SERIOUS_SAFETY.fallback).id);
assert.equal(policy.classes.INCIDENT_ALERT.blocksCompletion, false);
const stage = register.continuations.find(({ batchId }) => batchId === progress.batchId);
assert.equal(stage.itemId, 'R3-008');
assert.equal(stage.operationalStatus, progress.operationalStatus['R3-008']);
for (const file of [progress.notificationMigration, progress.implementationRecord]) assert.ok(fs.statSync(file).isFile());
console.log('B10A contract, operational boundaries, B09 closure evidence, and progress schema passed.');
