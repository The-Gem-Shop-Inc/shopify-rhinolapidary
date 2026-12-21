// Observations only. No production relationship, release or validation authority.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium } from '@playwright/test';

const read = path => readFileSync(path, 'utf8');
const asset = 'assets/rhino-storefront.js';
const revision = '48a13320d3f52a684e34c3674e3933cf87e3634a';
const blob = ref => execFileSync('git', ['show', ref + ':' + asset], { encoding: 'utf8' });
const fit = read('snippets/rhino-g-product-fit.liquid').split('{% enddoc %}')[1];
const machine = {
  id: 8905780756677, handle: 'em-1', published_at: 1, variants: [{ id: 46484254949573 }],
  metafields: { rhino: { product_class: { type: 'single_line_text_field', value: 'machine' } } },
};
const part = {
  id: 8905779282117, handle: 'trim-saw-6', published_at: 1, variants: [{ id: 46484253278405 }],
  metafields: { rhino: {
    product_class: { type: 'single_line_text_field', value: 'consumable' },
    compatible_machines: { type: 'list.product_reference', value: [machine] },
  } },
};

test('reverse shard still requires published machine and exact available relationship', () => {
  // Emulate Shopify all_products availability and stub just the nested card renderer.
  const engine = new Liquid({ templates: { 'card-product': '<a href="/products/fixture">Fixture</a>' } });
  const shard = read('snippets/rhino-owner-approved-context-8905780756677.liquid');
  const render = (product, target) => engine.parseAndRenderSync(shard, {
    template: { suffix: 'machine' }, product, section: { id: 'fixture' }, all_products: { 'trim-saw-6': target },
  });
  assert.match(render(machine, part), /data-rhino-owner-compatible="8905779282117"/);
  assert.doesNotMatch(render(machine, undefined), /OwnerContext-/);
  assert.doesNotMatch(render({ ...machine, published_at: '' }, part), /OwnerContext-/);
  assert.doesNotMatch(render(machine, { ...part, id: 1 }), /OwnerContext-/);
  const stale = structuredClone(part);
  stale.metafields.rhino.compatible_machines.value = [{ id: 1 }];
  assert.doesNotMatch(render(machine, stale), /OwnerContext-/);
});

function project(now, product = part) {
  const engine = new Liquid();
  engine.registerFilter('date', value => value === 'now' ? now : value);
  return engine.parseAndRenderSync(fit, { product, section: { id: 'fixture' }, heading: 'Fixture fit' });
}

test('forward Liquid requires a current projection, exact identity and published target', () => {
  const start = 1792512812;
  assert.match(project(start), /<rhino-g-fit hidden/);
  assert.match(project(1792516001), /<rhino-g-fit hidden/);
  const draft = structuredClone(part);
  draft.metafields.rhino.compatible_machines.value[0].published_at = '';
  for (const html of [
    project(start - 1), project(1792516002), project(start, draft),
    project(start, { ...part, variants: [] }), project(start, { ...part, handle: 'wrong' }),
  ]) assert.doesNotMatch(html, /<rhino-g-fit/);
});

test('compare reverse enhancement on either side of the approved change', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  assert.equal(read(asset), blob(revision));
  for (const [ref, current] of [[revision + '^', false], [revision, true]]) {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    await page.clock.install({ time: new Date('2026-10-16T23:00:00Z') });
    await page.setContent('<header class="section-header" style="height:64px"></header><main><product-info>' +
      '<a class="rhino-machine-contact">Contact</a><section class="rhino-machine-contextual">' +
      '<h2 id="OwnerContext-fixture">Fixture</h2><a data-rhino-owner-compatible href="#part">Part</a></section>' +
      '</product-info></main>');
    await page.addScriptTag({ content: blob(ref) });
    const link = page.locator('[data-rhino-machine-browse]');
    assert.equal(await link.count(), 1);
    await link.press('Enter');
    await page.clock.runFor(40);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'OwnerContext-fixture');
    assert.equal(await page.locator('h2').evaluate(el => el.style.scrollMarginTop), '80px');
    await page.clock.setSystemTime(new Date('2026-10-23T00:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    assert.equal(await link.count(), Number(current));
    await page.evaluate(() => {
      Date.now = () => NaN;
      document.querySelector('[data-rhino-machine-browse]')?.parentElement.remove();
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await link.count(), Number(current));
    if (current) {
      for (const remove of ['h2', '.rhino-machine-contact', '[data-rhino-owner-compatible]', '.rhino-machine-contextual', 'duplicate']) {
        const count = await page.evaluate(remove => {
          const info = document.querySelector('product-info');
          const original = info.innerHTML;
          info.querySelector('[data-rhino-machine-browse]').parentElement.remove();
          if (remove === 'duplicate') info.append(info.querySelector('h2').cloneNode(true));
          else info.querySelector(remove).remove();
          document.dispatchEvent(new Event('shopify:section:load'));
          const count = info.querySelectorAll('[data-rhino-machine-browse]').length;
          info.innerHTML = original;
          return count;
        }, remove);
        assert.equal(count, 0, remove);
      }
    }
    await page.close();
  }
});

test('cached forward markup hides at expiry, invalid clock and mismatched product', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  await page.setContent('<product-info data-product-id="' + part.id + '">' + project(1792512812) + '</product-info>');
  await page.addScriptTag({ content: read('assets/rhino-g-fit.js') });
  const hidden = await page.evaluate(() => {
    const el = document.querySelector('rhino-g-fit');
    const start = Date.parse(el.dataset.validFrom);
    const end = Date.parse(el.dataset.expiresAt);
    const check = now => {
      Date.now = () => now;
      window.dispatchEvent(new Event('pageshow'));
      return el.hidden;
    };
    const observations = [start - 1, start, end - 1, end, NaN].map(check);
    el.parentElement.dataset.productId = 'wrong';
    observations.push(check(start));
    return observations;
  });
  assert.deepEqual(hidden, [true, false, false, true, true, true]);
});
