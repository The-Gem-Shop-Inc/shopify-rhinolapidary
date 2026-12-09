'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const policy = require('../data/epic-l-policy2-b10c-notification-channels.json');
const progress = require('../data/epic-l-policy2-b10c-progress.json');
const responsibilities = require('../data/epic-l-policy2-b09c1-staff-responsibilities.json');
const register = require('../data/epic-l-policy2-r3-engineering-progress.json');
const b10b = require('../data/epic-l-policy2-b10b-progress.json');
const b09 = require('../data/epic-l-policy2-b09c2-progress.json');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(require('../schemas/epic-l-policy2-r3-engineering-progress.schema.json'));
assert.ok(validate(register), JSON.stringify(validate.errors));
for (const route of ['TECHNICAL_GUIDANCE','PARTS_QUESTION','WARRANTY_DECISION','SHIPPING_CLAIM','SERIOUS_SAFETY']) {
  assert.deepEqual(policy.routes[route], [responsibilities.routes[route].primary, responsibilities.routes[route].fallback]);
}
assert.deepEqual(policy.routes.NOTIFICATION_RECOVERY, [responsibilities.routes.CONTACT_FAILURE.fallback]);
assert.equal(policy.preferredStaffTransport, 'DISCORD');
assert.equal(policy.customerTransport, 'TRANSACTIONAL_EMAIL');
assert.equal(policy.warehouseMailbox, 'POTENTIAL_EMERGENCY_FALLBACK_PENDING_DECISION');
assert.equal(policy.operationalAuthorization, false);
assert.equal(progress.operationalAuthorization, false);
assert.equal(b10b.externalConnectivity, 'ACCEPTED_ONE_ACTUAL_DISCORD_MESSAGE');
assert.equal(b10b.discordMessagesSent, 1);
assert.equal(b10b.authenticatedCaseLink, 'DEFERRED_NO_ACTIVE_AUTHORIZED_STAFF_ORIGIN');
assert.equal(b10b.cloudflareWebhookSecretConfigured, false);
assert.deepEqual(b09.readinessBlockers, READINESS_BLOCKERS);
assert.equal(b09.workersDevContinuation.singleIdentityRetirement.mode, 'inactive');
for (const counter of ['externalMessages','infrastructureMutations','productionActivations']) assert.equal(progress[counter], 0);
const successor = register.continuations.find(({ batchId }) => batchId === progress.batchId);
assert.equal(successor.engineeringStatus, progress.engineeringStatus);
assert.equal(successor.operationalStatus, 'BLOCKED');
assert.equal(register.m1OperationallyReady, false);
for (const file of ['migrations/epic-l-policy2-staff/0011_customer_email_and_staff_routing.sql',
  'docs/project/implementation-records/epic-l-policy2-b10c.md']) assert.ok(fs.statSync(file).isFile());
console.log('B10C channel decision, established responsibilities, progress and hosted boundaries validated.');
