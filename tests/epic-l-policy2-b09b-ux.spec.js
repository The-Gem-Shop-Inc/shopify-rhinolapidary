'use strict';

const { randomUUID } = require('node:crypto');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const detail = (page) => page.getByRole('region', { name: 'Record details' });
const records = (page) => page.locator('#records');
const tab = (page, name) => detail(page).getByRole('navigation', { name: 'Record sections' }).getByRole('button', { name, exact: true });
const announcement = (page) => page.locator('#notice');
const technicalToken = /gid:\/\/|rcpt_[\da-z]|case_[\w-]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}|RETRY_REQUIRED|SAFETY_HOLD|Record version/;
const note = (page) => detail(page).getByRole('textbox', { name: 'Private note', exact: true });

async function signIn(page, identity) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: identity });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(identity);
}
async function openAssigned(page) {
  await page.goto('/');
  await signIn(page, 'Case owner');
  await expect(page.getByRole('button', { name: 'My requests' })).toHaveAttribute('aria-pressed', 'true');
  const item = records(page).getByRole('button', { name: /Case owner/i }).first();
  const id = await item.getAttribute('data-record');
  await item.click();
  await expect(detail(page).getByRole('heading', { name: 'What the customer reported' })).toBeVisible();
  return id;
}
async function axe(page) {
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
}

test.describe('B09B task-oriented acceptance @ux', () => {
  test('desktop keeps report, search context and administrative details in their respective views', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/');
    await signIn(page, 'Queue coordinator');
    const search = page.getByRole('searchbox', { name: 'Search requests' });
    await search.fill('Technical support');
    await search.press('Enter');
    await expect(records(page).getByRole('button', { name: /Technical support/ })).toHaveCount(3);
    await search.fill('BeadMaster');
    await search.press('Enter');
    await records(page).getByRole('button', { name: /BeadMaster.*Case owner/i }).first().click();
    const panel = detail(page);
    await expect(panel.getByRole('heading', { name: 'What the customer reported' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Assign request' })).toBeVisible();
    await expect(panel).not.toContainText(technicalToken);
    await expect(records(page)).not.toContainText(technicalToken);
    await tab(page, 'Administrative details').click();
    await expect(panel.getByText('Record version', { exact: true })).toBeVisible();
    await expect(panel.getByText(/gid:\/\/shopify\/ProductVariant/)).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Administrative details' })).toBeFocused();
    await page.getByRole('button', { name: 'Machine registrations' }).click();
    await page.getByRole('button', { name: 'Support requests' }).click();
    await expect(search).toHaveValue('BeadMaster');
    await expect(panel.getByRole('heading', { name: 'Administrative details' })).toBeVisible();
    await tab(page, 'Overview').click();
    await axe(page);
  });

  test('tablet safety review exposes scope and restores keyboard focus on return', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1000 });
    await page.goto('/');
    await signIn(page, 'Warehouse fallback');
    await expect(page.getByRole('button', { name: 'Unassigned', exact: true })).toHaveCount(0);
    const safetyRequest = records(page).getByRole('button', { name: /Safety review/ });
    const id = await safetyRequest.getAttribute('data-record');
    await safetyRequest.focus();
    await page.keyboard.press('Enter');
    const panel = detail(page);
    await expect(panel.getByRole('heading', { level: 2 })).toBeFocused();
    await expect(panel).toContainText('Ordinary status changes are paused');
    await expect(panel).toContainText('customer’s report is restricted');
    await expect(tab(page, 'Evidence')).toHaveCount(0);
    await expect(tab(page, 'Administrative details')).toHaveCount(0);
    await expect(panel).not.toContainText(technicalToken);
    const restricted = await (await page.request.get('/api/cases/' + id)).json();
    expect(restricted).toMatchObject({ issue: null, receipt: null, machineIdentity: null, evidence: [], mayViewEvidence: false, version: null });
    await axe(page);
    await panel.getByRole('button', { name: 'Back to requests' }).click();
    await expect(safetyRequest).toBeFocused();
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('stale save keeps draft and requires a review before a new decision', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const id = await openAssigned(page);
    const url = '/api/cases/' + id;
    await detail(page).getByRole('button', { name: 'Add private note' }).click();
    await note(page).fill('Draft I started before another employee saved.');
    const original = await (await page.request.get(url)).json();
    const changed = await page.request.post(url + '/commands', {
      headers: { Origin: new URL(page.url()).origin },
      data: { operation: 'note', text: 'Other session updated this request.', expectedVersion: original.version, commandId: randomUUID() },
    });
    expect(changed.ok()).toBe(true);
    await detail(page).getByRole('button', { name: 'Save private note' }).click();
    const alert = detail(page).getByRole('alert');
    await expect(alert).toContainText('Someone updated this request.');
    await expect(alert).toBeFocused();
    await expect(alert.getByText('RECORD_VERSION_CONFLICT')).toBeHidden();
    await expect(note(page)).toHaveValue('Draft I started before another employee saved.');
    await expect(detail(page).getByRole('button', { name: 'Save private note' })).toBeDisabled();
    await axe(page);
    await detail(page).getByRole('button', { name: 'Review latest request' }).click();
    await expect(announcement(page)).toContainText('Your draft is still here');
    await expect(note(page)).toHaveValue('Draft I started before another employee saved.');
    await detail(page).getByRole('button', { name: 'Save private note' }).click();
    await expect(announcement(page)).toHaveText('Request updated.');
    await tab(page, 'Activity').click();
    await expect(detail(page).getByText('Other session updated this request.')).toBeVisible();
    await expect(detail(page).getByText('Draft I started before another employee saved.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('ambiguous response retries the unchanged command against actual local D1', async ({ page }) => {
    const id = await openAssigned(page);
    const url = '/api/cases/' + id;
    const original = await (await page.request.get(url)).json();
    const seen = [];
    const commits = [];
    await page.route('**' + url + '/commands', async (route) => {
      seen.push(route.request().postDataJSON());
      const response = await route.fetch();
      commits.push(await response.json());
      if (seen.length === 1) await route.abort('failed');
      else await route.fulfill({ response, json: commits.at(-1) });
    });
    await detail(page).getByRole('button', { name: 'Add private note' }).click();
    await note(page).fill('Only one note after a lost response.');
    await detail(page).getByRole('button', { name: 'Save private note' }).click();
    await expect(detail(page).getByRole('alert')).toContainText('could not confirm the save');
    await expect(note(page)).toBeDisabled();
    await expect(note(page)).toHaveValue('Only one note after a lost response.');
    await detail(page).getByRole('button', { name: 'Retry same save' }).click();
    await expect(announcement(page)).toHaveText('Request updated.');
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
    expect(commits.map(({ replayed }) => replayed)).toEqual([false, true]);
    const current = await (await page.request.get(url)).json();
    expect(current.version).toBe(original.version + 1);
    await tab(page, 'Activity').click();
    await expect(detail(page).getByText('Only one note after a lost response.')).toHaveCount(1);
  });
});
