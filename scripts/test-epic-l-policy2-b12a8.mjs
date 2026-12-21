import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {prepareSuccessor, compareObservedRoutes} from './lib/epic-l-policy2/b12a7-successor.mjs';
import proposal from '../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

function pin(change) {
  const draft = structuredClone(proposal);
  change(draft);
  const bytes = Buffer.from(JSON.stringify(draft));
  return {bytes, sha256:createHash('sha256').update(bytes).digest('hex'),
    storefrontRevision:'a'.repeat(40), backendRevision:'b'.repeat(40)};
}
function review(change) {
  const report = prepareSuccessor(pin(change));
  assert.equal(report.decision, 'AWAIT_MUTUAL_REVIEW');
  assert.equal(report.consentRecording, 'UNRESOLVED');
  assert.equal(report.connected, false);
  assert.equal(report.hosted, false);
  return report;
}
const affected = change => review(change).impact.affected.map(s => s.route);
const checkPaths = target => {
  for (const {source, rebuild, area} of target.components) {
    assert.ok(existsSync(source) && existsSync(rebuild) && area);
  }
  for (const file of target.markup) assert.ok(existsSync(file), file);
  for (const {file, name} of target.acceptance)
    assert.ok(readFileSync(file, 'utf8').includes("test('" + name + "'"), name);
  assert.ok(target.verify && target.acceptance.length);
};

test('all 12 method changes and omissions map to existing components and named tests', () => {
  assert.equal(proposal.routes.length, 12);
  for (const [i, route] of proposal.routes.entries()) {
    const {impact} = review(d => { d.routes[i].method = 'DRIFT'; });
    assert.equal(impact.affected.length, 1);
    const item = impact.affected[0];
    assert.equal(item.route, route.id);
    assert.deepEqual(item.reasons, ['route.method']);
    assert.ok(item.scenario);
    checkPaths(item);
    checkPaths(impact.transport);
    for (const file of impact.fixtures) assert.ok(existsSync(file), file);
    assert.deepEqual(affected(d => d.routes.splice(i, 1)), [route.id]);
  }
});

test('trusted schema graph maps nested and shared definitions even with identical route records', () => {
  const consumers = {
    empty:['bootstrap','revoke'], session:['bootstrap'], catalog:['catalog'], machine:['registration'],
    registration:['registration'], support:['support'], reference:['read','begin','options'],
    verification:['verify'], challenge:['begin'], result:['registration','support','read','verify'],
    options:['options'], reservation:['reserve'], group:['reserve'], stored:['upload']
  };
  assert.deepEqual(Object.keys(consumers).sort(), Object.keys(proposal.schemas.definitions).sort());
  for (const [key, routes] of Object.entries(consumers)) {
    const report = review(d => { delete d.schemas.definitions[key]; });
    assert.ok(report.scenarios.every(s => s.comparison === 'unchanged'));
    assert.deepEqual(report.impact.affected.map(s => s.route), routes, key);
  }
  const report = review(d => { d.schemas.definitions.machine.properties.machineKey.type = 'number'; });
  const observer = compareObservedRoutes(report);
  observer.observe('POST', '/v1/intake/registration');
  observer.observe('POST', '/v1/intake/support');
  assert.deepEqual(observer.summary().review, ['registration']);
  assert.ok(report.impact.affected[0].components.some(c => c.source.endsWith('/registration.js')));
});

test('session, skew, all documented limits and digest changes direct specific regression work', () => {
  assert.equal(affected(d => d.sessionSeconds++).length, 12);
  const authenticated = proposal.routes.map(r => r.id).filter(id => id !== 'bootstrap');
  assert.deepEqual(affected(d => d.skewSeconds++), authenticated);
  const targets = {
    bootstrapPerMinutePerSource:['bootstrap'], attemptsPerMinutePerSession:authenticated,
    sessionCapacity:['bootstrap'], beginPerSession:['begin'], deliveryPerReceiptPer600s:['begin'],
    verificationAttempts:['verify'], challengeSeconds:['begin','verify'], grantSeconds:['read','verify'],
    reservationSeconds:['reserve','upload'], renewals:['reserve','upload']
  };
  for (const key of Object.keys(proposal.limits))
    assert.deepEqual(affected(d => d.limits[key]++), targets[key], key);
  assert.deepEqual(affected(d => { delete d.generatedSha256['machine-photo']; }), ['reserve','sample','upload']);
});

test('version-only review, drift without a version bump and unknowns never supply new behavior', () => {
  const same = review(() => {});
  assert.deepEqual(same.impact.affected, []);
  assert.equal(same.impact.transport, null);
  const version = review(d => { d.version = '9.9.9'; });
  assert.ok(version.impact.versionChanged && version.impact.transport);
  assert.deepEqual(version.impact.affected, []);
  const unknown = review(d => {
    d.routes.push({id:'canary'});
    d.routes[0].pathPattern = '[(canary';
    d.schemas.definitions.canary = {$ref:'canary'};
    d.limits.canary = {};
    d.canary = true;
  });
  assert.equal(unknown.impact.manual.length, 5);
  assert.ok(unknown.impact.manual.includes('drift without a version change'));
  assert.deepEqual(unknown.impact.affected[0].reasons, ['route.pathPattern']);
  assert.doesNotMatch(JSON.stringify(unknown), /canary/);
});

test('offline CLI defaults to pending and refuses unpinned bytes without printing inputs', () => {
  const cli = 'scripts/review-epic-l-policy2-b12a8.mjs';
  const {bytes, sha256, storefrontRevision, backendRevision} = pin(d => { d.limits.renewals++; });
  const invoke = (args, input) => spawnSync(process.execPath, [cli, ...args], {input, encoding:'utf8'});
  assert.equal(JSON.parse(invoke([], '').stdout).candidate, false);
  const pins = [storefrontRevision, backendRevision, sha256];
  const ok = invoke(pins, bytes);
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout).impact.affected.map(s => s.route), ['reserve','upload']);
  const bad = invoke(pins, 'canary');
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr + bad.stdout, /canary/);
});

test('the pinned B12A7 inventory reproduces the aggregate and each isolated size experiment', () => {
  const result = spawnSync(process.execPath, ['scripts/measure-epic-l-policy2-b12a8.mjs', '--accepted'], {encoding:'utf8'});
  assert.equal(result.status, 0, result.stderr);
  const current = JSON.parse(result.stdout);
  const recorded = JSON.parse(readFileSync('data/epic-l-policy2-b12a8-scenarios.json', 'utf8'));
  assert.deepEqual(current.measured, {aggregate:18535, excess:8295, deliveredReduction:0});
  assert.deepEqual(current.unqualifiedExperiments, recorded.unqualifiedExperiments);
  assert.equal(current.limit, 10240);
});
