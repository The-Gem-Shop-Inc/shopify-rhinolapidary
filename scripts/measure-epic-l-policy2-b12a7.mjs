// Diagnostic only. The unchanged brand-performance validator owns the release decision.
import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import budget from '../data/brand-performance-budget-v1.json' with {type:'json'};

const accepted = '6de623ea075d0fe43276e297fe10813ad440fc02';
const git = (...args) => execFileSync('git', args);
const names = git('ls-tree', '--name-only', accepted + ':assets').toString().trim().split(/\r?\n/);
const sizes = files => gzipSync(Buffer.concat(files), {level:9}).length;
const limit = budget.static.rhinoJsGzipBytes;
assert.equal(limit, 10240);
assert.equal(budget.globalChrome.static.rhinoJsGzipBytes, limit);

function inventory(files, read) {
  // Use the same ordering, byte concatenation and level as validate-brand-performance-budget.
  const js = files.filter(f => /^rhino-.*\.js$/i.test(f));
  const customer = js.filter(f => f.startsWith('rhino-customer-'));
  const shared = js.filter(f => !customer.includes(f));
  const data = new Map(js.map(f => [f, read(f)]));
  const size = group => sizes(group.map(f => data.get(f)));
  const aggregate = size(js);
  const assets = Object.fromEntries(js.map(f => [f, {
    bytes: data.get(f).length, gzip:size([f]),
    marginal:aggregate - size(js.filter(name => name !== f)),
    sha256:createHash('sha256').update(data.get(f)).digest('hex')
  }]));
  return {assets, aggregate, excess:aggregate-limit, customer:size(customer), shared:size(shared)};
}

const before = inventory(names, f => git('show', accepted + ':assets/' + f));
const after = inventory(readdirSync('assets'), f => readFileSync('assets/' + f));
const savings = Object.fromEntries([...new Set([...Object.keys(after.assets), ...Object.keys(before.assets)])]
  .map(f => [f, (before.assets[f]?.gzip ?? 0) - (after.assets[f]?.gzip ?? 0)]));
console.log(JSON.stringify({accepted, node:process.version, zlib:process.versions.zlib, level:9, limit,
  before, after, standaloneSavings:savings, aggregateSavings:before.aggregate-after.aggregate}, null, 2));
