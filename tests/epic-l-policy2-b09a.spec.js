'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const details = (page) => page.getByRole('region', { name: 'Record details' });
const sections = (page) => page.getByRole('navigation', { name: 'Workspace sections' });
const axe = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
async function signIn(page, name) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
  await expect(page.locator('#access-summary')).toContainText(name);
}
async function caseSearch(page, search) {
  await page.getByRole('searchbox', { name: 'Search requests' }).fill(search);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.locator('#records').getByRole('button', { name: new RegExp(search, 'i') }).first().click();
}
async function action(page, name, values, finish = name) {
  const scope = details(page);
  await scope.getByRole('button', { name, exact: true }).click();
  for (const [caption, value] of Object.entries(values)) {
    if (['Assigned employee', 'Supporting evidence'].includes(caption)) {
      await scope.getByRole('combobox', { name: caption, exact: true }).selectOption({ label: value });
    } else await scope.getByRole('textbox', { name: caption, exact: true }).fill(value);
  }
  await scope.getByRole('button', { name: finish, exact: true }).click();
  await expect(page.locator('#notice')).toHaveText('Request updated.');
  await expect(scope.getByRole('heading', { level: 2 })).toBeVisible();
}
const tab = (page, name) => details(page).getByRole('navigation', { name: 'Record sections' }).getByRole('button', { name, exact: true });
function version(page) {
  return details(page).locator('dt').filter({ hasText: /^Record version$/ }).locator('xpath=following-sibling::dd[1]');
}

test('queue coordinator assigns an eligible case and the owner records an evidential triage', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'Queue coordinator');
  await caseSearch(page, 'Unassigned intake');
  await expect(details(page).getByText('Unassigned', { exact: true })).toBeVisible();
  await action(page, 'Assign request', { 'Assigned employee': 'Case owner', 'Reason for assignment': 'Synthetic routing decision for initial review.' }, 'Save assignment');
  await tab(page, 'Activity').click();
  await expect(details(page).getByText('Assigned to Case owner')).toBeVisible();
  await signIn(page, 'Case owner');
  await caseSearch(page, 'Assigned bench vibration');
  await tab(page, 'Administrative details').click();
  await expect(details(page)).toContainText('Original receipt');
  const initialVersion = await version(page).innerText();
  await tab(page, 'Overview').click();
  await action(page, 'Add private note', { 'Private note': 'Fixture review note for intake triage.' }, 'Save private note');
  await tab(page, 'Activity').click();
  await expect(details(page).getByText('Fixture review note for intake triage.')).toBeVisible();
  await tab(page, 'Overview').click();
  await action(page, 'Add supporting evidence', { 'Evidence description': 'Synthetic evidence assertion for this case.' }, 'Save supporting evidence');
  await tab(page, 'Evidence').click();
  await expect(details(page).getByText('Synthetic evidence assertion for this case.')).toBeVisible();
  await tab(page, 'Overview').click();
  await action(page, 'Complete initial review', {});
  await tab(page, 'Activity').click();
  await expect(details(page).getByText('From Acknowledged to Initial review complete')).toBeVisible();
  await tab(page, 'Administrative details').click();
  await expect(version(page)).toHaveText(String(Number(initialVersion) + 3));
  await tab(page, 'Overview').click();
  await details(page).getByRole('button', { name: 'Add private note' }).click();
  expect((await axe(page)).violations).toEqual([]);
});

test('case scope blocks ordinary safety moves and the fallback has no disposition action', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'Case owner');
  await caseSearch(page, 'Private safety hold');
  await expect(details(page).getByText(/ordinary status changes are paused/i)).toBeVisible();
  await expect(details(page).getByRole('button', { name: 'Complete initial review' })).toHaveCount(0);
  await signIn(page, 'Warehouse fallback');
  await caseSearch(page, 'Private safety hold');
  await expect(details(page)).not.toContainText('Original receipt');
  await expect(tab(page, 'Evidence')).toHaveCount(0);
  await expect(details(page).getByText('No actions are available for this record.')).toBeVisible();
  await expect(sections(page).getByRole('button', { name: 'Machine registrations' })).toBeHidden();
});

test('registration and recovery evidence are usable with keyboard and a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to workspace' })).toBeFocused();
  await signIn(page, 'Kevin authority fixture');
  const registrationTab = sections(page).getByRole('button', { name: 'Machine registrations' });
  await registrationTab.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Machine registrations' })).toBeVisible();
  await page.locator('#records button').first().click();
  await expect(details(page)).toContainText('Machine version');
  await expect(details(page)).toContainText('Warranty eligibility has not been determined.');
  await expect(details(page).getByRole('heading', { level: 2 })).toBeFocused();
  await details(page).getByText('Administrative details', { exact: true }).click();
  await expect(details(page).getByText('Variant GID', { exact: true })).toBeVisible();
  await sections(page).getByRole('button', { name: 'Processing attention' }).click();
  await page.getByRole('button', { name: /Investigation needed/ }).click();
  await expect(details(page).getByRole('heading', { name: 'Machine registration' })).toBeVisible();
  await expect(details(page).getByText(/Attempt 5.*Waiting for another attempt/)).toBeVisible();
  await expect(details(page)).toContainText('Automatic attempts ended');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await axe(page)).violations).toEqual([]);
});
