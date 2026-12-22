// Read-only size experiments. No asset writes, imports of theme code or release flags.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {transform, version} from 'esbuild';
import inventory from '../data/epic-l-policy2-b12a7-gzip.json' with {type:'json'};
import budget from '../data/brand-performance-budget-v1.json' with {type:'json'};

const baseline = '4350f87fb1817406b2b618deb000c358fcfc8197';
const limit = budget.static.rhinoJsGzipBytes;
assert.equal(limit, 10240);
assert.equal(budget.globalChrome.static.rhinoJsGzipBytes, limit);
assert.equal(version, '0.28.2');
const owners = {
  quoteCart:['rhino-quote-draft-client.js','rhino-quote-mode.js'],
  B08:['rhino-policy2-private-intake.js'],
  architecture:['rhino-storefront.js'],
  epicG:['rhino-g-catalog.js','rhino-g-fit.js']
};
// Historical replay remains usable after the owners qualify new assets.
const replay = process.argv.includes('--accepted');
const git = (...args) => execFileSync('git', args);
const names = replay ? git('ls-tree', '--name-only', baseline + ':assets').toString().trim().split(/\r?\n/) : readdirSync('assets');
const files = names.filter(f => /^rhino-.*\.js$/i.test(f));
const external = Object.values(owners).flat();
assert.deepEqual(files, Object.keys(inventory.after.assets));
assert.deepEqual([...external].sort(), files.filter(f => !f.startsWith('rhino-customer-')).sort());
const source = new Map();
const simulated = new Map();
for (const file of files) {
  const bytes = replay ? git('show', baseline + ':assets/' + file) : readFileSync('assets/' + file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), inventory.after.assets[file].sha256, file);
  source.set(file, bytes);
  if (!external.includes(file)) continue;
  const {code, warnings} = await transform(bytes, {minify:true, target:'es2022'});
  assert.deepEqual(warnings, []);
  simulated.set(file, Buffer.from(code));
}
const gzip = buffers => gzipSync(Buffer.concat(buffers), {level:9}).length;
const size = (replace = [], omit = []) => gzip(files.filter(f => !omit.includes(f))
  .map(f => replace.includes(f) ? simulated.get(f) : source.get(f)));
const aggregate = size();
assert.equal(aggregate, 18535);
const trial = (replace, omit = []) => {
  const bytes = size(replace, omit);
  return {bytes, differenceFromBaseline:aggregate - bytes, excess:bytes - limit};
};
const byOwner = {};
for (const [owner, group] of Object.entries(owners)) {
  byOwner[owner] = {
    files:group.map(file => ({file, standalone:gzip([source.get(file)]),
      simulatedStandalone:gzip([simulated.get(file)]), simulatedInAggregate:trial([file])})),
    groupGzip:gzip(group.map(f => source.get(f))),
    simulatedMinification:trial(group), diagnosticOmission:trial([], group)
  };
}
const except = owner => external.filter(f => !owners[owner].includes(f));
console.log(JSON.stringify({
  baseline, source:replay ? 'accepted blobs' : 'verified checkout', node:process.version, zlib:process.versions.zlib, esbuild:version, level:9,
  limit, measured:{aggregate, excess:aggregate-limit, deliveredReduction:inventory.after.aggregate-aggregate},
  unqualifiedExperiments:{
    byOwner, allMinified:trial(external),
    minifyQuoteAfterLegacyOmission:trial(owners.quoteCart, owners.B08),
    minifyQuoteAndGlobalAfterLegacyOmission:trial([...owners.quoteCart, ...owners.architecture], owners.B08),
    omitLegacyAndMinifyRest:trial(except('B08'), owners.B08),
    omitQuoteAndMinifyRest:trial(except('quoteCart'), owners.quoteCart),
    omitLegacyAndQuote:trial([], [...owners.B08, ...owners.quoteCart])
  }
}, null, 2));
