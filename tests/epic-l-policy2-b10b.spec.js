'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

test('Discord proof recovery displays the correct channel semantics and keeps the safety hold', async ({ page }) => {
  const { startDiscordProof, runDiscordProof } = await import('../scripts/lib/epic-l-policy2/b10b-proof.mjs');
  const { discordFixture, message, channel } = await import('./fixtures/epic-l-policy2-b10b-fixture.mjs');
  const runtime = await startDiscordProof();
  try {
    const fixture = discordFixture('lost');
    const { caseReference } = await runDiscordProof(runtime, fixture.transport, { source: 'DISCORD_FIXTURE' });
    await runDiscordProof(runtime, fixture.transport, { source: 'DISCORD_FIXTURE', messageId: message });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(runtime.url + '/?request=' + caseReference);
    await page.getByLabel('Synthetic identity').selectOption({ label: 'Stephanie' });
    await page.getByRole('button', { name: 'Switch identity' }).click();
    const details = page.getByRole('region', { name: 'Record details' });
    await details.getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(details.getByText('Outcome needs investigation · 1 attempt')).toBeVisible();
    const review = details.getByRole('button', { name: 'Review internal incident alert' });
    await review.focus();
    await page.keyboard.press('Enter');
    await expect(details.getByRole('button', { name: 'Confirm outcome' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(details.getByText('Channel message created · 1 attempt')).toBeVisible();
    await details.getByText('Delivery activity', { exact: true }).click();
    await expect(details.getByText('Verified against the local Discord fixture')).toBeVisible();
    await expect(details.getByText(channel)).toHaveCount(0);
    await expect(details.getByText('Discord diagnostics', { exact: true })).toHaveCount(0);
    await expect(details.getByText(/safety review/i).first()).toBeVisible();
    expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
  } finally { await runtime.close(); }
});
