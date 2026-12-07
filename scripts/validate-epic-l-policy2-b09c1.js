'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');
const { policy } = require('../server/epic-l-policy2-staff/responsibilities');

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const progressFile = 'data/epic-l-policy2-b09c1-progress.json';
const progress = json(progressFile);
const roles = new Map(policy.roles.map((role) => [role.id, role]));
assert.equal(roles.size, policy.roles.length);
assert.deepEqual([...roles.keys()].sort(), ['avery','kevin','sarah','stephanie','vejdi','veronica','warehouse','warehouse_employee']);
assert.equal(roles.get('avery').aliasOf, 'product_owner');
assert.equal(policy.roles.filter(({ aliasOf }) => aliasOf === 'product_owner').length, 1);
assert.equal(policy.productionIdentityVerified, false);
assert.equal(policy.operationalActivationAuthorized, false);
assert.deepEqual(Object.fromEntries(Object.entries(policy.routes).map(([id, route]) => [id, [route.primary, route.fallback]])), {
  TECHNICAL_GUIDANCE: ['kevin','warehouse'], PARTS_QUESTION: ['warehouse','sarah'],
  WARRANTY_DECISION: ['avery','veronica'], SHIPPING_CLAIM: ['stephanie','warehouse'],
  MANUFACTURER_REFERRAL: ['assigned_employee','vejdi'], SERIOUS_SAFETY: ['kevin','warehouse'],
  CONTACT_FAILURE: ['assigned_employee','stephanie'],
});
assert.deepEqual(policy.delegators, ['veronica','stephanie','sarah']);
assert.deepEqual(policy.roles.filter(({ grants }) => grants?.assign === 'all').map(({ id }) => id), policy.delegators);
for (const id of policy.delegators) assert.equal(roles.get(id).grants.case, 'all', id);
assert.deepEqual(policy.roles.filter(({ grants }) => grants?.['identity-admin']).map(({ id }) => id), ['avery','veronica']);
assert.equal(roles.get('avery').grants.case, undefined);
assert.deepEqual(roles.get('veronica').administrative, ['approve','offboard']);
assert.ok(roles.get('stephanie').responsibilities.includes('failed_delivery_oversight'));
assert.deepEqual(policy.decisions, {
  resolution: 'assigned_authorized_employee', reopen: 'kevin', safetyDisposition: 'kevin', warranty: 'avery',
  coverageMapping: ['avery','veronica'], failedContact: ['assigned_employee','stephanie'],
  approval: ['avery','veronica'], offboarding: 'veronica',
});
for (const operation of ['reopen','safety-disposition']) {
  assert.deepEqual(policy.roles.filter(({ grants }) => grants?.[operation]).map(({ id }) => id), ['kevin']);
}
assert.equal(roles.get('warehouse').principal, 'department');
assert.equal(roles.get('warehouse').grants, undefined);
assert.equal(roles.get('warehouse_employee').principal, 'individual');
assert.equal(roles.get('warehouse_employee').department, 'warehouse');
assert.equal(roles.get('warehouse_employee').grants.case, 'assigned');
assert.deepEqual(roles.get('warehouse_employee').departmentReads, ['case','context']);
assert.deepEqual(policy.destinations, [{
  id: 'warehouse_support', label: 'Warehouse support mailbox', department: 'warehouse', purpose: 'NOTIFICATION_ONLY', interactive: false,
}]);
assert.equal(policy.identityPolicy.sharedAccountsInteractive, false);
assert.equal(policy.identityPolicy.individuallyVerifiedRequired, true);
assert.deepEqual(policy.identityPolicy.acceptedIndividualAccountTypes, ['company_email','gmail']);
assert.equal(roles.get('vejdi').workspace, 'NOT_APPROVED');
assert.equal(roles.get('vejdi').grants, undefined);
assert.equal(policy.routes.SERIOUS_SAFETY.fallbackNoticeOnly, true);
assert.doesNotMatch(JSON.stringify(policy), /[A-Za-z0-9_.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);

assert.equal(progress.batchId, 'EPIC-L-POLICY2-B09C-1');
assert.equal(progress.engineeringStatus, 'LOCAL_SYNTHETIC_AUTHORIZATION_AND_ROUTING_PROVEN');
assert.deepEqual(progress.readinessBlockers, READINESS_BLOCKERS);
assert.equal(progress.warehouseSharedAccount, 'NOTIFICATION_DESTINATION_ONLY');
assert.equal(progress.actualStaffEnrollment, 'NOT_AUTHORIZED');
assert.equal(progress.effectiveShopifyPermissionAuditComplete, false);
assert.equal(progress.hostedProofChanged, false);
assert.equal(progress.externalInfrastructureMutations, 0);
assert.equal(progress.productionActivations, 0);
const register = json('data/epic-l-policy2-r3-engineering-progress.json');
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(json('schemas/epic-l-policy2-r3-engineering-progress.schema.json'));
assert.ok(validate(register), JSON.stringify(validate.errors));
assert.deepEqual(Object.fromEntries(register.continuations.filter(({ batchId }) => batchId === progress.batchId)
  .map((entry) => [entry.itemId, entry.operationalStatus])), progress.r3);
for (const artifact of [progress.implementationRecord, progress.hostedProposal, progress.migration]) assert.ok(fs.statSync(artifact).size);

const config = json(progress.candidateConfiguration);
assert.equal(config.name, 'rhino-policy2-staff-proof');
assert.equal(config.vars.STAFF_MODE, 'inactive');
for (const name of ['STAFF_ISSUER','STAFF_AUDIENCE','STAFF_ORIGIN','STAFF_RESPONSIBILITIES_REVISION']) assert.equal(config.vars[name], '');
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.equal(config.observability.enabled, false);
assert.equal(config.routes, undefined);
assert.equal(config.account_id, undefined);
assert.equal(config.d1_databases.length, 1);
assert.equal(config.d1_databases[0].database_id, '00000000-0000-0000-0000-000000000000');
console.log('B09C-1 confirmed responsibilities, governance schema, isolated candidate, and operational scopes passed.');
