'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const readJson = (relative) => JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
const read = (batch) => readJson(`server/epic-l-policy2-intake/wrangler.${batch}.jsonc`);
const baseline = read('b08b3d');
const candidate = read('b08b3e');
const { limits, observability, ...proof } = candidate.env.proof;

assert.deepEqual(limits, { cpu_ms: 100, subrequests: 50 });
assert.deepEqual(observability, {
  ...baseline.env.proof.observability,
  traces: { enabled: true, head_sampling_rate: 0.05 },
});
assert.deepEqual({ ...candidate, env: { proof: { ...proof, observability: baseline.env.proof.observability } } }, baseline);
assert.equal(candidate.vars.SERVICE_ENABLED, 'false');
assert.equal(candidate.env.proof.preview_urls, false);
assert.equal(candidate.account_id, '5730081da21c60a5171a41dc792371cd');

const progress = readJson('data/epic-l-policy2-b08b3e-progress.json');
const { finalAcceptance: acceptance, correctedDeployment, boundaries } = progress;
assert.deepEqual(progress.remainingHostedChecks, []);
assert.equal(acceptance.status, 'ACCEPTED_HOSTED_SYNTHETIC_ONLY');
assert.equal(acceptance.engineeringDisposition, 'B08_COMPLETE_AUTHORIZED_SCOPE');
assert.equal(acceptance.operationalDisposition, 'BLOCKED');
assert.equal(acceptance.browser.authenticatedAssetSha256, correctedDeployment.uploadedAssetSha256);
assert.equal(progress.submissions.length, acceptance.acceptedPriorJourneys);

const checks = new Map(acceptance.browser.checks.map((entry) => [entry.check, entry]));
const expectedResponses = {
  invalidVerification: [403, 'TURNSTILE_REJECTED'],
  consumedToken: [403, 'TURNSTILE_EXPIRED_OR_REPLAYED'],
  missingCapability: [404, 'RECEIPT_NOT_FOUND'],
  foreignReceiptAccess: [404, 'RECEIPT_NOT_FOUND'],
  wrongAction: [403, 'TURNSTILE_ACTION_MISMATCH'],
  expiredToken: [403, 'TURNSTILE_EXPIRED_OR_REPLAYED'],
};
for (const [name, [status, code]] of Object.entries(expectedResponses)) {
  const response = checks.get(name);
  assert.deepEqual([response.status, response.code, response.receipt], [status, code, null]);
}
const outcome = acceptance.durableOutcome;
assert.equal(checks.get('widgetReset').observed, true);
for (const [name, pending] of [['freshSubmission', true], ['durableRetry', false]]) {
  const response = checks.get(name);
  assert.deepEqual([response.status, response.receipt, response.pending, response.stableIdentity, response.replacedToken],
    [202, outcome.receipt, pending, true, true]);
}
assert.deepEqual([checks.get('correctCapability').status, checks.get('correctCapability').receipt], [200, outcome.receipt]);
assert.deepEqual([outcome.receiptsForIdentity, outcome.registrationCommands, outcome.registrations, outcome.processingAttempts,
  outcome.guardedFinalizations, outcome.cases], [1, 1, 1, 1, 1, 0]);
const window = outcome.window;
assert.deepEqual([window.receipts, window.registrationCommands, window.otherCommands, window.registrations,
  window.supportCases, window.processingAttempts, window.auditEvents], [1, 1, 0, 1, 0, 1, 4]);
assert.deepEqual(outcome.auditEvents.map((event) => event.eventType).sort(), [
  'DOMAIN_PROCESSING_COMMITTED', 'DURABLE_RECEIPT_COMMITTED', 'RECORD_CREATED', 'REGISTRATION_IDENTITY_VERIFICATION_REQUIRED',
]);
assert.ok(outcome.auditEvents.every((event) => event.count === 1));
assert.deepEqual(outcome.appendOnlyGuards, ['private_events_no_delete', 'private_events_no_update']);
assert.equal(outcome.foreignTarget.capabilityRevoked, false);
assert.ok(Date.parse(outcome.foreignTarget.capabilityExpiresAt) > Date.parse(checks.get('foreignReceiptAccess').at));
assert.equal(outcome.productionAuthority, false);
assert.equal(outcome.customerActivationPermitted, false);
assert.equal(acceptance.provider.successfulRedemptions.length, 2);
assert.ok(acceptance.provider.successfulRedemptions.every(({ action, hostname }) =>
  action === 'private_registration' && hostname === proof.vars.EXPECTED_HOSTNAME));
assert.equal(acceptance.performance.buckets.reduce((sum, bucket) => sum + bucket.invocations, 0), acceptance.performance.invocationCount);
assert.equal(Math.max(...acceptance.performance.buckets.map((bucket) => bucket.cpuP99Ms)), acceptance.performance.highestReportedCpuMs);
assert.equal(acceptance.productionActivationCount, 0);
assert.equal(boundaries.productionActivations, 0);
assert.deepEqual(boundaries.readinessBlockers, readJson('data/epic-l-policy2-b08b3-progress.json').readinessBlockers);

const successor = readJson('data/epic-l-policy2-r3-engineering-progress.json');
const intake = successor.workItems.find(({ itemId }) => itemId === 'R3-006');
assert.equal(intake.engineeringStatus, progress.status);
assert.equal(intake.operationalStatus, acceptance.operationalDisposition);
assert.deepEqual(intake.operationalDependencies, ['R3-007']);
assert.ok(intake.relatedPbis.every((id) => Object.hasOwn(successor.pbiStatus, id)));
assert.equal(successor.m1OperationallyReady, false);
console.log('B08B-3E proof configuration, hosted synthetic acceptance evidence, and operational boundaries passed.');
