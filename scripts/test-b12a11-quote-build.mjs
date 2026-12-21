// Local engineering only. Pin both alternatives without loading a storefront or backend.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const base = 'af3ee5df5944b200a707519c9b355f98b1852cca';
const consolidated = 'fb2d0d562a7e139912a9fc49ce157240c9ae062e';
const blob = (revision, file) => execFileSync('git', ['show', revision + ':' + file]);
const builder = 'scripts/build-epic-k-quote-client.mjs';
const asset = 'assets/rhino-quote-draft-client.js';

test('builder matches consolidated candidate and both editable sources match B12A10', () => {
  assert.deepEqual(readFileSync(builder), blob(consolidated, builder));
  for (const name of ['rhino-quote-draft-client.js', 'rhino-quote-mode.js']) {
    assert.deepEqual(readFileSync('scripts/lib/epic-k-quote-client/' + name), blob(base, 'assets/' + name));
  }
  execFileSync(process.execPath, [builder, '--check']);
});

function load(source) {
  const scope = { crypto, TextEncoder };
  runInNewContext(source.toString(), scope);
  return scope.RhinoQuoteDraftClient;
}

const original = load(blob(base, asset));
const alternate = load(readFileSync(asset));
const shared = load(blob(consolidated, asset));
const quoteReference = 'KQ-ABCDEF-2';
const values = { firstName: ' Quote ', email: ' USER@example.invalid ', provinceCode: ' wi ' };

test('independent projections agree on identity, immutable retry bytes and observed property reads', async () => {
  const results = [];
  for (const api of [original, alternate, shared]) {
    let reads = 0;
    const cart = {
      items: [{ variant_id: 72, quantity: 2, get properties() { reads++; return { A: 'B', _note: 'omit' }; } }],
      note: 'Fixture', discount_codes: [{ code: 'A' }, { code: 'A' }],
    };
    const cartToken = await api.safeCartToken('fixture');
    const project = async () => {
      if (api === shared) {
        const projection = api.prepareSubmission(cart, values);
        assert.ok(projection.supported && Object.isFrozen(projection));
        return [projection.cartJson, await projection.fingerprint(), projection.serialize(quoteReference, cartToken)];
      }
      const json = api.canonicalJson(api.cartMaterial(cart));
      assert.ok(api.discountRepresentation(cart).supported);
      assert.ok(!api.normalizeItems(cart).some(item => item.sellingPlanId));
      const hash = await api.fingerprint(cart, values);
      return [json, hash, JSON.stringify(api.buildPayload({ cart, values, cartToken, quoteReference }))];
    };
    const first = await project();
    assert.equal(reads, api === shared ? 1 : 4);
    assert.deepEqual(await project(), first);
    assert.doesNotMatch(first[2], /_note|fixture/);
    results.push(first);
  }
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
});

test('the old and new clients enforce the same retry, lock and response rules', () => {
  for (const api of [original, alternate, shared]) {
    const active = { fingerprint: 'match', reference: quoteReference };
    for (const state of ['submitting', 'uncertain']) {
      for (const hash of ['match', 'changed']) {
        assert.equal(api.decideIdentity({ ...active, state }, hash, 2).blocked, true);
      }
    }
    for (const state of ['confirmed', 'retryable', 'rejected']) {
      const identity = api.decideIdentity({ ...active, state }, 'match', 2);
      assert.equal(identity.reference, quoteReference);
      assert.equal(identity.reuse, true);
    }
    const valid = { storedInShopifyAdmin: true, reference: quoteReference, staffIdentifier: '#D7' };
    for (const patch of [{ staffIdentifier: 'invalid' }, { storedInShopifyAdmin: false }, { reference: 'invalid' }]) {
      assert.equal(api.classifyResponse(200, { ...valid, ...patch }).kind, 'uncertain');
    }
    assert.equal(api.classifyResponse(200, valid).kind, 'confirmed');
    assert.equal(api.classifyResponse(429, {}).kind, 'recoverable');
    assert.equal(api.classifyResponse(503, {}).kind, 'uncertain');
  }
});
