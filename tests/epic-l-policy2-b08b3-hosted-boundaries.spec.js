'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function installTurnstileHarness(page) {
  await expect(page.locator('[data-policy2-intake] .machine-entry')).toHaveCount(1);
  const rootMarkup = await page.locator('[data-policy2-intake]').evaluate((root) => root.outerHTML);
  await page.evaluate((markup) => {
    document.body.innerHTML = markup;
    const root = document.querySelector('[data-policy2-intake]');
    root.querySelector('[data-machine-list]').replaceChildren();
    root.dataset.demo = 'false';
    root.dataset.turnstileSiteKey = 'b08b3-browser-proof-site-key';
    window.__turnstileOptions = [];
    window.__turnstileResets = [];
    window.turnstile = {
      render(_target, options) {
        window.__turnstileOptions.push(options);
        return window.__turnstileOptions.length - 1;
      },
      reset(widgetId) { window.__turnstileResets.push(widgetId); },
    };
  }, rootMarkup);
  await page.addScriptTag({ url: '/intake.js?b08b3-lifecycle' });
  await expect.poll(() => page.evaluate(() => window.__turnstileOptions.length)).toBeGreaterThanOrEqual(2);
}

test('Turnstile expiration error timeout and interrupted attempts replace the token', async ({ page }) => {
  await page.goto('/');
  await installTurnstileHarness(page);
  await page.evaluate(() => {
    const options = window.__turnstileOptions.at(-2);
    options.callback('token-one');
    options['expired-callback']();
    options.callback('token-two');
    options['error-callback']();
    options.callback('token-three');
    options['timeout-callback']();
  });
  await expect.poll(() => page.evaluate(() => window.__turnstileResets.length)).toBe(3);
  await expect(page.locator('form[data-intake-form=REGISTRATION]')).not.toHaveAttribute('data-turnstile-token');

  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, options) => String(url).includes('/v1/intake/')
      ? Promise.resolve(new Response(JSON.stringify({ error: { message: 'Synthetic interrupted delivery' } }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      : originalFetch(url, options);
    window.__turnstileOptions.at(-2).callback('token-four');
  });
  const form = page.locator('form[data-intake-form=REGISTRATION]');
  await form.locator('select[name=machineKey]').first().selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Send registration' }).click();
  await expect(form.locator('[data-error-summary]')).toContainText('Synthetic interrupted delivery');
  await expect.poll(() => page.evaluate(() => window.__turnstileResets.length)).toBe(4);
});

test('unchanged retry keeps its idempotency identity while edited content receives a new one', async ({ page }) => {
  await page.goto('/');
  await installTurnstileHarness(page);
  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, options) => String(url).includes('/v1/intake/')
      ? Promise.resolve(new Response(JSON.stringify({ error: { message: 'Retry the synthetic request' } }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      : originalFetch(url, options);
  });
  const form = page.locator('form[data-intake-form=REGISTRATION]');
  await form.locator('select[name=machineKey]').first().selectOption({ index: 1 });
  await page.evaluate(() => window.__turnstileOptions.at(-2).callback('first-token'));
  await form.getByRole('button', { name: 'Send registration' }).click();
  const first = await form.getAttribute('data-idempotency-key');
  expect(first).toMatch(/^browser-/);

  await page.evaluate(() => window.__turnstileOptions.at(-2).callback('replacement-token'));
  await form.getByRole('button', { name: 'Send registration' }).click();
  expect(await form.getAttribute('data-idempotency-key')).toBe(first);

  await form.locator('select[name=firstUseState]').selectOption('NOT_STARTED');
  await page.evaluate(() => window.__turnstileOptions.at(-2).callback('edited-token'));
  await form.getByRole('button', { name: 'Send registration' }).click();
  expect(await form.getAttribute('data-idempotency-key')).not.toBe(first);
});

test('proof copy, machine-version uncertainty, accessibility, and mobile layout remain explicit', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByText('Do not enter real customer or machine information.')).toBeVisible();
  await expect(page.getByText(/continue with another registration/)).toBeVisible();
  const catalog = await page.evaluate(() => fetch('/v1/catalog').then((response) => response.json()));
  expect(catalog.machines.every((machine) => machine.machineVersion === null && machine.machineVersionDisposition === 'CATALOG_DOES_NOT_ESTABLISH_HARDWARE_REVISION')).toBe(true);
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});
