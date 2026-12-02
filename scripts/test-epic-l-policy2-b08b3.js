'use strict';

const assert = require('node:assert/strict');
const access = require('../server/epic-l-policy2-intake/access-auth');
const adapter = require('../server/epic-l-policy2-intake/domain-adapter');
const { D1IntakeStore, deriveReceiptToken } = require('../server/epic-l-policy2-intake/d1-store');
const { validateRegistration } = require('../server/epic-l-policy2-intake/validation');
const { readBoundedJson } = require('../server/epic-l-policy2-intake/request-body');

let positiveAssertions = 0;
let rejectedOperations = 0;
function positive(value, message) { assert.ok(value, message); positiveAssertions += 1; }
async function rejected(action, predicate, message) {
  await assert.rejects(action, predicate, message);
  rejectedOperations += 1;
}

function base64url(value) {
  const bytes = value instanceof Uint8Array ? value : new TextEncoder().encode(JSON.stringify(value));
  return Buffer.from(bytes).toString('base64url');
}

async function signedAccessToken(privateKey, kid, claims) {
  const header = base64url({ alg: 'RS256', typ: 'JWT', kid });
  const payload = base64url(claims);
  const signature = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

function registration(machineKey, count = 1) {
  return {
    schemaVersion: '1.0.0', kind: 'REGISTRATION', idempotencyKey: 'browser-1234567890123456',
    contact: { email: 'synthetic@example.invalid' },
    machines: Array.from({ length: count }, () => ({ machineKey, firstUseState: 'UNKNOWN' })),
    turnstileToken: 'synthetic-token',
  };
}

async function main() {
  const keys = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  publicJwk.kid = 'b08b3-proof-key';
  publicJwk.alg = 'RS256';
  const now = 1796137200;
  const claims = {
    iss: 'https://rhino-proof.cloudflareaccess.com', aud: ['b08b3-proof-aud'],
    email: 'tester@example.invalid', sub: 'proof-member', nbf: now - 10, exp: now + 300,
  };
  const token = await signedAccessToken(keys.privateKey, publicJwk.kid, claims);
  const env = {
    EXECUTION_MODE: 'hosted-synthetic-acceptance', ACCESS_TEAM_DOMAIN: 'rhino-proof.cloudflareaccess.com',
    ACCESS_AUD: 'b08b3-proof-aud', AUTHORIZED_TESTER_EMAIL: 'tester@example.invalid',
  };
  const fetchJwks = async () => Response.json({ keys: [publicJwk] });
  const authorized = await access.verifyAccessRequest(new Request('https://proof.invalid/', {
    headers: { 'Cf-Access-Jwt-Assertion': token },
  }), env, fetchJwks, () => now);
  positive(authorized.email === 'tester@example.invalid', 'cryptographically verified Access identity is accepted');

  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/'), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_REQUIRED', 'missing Access assertion is rejected',
  );
  const tokenParts = token.split('.');
  tokenParts[2] = `${tokenParts[2][0] === 'A' ? 'B' : 'A'}${tokenParts[2].slice(1)}`;
  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/', { headers: { 'Cf-Access-Jwt-Assertion': tokenParts.join('.') } }), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_REQUIRED', 'tampered Access assertion is rejected',
  );
  const wrongTester = await signedAccessToken(keys.privateKey, publicJwk.kid, { ...claims, email: 'other@example.invalid' });
  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/', { headers: { 'Cf-Access-Jwt-Assertion': wrongTester } }), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_TESTER_NOT_AUTHORIZED', 'a different authenticated member is rejected',
  );
  const expired = await signedAccessToken(keys.privateKey, publicJwk.kid, { ...claims, exp: now - 1 });
  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/', { headers: { 'Cf-Access-Jwt-Assertion': expired } }), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_SESSION_EXPIRED', 'expired Access assertion is rejected',
  );
  const wrongAudience = await signedAccessToken(keys.privateKey, publicJwk.kid, { ...claims, aud: ['different-proof-aud'] });
  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/', { headers: { 'Cf-Access-Jwt-Assertion': wrongAudience } }), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_REQUIRED', 'Access assertion for another application audience is rejected',
  );
  const notYetValid = await signedAccessToken(keys.privateKey, publicJwk.kid, { ...claims, nbf: now + 60 });
  await rejected(
    () => access.verifyAccessRequest(new Request('https://proof.invalid/', { headers: { 'Cf-Access-Jwt-Assertion': notYetValid } }), env, fetchJwks, () => now),
    (error) => error.code === 'ACCESS_SESSION_EXPIRED', 'not-yet-valid Access assertion is rejected',
  );

  await rejected(
    () => readBoundedJson(new Request('https://proof.invalid/', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }), 16),
    (error) => error.code === 'CONTENT_TYPE_REQUIRED' && error.status === 415,
    'non-JSON request content is rejected',
  );
  await rejected(
    () => readBoundedJson(new Request('https://proof.invalid/', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': '17' }, body: '{}' }), 16),
    (error) => error.code === 'REQUEST_TOO_LARGE' && error.status === 413,
    'announced oversized body is rejected before buffering',
  );

  const oversizedStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(12));
      controller.enqueue(new Uint8Array(12));
      controller.close();
    },
  });
  const oversized = new Request('https://proof.invalid/v1/intake/support', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': '1' }, body: oversizedStream, duplex: 'half',
  });
  await rejected(
    () => readBoundedJson(oversized, 16),
    (error) => error.code === 'REQUEST_TOO_LARGE' && error.status === 413,
    'chunked body exceeding the real byte limit is rejected despite an inaccurate Content-Length',
  );

  const machine = adapter.listActiveMachineOptions()[0];
  positive(machine.machineVersion === null && machine.machineVersionDisposition === 'CATALOG_DOES_NOT_ESTABLISH_HARDWARE_REVISION', 'catalog titles are not misrepresented as hardware versions');
  positive(adapter.resolveMachine(machine.machineKey).productVersion === 'UNKNOWN_REQUIRES_CLARIFICATION', 'domain processing retains an explicit unknown version');
  positive(validateRegistration(registration(machine.machineKey, 2), 2).machines.length === 2, 'governed machine limit accepts the configured batch size');
  await rejected(
    async () => validateRegistration(registration(machine.machineKey, 3), 2),
    (error) => error.code === 'MACHINE_COUNT_INVALID' && /another registration/.test(error.message),
    'technical batch limit provides continuation instead of an eligibility denial',
  );
  await rejected(
    async () => validateRegistration(registration(machine.machineKey, 1), 0),
    (error) => error.code === 'MACHINE_LIMIT_CONFIGURATION_INVALID' && error.status === 503,
    'invalid governed machine-limit configuration fails closed',
  );

  const receiptId = 'rcpt_b08b3proof';
  const secret = 'b08b3-proof-receipt-secret-1234567890';
  const expiresAt = now * 1000 + 1000;
  const receiptToken = await deriveReceiptToken(secret, receiptId, 1, expiresAt);
  const tokenHash = await require('../server/epic-l-policy2-intake/d1-store').sha256(receiptToken);
  const row = {
    receipt_id: receiptId, submission_kind: 'REGISTRATION', state: 'COMPLETED', target_count: 1,
    received_at: '2026-12-01T15:00:00Z', updated_at: '2026-12-01T15:00:01Z',
    receipt_token_hash: tokenHash, receipt_token_version: 1, receipt_token_expires_at: expiresAt,
    receipt_token_revoked_at: null,
  };
  const mockDb = { prepare: () => ({ bind: () => ({ first: async () => row }) }) };
  const liveStore = new D1IntakeStore(mockDb, { tokenSecret: secret, epoch: () => now * 1000 });
  positive((await liveStore.readPublicReceipt(receiptId, receiptToken)).receiptId === receiptId, 'unexpired receipt capability reads only its public projection');
  const expiredStore = new D1IntakeStore(mockDb, { tokenSecret: secret, epoch: () => expiresAt + 1 });
  await rejected(
    () => expiredStore.readPublicReceipt(receiptId, receiptToken),
    (error) => error.code === 'RECEIPT_NOT_FOUND', 'expired receipt capability is rejected without disclosing the receipt',
  );
  row.receipt_token_revoked_at = '2026-12-01T15:01:00Z';
  await rejected(
    () => liveStore.readPublicReceipt(receiptId, receiptToken),
    (error) => error.code === 'RECEIPT_NOT_FOUND', 'revoked receipt capability is rejected',
  );
  row.receipt_token_revoked_at = null;
  const otherReceiptToken = await deriveReceiptToken(secret, 'rcpt_anotherproof', 1, expiresAt);
  await rejected(
    () => liveStore.readPublicReceipt(receiptId, otherReceiptToken),
    (error) => error.code === 'RECEIPT_NOT_FOUND', 'a receipt capability cannot read another receipt',
  );

  console.log(JSON.stringify({
    suite: 'EPIC-L-POLICY2-B08B-3', positiveAssertions, rejectedOperations,
    hostedProviderCalls: 0, productionActivations: 0,
  }, null, 2));
}

main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
