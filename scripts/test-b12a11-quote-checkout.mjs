// Additive local observations. The J0, J1 and K tests remain immutable.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import fixtures from './lib/epic-j-cart-fixtures.js';

test('quote-mode checkout protections on the selected working tree', async t => {
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  t.after(() => browser.close());
  for (const width of [360, 390, 1440]) for (const size of [100, 200]) {
    await t.test('drawer ' + width + ' text ' + size, async t => {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      t.after(() => page.close());
      const fixture = await fixtures.mount(page, { drawer: true });
      if (size === 200) await page.evaluate(() => {
        const root = document.documentElement;
        root.style.fontSize = parseFloat(getComputedStyle(root).fontSize) * 2 + 'px';
      });
      const trigger = page.locator('#cart-icon-bubble');
      await trigger.press('Enter');
      const dialog = page.locator('cart-drawer [role="dialog"]');
      await dialog.waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await dialog.getAttribute('aria-modal'), 'true');
      assert.match(await dialog.getAttribute('aria-label'), /cart/i);
      await page.waitForFunction(() => document.activeElement.closest('cart-drawer'), null, { timeout: 3000 });
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('cart-drawer'))));
      assert.equal(await dialog.locator('[name=checkout],.additional-checkout-buttons').count(), 0);
      const link = dialog.locator('a.cart__checkout-button');
      assert.equal(await link.getAttribute('href'), '/cart');
      assert.ok(await link.isVisible());
      assert.ok(await dialog.locator('[name="updates[]"]').evaluateAll(items =>
        items.length > 0 && items.every(el => el.getAttribute('aria-label') && el.getBoundingClientRect().width > 0)));
      await link.focus();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 3000 });
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        assert.ok(await page.evaluate(() => !document.activeElement.closest('cart-drawer')));
      }
      assert.deepEqual(fixture.errors, []);
    });
  }

  for (const outcome of ['missing', 'partial', 'failed', 'all']) {
    await t.test('pickup ' + outcome, async t => {
      const page = await browser.newPage();
      t.after(() => page.close());
      const calls = [];
      const mutations = [];
      page.on('request', request => {
        if (request.method() !== 'GET') mutations.push(request.method());
      });
      // The fixture's page-level route serves the whole document. Install a
      // more specific page handler before reloading to exercise both variants.
      const fixture = await fixtures.mount(page, { mixed: true });
      await page.route('**/variants/**', route => {
        calls.push(route.request().url());
        if (outcome === 'failed') return route.abort();
        const available = outcome === 'all' || (outcome === 'partial' && calls.length === 1);
        return route.fulfill({ contentType: 'text/html',
          body: '<div class="pickup-availability-list__item"><h3>' + (available ? '1411 6th Ave' : 'Elsewhere') + '</h3></div>' });
      });
      await page.reload({ waitUntil: 'networkidle' });
      const checkout = page.locator('main [name=checkout]');
      assert.equal(await checkout.count(), 1);
      assert.equal(await checkout.getAttribute('form'), 'cart');
      assert.ok(await checkout.isHidden());
      assert.equal(await page.locator('main .additional-checkout-buttons').count(), 0);
      assert.equal(await page.locator('main .cart-item').count(), 2);
      const ids = await page.locator('main .cart-item [name="updates[]"]').evaluateAll(
        els => els.map(el => el.dataset.quantityVariantId).sort());
      assert.deepEqual(ids, ['46484255703237', '46484258652357']);
      assert.deepEqual(calls.map(url => new URL(url).pathname.split('/')[2]).sort(), ids);
      assert.equal(calls.length, 2);
      await page.locator('#RhinoFulfillmentPickup').check();
      assert.ok(await checkout.isVisible());
      assert.equal(await checkout.isEnabled(), outcome === 'all');
      await page.locator('#RhinoFulfillmentShipping').check();
      assert.ok(await checkout.isHidden());
      assert.doesNotMatch(await page.locator('main').innerText(), /guaranteed delivery|free freight|required accessory|compatible with/i);
      assert.deepEqual(mutations, []);
      assert.deepEqual(fixture.errors, []);
    });
  }
});
