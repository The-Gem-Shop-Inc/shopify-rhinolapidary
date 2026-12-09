'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const preflight = require('../docs/qa/evidence/epic-l/b10e-hosted-notification-preflight.json');
const provisioned = require('../docs/qa/evidence/epic-l/b10e-hosted-notification-provisioning.json');
const hosted = require('../docs/qa/evidence/epic-l/b10e-hosted-provider-acceptance.json');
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
assert.equal(progress.hostedAcceptance, 'ACCEPTED');
assert.equal(progress.hostedExecutionEvidence, 'docs/qa/evidence/epic-l/b10e-hosted-provider-acceptance.json');
assert.equal(progress.dispatch, 'SUSPENDED_SCHEDULE_REMOVED');
assert.equal(progress.callbackRetirement, 'COMPLETE');
const retired = JSON.parse(fs.readFileSync(progress.retirementEvidence, 'utf8'));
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
assert.equal(hosted.accountId, provisioned.accountId);
assert.equal(hosted.worker, provisioned.worker);
assert.equal(hosted.databaseId, provisioned.databaseId);
assert.equal(hosted.previousCallbackDeployment, correction.callbackDeployment);
assert.equal(hosted.previousCallbackVersion, correction.callbackVersion);
assert.notEqual(hosted.dispatchDeployment, hosted.previousCallbackDeployment);
assert.equal(hosted.audienceRevision, roles.revision);
assert.equal(hosted.policyRevision, baselinePolicy.revision);
assert.match(hosted.routingConfigSha256, /^[a-f0-9]{64}$/);
assert.match(hosted.seedSha256, /^[a-f0-9]{64}$/);
assert.equal(hosted.seedImport.imports, 1);
assert.equal(hosted.seedImport.permits, 4);
assert.equal(hosted.seedImport.attemptsBeforeActivation, 0);
assert.equal(hosted.seedImport.staffBindings, 0);
assert.equal(hosted.seedImport.suspendedBeforeActivation, true);
assert.deepEqual(hosted.boundaryChecks, { home: 404, callbackGet: 404, dispatch: 404, staff: 404, callbackQuery: 404,
  unsignedCallback: 401, invalidCallbackSignature: 401, oversizedCallback: 413, wrongCallbackMediaType: 415 });
assert.equal(hosted.limits.discordPosts, 1);
assert.equal(hosted.limits.resendPosts, 3);
assert.equal(hosted.productionActivations, 0);
assert.equal(hosted.outcome, 'HOSTED_SYNTHETIC_PROVIDER_ACCEPTANCE_COMPLETE');
assert.deepEqual(hosted.dispatch, { suspended: true, consumedPermits: 4, unauthorizedClaims: 0, repeatClaims: 0 });
assert.deepEqual(hosted.operations, { discordPosts: 1, resendPosts: 3, discordMetadataGets: 1, signedResendCallbacks: 7 });
assert.deepEqual(hosted.schedule.remaining, []);
assert.ok(Date.parse(hosted.schedule.suspendedAt) <= Date.parse(hosted.schedule.removedAt));
assert.ok(Date.parse(hosted.schedule.removedAt) < Date.parse(hosted.authorizationExpiresAt));
assert.equal(hosted.attempts.length, 4);
assert.equal(new Set(hosted.attempts.map(({ attempt_id }) => attempt_id)).size, 4);
assert.equal(new Set(hosted.attempts.map(({ case_reference }) => case_reference)).size, 4);
for (const attempt of hosted.attempts) {
  assert.equal(attempt.attempt_count, 1);
  assert.equal(hosted.history.filter(({ action, attempt_id }) => action === 'CLAIM' && attempt_id === attempt.attempt_id).length, 1);
}
const [discord] = hosted.attempts.filter(({ permit_channel }) => permit_channel === 'DISCORD');
assert.equal(discord.discord_role_reference, roles.hostedIncidentAudience);
assert.equal(discord.discord_channel_id, '1506684202706403510');
assert.equal(discord.notification_state, 'DELIVERY_CONFIRMED');
assert.match(discord.discord_message_id, /^[1-9][0-9]{16,19}$/);
assert.ok(hosted.deliveryEvidence.some((receipt) => receipt.attempt_id === discord.attempt_id
  && receipt.message_id === discord.discord_message_id && receipt.channel_id === discord.discord_channel_id
  && receipt.source === 'B10D_DISCORD_HOSTED_SYNTHETIC' && receipt.outcome === 'ACCEPTED'));
assert.equal(hosted.callbacks.length, 7);
assert.equal(new Set(hosted.callbacks.map(({ event_id }) => event_id)).size, 7);
const outcomes = { delivered: ['DELIVERED','SENT'], bounced: ['BOUNCED','SENT'], complained: ['COMPLAINED','DELIVERED','SENT'] };
for (const [scenario, kinds] of Object.entries(outcomes)) {
  const attempt = hosted.attempts.find(({ permit_channel, test_outcome }) => permit_channel === 'RESEND' && test_outcome === scenario);
  assert.equal(attempt.resend_link_source, 'SEND_RESPONSE');
  assert.equal(attempt.notification_state, scenario === 'delivered' ? 'DELIVERY_CONFIRMED' : 'RECOVERY_REQUIRED');
  const callbacks = hosted.callbacks.filter(({ notification_id }) => notification_id === attempt.notification_id);
  assert.deepEqual(callbacks.map(({ kind }) => kind).sort(), kinds);
  assert.ok(callbacks.every(({ attempt_id, provider_id }) => attempt_id === attempt.attempt_id && provider_id === attempt.resend_message_id));
}
assert.equal(hosted.safety.caseState, 'SAFETY_HOLD');
assert.equal(hosted.safety.customerWarningEvidenceCount, 0);
assert.equal(hosted.safety.staffBindings, 0);
assert.equal(hosted.safety.warnings.length, 1);
assert.equal(hosted.safety.warnings[0].case_reference, discord.case_reference);
assert.equal(hosted.safety.warnings[0].state, 'PENDING');
assert.equal(hosted.safety.warnings[0].attempt_count, 0);
assert.equal(hosted.measurements.totalWorkerInvocations, 11);
assert.equal(hosted.measurements.outboundWorkerSubrequests, 5);
assert.equal(hosted.measurements.invocations.filter(({ kind, status }) => kind === 'callback' && status === 200).length, 7);
assert.equal(hosted.measurements.invocations.filter(({ kind }) => kind === 'scheduled').length, 4);
assert.ok(hosted.measurements.invocations.every(({ cpuMs, wallMs, outcome }) =>
  Number.isFinite(cpuMs) && cpuMs <= hosted.limits.cpuMs && wallMs > 0 && outcome === 'ok'));
assert.equal(hosted.measurements.spending.newSubscriptionChanges, 0);
assert.equal(hosted.retirement.callbackActive, true);
assert.equal(hosted.retirement.scheduleActive, false);
assert.equal(hosted.retirement.unsignedCallbackStatus, 401);
assert.equal(hosted.retirement.dispatchRouteStatus, 404);
assert.equal(hosted.retirement.hrdeProviderWebhookRevoked, false);
assert.equal(hosted.retirement.resendCorrelationConflicts, 0);
assert.deepEqual(hosted.retirement.removedWorkerBindings, ['RESEND_API_KEY','RHINO_DISCORD_WEBHOOK_URL']);
assert.deepEqual(hosted.retirement.retainedWorkerBindings, ['NOTIFICATION_ROUTING_CONFIG','RESEND_CORRELATION_KEY','RESEND_WEBHOOK_SECRET']);
assert.equal(retired.previousDeployment, hosted.retirement.deployment);
assert.equal(retired.previousVersion, hosted.retirement.version);
assert.notEqual(retired.deployment, retired.previousDeployment);
assert.equal(retired.databaseId, hosted.databaseId);
assert.equal(retired.worker, hosted.worker);
assert.equal(retired.resendRetirementSource, 'PRODUCT_OWNER_ATTESTATION');
assert.deepEqual(retired.provider, { retriesPending: false, dedicatedWebhookRetired: true, dedicatedKeyRevoked: true });
assert.deepEqual(retired.observedLedger, { suspended: 1, claims: 4, verified_events: 7, correlation_conflicts: 0,
  discord_receipts: 1, resend_receipts: 3, warning_evidence: 0 });
assert.deepEqual([retired.workerMode, retired.callbackHttpStatus], ['inactive',404]);
assert.deepEqual([retired.schedules, retired.secretBindings], [[],[]]);
assert.ok(!retired.workersDevEnabled && !retired.previewsEnabled && !retired.databaseBoundToWorker);
assert.equal(retired.additionalProviderSends + retired.productionActivations, 0);
assert.equal(config.vars.NOTIFICATION_MODE, 'inactive');
assert.equal(config.workers_dev, false);
assert.equal(config.triggers, undefined);
assert.equal(config.preview_urls, false);
assert.equal(config.observability.enabled, false);
assert.equal(config.d1_databases, undefined);
assert.equal(closure.externalConnectivity, 'ACCEPTED_ONE_ACTUAL_DISCORD_MESSAGE');
console.log('B10E hosted provider acceptance, safety restrictions and dispatch retirement validated.');
