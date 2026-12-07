'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const details = (page) => page.getByRole('region', { name: 'Record details' });
const sections = (page) => page.getByRole('navigation', { name: 'Workspace sections' });
const axe = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
async function signIn(page, name) {
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(name);
}
async function caseSearch(page, search) {
  await page.getByRole('searchbox', { name: 'Search cases' }).fill(search);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await page.getByRole('button', { name: new RegExp(search, 'i') }).first().click();
}
async function action(page, name, values) {
  const scope = details(page);
  await scope.getByRole('combobox', { name: 'Action', exact: true }).selectOption({ label: name });
  for (const [caption, value] of Object.entries(values)) {
    if (['Assigned owner', 'Next state', 'Evidence for decision'].includes(caption)) {
      await scope.getByRole('combobox', { name: caption, exact: true }).selectOption({ label: value });
    } else await scope.getByRole('textbox', { name: caption, exact: true }).fill(value);
  }
  await scope.getByRole('button', { name: 'Save action' }).click();
  await expect(page.getByRole('status')).toContainText('Action saved');
  await expect(scope.getByRole('heading', { level: 2 })).toBeVisible();
}

test('queue coordinator assigns an eligible case and the owner records an evidential triage', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'Queue coordinator');
  await caseSearch(page, 'Unassigned intake');
  await expect(details(page).getByText('Unassigned', { exact: true })).toBeVisible();
  await action(page, 'Assign case', { 'Assigned owner': 'Case owner', 'Reason': 'Synthetic routing decision for initial review.' });
  await expect(details(page).getByText('Assigned to Case owner')).toBeVisible();
  await signIn(page, 'Case owner');
  await caseSearch(page, 'Assigned bench vibration');
  await expect(details(page)).toContainText('Original receipt');
  const initialVersion = await details(page).locator('dt').filter({ hasText: /^Version$/ }).locator('xpath=following-sibling::dd[1]').innerText();
  await action(page, 'Add private note', { 'Staff observation': 'Fixture review note for intake triage.' });
  await expect(details(page).getByText('Fixture review note for intake triage.')).toBeVisible();
  await action(page, 'Record evidence reference', { 'Staff observation': 'Synthetic evidence assertion for this case.' });
  await expect(details(page).getByText('Evidence reference recorded')).toBeVisible();
  await action(page, 'Change case state', { 'Next state': 'Triaged' });
  await expect(details(page).getByText('Acknowledged → Triaged')).toBeVisible();
  await expect(details(page).locator('dt').filter({ hasText: /^Version$/ }).locator('xpath=following-sibling::dd[1]'))
    .toHaveText(String(Number(initialVersion) + 3));
  await details(page).getByRole('combobox', { name: 'Action', exact: true }).selectOption({ label: 'Add private note' });
  expect((await axe(page)).violations).toEqual([]);
});

test('case scope blocks ordinary safety moves and the fallback has no disposition action', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'Case owner');
  await caseSearch(page, 'Private safety hold');
  await expect(details(page).getByText('Ordinary transitions are locked during a private safety hold.')).toBeVisible();
  await expect(details(page).getByRole('option', { name: 'Change case state' })).toHaveCount(0);
  await signIn(page, 'Warehouse fallback');
  await caseSearch(page, 'Private safety hold');
  await expect(details(page)).not.toContainText('Original receipt');
  await expect(details(page).getByRole('combobox', { name: 'Action', exact: true })).toHaveCount(0);
  await expect(sections(page).getByRole('button', { name: 'Registrations' })).toBeHidden();
});

test('registration and recovery evidence are usable with keyboard and a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to workspace' })).toBeFocused();
  await signIn(page, 'Kevin authority fixture');
  const registrationTab = sections(page).getByRole('button', { name: 'Registrations' });
  await registrationTab.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Registrations' })).toBeVisible();
  await page.locator('#records button').first().click();
  await expect(details(page)).toContainText('Machine version');
  await expect(details(page)).toContainText('Variant');
  await expect(details(page)).toContainText('Warranty coverage is undetermined');
  await expect(details(page).getByRole('heading', { level: 2 })).toBeFocused();
  await sections(page).getByRole('button', { name: 'Recovery' }).click();
  await page.getByRole('button', { name: /Failed receipt/ }).click();
  await expect(details(page).getByRole('heading', { name: 'Failed processing receipt' })).toBeVisible();
  await expect(details(page).getByText(/Attempt 5.*Retry required/)).toBeVisible();
  await expect(details(page)).toContainText('staff investigation is required');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const { violations } = await axe(page);
  expect(violations).toEqual([]);
});
