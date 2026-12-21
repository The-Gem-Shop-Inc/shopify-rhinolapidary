// Author the two classic scripts in scripts/lib/epic-k-quote-client.
// Keep executable safety expressions readable for the existing K1C/K1D checks.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { transformSync, version } from 'esbuild';

assert.equal(version, '0.28.2');
const check = process.argv.includes('--check');

function formatGuards(code) {
  return code
    .replaceAll('storedInShopifyAdmin===!0', 'storedInShopifyAdmin === true')
    .replaceAll(/(state|status):"(uncertain|submitted|pending)"/g, "$1: '$2'")
    .replaceAll(/this\.submissionState="(\w+)"/g, "this.submissionState = '$1'")
    .replaceAll('this.submit.disabled=true', 'this.submit.disabled = true')
    .replaceAll('this.submissionTimeoutMs=3e4', 'this.submissionTimeoutMs = 30000')
    .replaceAll('window.addEventListener("error"', "window.addEventListener('error'")
    .replaceAll('panel.hidden=panel.dataset.rhinoFulfillmentPanel!==selected',
      'panel.hidden = panel.dataset.rhinoFulfillmentPanel !== selected');
}

for (const name of ['rhino-quote-draft-client.js', 'rhino-quote-mode.js']) {
  const source = readFileSync('scripts/lib/epic-k-quote-client/' + name, 'utf8');
  const output = 'assets/' + name;
  const options = { target: 'es2022', minifyWhitespace: true, minifySyntax: name.includes('draft-client') };
  function compile(minifyIdentifiers) {
    const { code, warnings } = transformSync(source, { ...options, minifyIdentifiers });
    assert.deepEqual(warnings, []);
    return code;
  }

  let code = compile(true);
  if (name === 'rhino-quote-mode.js') {
    // Keep panel, selected and variantId inspectable in the checkout methods.
    // Only join complete sibling methods of this top-level class.
    // Neither method scope can capture a renamed outer variable.
    const prefix = /^if\(!customElements\.get\("rhino-quote-mode"\)\)\{customElements\.define\("rhino-quote-mode",class \w+ extends HTMLElement\{/;
    const marker = 'setupFulfillmentChoices(){';
    const split = text => {
      assert.ok(prefix.test(text) && text.endsWith('})}\n'));
      const parts = text.split(marker);
      assert.ok(parts.length === 2 && parts[0].endsWith('}'));
      return parts;
    };
    const readable = compile(false);
    assert.equal(readable.split('RhinoQuoteMode').length, 2, 'Review class self-references before renaming');
    const header = readable.match(prefix)[0];
    code = split(code)[0].replace(prefix, header) + marker + split(readable)[1];
  }
  // Preserve method boundaries for line-based contact transport checks.
  const formatted = formatGuards(code).replace(/}(?=(?:async )?\w+\([^()]*\)\{)/g, '}\n');
  // Reparse to prove that formatting preserved the compiled token stream.
  const reparse = text => transformSync(text, { ...options, minifyIdentifiers: false }).code;
  assert.equal(reparse(formatted), reparse(code));
  if (check) assert.ok(readFileSync(output, 'utf8') === formatted, 'Stale ' + output);
  else writeFileSync(output, formatted);
  console.log(output, check ? 'verified' : 'built', version);
}
