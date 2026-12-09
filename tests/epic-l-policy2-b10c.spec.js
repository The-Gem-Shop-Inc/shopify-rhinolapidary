'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

test('staff can distinguish email and Discord, then reconcile email evidence without releasing safety', async ({ page }) => {
  const { startB10C } = await import('../scripts/lib/epic-l-policy2/b10c-local.mjs');
  const { submitB09B } = await import('../scripts/lib/epic-l-policy2/b09b-local.mjs');
  const runtime = await startB10C();
  try {
    const { receipt } = await submitB09B(runtime.url, { safety: 'YES' });
    const reference = await runtime.db.prepare('SELECT case_reference FROM private_support_cases WHERE receipt_id=?').bind(receipt.receiptId).first('case_reference');
    await runtime.tick();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(runtime.url + '/?request=' + reference);
    await page.getByLabel('Synthetic identity').selectOption({ label: 'Stephanie' });
    await page.getByRole('button', { name: 'Switch identity' }).click();
    const details = page.getByRole('region', { name: 'Record details' });
    await details.getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(details.getByText('Staff alert posted · 1 attempt')).toBeVisible();
    await expect(details.getByText('Email accepted for sending · 1 attempt')).toBeVisible();
    await expect(details.getByText('Customer email', { exact: true })).toBeVisible();
    await expect(details.getByText(/Internal staff alert/)).toBeVisible();
    expect((await runtime.event(runtime.emailCalls[0], 'bounced')).ok).toBeTruthy();
    await page.reload();
    await details.getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(details.getByText('Recipient address rejected · 1 attempt')).toBeVisible();
    const review = details.getByRole('button', { name: 'Review customer safety warning' });
    await review.focus();
    await page.keyboard.press('Enter');
    await expect(details.getByRole('button', { name: 'Confirm outcome' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(details.getByRole('button', { name: 'Review customer safety warning' })).toHaveCount(0);
    await expect(details.getByText(/Safety review/i).first()).toBeVisible();
    await expect(details.getByText('Delivery must be confirmed before this request can be resolved or closed.')).toBeVisible();
    await expect(details.getByText('fixture@example.invalid')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
  } finally { await runtime.close(); }
});
