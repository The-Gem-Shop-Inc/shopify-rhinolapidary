'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function signIn(page, name) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(name);
}

test('assigned employee reviews an uncertain delivery and retries the same save with a keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await signIn(page, 'Kevin');
  await page.locator('#records').getByRole('button', { name: /Technical support.*Acknowledged/i }).click();
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Record details' });
  await expect(panel.getByText('Assigned request recovery', { exact: false })).toBeVisible();
  await expect(panel.getByText(/Delivery uncertain/)).toBeVisible();
  await expect(panel.getByText(/Delivery must be confirmed/)).toBeVisible();
  const sent = [];
  await page.route('**/api/cases/*/notifications', async (route) => {
    sent.push(route.request().postDataJSON().commandId);
    const response = await route.fetch();
    if (sent.length === 1) {
      expect(response.ok()).toBeTruthy();
      await route.abort();
    } else await route.fulfill({ response });
  });
  const review = panel.getByRole('button', { name: 'Review request acknowledgement' });
  await review.focus();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Confirm outcome' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('could not confirm the save');
  await panel.getByRole('button', { name: 'Retry the same save' }).click();
  await expect(panel.getByText('Delivery confirmed · 1 attempt')).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[0]).toBe(sent[1]);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
});

test('oversight can review warning evidence and case visibility alone cannot reveal notifications', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await signIn(page, 'Sarah');
  await page.locator('#records').getByRole('button', { name: /Technical support.*Safety review/i }).click();
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toHaveCount(0);
  await signIn(page, 'Stephanie');
  await page.locator('#records').getByRole('button', { name: /Technical support.*Safety review/i }).click();
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Record details' });
  await expect(panel.getByText(/Failed-delivery oversight/)).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Internal incident alert' }) })
    .getByText('Accepted by service · 1 attempt')).toBeVisible();
  await panel.getByRole('button', { name: 'Review customer safety warning' }).click();
  await panel.getByRole('button', { name: 'Confirm outcome' }).click();
  await expect(panel.getByText('Delivery confirmed · 1 attempt')).toBeVisible();
  await panel.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(panel.getByText(/safety hold/i).first()).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Review safety concern' })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
});
