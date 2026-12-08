'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function signIn(page, name) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(name);
}

test('role views keep personal work, technical review, and delegation separate', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const rows = page.locator('#records');
  const details = page.getByRole('region', { name: 'Record details' });

  await signIn(page, 'Avery · Product Owner');
  await expect(page.getByRole('button', { name: 'Staff access' })).toBeVisible();
  await page.getByRole('button', { name: 'Support requests' }).click();
  await expect(page.getByRole('button', { name: 'All requests', exact: true })).toHaveCount(0);
  await rows.getByRole('button', { name: /Warranty question/ }).click();
  await expect(details.getByRole('button', { name: 'Add private note' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Assign request' })).toHaveCount(0);

  await signIn(page, 'Veronica');
  await page.getByRole('button', { name: 'Support requests' }).click();
  await expect(page.getByRole('button', { name: 'All requests', exact: true })).toBeVisible();
  await rows.getByRole('button', { name: /Warranty question/ }).click();
  await expect(details.getByRole('button', { name: 'Assign request' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Add private note' })).toHaveCount(0);

  await signIn(page, 'Kevin');
  await expect(page.getByRole('button', { name: 'Technical and review requests' })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.getByRole('button', { name: /Technical support.*Safety review/ })).toBeVisible();
  await expect(rows.getByRole('button', { name: /Warranty question|Parts question/ })).toHaveCount(0);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
});
