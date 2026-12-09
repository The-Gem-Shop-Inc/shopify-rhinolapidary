'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const preflight = require('../docs/qa/evidence/epic-l/b10e-hosted-notification-preflight.json');
const provisioned = require('../docs/qa/evidence/epic-l/b10e-hosted-notification-provisioning.json');
const roles = require('../data/epic-l-policy2-b10e-discord-audiences.json');
const baselinePolicy = require('../data/epic-l-policy2-b10d-notification-decisions.json');
const progress = require('../data/epic-l-policy2-b10e-progress.json');
const register = require('../data/epic-l-policy2-r3-engineering-progress.json');
const closure = require('../data/epic-l-policy2-b10b-progress.json');
const config = JSON.parse(fs.readFileSync('server/epic-l-policy2-staff/wrangler.b10d.jsonc', 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(require('../schemas/epic-l-policy2-r3-engineering-progress.schema.json'));
assert.ok(validate(register), JSON.stringify(validate.errors));
assert.deepEqual(register.continuations.find(({ batchId }) => batchId === progress.batchId), {
  itemId: 'R3-008', batchId: progress.batchId, engineeringStatus: progress.engineeringStatus,
  operationalStatus: 'BLOCKED', evidence: 'data/epic-l-policy2-b10e-progress.json',
});
assert.ok(fs.statSync(progress.implementation).isFile());
assert.equal(progress.hostedAcceptance, 'PENDING');
assert.equal(progress.operationalAuthorization, false);
assert.equal(progress.authenticatedCaseLinks, 'DEFERRED');
assert.equal(register.m1OperationallyReady, false);
assert.deepEqual(preflight.proofLimits, { discordPosts: 1, resendPosts: 3, cpuMs: 100, subrequests: 20, noticesPerInvocation: 1 });
assert.equal(preflight.accountId, config.account_id);
assert.equal(preflight.worker, config.name);
assert.equal(preflight.origin, config.vars.NOTIFICATION_ORIGIN);
assert.equal(preflight.workerAvailable, true);
assert.equal(preflight.databaseAvailable, true);
assert.equal(preflight.hostedMeasurements, null);
assert.equal(Object.values(preflight.actualProof).every((value) => value === 0), true);
assert.equal(provisioned.accountId, preflight.accountId);
assert.equal(provisioned.worker, preflight.worker);
assert.equal(provisioned.origin, preflight.origin);
assert.equal(provisioned.databaseName, preflight.database);
for (const key of ['databaseId','initialDeployment','initialVersion','callbackDeployment','callbackVersion']) {
  assert.match(provisioned[key], /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
}
assert.deepEqual(provisioned.migrationRange, ['0001','0012']);
assert.deepEqual(provisioned.schedules, []);
assert.equal(provisioned.previewsEnabled, false);
assert.equal(provisioned.dispatchEnabled, false);
assert.equal(Object.values(provisioned.databaseCountsBeforeSeed).every((value) => value === 0), true);
assert.equal(Object.values(provisioned.unavailableRouteStatuses).every((status) => status === 404), true);
assert.equal(provisioned.callbackUnsignedBeforeCredentials, 404);
assert.equal(provisioned.productionActivations, 0);
const correction = provisioned.audienceCorrection;
assert.equal(progress.audienceDecision, 'data/epic-l-policy2-b10e-discord-audiences.json');
assert.equal(correction.audienceRevision, roles.revision);
assert.equal(correction.policyRevision, baselinePolicy.revision);
assert.equal(roles.baseNotificationPolicyRevision, baselinePolicy.revision);
assert.deepEqual(roles.routeOverrides, { WARRANTY_DECISION: ['policy','delegator'] });
assert.equal(roles.operationalAuthorization, false);
assert.equal(roles.staffAuthorityGranted, false);
for (const key of ['callbackDeployment','callbackVersion']) {
  assert.match(correction[key], /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.notEqual(correction[key], provisioned[key]);
}
assert.deepEqual([correction.secretBindingsBefore,correction.secretBindingsAfter,correction.schedules], [[],[],[]]);
assert.equal(correction.previewsEnabled, false);
assert.equal(correction.databaseEmptyBeforeDeploy, true);
assert.deepEqual(correction.boundaryStatusCodes, Array(6).fill(404));
assert.equal(correction.discordPosts + correction.resendPosts, 0);
assert.equal(config.vars.NOTIFICATION_MODE, 'inactive');
assert.equal(config.workers_dev, false);
assert.equal(config.triggers, undefined);
assert.equal(config.preview_urls, false);
assert.equal(config.observability.enabled, false);
assert.equal(config.d1_databases, undefined);
assert.equal(closure.externalConnectivity, 'ACCEPTED_ONE_ACTUAL_DISCORD_MESSAGE');
console.log('B10E preflight, provisioned callback-only boundary and pending hosted acceptance validated.');
