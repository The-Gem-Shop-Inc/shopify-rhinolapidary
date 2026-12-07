'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function signIn(page, name) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(name);
}

test('individual Warehouse access and the two administrator roles remain distinct in the workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('/');
  expect(response.status()).toBe(200);
  await expect(page.getByLabel('Synthetic identity')).toBeVisible();
  await expect(page.getByRole('option', { name: 'Warehouse mailbox' })).toHaveCount(0);
  await expect(page.getByRole('option', { name: 'Vejdi' })).toHaveCount(0);
  await signIn(page, 'Warehouse employee · second individual');
  await expect(page.getByRole('button', { name: 'Department requests' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'All requests', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Staff access' })).toBeHidden();
  await page.locator('#records').getByRole('button', { name: /Parts question/ }).click();
  const details = page.getByRole('region', { name: 'Record details' });
  await expect(details).toContainText('Replacement parts for Warehouse review');
  await expect(details).toContainText('Backup responsibility');
  await expect(details).toContainText('Sarah');
  await expect(details.getByRole('button', { name: 'Add private note' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: 'Administrative details' })).toHaveCount(0);
  const access = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(access.violations).toEqual([]);

  await signIn(page, 'Avery · Product Owner');
  await expect(page.getByRole('heading', { name: 'Staff access' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Support requests' })).toBeHidden();
  await signIn(page, 'Veronica');
  await expect(page.getByRole('button', { name: 'Support requests' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Staff access' })).toBeVisible();
  await page.getByRole('button', { name: 'Awaiting assignment' }).click();
  await page.locator('#records').getByRole('button', { name: /Manufacturer referral/ }).click();
  await expect(details.getByRole('button', { name: 'Assign request' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Record safety review outcome' })).toHaveCount(0);
});
