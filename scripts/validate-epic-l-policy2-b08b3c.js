'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const json = (relative) => JSON.parse(read(relative));
const checks = [];
function check(name, condition) { assert.ok(condition, `B08B-3C validation failed: ${name}`); checks.push(name); }
function hash(relative) { return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relative))).digest('hex').toUpperCase(); }

const progress = json('data/epic-l-policy2-b08b3c-progress.json');
const preservation = json('data/epic-l-policy2-b08b3c-unrelated-paths.json');
const protectedPaths = json('data/epic-l-policy2-b06-preserved-paths.json');
const adapter = read('server/epic-l-policy2-intake/domain-adapter.js');
const store = read('server/epic-l-policy2-intake/d1-store.js');
const worker = read('server/epic-l-policy2-intake/worker.mjs');
const packageJson = json('package.json');
const hostedEvidence = json('docs/qa/evidence/epic-l/b08b3c-hosted-recovery-20261202.json');

check('B08B-3 identity is exact', progress.repository.b08b3Commit === 'b61a1261804172b19fe22657b7383dd272516a0d' && progress.repository.b08b3Parent === 'd0f3219393608556965b2ae6f8b78da3da5b2dc4' && progress.repository.b08b3PathCount === 21);
check('all eight blockers remain exact', JSON.stringify(progress.readinessBlockers) === JSON.stringify(READINESS_BLOCKERS));
check('R3-006 remains operationally blocked', progress.r3WorkItem.itemId === 'R3-006' && /BLOCKED/.test(progress.r3WorkItem.status) && progress.r3WorkItem.historicalBacklogModified === false);
check('all B06 protected paths remain exact', protectedPaths.paths.length === 39 && protectedPaths.paths.every((item) => hash(item.path) === item.sha256));
check('all unrelated current files remain exact', preservation.pathCount === 39 && preservation.paths.every((item) => fs.statSync(path.join(ROOT, item.path)).size === item.bytes && hash(item.path) === item.sha256));

const porcelain = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: ROOT }).toString('utf8').split('\0').filter(Boolean);
const currentStatus = new Map(porcelain.map((entry) => [entry.slice(3).replaceAll('\\', '/'), entry.slice(0, 2)]));
check('unrelated statuses remain exact', preservation.paths.every((item) => currentStatus.get(item.path) === item.status));

check('immutable catalog and policy are reused', ['IMMUTABLE_SUPPORT_CONTRACT', 'IMMUTABLE_CATALOG', 'IMMUTABLE_ACTIVATION_GATE', 'IMMUTABLE_ROUTE_RESOLVER'].every((term) => adapter.includes(term)));
check('mutable private stores remain per receipt', /function createRecordServices[\s\S]*new InMemoryPrivateRecordStore/.test(adapter) && !/const IMMUTABLE_PRIVATE/.test(adapter));
check('registration avoids unused support initialization', /function createRegistrationServices[\s\S]*return \{ \.\.\.services, registration \}/.test(adapter));
check('public machine resolution retains defensive cloning', /function resolveMachine\(machineKey\) \{\s*return clone\(resolveMachineReference\(machineKey\)\)/.test(adapter));
check('bounded recovery query selects explicit fields', store.includes('receipts.receipt_id') && !/SELECT receipts\.\*/.test(store) && /ORDER BY receipts\.received_at LIMIT \?/.test(store));
check('recovery remains one receipt every five minutes', packageJson.scripts['test:epic-l-policy2-b08b3c'] && json('server/epic-l-policy2-intake/wrangler.jsonc').env.proof.vars.RECOVERY_BATCH_SIZE === '1' && json('server/epic-l-policy2-intake/wrangler.jsonc').env.proof.vars.RECOVERY_CRON === '*/5 * * * *');
check('no background promise is treated as extra CPU', !worker.includes('waitUntil'));
check('queue alternative is documented but not provisioned', progress.queueAlternative.evaluated === true && progress.queueAlternative.provisioned === false && !read('server/epic-l-policy2-intake/wrangler.jsonc').includes('queues'));
check('local recovery acceptance is complete', progress.localAcceptance.recoveryAssertions === 33 && progress.localAcceptance.duplicateDomainRecords === 0 && progress.localAcceptance.productionActivations === 0);
check('hosted evidence records noncompliance without hiding successful outcomes', hostedEvidence.summary.nonemptyCount === 16 && hostedEvidence.summary.nonemptyOverTenMs === 5 && hostedEvidence.summary.cpuLimitTerminations === 0 && hostedEvidence.summary.nonemptyMaximumCpuMs === 15.356);
check('hosted correctness has no duplicate domain records', hostedEvidence.correctness.completedReceipts === 13 && hostedEvidence.correctness.attentionReceipts === 1 && hostedEvidence.correctness.duplicateDomainRecords === 0);
check('profile distinguishes CPU from wall and D1 wait', /process\.cpuUsage/.test(read('scripts/profile-epic-l-policy2-b08b3c.js')) && read('docs/architecture/epic-l-policy2-hosted-recovery-b08b3c.md').includes('D1 waiting is excluded'));
check('production and later work remain blocked', /Production intake, notification delivery, attachments, customer decisions, resource publication/.test(read('docs/architecture/epic-l-policy2-hosted-recovery-b08b3c.md')));

console.log(`Epic L Policy 2.0 B08B-3C artifact checks passed: ${checks.length}/${checks.length}`);
console.log('Production activations: 0; queues provisioned: 0; paid services: 0; notifications: 0; publications: 0.');
