'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Ajv2020 = require('ajv/dist/2020');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');
const { policy, roleForProof } = require('../server/epic-l-policy2-staff/responsibilities');

const read = (path) => JSON.parse(fs.readFileSync(path, 'utf8'));
const progressPath = 'data/epic-l-policy2-b09c2-progress.json';
const progress = read(progressPath);
const decision = read(progress.decisionContract);
const config = read(progress.candidateConfiguration);
const continuation = progress.workersDevContinuation;
const approvedHost = read(continuation.decision);
const roles = Object.fromEntries(policy.roles.map((role) => [role.id, roleForProof(role, true)]));

assert.equal(decision.supersedes, 'data/epic-l-policy2-b09c1-staff-responsibilities.json');
assert.deepEqual(decision.proof.testers, ['avery', 'veronica']);
assert.equal(decision.proof.origin, 'https://rhino-staff-proof.thegemshop.com');
assert.equal(new URL(decision.proof.origin).hostname, 'rhino-staff-proof.' + decision.proof.zone);
assert.equal(decision.proof.purpose, 'HOSTED_SYNTHETIC');
assert.equal(decision.proof.additionalExpenditureAuthorized, false);
assert.equal(decision.productionStaffAuthority, false);
assert.equal(decision.warrantyDecisionActivation, false);
assert.deepEqual(decision.warehouseVisibility, ['REPLACEMENT_PARTS', 'ACTIVE_TECHNICAL_BACKUP',
  'ACTIVE_SHIPPING_BACKUP', 'PERSONALLY_ASSIGNED_AND_AUTHORIZED']);
assert.equal(decision.sharedWarehouseAccount, 'NOTIFICATION_DESTINATION_ONLY');
assert.equal(decision.warehouseSafetyFallback, 'NOTIFICATION_ONLY');
assert.equal(roles.warehouse.grants, undefined);
assert.equal(roles.warehouse_employee.grants.case, 'assigned');
assert.equal(roles.avery.grants.case, 'assigned');
assert.equal(roles.avery.grants['identity-admin'], 'all');
assert.equal(roles.avery.grants.assign, undefined);
assert.equal(roles.veronica.grants['identity-admin'], 'all');
assert.equal(roles.veronica.grants.case, 'all');
assert.equal(roles.veronica.grants.assign, 'all');
assert.equal(roles.veronica.grants.note, 'assigned');
assert.ok(roles.veronica.administrative.includes('offboard'));
assert.equal(roles.kevin.grants.case, 'assigned');
assert.equal(roles.kevin.grants.restricted, 'assigned');
assert.equal(roles.kevin.responsibilities.reopen, 'review');
assert.equal(roles.kevin.grants['safety-disposition'], 'safety');
for (const operation of ['reopen', 'safety-disposition']) {
  assert.deepEqual(Object.keys(roles).filter((role) => roles[role].grants?.[operation]), ['kevin']);
}
assert.equal(decision.reopeningReview.maximumSeconds, 86400);
assert.equal(decision.reopeningReview.evidenceRequiredForReopening, true);
assert.doesNotMatch(JSON.stringify(decision), /[\w.+-]+@[\w.-]+\.[A-Za-z]+/);

assert.equal(config.name, decision.proof.worker);
assert.equal(config.account_id, decision.proof.account);
assert.equal(approvedHost.supersedesOriginIn, progress.decisionContract);
assert.equal(approvedHost.previousOrigin, decision.proof.origin);
assert.equal(approvedHost.origin, 'https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev');
assert.equal(approvedHost.origin, `https://${approvedHost.worker}.${approvedHost.accountSubdomain}.workers.dev`);
for (const field of ['account', 'worker', 'access', 'database', 'purpose', 'testers', 'additionalExpenditureAuthorized']) {
  assert.deepEqual(approvedHost[field], decision.proof[field], field);
}
assert.equal(approvedHost.workersDevAllowedForThisProof, true);
assert.equal(approvedHost.previewUrlsAllowed, false);
assert.equal(config.vars.STAFF_ORIGIN, approvedHost.origin);
assert.equal(config.vars.STAFF_AUTHORIZATION_REVISION, decision.decisionId);
assert.equal(config.vars.STAFF_RESPONSIBILITIES_REVISION, policy.decisionId);
assert.equal(config.vars.STAFF_MODE, 'inactive');
assert.equal(config.vars.STAFF_PROOF_ENROLLMENT, 'disabled');
for (const field of ['STAFF_ISSUER', 'STAFF_AUDIENCE']) assert.equal(config.vars[field], '');
for (const field of ['STAFF_PROOF_ROSTER_KEY', 'LOCAL_FIXTURE_KEY', 'LOCAL_PUBLIC_JWK']) assert.equal(config.vars[field], undefined);
assert.equal(config.routes, undefined);
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.equal(config.observability.enabled, false);
assert.equal(config.assets.run_worker_first, true);
assert.deepEqual(config.limits, { cpu_ms: 100, subrequests: 50 });
assert.equal(config.d1_databases, undefined);
assert.deepEqual(Object.keys(config.env), ['hosted']);
assert.deepEqual(config.env.hosted, {
  name: config.name, workers_dev: true, preview_urls: false, vars: config.vars,
  d1_databases: [{ binding: 'STAFF_DB', database_name: decision.proof.database, database_id: '00000000-0000-0000-0000-000000000000' }],
});

assert.equal(continuation.preflight.accountSubdomain, approvedHost.accountSubdomain);
assert.equal(continuation.preflight.hostAvailability, 'VERIFIED_UNUSED');
assert.equal(continuation.preflight.billableUsageApi, 'UNAVAILABLE_WITH_EXISTING_SESSION');
assert.equal(continuation.preflight.accessSeatCapacity, 'UNVERIFIED');
assert.equal(continuation.hostedStatus, 'AWAITING_SINGLE_IDENTITY_SIGN_IN');
assert.equal(continuation.dashboardConfirmation.workersPaidActive, true);
assert.ok(continuation.dashboardConfirmation.availableAccessSeats >= approvedHost.testers.length);
const checkpoint = continuation.deploymentCheckpoint;
for (const id of ['deploymentId', 'versionId']) assert.match(checkpoint[id], /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
assert.match(checkpoint.workerId, /^[a-f0-9]{32}$/);
assert.equal(checkpoint.mode, config.vars.STAFF_MODE);
assert.equal(checkpoint.workersDevEnabled, config.workers_dev);
assert.equal(checkpoint.previewUrlsEnabled, config.preview_urls);
assert.equal(checkpoint.cpuLimitMilliseconds, config.limits.cpu_ms);
assert.equal(checkpoint.subrequestLimit, config.limits.subrequests);
assert.deepEqual(checkpoint.publicPathStatuses, { '/': 404, '/proof/enrollment': 404, '/api/session': 404, '/workspace.js': 404 });
assert.equal(checkpoint.accessCreationHttpStatus, 403);
for (const field of ['verifiedAccessApplication', 'proofD1Provisioned', 'enrollmentEnabled']) assert.equal(checkpoint[field], false);
assert.deepEqual(checkpoint.localSeedImport, progress.localVerification.seedImport);
const edge = continuation.accountMemberEdgeApproval;
assert.equal(edge.scope, 'EDGE_AUTHENTICATION_FOR_EXACT_PROOF_WORKER');
assert.equal(edge.allowSelector, 'EXISTING_CLOUDFLARE_ACCOUNT_MEMBERS');
assert.deepEqual(edge.applicationEnrollmentRoster, approvedHost.testers);
assert.equal(edge.accountMembershipChangesAuthorized, false);
assert.equal(edge.independentMfaRequired, true);
assert.equal(edge.independentMfaVerified, false);
const live = continuation.protectedDeployment;
for (const id of ['deploymentId', 'versionId', 'databaseId']) assert.match(live[id], /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
assert.equal(live.mode, config.env.hosted.vars.STAFF_MODE);
assert.equal(live.workersDevEnabled, config.env.hosted.workers_dev);
assert.equal(live.previewUrlsEnabled, config.env.hosted.preview_urls);
assert.equal(live.enrollmentEnabled, false);
assert.match(live.audienceSha256, /^[a-f0-9]{64}$/);
assert.deepEqual(live.unauthenticatedStatuses, { '/': 302, '/workspace.js': 302, '/api/session': 302, '/proof/enrollment': 302, '/v1/catalog': 302 });
assert.equal(live.databasePurpose, approvedHost.purpose);
assert.equal(live.migrationCount, 7);
assert.deepEqual(live.seedCounts, { ...progress.localVerification.seedImport, enrollmentSlots: 0 });
assert.equal(live.hostedStaffAcceptanceSamples, 0);
const single = continuation.singleIdentityProof;
assert.equal(single.scope, 'ONE_SYNTHETIC_CASE_READ_ONLY');
assert.equal(single.mfaStatus, 'PRODUCT_OWNER_CONFIRMED_AUTH_POLICY_ENABLED');
assert.equal(single.acceptedCloudflareMembers, 1);
assert.equal(single.soleMemberMatchedAuthorizedOwner, true);
for (const id of ['deploymentId', 'versionId']) assert.match(single[id], /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
assert.equal(single.reservationsAtDeployment, 1);
assert.equal(single.staffGrantsAuthorized, 0);
assert.equal(single.administratorGrantsAuthorized, 0);
assert.equal(single.anonymousPathsVerified, 5);
assert.equal(single.reciprocalApprovalStatus, 'DEFERRED_TWO_TESTERS_REQUIRED');
assert.ok(fs.statSync(single.migration).size > 0);
assert.equal(continuation.externalInfrastructureMutations, 9);
assert.equal(continuation.hostedTesterBindings, 0);
assert.ok(fs.statSync(continuation.implementationRecord).size > 0);

assert.equal(progress.preflight.account, decision.proof.account);
assert.equal(progress.hostedStatus, 'BLOCKED_PREFLIGHT');
for (const count of ['hostedTesterBindings', 'hostedAcceptanceSamples', 'externalInfrastructureMutations',
  'incrementalExpenditureUsd', 'productionActivations']) assert.equal(progress[count], 0);
assert.equal(progress.effectiveShopifyPermissionAuditComplete, false);
assert.deepEqual(progress.readinessBlockers, READINESS_BLOCKERS);
assert.deepEqual(progress.r3, { 'R3-006': 'BLOCKED', 'R3-007': 'BLOCKED_EXTERNAL' });
const register = read('data/epic-l-policy2-r3-engineering-progress.json');
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
const validate = ajv.compile(read('schemas/epic-l-policy2-r3-engineering-progress.schema.json'));
assert.ok(validate(register), JSON.stringify(validate.errors));
const continuing = register.continuations.filter(({ batchId }) => batchId === progress.batchId);
assert.deepEqual(Object.fromEntries(continuing.map(({ itemId, operationalStatus }) => [itemId, operationalStatus])), progress.r3);
assert.ok(continuing.every(({ evidence }) => evidence === progressPath));
for (const path of [progress.implementationRecord, progress.migration]) assert.ok(fs.statSync(path).size > 0);
console.log('B09C-2 decisions, restricted candidate, preflight evidence, and successor schema passed.');
