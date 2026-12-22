// Replay committed blobs across the two local branches without switching trees.
// This inventory never grants a budget exception. Run validate:brand-performance separately.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const stages = [
  ['B12A9', 'f8f01e99f3b096b751490699463512a0e3008164'],
  ['B08', '84108804d4e9db01f5536041437c33918bcdf284'],
  ['parity', 'ce765afe757a43f457dcc9c630d30a6ed33f5f74'],
  ['build', 'c04ce1a1cf159d081400bbb1c998572be0bb2241'],
  ['snapshot', 'baec1c527a2febb7a60e9601e9826e646e01edd7'],
  ['restore', 'c97a5b9b1a6a32347621f7dbb369af86a35807ab'],
  ['presentation', '85dfe7cf9d5f38dd85312721f7ca1c45ac115925'],
  ['cached client', '4e4837ccedd87b2172fa2b2a545b907f1462d4f8'],
  ['K/J candidate', 'fb2d0d562a7e139912a9fc49ce157240c9ae062e'],
];
const git = (...args) => execFileSync('git', args);
const budgetPath = 'data/brand-performance-budget.json';
const budget = JSON.parse(readFileSync('data/brand-performance-budget-v1.json', 'utf8'));
const cap = budget.static.rhinoJsGzipBytes;
assert.equal(cap, 10240);
assert.equal(budget.globalChrome.static.rhinoJsGzipBytes, cap);
const names = readdirSync('assets').filter(name => /^rhino-.*\.js$/i.test(name)).map(name => 'assets/' + name);
const pair = ['assets/rhino-quote-draft-client.js', 'assets/rhino-quote-mode.js'];
const gzip = bytes => gzipSync(bytes, { level: 9 }).length;
const cache = new Map();
const measurements = [];
let previous;
let baseline;
for (const [stage, revision] of stages) {
  const tree = git('ls-tree', '-r', revision, '--', 'assets', budgetPath).toString().trim().split('\n');
  const blobs = new Map(tree.map(line => {
    const [meta, path] = line.split('\t');
    return [path, meta.split(' ')[2]];
  }));
  const paths = [...blobs.keys()].filter(path => /^assets\/rhino-[^/]*\.js$/i.test(path));
  assert.deepEqual(paths.sort(), names.slice().sort());
  baseline ??= blobs;
  for (const path of [budgetPath, ...names]) {
    const id = blobs.get(path);
    if (!pair.includes(path)) assert.equal(id, baseline.get(path), path);
    if (!cache.has(id)) cache.set(id, git('cat-file', 'blob', id));
  }
  assert.ok(cache.get(blobs.get(budgetPath)).equals(readFileSync('data/brand-performance-budget-v1.json')));
  const size = paths => gzip(Buffer.concat(paths.map(path => cache.get(blobs.get(path)))));
  const aggregate = size(names);
  measurements.push({ stage, revision, aggregate, saved: (previous ?? aggregate) - aggregate,
    excess: aggregate - cap, pair: size(pair), client: size([pair[0]]), mode: size([pair[1]]) });
  previous = aggregate;
}
const inventory = names.map(path => {
  const bytes = readFileSync(path);
  return { path, raw: bytes.length, gzip: gzip(bytes), B12A9: gzip(cache.get(baseline.get(path))) };
});
const actual = gzip(Buffer.concat(names.map(path => readFileSync(path))));
console.table(inventory);
console.table(measurements);
console.log({ node: process.version, zlib: process.versions.zlib, workingTree: actual, cap, excess: actual - cap });
