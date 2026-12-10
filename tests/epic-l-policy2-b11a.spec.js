const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

test('review a hold, complete an independent privacy review and generate a manifest', async ({page}) => {
  const { startReview } = await import('../scripts/start-epic-l-policy2-b11a.mjs');
  const app = await startReview();
  try {
    await page.goto(app.url);
    await page.getByRole('button',{name:'Switch identity'}).focus();
    await page.keyboard.press('Enter');
    const closed = page.getByRole('listitem').filter({has: page.getByRole('heading',{name:'Closed support case'})});
    await expect(closed).toContainText('Eligible for review');
    await expect(page.getByRole('listitem').filter({has: page.getByRole('heading',{name:'Serious safety case'})})).toContainText('Unresolved safety case');
    await closed.getByRole('button',{name:'Place investigation hold'}).click();
    await expect(closed).toContainText('Investigation hold');
    await closed.getByRole('button',{name:'Release investigation hold'}).click();
    await expect(closed).toContainText('Eligible for review');
    await expect(page.getByRole('status')).toBeFocused();
    await page.getByRole('navigation').getByRole('button',{name:'Privacy requests'}).click();
    await page.getByText('Create a request',{exact:true}).click();
    await page.getByLabel('Synthetic record').selectOption({label:'Closed support case'});
    await page.getByLabel('Request type').selectOption('export');
    await page.getByRole('button',{name:'Create request'}).click();
    for (const name of ['Verify synthetic identity','Review authorization','Discover records','Evaluate holds']) await page.getByRole('button',{name}).click();
    await page.getByLabel('Review as').selectOption('approver');
    await page.getByRole('button',{name:'Switch identity'}).click();
    await page.getByRole('button',{name:'Approve review'}).click();
    await page.getByRole('button',{name:'Check execution eligibility'}).click();
    await page.getByLabel('Review as').selectOption('reviewer');
    await page.getByRole('button',{name:'Switch identity'}).click();
    await page.getByRole('button',{name:'Validate export manifest'}).click();
    await expect(page.getByRole('status')).toContainText('Dry-run manifest validated');
    await page.getByText('Manifest technical details',{exact:true}).click();
    await expect(page.getByText('RHINO-LIFECYCLE-MANIFEST-1',{exact:false})).toBeVisible();
    for (const width of [1140,768,390]) {
      await page.setViewportSize({width,height:800});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
    }
    await page.reload();
    await page.getByRole('button',{name:'Switch identity'}).click();
    await page.getByRole('navigation').getByRole('button',{name:'Privacy requests'}).click();
    await page.getByRole('button',{name:/Export request.*Ready/}).click();
    await expect(page.getByRole('button',{name:'Validate export manifest'})).toBeVisible();
    await page.getByLabel('Review as').selectOption('visitor');
    await page.getByRole('button',{name:'Switch identity'}).click();
    await expect(page.getByRole('status')).toContainText('You do not have access');
    await expect(closed).toHaveCount(0);
  } finally { await app.close(); }
});
