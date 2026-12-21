// Disconnected comparison only. Never import backend code, evaluate candidate
// patterns, open a listener, or treat a digest match as authority to execute.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { isDeepStrictEqual } from 'node:util';
import { prepareSuccessor } from './lib/epic-l-policy2/b12a7-successor.mjs';

const entry = '0ef5a41abfaca9fe4c3afba72ea9d491307ff152';
const storefrontRevision = 'af3ee5df5944b200a707519c9b355f98b1852cca';
const backendRevision = 'c7d405371d22ec38fc79a4c34301e1f9c454bf69';
const sha256 = 'aaa081fa5a4a22f9ac929fcc2c393143bfc17bbc5065ffb6858001b5ccbffaf8';
const candidateFile = 'data/epic-l-policy2-b12a-r4-successor-proposed.json';
const baselineFile = 'data/epic-l-policy2-b12a-gateway.json';
const git = (...args) => execFileSync('git', args);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = readFileSync(join(process.env.RHINO_B12A11_REVIEW_ROOT || 'C:/rlcc', candidateFile));
assert.equal(bytes.length, 29297);
assert.equal(digest(bytes), sha256, 'Raw proposal digest mismatch');
assert.ok(bytes.equals(git('show', entry + ':' + candidateFile)), 'Uncommitted proposal bytes');
assert.equal(git('rev-parse', entry + '^').toString().trim(), backendRevision);
const baselineBytes = git('show', storefrontRevision + ':' + baselineFile);
assert.equal(digest(baselineBytes), 'accce4e45eb65c3b32b23c7b56032fe3013d0b84a0b6dad67b7849f54430ed84');
for (const file of [baselineFile, 'scripts/lib/epic-l-policy2/b12a7-successor.mjs', 'scripts/lib/epic-l-policy2/b12a8-impact.mjs']) {
  assert.ok(readFileSync(file).equals(git('show', storefrontRevision + ':' + file)), 'Local review input drift ' + file);
}
const baseline = JSON.parse(baselineBytes);
const proposal = JSON.parse(bytes);
const pins = { storefrontRevision, backendRevision, sha256, bytes };
const report = prepareSuccessor(pins);
const additions = (old, next) => Object.keys(next).filter(key => !Object.hasOwn(old, key)).sort();
const changes = (old, next) => Object.keys(old).filter(key => !isDeepStrictEqual(old[key], next[key])).sort();

test('proposal envelope is review-only with exact source and runtime parent pins', () => {
  assert.equal(proposal.version, '1.1.0');
  assert.equal(proposal.status, 'PROPOSED');
  assert.equal(proposal.provenance.storefrontRevision, storefrontRevision);
  assert.equal(proposal.provenance.backendRevision, backendRevision);
  assert.equal(proposal.provenance.baselineSha256, digest(baselineBytes));
  assert.equal(proposal.provenance.kjCandidate, 'fb2d0d562a7e139912a9fc49ce157240c9ae062e');
  assert.equal(proposal.review.executionPins, null);
  assert.equal(proposal.review.releaseBlockers, 8);
  for (const key of ['connected', 'hosted', 'production']) assert.equal(proposal.review[key], false);
  assert.deepEqual(additions(baseline, proposal), ['behavior', 'provenance', 'review', 'transport']);
  assert.deepEqual(report.changed, ['version', 'limits', 'schemas']);
  assert.equal(report.extraRoutes, 0);
  assert.equal(report.impact.affected.length, 12);
  assert.equal(report.impact.fixtures.length, 4);
  assert.deepEqual(report.impact.manual, ['unknown envelope field', 'unmapped limit', 'schema envelope or definitions']);
  assert.equal(report.consentRecording, 'UNRESOLVED');
  assert.equal(report.decision, 'AWAIT_MUTUAL_REVIEW');
  assert.ok(!report.connected && !report.hosted && !prepareSuccessor().candidate);
  assert.throws(() => prepareSuccessor({ ...pins, bytes: Buffer.concat([bytes, Buffer.from('\n')]) }), /Unpinned/);
});

for (const route of baseline.routes) {
  test(route.id + ' retains its method, path, success codes, bounds and projection reference', () => {
    const next = proposal.routes.find(row => row.id === route.id);
    assert.deepEqual(changes(route, next), route.id === 'bootstrap' ? ['input'] : []);
    assert.deepEqual(additions(route, next), ['errorStatus', 'privateOperation', 'requestContentType', 'responseContentType']);
    assert.deepEqual(next.errorStatus, [403, 413, 415, 422, 503]);
    const type = ref => !ref ? null : ref === 'bytes' ? 'application/octet-stream' : 'application/json';
    assert.equal(next.requestContentType, type(next.input));
    assert.equal(next.responseContentType, type(next.output));
    assert.equal(report.scenarios.find(row => row.route === route.id).comparison, 'changed');
  });
}

test('schema delta includes two new closed definitions and the exact catalog cap', () => {
  const old = baseline.schemas.definitions;
  const next = proposal.schemas.definitions;
  assert.deepEqual(changes(old, next), ['catalog']);
  assert.deepEqual(additions(old, next), ['bootstrapRequest', 'error']);
  const catalog = structuredClone(old.catalog);
  catalog.properties.maxMachinesPerSubmission = { const: 5 };
  assert.deepEqual(next.catalog, catalog);
  assert.equal(proposal.routes.find(row => row.id === 'bootstrap').input, 'bootstrapRequest');
  for (const [name, key, rule] of [
    ['bootstrapRequest', 'mode', { enum: ['START_OR_RESUME', 'ROTATION_CONFIRM'] }],
    ['error', 'code', { const: 'UNAVAILABLE' }],
  ]) assert.deepEqual(next[name], { type: 'object', additionalProperties: false, required: [key], properties: { [key]: rule } });
  assert.deepEqual(proposal.limits, { ...baseline.limits, receiptSeconds: 86400, intakeCommitSeconds: 60, requestTimeoutMs: 15000 });
  assert.deepEqual(proposal.generatedSha256, baseline.generatedSha256);
  assert.equal(Object.keys(proposal.generatedSha256).length, 3);
  assert.deepEqual(next.group.required, ['group', 'slots']);
  assert.deepEqual(next.stored.properties, { state: { const: 'QUARANTINED' }, admission: { const: false } });
});

test('proposed transport boundaries explicitly exclude hosted authority and private JSON credentials', () => {
  const t = proposal.transport;
  assert.equal(t.storefrontOrigin, 'https://shop.rhino.test:4443');
  assert.equal(t.gatewayOrigin, 'https://api.rhino.test:4443');
  assert.equal(t.listener, '127.0.0.1');
  assert.ok(t.explicitLocalConsentBeforeFirstRequest && t.disconnectedContactFallback && t.credentialedFetch);
  assert.equal(t.externalEgress, false);
  assert.equal(t.liveShopify, false);
  assert.deepEqual(t.cookie, { name: '__Host-rhino_guest', secure: true, httpOnly: true, sameSite: 'Strict',
    path: '/', domainAttribute: false, maxAge: 'FLOOR_REMAINING_ORIGINAL_DEADLINE_SECONDS', duplicateOrMalformed: 'DENY' });
  assert.equal(t.csrf.privateCredentialInJson, false);
  assert.equal(t.csrf.storage, 'MEMORY_IN_BROWSER_ONLY');
  assert.deepEqual(proposal.schemas.definitions.session.required, ['csrf', 'expiresAt']);
  assert.deepEqual(proposal.schemas.definitions.result.required, ['receipt']);
  assert.equal(t.nonce.scope, 'DURABLE_FAMILY_ACROSS_OPERATIONS_AND_GENERATIONS');
  assert.equal(t.timeoutMs, proposal.limits.requestTimeoutMs);
  assert.equal(t.requestTime.inclusiveSkewSeconds, proposal.skewSeconds);
});

test('independent harness output matches the separate backend review receipt', () => {
  const recorded = JSON.parse(git('show', entry + ':data/epic-l-policy2-b12a-r4-offline-impact.json'));
  const { scope, ...comparison } = recorded;
  assert.equal(scope, 'DISCONNECTED_MECHANICAL_COMPARISON_NOT_MUTUAL_ACCEPTANCE');
  assert.deepEqual(report, comparison);
});

test('independent in-memory F4 examples match the three proposed digests and sizes', async () => {
  // Fixed synthetic drawings only. Do not use the private gateway, custody
  // module, customer input or storage to recreate these fixture bytes.
  const commands = '0.1 0.4 0.6 rg 20 20 180 120 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>',
    '<< /Length ' + commands.length + ' >>\nstream\n' + commands + 'endstream',
  ];
  let pdf = '%PDF-1.7\n';
  const offsets = [];
  for (const object of objects) {
    offsets.push(pdf.length);
    pdf += offsets.length + ' 0 obj\n' + object + '\nendobj\n';
  }
  const start = pdf.length;
  pdf += 'xref\n0 5\n0000000000 65535 f \n' +
    offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  for (const [name, size, sample] of [
    ['machine-photo', 2068, await sharp({ create: { width: 640, height: 480, channels: 3, background: '#35657c' } }).jpeg().toBuffer()],
    ['detail-photo', 5835, await sharp({ create: { width: 480, height: 640, channels: 3, background: '#a86e36' } }).png().toBuffer()],
    ['purchase-document', 465, Buffer.from(pdf)],
  ]) {
    assert.equal(sample.length, size);
    assert.equal(digest(sample), proposal.generatedSha256[name]);
    sample[0] ^= 1;
    assert.notEqual(digest(sample), proposal.generatedSha256[name]);
  }
});
