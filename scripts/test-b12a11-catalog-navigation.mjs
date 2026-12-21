// Compare actual section output before and after the isolated one-line removal.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Liquid } from 'liquidjs';

const file = 'sections/rhino-g-catalog-navigation.liquid';
const source = execFileSync('git', ['show', 'af3ee5df5944b200a707519c9b355f98b1852cca:' + file], { encoding: 'utf8' });
const candidate = readFileSync(file, 'utf8');
const engine = new Liquid();
engine.registerFilter('asset_url', value => value);
engine.registerFilter('stylesheet_tag', value => '<link href="' + value + '">');
const parse = text => engine.parse(text.split('{% schema %}')[0]);

test('only unused assignment removed and original protected working digest reproduced', () => {
  const manifest = JSON.parse(readFileSync('data/epic-l-policy2-b06-preserved-paths.json'));
  assert.equal(createHash('sha256').update(candidate).digest('hex').toUpperCase(), manifest.paths.find(row => row.path === file).sha256);
  assert.equal(candidate, source.replace(/^  assign machines = collections\['machines'\]\r?\n/m, ''));
});

test('catalog links and complete flag across all missing, empty and populated combinations', () => {
  const before = parse(source);
  const after = parse(candidate);
  const handles = ['machines', 'replacement-parts', 'consumables', 'accessories'];
  const routes = { all_products_collection_url: '/collections/all', collections_url: '/collections' };
  let comparisons = 0;
  for (let index = 0; index < 81; index++) {
    const collections = {};
    for (const [i, handle] of handles.entries()) {
      const state = Math.floor(index / 3 ** i) % 3;
      if (state) collections[handle] = { handle, products_count: state - 1, url: '/collections/' + handle };
    }
    const complete = handles.every(handle => collections[handle]?.products_count);
    for (const suffix of [null, 'directory']) for (const handle of ['all', ...handles]) {
      const context = { section: { id: 'fixture' }, template: { suffix }, collection: { handle }, collections, routes };
      const html = engine.renderSync(after, context);
      assert.equal(html, engine.renderSync(before, context));
      assert.ok(html.includes('data-rhino-catalog-complete="' + complete + '"'));
      assert.ok(html.includes('href="/collections/machines"'));
      assert.equal(html.includes('href="/collections/all?view=directory"'), !complete);
      for (const role of handles.slice(1)) {
        const expected = collections[role]?.products_count ? '/collections/' + role : '/collections/all?view=directory#g-' + role;
        assert.ok(html.includes('href="' + expected + '"'));
      }
      comparisons++;
    }
  }
  assert.equal(comparisons, 810);
});
