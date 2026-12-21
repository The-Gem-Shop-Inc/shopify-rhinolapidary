// Differential tests use immutable B12A9 blobs. All browser traffic is intercepted.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { chromium } from '@playwright/test';
import fixtures from './lib/epic-j-cart-fixtures.js';

const base = 'f8f01e99f3b096b751490699463512a0e3008164';
const files = ['assets/rhino-quote-draft-client.js', 'assets/rhino-quote-mode.js'];
const original = Object.fromEntries(files.map(file => [file, execFileSync('git', ['show', base + ':' + file], { encoding: 'utf8' })]));
const current = Object.fromEntries(files.map(file => [file, readFileSync(file, 'utf8')]));
const item = { variant_id: 42, quantity: 2, properties: { Size: 'M', _internal: 'omit', Empty: '' } };
const cart = {
  token: 'synthetic-token', note: 'Handle carefully',
  items: [item, { ...item, quantity: 1, properties: { Size: 'L' } }],
  discount_codes: ['B', 'A', 'B'].map(code => ({ code })).concat({ code: 'Z', applicable: false }),
};
const values = { firstName: ' Test ', email: ' TEST@example.invalid ', addressType: ' Commercial ', provinceCode: ' wi ', insuranceRequested: true };
const code = { type: 'discount_code', title: 'UNKNOWN' };
const plan = { items: [{ ...item, selling_plan_allocation: { selling_plan: { id: 7 } } }] };
const line = { items: [{ ...item, line_level_discount_allocations: [{ discount_application: code }] }] };
const variants = [
  {}, plan, line, { cart_level_discount_applications: [code] },
  { discount_codes: Array.from('ABCDEF', code => ({ code })) },
  { items: [] }, { items: [{ ...item, variant_id: 0 }] },
  { items: [{ variantId: 'gid://shopify/ProductVariant/77', quantity: 2, selling_plan: 9 }] },
  ...[0, -1, 1.2, '2'].map(quantity => ({ items: [{ ...item, quantity }] })),
];

function client(bundle) {
  const scope = { crypto, TextEncoder };
  runInNewContext(bundle[files[0]], scope);
  return scope.RhinoQuoteDraftClient;
}

async function project(api, input) {
  const fixed = { getRandomValues: bytes => bytes.fill(9) };
  const result = { discounts: api.discountRepresentation(input), form: api.formMaterial(values) };
  try {
    result.cart = api.canonicalJson(api.cartMaterial(input));
    result.hash = await api.fingerprint(input, values);
    result.identity = api.decideIdentity(null, result.hash, 3, fixed);
    result.reuse = api.decideIdentity({ fingerprint: result.hash, ...result.identity }, result.hash, 3, fixed);
    result.payload = api.buildPayload({
      cart: input, values, quoteReference: result.identity.reference, cartToken: await api.safeCartToken(input.token),
    });
  } catch (error) { result.error = error.message; }
  return JSON.stringify(result);
}

test('exact canonical, form, identity, error and payload parity across 12 carts', async () => {
  const before = client(original);
  const after = client(current);
  for (const key of Object.keys(before)) assert.equal(typeof after[key], typeof before[key], key);
  for (const patch of variants) {
    const input = { ...cart, ...patch };
    assert.equal(await project(after, structuredClone(input)), await project(before, input));
  }
});

test('one normalized snapshot binds comparison, eligibility, hash and exact POST bytes', async () => {
  const before = client(original);
  const after = client(current);
  for (const patch of variants) {
    const input = structuredClone({ ...cart, ...patch });
    const expected = JSON.parse(await project(before, input));
    if (!expected.cart) {
      assert.throws(() => after.prepareSubmission(input, values), { message: expected.error });
      continue;
    }
    const form = { ...values };
    const attempt = after.prepareSubmission(input, form);
    assert.ok(Object.isFrozen(attempt));
    input.items[0].quantity++;
    input.items[0].properties = {};
    form.email = 'changed@example.invalid';
    assert.equal(attempt.cartJson, expected.cart);
    assert.equal(attempt.totalQuantity, JSON.parse(expected.cart).items.reduce((n, row) => n + row.quantity, 0));
    assert.equal(await attempt.fingerprint(), expected.hash);
    const supported = expected.discounts.supported && !JSON.parse(expected.cart).items.some(row => row.sellingPlanId);
    assert.equal(attempt.supported, supported);
    if (supported) {
      const { quoteReference, cartToken } = expected.payload;
      assert.equal(attempt.serialize(quoteReference, cartToken), JSON.stringify(expected.payload));
    } else assert.throws(() => attempt.serialize('invalid', 'unused'));
  }
  let reads = 0;
  const counted = { ...item, get properties() { reads++; return item.properties; } };
  const attempt = after.prepareSubmission({ items: [counted] }, values);
  await attempt.fingerprint();
  attempt.serialize('fixture', 'fixture');
  assert.equal(reads, 1);
});

const cases = {
  confirmed: { state: 'confirmed', posts: 1, reload: true },
  reuse: { state: 'confirmed', posts: 1 },
  stale: { state: 'idle', posts: 1, reload: true },
  retry: { state: 'confirmed', posts: 2 },
  rejected: { state: 'fallback', posts: 1 },
  lost: { state: 'uncertain', posts: 1, reload: true },
  cached: { state: 'uncertain', posts: 0, pending: true, cached: true },
  mismatch: { state: 'uncertain', posts: 1 },
  storage: { state: 'failed', posts: 0, storage: true },
  changed: { state: 'failed', posts: 0, next: { note: 'Changed' } },
  quantity: { state: 'failed', posts: 0, next: variants[8] },
  plan: { state: 'fallback', posts: 0, initial: plan },
  discount: { state: 'fallback', posts: 0, initial: line },
  pending: { state: 'idle', posts: 0, pending: true },
  email: { state: 'complete', posts: 0, pending: true, success: true },
};

async function exercise(browser, bundle, name, scenario) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const events = [];
  const posts = [];
  const errors = [];
  const history = [];
  const html = fixtures.documentFor({ mixed: true, automation: !scenario.pending || scenario.cached })
    .replace('data-posted-successfully="false"', 'data-posted-successfully="' + Boolean(scenario.success) + '"');
  let reads = 0;
  try {
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ storage }) => {
      crypto.getRandomValues = bytes => bytes.fill(9);
      Date.now = () => 123456789;
      if (storage) Storage.prototype.setItem = () => { throw new Error('blocked'); };
    }, scenario);
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname.slice(1);
      if (url.origin === 'http://localhost' && file === 'cart' && request.method() === 'GET') {
        return route.fulfill({ contentType: 'text/html', body: html });
      }
      if (url.origin === 'http://localhost' && /^assets\/[\w.-]+\.(css|js)$/.test(file)) {
        return route.fulfill({ contentType: file.endsWith('.js') ? 'application/javascript' : 'text/css',
          body: bundle[file] ?? readFileSync(file) });
      }
      events.push(request.method() + ' ' + url.href);
      if (url.origin !== 'http://localhost') return route.abort();
      if (file === 'cart.js') {
        const patch = name === 'stale' && reads === 2 ? { note: 'new cart' }
          : reads ? scenario.next ?? scenario.initial : scenario.initial;
        reads++;
        return route.fulfill({ json: { ...cart, ...patch } });
      }
      if (file.startsWith('variants/')) {
        const available = name === 'confirmed' || file.includes('46484258652357');
        return route.fulfill({ contentType: 'text/html', body: available
          ? '<div class="pickup-availability-list__item"><h3>1411 6th Ave</h3></div>' : '' });
      }
      if (file !== 'apps/rhino-quote-draft') return route.abort();
      posts.push(request.postData());
      if (name === 'lost') return route.abort();
      if (name === 'retry' && posts.length === 1) return route.fulfill({ status: 429, json: {} });
      if (name === 'rejected') return route.fulfill({ status: 422, json: {} });
      const reference = name === 'mismatch' ? 'KQ-ABCDEF-3' : request.postDataJSON().quoteReference;
      return route.fulfill({ json: { storedInShopifyAdmin: true, reference, staffIdentifier: '#D7' } });
    });
    const mode = page.locator('rhino-quote-mode');
    const snapshot = async () => {
      await page.waitForLoadState('networkidle');
      history.push(await mode.evaluate(el => ({
        state: el.submissionState, focus: document.activeElement.outerHTML.split('>')[0],
        reference: el.reference, status: el.status.outerHTML, shipping: el.querySelector('#RhinoFulfillmentShipping').checked,
        busy: el.form.getAttribute('aria-busy'), controls: [...el.querySelectorAll('button')].map(b => [b.hidden, b.disabled, b.getAttribute('aria-disabled')]),
        pickup: el.querySelector('[data-rhino-pickup-checkout]').disabled,
        local: { ...localStorage }, session: { ...sessionStorage },
      })));
    };
    await page.goto('http://localhost/cart');
    if (scenario.pending) {
      if (scenario.cached) {
        await mode.evaluate(el => localStorage.setItem(el.draftClient.ACTIVE_REQUEST_KEY, JSON.stringify({
          reference: 'KQ-ABCDEF-3', state: 'submitting',
        })));
      } else {
        await mode.evaluate(el => sessionStorage.setItem(el.pendingKey, JSON.stringify({
          cartSignature: el.signature, reference: 'KQ-ABCDEF-3', status: 'pending',
        })));
      }
      await page.reload();
    } else {
      await mode.evaluate(async el => {
        await el.baselinePromise;
        el.querySelector('#RhinoFulfillmentShipping').click();
        for (const field of el.form.querySelectorAll('[required]')) {
          if (field.type === 'radio') {
            if (!el.form.elements.namedItem(field.name).value) field.click();
          } else if (field.tagName === 'SELECT') field.value = 'WI';
          else field.value = field.type === 'email' ? 'test@example.invalid' : '53024';
        }
        if (!el.form.checkValidity()) throw new Error('Incomplete fixture');
        await el.submitDraftOrder();
      });
    }
    await snapshot();
    if (name === 'retry') {
      assert.equal(history[0].state, 'failed');
      await mode.evaluate(el => el.submitDraftOrder());
      assert.equal(posts[0], posts[1]);
      await snapshot();
    }
    if (name === 'reuse') {
      await mode.evaluate(el => el.submitDraftOrder());
      await snapshot();
    }
    if (scenario.reload) {
      await page.reload();
      await mode.evaluate(el => el.baselinePromise);
      await snapshot();
    }
    assert.deepEqual(errors, []);
    assert.equal(history.at(-1).state, scenario.state);
    assert.equal(history.at(-1).pickup, name !== 'confirmed');
    assert.equal(events.filter(event => event.includes('/variants/')).length, scenario.pending || scenario.reload ? 4 : 2);
    assert.equal(posts.length, scenario.posts);
    assert.equal(reads, scenario.cached ? 2 : scenario.pending ? 0 : 2 + Number(Boolean(scenario.reload || name === 'retry' || name === 'reuse')));
    assert.ok(!events.some(event => /contact|checkout/.test(event)));
    assert.doesNotMatch(posts.join(''), /synthetic-token|_internal/);
    return { events: events.sort(), posts, history };
  } finally { await page.close(); }
}

test('Trade cart parity against B12A9', async t => {
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  t.after(() => browser.close());
  for (const [name, scenario] of Object.entries(cases)) {
    await t.test(name, async () => {
      const candidate = scenario.cached ? { ...current, [files[0]]: original[files[0]] } : current;
      const [before, after] = await Promise.all([original, candidate].map(bundle => exercise(browser, bundle, name, scenario)));
      assert.deepEqual(after, before);
    });
  }
});
