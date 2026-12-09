'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const policy = require('../data/epic-l-policy2-b10b-discord-templates.json');
const progress = require('../data/epic-l-policy2-b10b-progress.json');
const previous = require('../data/epic-l-policy2-b10a-notifications.json');
const support = require('../data/epic-l-policy2-support-safety-contract.json');
const register = require('../data/epic-l-policy2-r3-engineering-progress.json');
const schema = require('../schemas/epic-l-policy2-r3-engineering-progress.schema.json');
const b09Progress = require('../data/epic-l-policy2-b09c2-progress.json');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');
const { discordTemplate } = require('../server/epic-l-policy2-staff/discord-transport');

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(schema);
assert.ok(validate(register), JSON.stringify(validate.errors));
assert.deepEqual(READINESS_BLOCKERS, b09Progress.readinessBlockers);
assert.equal(b09Progress.workersDevContinuation.singleIdentityRetirement.mode, 'inactive');
assert.deepEqual(policy.activeHostedOrigins, []);
assert.deepEqual(policy.proof, { template: 'safety', messageClass: 'INCIDENT_ALERT', maximumPosts: 1, automaticRetry: false, internalLink: false });
assert.equal(previous.classes[policy.proof.messageClass].blocksCompletion, false);
for (const [kind, template] of Object.entries(policy.templates)) {
  assert.deepEqual(Object.keys(template).sort(), ['color','severity','title']);
  assert.ok(Number.isInteger(template.color) && template.color >= 0 && template.color <= 0xffffff);
  assert.match(template.title, /^[A-Za-z ]{1,50}$/);
  for (const severity of template.severity) assert.equal(discordTemplate(kind, {
    severity, caseReference: 'case_SYNTHETIC_EXAMPLE', state: 'SUBMITTED',
  }).embeds[0].title, template.title);
}
for (const state of support.stateMachine.states) {
  const payload = discordTemplate('safety', { caseReference: 'case_SYNTHETIC_EXAMPLE', severity: 'serious', state });
  assert.equal(typeof payload.embeds[0].fields[2].value, 'string');
}
for (const key of ['externalInfrastructureMutations','productionActivations']) assert.equal(progress[key], 0);
assert.equal(progress.externalConnectivity, 'ACCEPTED_ONE_ACTUAL_DISCORD_MESSAGE');
assert.equal(progress.hostedNotificationAcceptance, 'DEFERRED');
assert.equal(progress.cloudflareWebhookSecretConfigured, false);
const evidence = progress.connectivityEvidence;
assert.equal(evidence.caseReference, 'case_ndwv438hLB3wh7ajm5H5Cg');
assert.equal(evidence.channelId, '1506684202706403510');
assert.match(evidence.notificationReference, /^ntf_[0-9a-f-]{36}$/);
assert.match(evidence.attemptReference, /^ntfatt_[0-9a-f-]{36}$/);
assert.equal(evidence.source, 'DISCORD_ACTUAL');
assert.equal(evidence.observedVia, 'POST_RESPONSE');
assert.equal(evidence.templateRevision, policy.revision);
assert.equal(evidence.postReservations, policy.proof.maximumPosts);
assert.equal(evidence.actualProviderReceipts, 1);
assert.equal(progress.discordMessagesSent, evidence.actualProviderReceipts);
assert.equal(evidence.syntheticProviderReceipts, 0);
assert.equal(evidence.staffCommands, 0);
assert.ok(Date.parse(evidence.reservedAtUtc) < Date.parse(evidence.receiptAtUtc));
assert.equal(evidence.notificationState, 'DELIVERY_CONFIRMED');
assert.equal(evidence.caseState, 'SAFETY_HOLD');
assert.equal(evidence.customerWarningStatus, 'RECOVERY_REQUIRED');
assert.equal(evidence.customerWarningUnresolved, true);
assert.equal(evidence.customerAcknowledgementStatus, 'NOT_CREATED');
assert.equal(progress.customerEmailEnabled, false);
assert.equal(progress.operationalAuthorization, false);
assert.equal(progress.authenticatedCaseLink, 'DEFERRED_NO_ACTIVE_AUTHORIZED_STAFF_ORIGIN');
const successor = register.continuations.find(({ batchId }) => batchId === progress.batchId);
assert.equal(successor.engineeringStatus, 'DISCORD_CONNECTIVITY_ACCEPTED_AUTHENTICATED_LINK_AND_HOSTED_ACCEPTANCE_DEFERRED');
assert.equal(register.pbiStatus['L-PBI-016'], 'SYNTHETIC_DISCORD_CONNECTIVITY_ACCEPTED_CUSTOMER_EMAIL_AND_HOSTED_ACCEPTANCE_DEFERRED');
assert.equal(successor.operationalStatus, progress.operationalStatus['R3-008']);
for (const file of [progress.notificationMigration, progress.implementationRecord, progress.templateRegistry]) assert.ok(fs.statSync(file).isFile());
console.log('B10B templates, one-message policy, inactive production boundary, and successor evidence validated.');
