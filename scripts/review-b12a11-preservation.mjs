// Read-only. Require the original working files in addition to the linked Git trees.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const original = resolve(process.argv[2] || 'C:/rlcc');
const capture = 'c15bca170e5bd3719ddf800a6e86699455ae5d27';
const baseline = 'af3ee5df5944b200a707519c9b355f98b1852cca';
const review = '0ef5a41abfaca9fe4c3afba72ea9d491307ff152';
const manifest = 'data/epic-l-policy2-b06-preserved-paths.json';
const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args]);
const sha = data => createHash('sha256').update(data).digest('hex').toUpperCase();
const raw = git('show', capture + ':' + manifest);
assert.equal(git('rev-parse', capture + ':' + manifest).toString().trim(), 'a7c817ebe50b122b81022c74036c2c9a077049d1');
for (const ref of [baseline, review]) assert.deepEqual(git('show', ref + ':' + manifest), raw);
for (const root of [original, process.cwd()]) assert.deepEqual(readFileSync(join(root, manifest)), raw);
const { paths, capturedAt } = JSON.parse(raw);
assert.equal(paths.length, 39);
const names = paths.map(row => row.path);
assert.equal(new Set(names).size, 39);
const tracked = paths.filter(row => row.status === ' M').map(row => row.path);
const untracked = paths.filter(row => row.status === '??').map(row => row.path);
assert.equal(tracked.length, 2);
assert.equal(untracked.length, 37);
for (const ref of [capture, baseline, review]) {
  assert.deepEqual(git('ls-tree', '-r', '--name-only', ref, '--', ...names).toString().trim().split('\n'), tracked);
}
const status = git('-C', original, 'status', '--porcelain=v1', '--untracked-files=all', '-z', '--', ...names)
  .toString().split('\0').filter(Boolean);
const observations = paths.map(row => {
  const file = join(original, row.path);
  const actual = existsSync(file) && lstatSync(file).isFile() ? sha(readFileSync(file)) : null;
  const committed = tracked.includes(row.path) ? sha(git('show', baseline + ':' + row.path)) : null;
  if (committed) {
    for (const ref of [capture, review]) assert.equal(sha(git('show', ref + ':' + row.path)), committed);
    assert.notEqual(committed, row.sha256);
  }
  return {
    path: row.path, expected: row.sha256, original: actual, committed,
    exact: row.sha256 === actual, statusMatches: status.includes(row.status + ' ' + row.path),
  };
});
console.log(JSON.stringify({
  capture, capturedAt, baseline, review, manifestSha256: sha(raw),
  observedOriginalHead: git('-C', original, 'rev-parse', 'HEAD').toString().trim(),
  matched: observations.filter(row => row.exact).length, tracked, untrackedCount: untracked.length,
  observations,
}, null, 2));
assert.ok(observations.every(row => row.exact && row.statusMatches), 'Original workspace unavailable or drifted');
assert.equal(status.length, 39);
