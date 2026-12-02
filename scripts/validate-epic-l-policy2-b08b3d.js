'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const intake = 'server/epic-l-policy2-intake/';
const baseline = JSON.parse(read(intake + 'wrangler.jsonc'));
const queueConfig = JSON.parse(read(intake + 'wrangler.b08b3d.jsonc'));
const { account_id: accountId, env, ...defaults } = queueConfig;
const { env: { proof: legacy }, ...baseDefaults } = baseline;
assert.equal(accountId, '5730081da21c60a5171a41dc792371cd');
assert.deepEqual(defaults, baseDefaults);
assert.deepEqual(Object.keys(env), ['proof']);
const { queues, vars: { RECOVERY_MODE: mode, RECOVERY_DISPATCH_LIMIT: limit, ...vars }, ...proof } = env.proof;
assert.deepEqual({ ...proof, vars }, legacy);
assert.equal(mode, 'queue');
assert.equal(limit, '3');
const queue = 'rhino-policy2-intake-recovery-proof';
assert.deepEqual(queues, {
  producers: [{ binding: 'INTAKE_RECOVERY_QUEUE', queue }],
  consumers: [{ queue, max_batch_size: 1, max_batch_timeout: 1, max_retries: 2, max_concurrency: 1, retry_delay: 30 }],
});
assert.doesNotMatch(read(intake + 'worker.mjs'), /waitUntil/);
assert.match(read(intake + 'worker.mjs'), /await store\.createOrRecoverReceipt\(payload\);\s+if \(env\.RECOVERY_MODE === 'queue'\)/);
execFileSync(process.execPath, [path.join(__dirname, 'validate-epic-l-policy2-b08b3c.js')], { stdio: 'inherit', cwd: root });
console.log('B08B-3D proof config and historical preservation checks passed.');
