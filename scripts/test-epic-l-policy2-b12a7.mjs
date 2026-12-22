import {checkInventory,checkRoute,selection} from './lib/rhino-js-2.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {prepareSuccessor, compareObservedRoutes} from './lib/epic-l-policy2/b12a7-successor.mjs';
import {tradeHarness, shop, consent, confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';
import contract from '../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

function pin(spec) {
  const bytes = Buffer.from(JSON.stringify(spec));
  return {bytes, sha256:createHash('sha256').update(bytes).digest('hex'),
    storefrontRevision:'a'.repeat(40), backendRevision:'b'.repeat(40)};
}

test('offline successor review never authorizes transport and suppresses unknown values', () => {
  assert.equal(prepareSuccessor().candidate, false);
  const baseline = prepareSuccessor(pin(contract));
  assert.ok(baseline.sameVersion && !baseline.connected && !baseline.hosted);
  assert.equal(baseline.scenarios.length, 12);
  assert.ok(baseline.scenarios.every(s => s.scenario && s.comparison === 'unchanged'));
  assert.deepEqual(baseline.changed, []);
  const draft = structuredClone(contract);
  draft.version = '9.9.9';
  draft.routes[0].method = 'GET';
  draft.routes[1].id = 'untrusted-canary';
  draft.limits.challengeSeconds++;
  draft.schemas.definitions.empty.additionalProperties = true;
  draft.extra = 'untrusted-canary';
  const report = prepareSuccessor(pin(draft));
  assert.equal(report.scenarios[0].comparison, 'changed');
  assert.equal(report.scenarios[1].comparison, 'missing');
  const capture = compareObservedRoutes(report);
  capture.observe('POST', '/v1/customer-session/bootstrap');
  capture.observe('GET', '/v1/customer-session/bootstrap');
  capture.observe('GET', '/untrusted-canary');
  assert.deepEqual(capture.summary().affected, ['consent-before-bootstrap']);
  assert.equal(capture.summary().unknown, 2);
  assert.doesNotMatch(JSON.stringify(capture.summary()), /untrusted-canary/);
  assert.equal(report.extraRoutes, 1);
  assert.equal(report.extraFields, 1);
  assert.deepEqual(report.changed, ['version','limits','schemas']);
  assert.doesNotMatch(JSON.stringify(report), /untrusted-canary/);
  assert.equal(report.decision, 'AWAIT_MUTUAL_REVIEW');
  assert.equal(report.consentRecording, 'UNRESOLVED');
  assert.ok(!report.connected && !report.hosted);
  for (const bad of [{backendRevision:'HEAD'}, {storefrontRevision:null}, {sha256:'bad'}]) {
    assert.throws(() => prepareSuccessor({...pin(draft), ...bad}), /Unpinned/);
  }
  for (const bad of [{authorizedForRelease:true}, {readinessBlockersRemaining:7},
    {profile:'LIVE'}, {routes:[...draft.routes, draft.routes[0]]}]) {
    assert.throws(() => prepareSuccessor(pin({...draft, ...bad})), /Unsupported/);
  }
});

// Static responses only. This fixture cannot forward to a processor.
test('Trade loads only the selected form and defers evidence through consent and entry', {timeout:90000}, async t => {
  let requests = 0, attempts = 0;
  const capture = compareObservedRoutes(prepareSuccessor(pin(contract)));
  const {tab} = await tradeHarness(t, async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', shop);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Allow-Headers', 'content-type,x-rhino-gateway,x-rhino-csrf,x-rhino-time,x-rhino-nonce');
      return res.writeHead(204).end();
    }
    capture.observe(req.method, req.url);
    requests++;
    const reply = (status, data) => res.writeHead(status, {'Content-Type':'application/json'}).end(JSON.stringify(data));
    if (req.url === '/v1/customer-session/bootstrap') {
      return reply(200, {csrf:randomBytes(32).toString('hex'), expiresAt:Date.now()+120000});
    }
    if (req.url === '/v1/catalog') {
      return reply(200, {machines:[{machineKey:'example:1', title:'Example'}], maxMachinesPerSubmission:5});
    }
    if (req.url === '/v1/intake/support') return reply(++attempts === 2 ? 503 : 422, {});
    return reply(403, {});
  });
  const p = await tab();
  const files = [], scripts = [];
  const current = checkInventory(selection('current'));
  p.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (req.resourceType()==='script' || path.endsWith('.js')) scripts.push(path.split('/').at(-1));
    if (path.startsWith('/assets/rhino-customer-')) files.push(path.slice(1));
  });
  const js = () => files.filter(f => f.endsWith('.js')).sort();
  const size = () => js().reduce((n, f) => n + gzipSync(readFileSync(f), {level:9}).length, 0);
  const metrics = {};
  for (const [handle, task] of Object.entries({
    support:null, contact:null, 'request-status':'status', 'machine-registration':'registration',
    'support-request':'support', 'warranty-inquiry':'support'
  })) {
    files.length = scripts.length = 0;
    const prior = requests;
    await p.goto(shop + '/pages/' + handle);
    assert.equal(requests, prior);
    const names = task ? ['gateway', task] : [];
    if (task && task !== 'status') names.push('intake');
    assert.deepEqual(js(), names.map(n => 'assets/rhino-customer-' + n + '.js').sort());
    metrics[handle] = {initial:size()};
    if (!task || task === 'status') {
      checkRoute(current,handle,{initial:scripts});
      continue;
    }
    await consent(p);
    if (task === 'registration') {
      await p.locator('[name=machineKey]').selectOption({index:1});
    } else {
      if (handle === 'support-request') await p.locator('#SupportTopic').selectOption('TECHNICAL_GUIDANCE');
      await p.getByRole('radio', {name:'No', exact:true}).check();
    }
    const review = p.locator('[data-review]');
    await review.waitFor();
    assert.ok(!files.some(f => f.includes('evidence')));
    const initial = scripts.slice();
    const loaded = p.waitForResponse(r => r.url().endsWith('/rhino-customer-evidence.js'));
    await review.click();
    assert.ok((await loaded).ok());
    await p.locator('[data-edit]').click();
    await review.click();
    assert.equal(files.filter(f => f.includes('evidence')).length, 2);
    assert.equal(files.length, new Set(files).size);
    metrics[handle].review = size();
    if (handle === 'support-request') {
      const send = p.locator('[data-send]'), edit = p.locator('[data-edit]');
      // A first 422 allows correction. A later 422 cannot unlock an uncertain attempt.
      for (const locked of [false, true, true]) {
        await send.click();
        await p.waitForFunction(() => !document.querySelector('[data-send]').disabled);
        assert.equal(await edit.isDisabled(), locked);
        if (!locked) {
          await edit.click();
          await review.click();
        }
      }
      assert.equal(attempts, 3);
    }
    checkRoute(current,handle,{initial,afterReview:scripts.slice(initial.length),reviewed:true});
    await confidential(p);
  }
  const summary = capture.summary();
  assert.equal(summary.unknown, 0);
  assert.deepEqual(summary.observed, {bootstrap:3, catalog:3, support:3});
  assert.deepEqual(summary.affected, []);
  // Standalone gzip sums on the accepted B12A6 tree, including its early evidence load.
  for (const [route, previous] of Object.entries({'machine-registration':8000,
      'support-request':7352, 'warranty-inquiry':7352, 'request-status':4503})) {
    const {initial, review} = metrics[route];
    assert.ok(initial < previous && (review ?? initial) < previous, route);
  }
  console.log('B12A7_ROUTE_GZIP', JSON.stringify(metrics));
});
