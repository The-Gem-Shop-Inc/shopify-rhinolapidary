'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { mkdir } = require('node:fs/promises');
const { join } = require('node:path');

test('ordinary delivery history is chronological and failed safety delivery remains visible and restricted', async ({ page }) => {
  const { startB10C } = await import('../scripts/lib/epic-l-policy2/b10c-local.mjs');
  const { submitB09B } = await import('../scripts/lib/epic-l-policy2/b09b-local.mjs');
  const app = await startB10C({ b10d: true });
  try {
    const ordinary = await submitB09B(app.url);
    const safety = await submitB09B(app.url, { safety: 'YES' });
    const reference = (entry) => app.db.prepare('SELECT case_reference FROM private_support_cases WHERE receipt_id=?')
      .bind(entry.receipt.receiptId).first('case_reference');
    await app.tick();
    const warning = app.emailCalls.find(({ payload }) => payload.subject.includes('safety'));
    const acknowledgement = app.emailCalls.find(({ payload }) => payload.subject.includes('acknowledgement'));
    const at = new Date();
    expect((await app.event(acknowledgement, 'delivered', { occurred: at })).ok).toBeTruthy();
    expect((await app.event(acknowledgement, 'sent', { occurred: at })).ok).toBeTruthy();
    expect((await app.event(warning, 'bounced')).ok).toBeTruthy();
    await page.setViewportSize({ width: 1350, height: 960 });
    await page.goto(app.url + '/?request=' + await reference(ordinary));
    await page.getByLabel('Synthetic identity').selectOption({ label: 'Stephanie' });
    await page.getByRole('button', { name: 'Switch identity' }).click();
    const details = page.getByRole('region', { name: 'Record details' });
    await details.getByRole('button', { name: 'Notifications', exact: true }).click();
    const ordinaryItem = details.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Request acknowledgement' }) }).first();
    await expect(ordinaryItem.getByText('Delivered to recipient mail server', { exact: false }).first()).toBeVisible();
    const disclosure = ordinaryItem.getByText('Delivery activity', { exact: true });
    await expect(ordinaryItem.locator('details')).not.toHaveAttribute('open', '');
    await disclosure.focus();
    await page.keyboard.press('Enter');
    await expect(ordinaryItem.locator('ol li')).toHaveText([/Delivery attempt started/, /Email accepted for sending/, /Delivered to recipient mail server/]);
    const capture = process.env.B10D_CAPTURE_DIR;
    if (capture) {
      await mkdir(capture, { recursive: true });
      await page.screenshot({ path: join(capture, 'ordinary-delivery.png'), fullPage: true });
    }
    await page.setViewportSize({ width: 430, height: 940 });
    await page.goto(app.url + '/?request=' + await reference(safety));
    await details.getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(details.getByText('Recipient address rejected · 1 attempt')).toBeVisible();
    await expect(details.getByText('Delivery must be confirmed before this request can be resolved or closed.')).toBeVisible();
    await expect(details.getByRole('button', { name: 'Review customer safety warning' })).toBeVisible();
    if (capture) await page.screenshot({ path: join(capture, 'failed-safety-delivery.png'), fullPage: true });
    expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
  } finally { await app.close(); }
});
