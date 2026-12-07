'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const detail = (page) => page.getByRole('region', { name: 'Record details' });
const record = (page, name) => page.locator('#records').getByRole('button', { name });
const scan = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
const tab = (page, name) => detail(page).getByRole('navigation', { name: 'Record sections' }).getByRole('button', { name, exact: true });

async function selectIdentity(page, name) {
  if (!await page.getByLabel('Synthetic identity').isVisible()) await page.getByText('Synthetic demo', { exact: true }).click();
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
}

test('identity administrator reviews, approves, and revokes scoped bindings with keyboard and a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to workspace' })).toBeFocused();
  await selectIdentity(page, 'Pending employee');
  await expect(page.getByRole('alert')).toContainText('no active workspace access');
  await selectIdentity(page, 'Identity administrator');
  const item = record(page, /Pending employee/);
  await item.focus();
  await page.keyboard.press('Enter');
  const scope = detail(page);
  await expect(scope.getByRole('heading', { name: 'Pending employee' })).toBeFocused();
  await expect(scope.getByText('Sign-in verified', { exact: true })).toBeVisible();
  await expect(scope.getByText(/Assigned requests only · Proposed/i)).toHaveCount(3);
  const reason = scope.getByRole('textbox', { name: 'Reason for access change' });
  await scope.getByRole('button', { name: 'Approve employee access' }).click();
  await reason.fill('Approved scoped synthetic employee binding');
  await scope.getByRole('button', { name: 'Confirm employee access' }).click();
  await expect(scope.getByText(/Assigned requests only · Active access/i)).toHaveCount(3);
  await tab(page, 'Access history').click();
  await expect(scope.getByText('Approved scoped synthetic employee binding')).toBeVisible();
  await tab(page, 'Permissions').click();
  await expect(scope.getByText('Add private notes', { exact: true })).toBeVisible();
  await scope.getByRole('button', { name: 'Remove a permission' }).click();
  await scope.getByRole('combobox', { name: 'Permission to remove' }).selectOption('note');
  await reason.fill('Removed note permission in the synthetic exercise');
  expect((await scan(page)).violations).toEqual([]);
  await scope.getByRole('button', { name: 'Confirm permission removal' }).click();
  await expect(scope.getByText(/Assigned requests only · Access removed/i)).toHaveCount(1);
  await expect(scope.getByText(/Assigned requests only · Active access/i)).toHaveCount(2);
  await scope.getByRole('button', { name: 'Remove workspace access' }).click();
  await reason.fill('Synthetic offboarding complete');
  await scope.getByRole('button', { name: 'Confirm workspace access removal' }).click();
  await expect(scope.getByText(/Assigned requests only · Access removed/i)).toHaveCount(3);
  await tab(page, 'Access history').click();
  await expect(scope.getByText('Synthetic offboarding complete')).toBeVisible();
  await selectIdentity(page, 'Pending employee');
  await expect(page.getByRole('alert')).toContainText('no active workspace access');
});

test('coordinator and assigned owner work the D1 queue while safety and registration remain restricted', async ({ page }) => {
  await page.goto('/');
  await selectIdentity(page, 'Queue coordinator');
  await page.getByRole('button', { name: 'Unassigned', exact: true }).click();
  await record(page, /Acknowledged Unassigned/).click();
  const scope = detail(page);
  await expect(scope.getByText('SYNTHETIC: Unassigned intake')).toBeVisible();
  await scope.getByRole('button', { name: 'Assign request' }).click();
  await scope.getByRole('combobox', { name: 'Assigned employee', exact: true }).selectOption({ label: 'Second case owner' });
  await scope.getByRole('textbox', { name: 'Reason for assignment', exact: true }).fill('Synthetic queue reassignment');
  await scope.getByRole('button', { name: 'Save assignment' }).click();
  await tab(page, 'Activity').click();
  await expect(scope.getByText('Assigned to Second case owner')).toBeVisible();

  await selectIdentity(page, 'Second case owner');
  await expect(page.getByRole('button', { name: 'My requests' })).toHaveAttribute('aria-pressed', 'true');
  await record(page, /Acknowledged Second case owner/).click();
  await scope.getByRole('button', { name: 'Add private note' }).click();
  await scope.getByRole('textbox', { name: 'Private note', exact: true }).fill('Synthetic staff observation in D1');
  await scope.getByRole('button', { name: 'Save private note' }).click();
  await tab(page, 'Activity').click();
  await expect(scope.getByText('Synthetic staff observation in D1')).toBeVisible();
  await tab(page, 'Overview').click();
  await scope.getByRole('button', { name: 'Complete initial review' }).click();
  await scope.getByRole('form', { name: 'Complete initial review' }).getByRole('button', { name: 'Complete initial review' }).click();
  await expect(scope.getByText(/required notification is still unresolved/)).toBeVisible();
  await tab(page, 'Activity').click();
  await expect(scope.getByText('From Acknowledged to Initial review complete')).toBeVisible();

  await selectIdentity(page, 'Warehouse fallback');
  await record(page, /Safety review/i).click();
  await expect(scope.getByText(/ordinary status changes are paused/i)).toBeVisible();
  await expect(scope.getByText('No actions are available for this record.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Machine registrations' })).toBeHidden();
  await selectIdentity(page, 'Queue coordinator');
  await page.getByRole('button', { name: 'Machine registrations' }).click();
  await page.locator('#records button').first().click();
  await expect(scope.getByText('Machine model and configuration', { exact: true })).toBeVisible();
  await expect(scope.getByText(/warranty eligibility has not been determined/i)).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
  await scope.getByText('Administrative details', { exact: true }).click();
  await expect(scope.getByText('Variant GID', { exact: true })).toBeVisible();
});
