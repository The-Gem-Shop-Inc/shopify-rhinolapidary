// Author in scripts/lib/epic-l-policy2/trade-client. Only the six named Trade
// assets are theme outputs. The explicit successor profile stays under scripts/fixtures. Classic deferred scripts share top-level bindings.
import {readFileSync, writeFileSync} from 'node:fs';
import {transform, version} from 'esbuild';
import assert from 'node:assert/strict';

assert.equal(version, '0.28.2');
const check = process.argv.includes('--check');
const successor = process.argv.includes('--successor');
// Four unchanged scripts are shared byte-for-byte with Trade. Only the isolated
// browser fixture substitutes the two profile-specific scripts at their usual paths.
const names = successor ? ['gateway','evidence'] : ['gateway','intake','registration','support','evidence','status'];
const dir = successor ? 'scripts/fixtures/epic-l-policy2-b12a12/' : 'assets/';
for (const name of names) {
  const file = dir + 'rhino-customer-' + name + '.js';
  const entry = successor && name === 'gateway' ? 'gateway-v12' : name;
  let source = readFileSync('scripts/lib/epic-l-policy2/trade-client/' + entry + '.js', 'utf8');
  // Remove complete successor-only source blocks before legacy identifier frequency
  // analysis. A folded runtime flag still changes esbuild's historical symbol names.
  if (name === 'evidence') {
    const blocks = /^[ \t]*\/\/ @v12\r?\n[\s\S]*?^[ \t]*\/\/ @end\r?\n/gm;
    assert.equal(source.match(blocks)?.length, 3);
    if (!successor) source = source.replace(blocks, '');
  }
  // No bundling, top-level mangling, property renaming, source maps or network.
  const {code, warnings} = await transform(source, {minify:true, target:'es2022'});
  assert.deepEqual(warnings, []);
  if (check) {
    assert.ok(readFileSync(file, 'utf8') === code, 'Stale ' + file + '. Run npm run build:epic-l-policy2-trade');
  } else {
    writeFileSync(file, code);
  }
}
console.log((successor ? 'Two disconnected successor assets ' : 'Six Trade assets ') + (check ? 'verified' : 'built') + ' with esbuild ' + version);
