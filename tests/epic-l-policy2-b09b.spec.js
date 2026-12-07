'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const detail = (page) => page.getByRole('region', { name: 'Record details' });
const record = (page, name) => page.locator('#records').getByRole('button', { name });
const scan = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

async function selectIdentity(page, name) {
  await page.getByLabel('Synthetic identity').selectOption({ label: name });
  await page.getByRole('button', { name: 'Switch identity' }).click();
}

test('identity administrator reviews, approves, and revokes scoped bindings with keyboard and a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to workspace' })).toBeFocused();
  await selectIdentity(page, 'Pending employee');
  await expect(page.getByRole('alert')).toContainText('no active staff binding');
  await selectIdentity(page, 'Identity administrator');
  const item = record(page, /Pending employee/);
  await item.focus();
  await page.keyboard.press('Enter');
  const scope = detail(page);
  await expect(scope.getByRole('heading', { name: 'Pending employee' })).toBeFocused();
  await expect(scope.getByText('Verified', { exact: true })).toBeVisible();
  await expect(scope.getByText(/assigned scope · Proposed/i)).toHaveCount(3);
  const action = scope.getByLabel('Identity action');
  const reason = scope.getByLabel('Approval or revocation reason');
  await action.selectOption('approve');
  await reason.fill('Approved scoped synthetic employee binding');
  await scope.getByRole('button', { name: 'Save identity action' }).click();
  await expect(scope.getByText(/assigned scope · Active/i)).toHaveCount(3);
  await expect(scope.getByText(/Approved scoped synthetic employee binding/)).toBeVisible();
  await action.selectOption('revoke-grant');
  await scope.getByLabel('Grant to revoke').selectOption('note');
  await reason.fill('Removed note permission in the synthetic exercise');
  expect((await scan(page)).violations).toEqual([]);
  await scope.getByRole('button', { name: 'Save identity action' }).click();
  await expect(scope.getByText(/assigned scope · Revoked/i)).toHaveCount(1);
  await action.selectOption('revoke-binding');
  await reason.fill('Synthetic offboarding complete');
  await scope.getByRole('button', { name: 'Save identity action' }).click();
  await expect(scope.getByText(/Synthetic offboarding complete/)).toBeVisible();
  await selectIdentity(page, 'Pending employee');
  await expect(page.getByRole('alert')).toContainText('no active staff binding');
});

test('coordinator and assigned owner work the D1 queue while safety and registration remain restricted', async ({ page }) => {
  await page.goto('/');
  await selectIdentity(page, 'Queue coordinator');
  const assignment = page.getByRole('combobox', { name: /^Assignment/ });
  await assignment.selectOption('unassigned');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await record(page, /Acknowledged · Unassigned/).click();
  const scope = detail(page);
  await expect(scope.getByText('SYNTHETIC: Unassigned intake')).toBeVisible();
  const action = scope.getByRole('combobox', { name: 'Action', exact: true });
  await action.selectOption({ label: 'Assign case' });
  await scope.getByRole('combobox', { name: 'Assigned owner', exact: true }).selectOption({ label: 'Second case owner' });
  await scope.getByRole('textbox', { name: 'Reason', exact: true }).fill('Synthetic queue reassignment');
  await scope.getByRole('button', { name: 'Save action' }).click();
  await expect(scope.getByText('Assigned to Second case owner')).toBeVisible();

  await selectIdentity(page, 'Second case owner');
  await assignment.selectOption('assigned');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await record(page, /Acknowledged · Second case owner/).click();
  await action.selectOption({ label: 'Add private note' });
  await scope.getByRole('textbox', { name: 'Staff observation', exact: true }).fill('Synthetic staff observation in D1');
  await scope.getByRole('button', { name: 'Save action' }).click();
  await expect(scope.getByText('Synthetic staff observation in D1')).toBeVisible();
  await action.selectOption({ label: 'Change case state' });
  await scope.getByRole('combobox', { name: 'Next state', exact: true }).selectOption({ label: 'Triaged' });
  await scope.getByRole('button', { name: 'Save action' }).click();
  await expect(scope.getByText('Acknowledged → Triaged')).toBeVisible();
  await expect(scope.getByText(/unresolved notification obligation blocks/)).toBeVisible();

  await selectIdentity(page, 'Warehouse fallback');
  await assignment.selectOption('');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await record(page, /Private safety hold/i).click();
  await expect(scope.getByText('Ordinary transitions are locked during a private safety hold.')).toBeVisible();
  await expect(action).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Registrations' })).toBeHidden();
  await selectIdentity(page, 'Queue coordinator');
  await page.getByRole('button', { name: 'Registrations' }).click();
  await page.locator('#records button').first().click();
  await expect(scope.getByText('Variant', { exact: true })).toBeVisible();
  await expect(scope.getByText(/warranty coverage is undetermined/i)).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
});
