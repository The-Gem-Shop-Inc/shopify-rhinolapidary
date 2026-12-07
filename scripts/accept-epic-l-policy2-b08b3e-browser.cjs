'use strict';

const assert = require('node:assert/strict');
const { createInterface } = require('node:readline/promises');
const { chromium } = require('playwright');

const PROOF = 'https://rhino-policy2-intake-proof.mayhemmojomeister.workers.dev';

// Installed only in the authenticated tab. No secret is returned to Playwright.
function installHarness(proof) {
  if (location.origin !== proof) throw new Error('Proof origin required');
  const original = window.fetch.bind(window);
  const registration = '/v1/intake/registration';
  const support = '/v1/intake/support';
  const form = (kind) => document.querySelector(`form[data-intake-form="${kind}"]`);
  const safeId = (id) => /^rcpt_[a-z0-9_]{16,80}$/.test(id || '') ? id : null;
  const safeCode = (code) => /^(TURNSTILE_[A-Z_]+|RECEIPT_NOT_FOUND|IDEMPOTENCY_CONFLICT|RATE_LIMITED)$/.test(code || '') ? code : null;
  let phase = 'invalid';
  let expired;
  let first;
  let second;
  let result;
  let submitted = false;

  async function summarize(response) {
    const body = await response.clone().json().catch(() => ({}));
    return {
      body,
      summary: {
        status: response.status,
        code: safeCode(body.error?.code),
        receipt: safeId(body.receipt?.receiptId),
        pending: body.receipt?.status === 'PROCESSING',
        at: new Date().toISOString(),
      },
    };
  }

  async function post(path, payload) {
    return (await summarize(await original(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }))).summary;
  }

  window.fetch = async (url, init) => {
    const target = new URL(url, proof);
    if (target.origin !== proof || ![registration, support].includes(target.pathname) || init?.method !== 'POST') {
      return original(url, init);
    }
    const payload = JSON.parse(init.body);
    if (payload.contact?.email !== 'synthetic@example.invalid') throw new Error('Synthetic contact required');
    const current = phase;
    const expectedPath = ['wrong-action', 'support'].includes(current) ? support : registration;
    if (submitted || target.pathname !== expectedPath) throw new Error('Use the form named in the terminal');
    submitted = true;
    if (current === 'invalid' && target.pathname === registration) {
      expired = { payload, capturedAt: Date.now() };
    }
    let outgoing = payload;
    if (current === 'invalid' && target.pathname === registration) {
      outgoing = { ...payload, turnstileToken: 'invalid-b08b3e-proof-token' };
    }
    const wrongAction = current === 'wrong-action' && target.pathname === support;
    if (wrongAction) {
      outgoing = { ...first.payload, turnstileToken: payload.turnstileToken };
    }
    const response = await original(wrongAction ? registration : url, { ...init, body: JSON.stringify(outgoing) });
    const { body, summary } = await summarize(response);
    if (target.pathname === registration && current === 'fresh' && response.ok) first = { payload, capability: body.receiptToken, id: summary.receipt };
    if (target.pathname === support && current === 'support' && response.ok) second = { capability: body.receiptToken, id: summary.receipt };
    const retry = current === 'fresh' ? expired : current === 'durable-retry' ? first : null;
    result = {
      ...summary, phase: current,
      ...(retry ? {
        stableIdentity: payload.idempotencyKey === retry.payload.idempotencyKey,
        replacedToken: payload.turnstileToken !== retry.payload.turnstileToken,
      } : {}),
    };
    // Model an ambiguous response after a real durable acknowledgement. This lets the
    // unchanged form exercise its native retry without inventing an idempotency key.
    if (current === 'fresh' && first) return new Response('{}', { status: 503 });
    return response;
  };

  window.b08b3eProof = {
    setPhase(next) { phase = next; result = null; submitted = false; },
    result() { return result; },
    resetObserved() { return form('REGISTRATION').dataset.turnstileToken !== expired.payload.turnstileToken; },
    async replay() { return post(registration, first.payload); },
    async expire() {
      if (!expired || Date.now() - expired.capturedAt < 305_000) return null;
      return post(registration, expired.payload);
    },
    remainingSeconds() { return Math.max(0, Math.ceil((expired.capturedAt + 305_000 - Date.now()) / 1000)); },
    async receiptChecks() {
      async function read(capability) {
        const response = await original(`/v1/receipts/${first.id}`, {
          headers: capability ? { Authorization: `Receipt ${capability}` } : {},
        });
        return (await summarize(response)).summary;
      }
      return { missing: await read(), correct: await read(first.capability), foreign: await read(second.capability) };
    },
    dispose() { window.fetch = original; expired = first = second = result = null; delete window.b08b3eProof; },
  };
}

async function main() {
  // No storageState, persistent profile, network capture, screenshot, tracing or HAR.
  delete process.env.DEBUG;
  delete process.env.PWDEBUG;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let browser;
  let page;
  try {
    browser = await chromium.launch({ headless: false });
    page = await browser.newPage();
    await page.goto(PROOF);
    await terminal.question('Sign in through Access in the opened browser. When the proof form is visible, press Enter here. ');
    assert.equal(new URL(page.url()).origin, PROOF, 'The proof form must be open');
    await page.evaluate(installHarness, PROOF);
    const reg = page.locator('form[data-intake-form="REGISTRATION"]');
    await reg.locator('[name=machineKey]').first().selectOption({ index: 1 });
    const result = () => page.evaluate(() => window.b08b3eProof.result());
    const step = async (phase, instruction) => {
      await page.evaluate((value) => window.b08b3eProof.setPhase(value), phase);
      await terminal.question(`${instruction} Press Enter here after the page responds. `);
      const observed = await result();
      assert.ok(observed?.phase === phase, 'The expected form submission was not observed');
      return observed;
    };
    const invalid = await step('invalid', 'Complete registration verification and click Send registration. The harness tests rejection, so an error is expected.');
    const widgetReset = await page.evaluate(() => window.b08b3eProof.resetObserved());
    const fresh = await step('fresh', 'Keep the registration fields unchanged. Complete the fresh challenge and send registration again. The harness simulates a response loss, so an error is expected.');
    assert.ok(fresh.receipt, 'The fresh retry must produce a receipt');
    const durableRetry = await step('durable-retry', 'Keep the registration fields unchanged. Complete the next challenge and send registration again to recover the same receipt.');
    const replay = await page.evaluate(() => window.b08b3eProof.replay());
    await page.getByRole('tab', { name: 'Ask for support' }).click();
    const support = page.locator('form[data-intake-form="SUPPORT"]');
    await support.locator('[name=email]').fill('synthetic@example.invalid');
    await support.locator('[name=category]').selectOption('TECHNICAL_GUIDANCE');
    await support.locator('[name=summary]').fill('SYNTHETIC: B08B-3E capability acceptance');
    await support.locator('[name=safetyConcern][value=NO]').check();
    const wrongAction = await step('wrong-action', 'Complete the support challenge and click Send support request. The harness tests the wrong action, so an error is expected.');
    const supportResult = await step('support', 'Complete the replacement support challenge and click Send support request.');
    assert.ok(supportResult.receipt, 'The support submission must produce a receipt');
    const capabilities = await page.evaluate(() => window.b08b3eProof.receiptChecks());
    const remaining = await page.evaluate(() => window.b08b3eProof.remainingSeconds());
    if (remaining) {
      console.log(`Waiting ${remaining} seconds to test a real unused but expired verification token.`);
      await new Promise((resolve) => setTimeout(resolve, remaining * 1000 + 250));
    }
    const expired = await page.evaluate(() => window.b08b3eProof.expire());
    const checks = { invalid, widgetReset, fresh, durableRetry, replay, wrongAction, support: supportResult, capabilities, expired };
    console.log(JSON.stringify(checks, null, 2));
    assert.ok(invalid.status === 403 && invalid.code === 'TURNSTILE_REJECTED'
      && widgetReset && fresh.status === 202 && fresh.pending && fresh.stableIdentity && fresh.replacedToken
      && durableRetry.status === 202 && durableRetry.receipt === fresh.receipt && durableRetry.stableIdentity && durableRetry.replacedToken
      && supportResult.status === 202 && replay.status === 403 && replay.code === 'TURNSTILE_EXPIRED_OR_REPLAYED'
      && wrongAction.status === 403 && wrongAction.code === 'TURNSTILE_ACTION_MISMATCH'
      && expired?.status === 403 && expired.code === 'TURNSTILE_EXPIRED_OR_REPLAYED'
      && capabilities.correct.status === 200 && capabilities.correct.receipt === fresh.receipt
      && capabilities.missing.status === 404 && capabilities.foreign.status === 404,
    'One or more hosted acceptance outcomes did not match');
  } finally {
    terminal.close();
    if (page) await page.evaluate(() => window.b08b3eProof?.dispose()).catch(() => {});
    await browser?.close();
  }
}

if (require.main === module) main().catch(() => {
  // Driver errors can include page or request details. Only emit the sanitized report above.
  console.error('Hosted proof did not complete or did not match expectations. Do not share raw browser diagnostics.');
  process.exitCode = 1;
});

module.exports = { installHarness, PROOF };
