'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../server/epic-l-policy2-intake');
const read = (batch) => JSON.parse(readFileSync(path.join(root, `wrangler.${batch}.jsonc`), 'utf8'));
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
console.log('B08B-3E candidate adds only proof-scoped invocation limits and adjusts trace sampling.');
