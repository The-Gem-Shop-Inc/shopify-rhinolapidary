'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { installHarness, showChecklist, PROOF } = require('./accept-epic-l-policy2-b08b3e-browser.js');

test('browser harness exercises the proof routes and returns only sanitized evidence', async (t) => {
  const received = [];
  const registration = '/v1/intake/registration';
  const support = '/v1/intake/support';
  const regId = 'rcpt_aaaaaaaaaaaaaaaa';
  const capability = 'mock-reg-capability';
  const reply = (status, body) => Response.json(body, { status });
  const reject = (code) => reply(403, { error: { code, message: 'mock-private-error' } });
  const regForm = { dataset: { turnstileToken: 'mock-unused' } };
  const now = t.mock.method(Date, 'now', () => 100_000);
  t.after(() => {
    delete global.window;
    delete global.document;
    delete global.location;
  });
  global.location = new URL('https://example.invalid');
  assert.throws(() => installHarness(PROOF), /Proof origin/);
  global.location = new URL(PROOF);
  global.document = { querySelector: () => regForm };
  global.window = { fetch: async (url, init) => {
    const path = new URL(url, PROOF).pathname;
    if (path.startsWith('/v1/receipts/')) {
      if (path === `/v1/receipts/${regId}` && init.headers.Authorization === `Receipt ${capability}`) return reply(200, { receipt: { receiptId: regId } });
      return reply(404, { error: { code: 'RECEIPT_NOT_FOUND' } });
    }
    const payload = JSON.parse(init.body);
    received.push({ path, payload });
    if (payload.turnstileToken.startsWith('invalid-')) return reject('TURNSTILE_REJECTED');
    if (payload.turnstileToken === 'mock-wrong-action') return reject('TURNSTILE_ACTION_MISMATCH');
    const replay = payload.turnstileToken === 'mock-fresh'
      && received.filter((item) => item.payload.turnstileToken === 'mock-fresh').length > 1;
    if (payload.turnstileToken === 'mock-unused' || replay) {
      return reject('TURNSTILE_EXPIRED_OR_REPLAYED');
    }
    return reply(202, {
      receipt: { receiptId: regId, status: 'PROCESSING' }, receiptToken: capability, hidden: 'mock-private-payload',
    });
  } };
  const originalFetch = window.fetch;
  const harness = installHarness(PROOF);
  const send = (path, token) => window.fetch(path, {
    method: 'POST',
    body: JSON.stringify({
      contact: { email: 'synthetic@example.invalid' },
      idempotencyKey: 'mock-stable-key',
      turnstileToken: token,
    }),
  });
  const report = [];
  assert.equal((await send(registration, 'mock-unused')).status, 403);
  report.push(harness.result());
  assert.equal(harness.resetObserved(), false);
  delete regForm.dataset.turnstileToken;
  assert.equal(harness.resetObserved(), true);
  assert.equal(await harness.expire(), null);
  await assert.rejects(send(registration, 'mock-unused'), /form named/);
  harness.setPhase('fresh');
  assert.equal((await send(registration, 'mock-fresh')).status, 503);
  assert.equal(harness.result().status, 202);
  assert.equal(harness.result().pending, true);
  assert.equal(harness.result().stableIdentity, true);
  assert.equal(harness.result().replacedToken, true);
  report.push(harness.result());
  harness.setPhase('durable-retry');
  assert.equal((await send(registration, 'mock-retry')).status, 202);
  assert.equal(harness.result().receipt, regId);
  assert.equal(harness.result().stableIdentity, true);
  assert.equal(harness.result().replacedToken, true);
  report.push(harness.result());
  assert.equal((await harness.replay()).code, 'TURNSTILE_EXPIRED_OR_REPLAYED');
  harness.setPhase('wrong-action');
  await send(support, 'mock-wrong-action');
  assert.equal(harness.result().code, 'TURNSTILE_ACTION_MISMATCH');
  assert.equal(received.at(-1).path, registration);
  const checks = await harness.receiptChecks();
  assert.deepEqual([checks.missing.status, checks.correct.status, checks.foreign.status], [404, 200, 404]);
  now.mock.mockImplementation(() => 406_000);
  const expired = await harness.expire();
  assert.equal(expired.code, 'TURNSTILE_EXPIRED_OR_REPLAYED');
  assert.match(JSON.stringify({ report, checks, expired }), /rcpt_/);
  assert.doesNotMatch(JSON.stringify({ report, checks, expired }), /mock-|synthetic@example|idempotencyKey|receiptToken/);
  harness.dispose();
  assert.equal(window.fetch, originalFetch);
});

test('the manual checklist stops before form tests if the protected asset differs', async (t) => {
  const children = [];
  const panel = { append: (...items) => children.push(...items) };
  const formRoot = { prepend: () => {} };
  const originalFetch = t.mock.method(global, 'fetch', async () => new Response('prior intake script'));
  t.after(() => {
    delete global.location;
    delete global.document;
  });
  global.location = new URL(PROOF);
  global.document = {
    getElementById: () => null,
    querySelector: () => formRoot,
    createElement: (tag) => tag === 'section' ? panel : { setAttribute: () => {} },
  };
  await showChecklist();
  assert.deepEqual(originalFetch.mock.calls.map((call) => call.arguments), [
    ['/intake.js', { cache: 'no-store', redirect: 'error' }],
  ]);
  const [, instruction, next] = children;
  assert.match(instruction.textContent, /did not match the approved deployment/);
  assert.equal(next.hidden, true);
});
