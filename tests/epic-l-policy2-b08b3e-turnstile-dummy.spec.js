'use strict';

const assert = require('node:assert/strict');
const { test, expect } = require('@playwright/test');
const { verifyTurnstile } = require('../server/epic-l-policy2-intake/turnstile');

async function openLoopbackForm(page, baseURL, sitekey) {
  assert.equal(new URL(baseURL).hostname, '127.0.0.1');
  await page.route(new URL('/', baseURL).href, async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace('data-demo="true"', 'data-demo="false"')
      .replace('data-turnstile-site-key=""', `data-turnstile-site-key="${sitekey}"`);
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  return page.locator('form[data-intake-form=REGISTRATION]');
}

test('always-pass dummy sitekey provides a token to the native loopback form', async ({ page, baseURL }) => {
  const form = await openLoopbackForm(page, baseURL, '1x00000000000000000000AA');
  await expect.poll(() => form.evaluate((element) => Boolean(element.dataset.turnstileToken)), { timeout: 20_000 }).toBe(true);
});

test('always-fail dummy sitekey exposes a retry without clearing the loopback form', async ({ page, baseURL }) => {
  const form = await openLoopbackForm(page, baseURL, '2x00000000000000000000AB');
  const machine = form.locator('select[name=machineKey]').first();
  const [picked] = await machine.selectOption({ index: 1 });
  await expect(form.getByRole('button', { name: 'Retry verification' })).toBeVisible({ timeout: 20_000 });
  await expect(form.locator('[data-verification-status]')).toHaveAttribute('data-verification-code', /^TURNSTILE_WIDGET_\d{6}$/);
  await expect(form).not.toHaveAttribute('data-turnstile-token');
  await expect(machine).toHaveValue(picked);
});

test('official Siteverify dummy responses fail closed at the appropriate checks', async () => {
  const verify = (fixtureSecret) => verifyTurnstile({
    token: 'XXXX.DUMMY.TOKEN.XXXX',
    action: 'private_registration',
    env: {
      TURNSTILE_MODE: 'remote',
      TURNSTILE_EXPECTED_ACTIONS: 'private_registration',
      TURNSTILE_EXPECTED_HOSTNAMES: 'localhost',
      TURNSTILE_SECRET: fixtureSecret,
    },
  });
  await Promise.all([
    // The pass fixture has no action and reports example.com. It must fail the intake binding checks.
    assert.rejects(verify('1x0000000000000000000000000000000AA'), { code: 'TURNSTILE_ACTION_MISMATCH' }),
    assert.rejects(verify('2x0000000000000000000000000000000AA'), { code: 'TURNSTILE_REJECTED' }),
    assert.rejects(verify('3x0000000000000000000000000000000AA'), { code: 'TURNSTILE_EXPIRED_OR_REPLAYED' }),
  ]);
});
