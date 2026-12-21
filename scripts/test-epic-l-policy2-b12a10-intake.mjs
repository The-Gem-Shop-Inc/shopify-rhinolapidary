import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Liquid } from 'liquidjs';
import { chromium } from '@playwright/test';

const liquid = new Liquid();
liquid.registerFilter('asset_url', name => '/assets/' + name);
liquid.registerFilter('stylesheet_tag', href => '<link rel="stylesheet" href="' + href + '">');
const section = readFileSync('sections/rhino-policy2-private-intake.liquid', 'utf8').split('{% schema %}')[0];
const theme = 'https://theme.invalid/';
const service = 'https://service.invalid';
const asset = theme + 'assets/rhino-policy2-private-intake.';

test('retained intake gates rendering, asset loading and initialization together', async t => {
  const assets = {};
  for (const ext of ['js', 'css']) {
    assets[ext] = readFileSync('assets/rhino-policy2-private-intake.' + ext);
    assert.deepEqual(assets[ext], readFileSync('server/epic-l-policy2-intake/public/intake.' + ext));
  }
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  t.after(() => browser.close());
  for (let bits = 0; bits < 8; bits++) {
    const active = bits === 7;
    const settings = {
      enable_private_intake: Boolean(bits & 4),
      service_url: bits & 2 ? service : '',
      turnstile_site_key: bits & 1 ? 'fixture' : '',
    };
    await t.test('enabled/url/key ' + bits.toString(2).padStart(3, '0'), async t => {
      const page = await browser.newPage({ serviceWorkers: 'block' });
      t.after(() => page.close());
      const html = liquid.parseAndRenderSync(section, { section: { id: 'fixture', settings } });
      const requests = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => { window.turnstile = { render: () => 'fixture' }; });
      await page.route('**/*', route => {
        const url = route.request().url();
        if (url === theme && route.request().isNavigationRequest()) {
          return route.fulfill({ contentType: 'text/html', body: html });
        }
        requests.push(route.request().method() + ' ' + url);
        if (url === asset + 'js') return route.fulfill({ contentType: 'application/javascript', body: assets.js });
        if (url === asset + 'css') return route.fulfill({ contentType: 'text/css', body: assets.css });
        if (url === service + '/v1/catalog') return route.fulfill({
          headers: { 'Access-Control-Allow-Origin': 'https://theme.invalid' },
          json: { machines: [{ title: 'Synthetic', machineKey: 'fixture' }] },
        });
        return route.abort('blockedbyclient');
      });
      await page.goto(theme);
      assert.equal(await page.locator('[data-policy2-intake]').getAttribute('data-enabled'), String(active));
      assert.equal(await page.locator('form').count(), active ? 2 : 0);
      if (active) {
        await page.locator('[data-machine-list] .machine-entry').waitFor({ timeout: 3000 });
        await page.getByRole('button', { name: 'Add another machine' }).click();
        assert.equal(await page.locator('.machine-entry').count(), 2);
      } else {
        assert.equal(await page.getByRole('status').isVisible(), true);
        // Also exercise init when a different section supplies the script.
        await page.addScriptTag({ content: assets.js.toString() });
      }
      await page.waitForLoadState('networkidle');
      assert.deepEqual(errors, []);
      assert.deepEqual(requests.sort(), active
        ? ['GET ' + asset + 'css', 'GET ' + asset + 'js', 'GET ' + service + '/v1/catalog'].sort()
        : []);
    });
  }
});
