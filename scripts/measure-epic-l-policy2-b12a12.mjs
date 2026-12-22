// Measure the current inventory and an in-memory substitution of the two
// synthetic profile scripts. Never copy fixture outputs into the theme.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import budget from '../data/brand-performance-budget-v1.json' with {type:'json'};

const base = '2d28b7eaf83247034005a9c35f49f1979a3c9807';
const cap = budget.static.rhinoJsGzipBytes;
assert.equal(cap,10240);
assert.equal(budget.globalChrome.static.rhinoJsGzipBytes,cap);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const gzip = bytes => gzipSync(bytes,{level:9}).length;
const names = readdirSync('assets').filter(f=>/^rhino-.*\.js$/i.test(f));
const theme = new Map();
const successor = new Map();
const files = {};
const file = name => 'rhino-customer-'+name+'.js';
assert.equal(names.length,12);
for (const name of names) {
  const bytes = readFileSync('assets/'+name);
  assert.ok(bytes.equals(execFileSync('git',['show',base+':assets/'+name])),name+' changed');
  const candidate = [file('gateway'),file('evidence')].includes(name)
    ? readFileSync('scripts/fixtures/epic-l-policy2-b12a12/'+name) : bytes;
  theme.set(name,bytes);
  successor.set(name,candidate);
  if (name.startsWith('rhino-customer-')) files[name] = {
    themeGzip:gzip(bytes),profileGzip:gzip(candidate),profileSha256:sha(candidate)
  };
}
const total = map => gzip(Buffer.concat([...map.values()]));
const route = (...parts) => parts.reduce((n,key)=>n+files[file(key)].profileGzip,0);
const aggregate = total(theme);
const substitution = total(successor);
console.log(JSON.stringify({node:process.version,zlib:process.versions.zlib,cap,
  aggregate,excess:aggregate-cap,substitution,projectedExcess:substitution-cap,files,
  isolatedRouteSums:{status:route('gateway','status'),
    registration:route('gateway','intake','registration'),supportOrWarranty:route('gateway','intake','support'),
    deferredEvidence:route('evidence')}},null,2));
