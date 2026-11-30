'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

test('registration journey supports multiple machines and keeps technical identities private', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /register a machine/i })).toBeVisible();
  const model = page.locator('[data-machine-list] select[name=machineKey]').first();
  await expect(model.locator('option')).not.toHaveCount(1);
  await page.getByRole('button', { name: 'Add another machine' }).click();
  await expect(page.locator('.machine-entry')).toHaveCount(2);
  await model.selectOption({ index: 1 });
  await page.locator('.machine-entry').nth(1).locator('select[name=machineKey]').selectOption({ index: 2 });
  await page.locator('form[data-intake-form=REGISTRATION] input[name=email]').fill('browser@example.invalid');
  await page.getByRole('button', { name: 'Send registration' }).click();
  await expect(page.locator('form[data-intake-form=REGISTRATION] [data-form-status]')).toContainText('Received for private review');
  await expect(page.locator('body')).not.toContainText('gid://shopify');
  await expect(page.locator('body')).not.toContainText('IDENTITY_VERIFICATION_REQUIRED');
});

test('support journey preserves private safety language and recovers validation errors', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Ask for support' }).click();
  await page.getByRole('button', { name: 'Send support request' }).click();
  await expect(page.locator('form[data-intake-form=SUPPORT] input[name=email]')).toBeFocused();
  const form = page.locator('form[data-intake-form=SUPPORT]');
  await form.locator('input[name=email]').fill('support@example.invalid');
  await form.locator('select[name=category]').selectOption('TECHNICAL_GUIDANCE');
  await form.locator('select[name=machineKey]').selectOption({ index: 1 });
  await form.locator('textarea[name=summary]').fill('A synthetic machine stopped unexpectedly.');
  await form.getByLabel('Yes', { exact: true }).check();
  await form.getByRole('button', { name: 'Send support request' }).click();
  await expect(form.locator('[data-form-status]')).toContainText('Received for private review');
  await expect(page.locator('body')).not.toContainText('SAFETY_HOLD');
});

test('tabs and repeatable controls work by keyboard', async ({ page }) => {
  await page.goto('/');
  const registration = page.getByRole('tab', { name: 'Register machines' });
  await registration.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Ask for support' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(registration).toBeFocused();
  await page.getByRole('button', { name: 'Add another machine' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.machine-entry')).toHaveCount(2);
  await page.getByRole('button', { name: 'Remove machine 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.machine-entry')).toHaveCount(1);
});

test('interface has no automatically detectable WCAG A or AA violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('mobile layout avoids horizontal overflow and retains controls', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client);
  await expect(page.getByRole('button', { name: 'Send registration' })).toBeVisible();
});

test('operational endpoints remain unavailable from manipulated browser requests', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const [activation, attachments, privateRecord] = await Promise.all([
      fetch('/v1/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
      fetch('/v1/attachments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
      fetch('/v1/private/cases/example'),
    ]);
    return [activation.status, attachments.status, privateRecord.status];
  });
  expect(result).toEqual([403, 501, 403]);
});
