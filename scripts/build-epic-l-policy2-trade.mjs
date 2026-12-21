// Author in scripts/lib/epic-l-policy2/trade-client. Only the six named Trade
// assets are outputs. Classic deferred scripts share top-level bindings.
import {readFileSync, writeFileSync} from 'node:fs';
import {transform, version} from 'esbuild';
import assert from 'node:assert/strict';

assert.equal(version, '0.28.2');
const check = process.argv.includes('--check');
for (const name of ['gateway','intake','registration','support','evidence','status']) {
  const file = 'assets/rhino-customer-' + name + '.js';
  const source = readFileSync('scripts/lib/epic-l-policy2/trade-client/' + name + '.js', 'utf8');
  // No bundling, top-level mangling, property renaming, source maps or network.
  const {code, warnings} = await transform(source, {minify:true, target:'es2022'});
  assert.deepEqual(warnings, []);
  if (check) {
    assert.ok(readFileSync(file, 'utf8') === code, 'Stale ' + file + '. Run npm run build:epic-l-policy2-trade');
  } else {
    writeFileSync(file, code);
  }
}
console.log('Six Trade assets ' + (check ? 'verified' : 'built') + ' with esbuild ' + version);
