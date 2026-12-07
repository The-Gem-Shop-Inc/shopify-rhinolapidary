'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { READINESS_BLOCKERS } = require('./lib/epic-l-policy2/foundation');

const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.join(root, file));
const json = (file) => JSON.parse(read(file));
const progress = json('data/epic-l-policy2-b09b-ux-progress.json');
const previous = json('data/epic-l-policy2-b09b-progress.json');
const scripts = json('package.json').scripts;

assert.equal(progress.batchId, 'EPIC-L-POLICY2-B09B-UX');
assert.equal(progress.status, 'LOCAL_SYNTHETIC_USABILITY_ACCEPTANCE');
assert.deepEqual(progress.readinessBlockers, READINESS_BLOCKERS);
assert.deepEqual(progress.r3, previous.r3);
assert.deepEqual(progress.acceptedStorage, ['B09A_SQLITE', 'B09B_LOCAL_WORKERD_D1']);
assert.equal(progress.workspace.demoUrl, 'http://127.0.0.1:4185');
assert.equal(progress.workspace.demoCommand, 'npm run demo:epic-l-policy2-b09b');
assert.ok(scripts['demo:epic-l-policy2-b09a'].includes('--synthetic') && scripts['demo:epic-l-policy2-b09b'].includes('--synthetic'));
assert.equal(progress.workspace.screenshotsSyntheticOnly, true);
assert.equal(progress.workspace.screenshots.length, 5);
assert.equal(new Set(progress.workspace.screenshots.map(([name]) => name)).size, 5);
for (const [name, width, height] of progress.workspace.screenshots) {
  assert.match(name, /^(?:before|after)-(?:desktop|tablet|mobile)\.png$/);
  const png = read('docs/qa/evidence/epic-l/b09b-ux/' + name);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
}
for (const deliverable of [progress.worksheet, progress.implementationRecord, progress.browserAcceptance]) assert.ok(read(deliverable).length);
for (const field of ['externalInfrastructureMutations', 'productionActivations', 'operationalStaffGrants']) assert.equal(progress[field], 0);
assert.equal(progress.hostedProofChanged, false);
assert.equal(progress.productionReady, false);
assert.match(read(progress.browserAcceptance).toString(), /Retry same save/);
console.log('B09B-UX progress, synthetic screenshot evidence, and operational boundaries passed.');
