'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = 'server/epic-l-policy2-intake/wrangler.jsonc';
const DB_NAME = 'rhino-policy2-intake-local';
const ORIGIN_HOST = '127.0.0.1';
const WRANGLER_CLI = path.join(ROOT, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js');
let positives = 0;
let negatives = 0;

function passPositive(condition, message) { assert.ok(condition, message); positives += 1; }
function passNegative(condition, message) { assert.ok(condition, message); negatives += 1; }

function runWrangler(args, options = {}) {
  const result = spawnSync(process.execPath, [WRANGLER_CLI, ...args], {
    cwd: ROOT, encoding: 'utf8', windowsHide: true, ...options,
  });
  if (result.status !== 0) throw new Error(`Wrangler failed (${result.status}): ${result.error || ''}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, ORIGIN_HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startWorker(persistPath, port) {
  const child = spawn(process.execPath, [WRANGLER_CLI,
    'dev', '--local', '--env', 'local', '--config', CONFIG,
    '--persist-to', persistPath, '--port', String(port), '--ip', ORIGIN_HOST,
    '--var', `ALLOWED_ORIGINS:http://${ORIGIN_HOST}:${port}`,
  ], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.output = () => output;
  return child;
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function waitReady(base, child) {
  for (let index = 0; index < 100; index += 1) {
    if (child.exitCode !== null) throw new Error(`Worker exited before ready:\n${child.output()}`);
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return response.json();
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Worker did not become ready:\n${child.output()}`);
}

async function api(base, pathname, { method = 'GET', body, origin = base, headers = {} } = {}) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  let data = null;
  try { data = await response.json(); } catch {}
  return { response, data };
}

function token(action, hostname = ORIGIN_HOST) {
  return `b08b2-test-pass:${action}:${hostname}:${crypto.randomUUID()}`;
}

function registration(machineKey, idempotencyKey = `browser-${crypto.randomUUID()}`, tokenValue = token('private_registration')) {
  return {
    schemaVersion: '1.0.0', kind: 'REGISTRATION', idempotencyKey,
    contact: { email: 'synthetic@example.invalid' },
    machines: [{ machineKey, firstUseState: 'UNKNOWN' }], turnstileToken: tokenValue,
  };
}

function support(machineKey, idempotencyKey = `browser-${crypto.randomUUID()}`, safetyConcern = 'NO', tokenValue = token('private_support')) {
  return {
    schemaVersion: '1.0.0', kind: 'SUPPORT', idempotencyKey,
    contact: { email: 'synthetic@example.invalid' }, machineKey,
    category: 'TECHNICAL_GUIDANCE', summary: 'Synthetic private issue narrative', safetyConcern,
    turnstileToken: tokenValue,
  };
}

async function main() {
  const persistPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-b08b2-'));
  const port = await freePort();
  const base = `http://${ORIGIN_HOST}:${port}`;
  runWrangler(['d1', 'migrations', 'apply', DB_NAME, '--local', '--env', 'local', '--config', CONFIG, '--persist-to', persistPath]);
  let worker = startWorker(persistPath, port);
  try {
    const health = await waitReady(base, worker);
    passPositive(health.enabled === true && health.productionAuthority === false, 'local service starts without production authority');

    const catalogResult = await api(base, '/v1/catalog');
    const machines = catalogResult.data.machines;
    passPositive(catalogResult.response.status === 200 && machines.length >= 8, 'active machine catalog is available');
    passNegative(machines.every((machine) => !JSON.stringify(machine).includes('gid://')), 'catalog response does not expose internal GIDs');
    const machineKey = machines[0].machineKey;

    const first = await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey) });
    if (first.response.status !== 202) console.error('registration debug', first.response.status, first.data, worker.output());
    passPositive(first.response.status === 202 && first.data.receipt.state === 'COMPLETED', 'registration completes after durable writes');
    passNegative(first.data.receipt.productionAuthority === false && first.data.receipt.customerActivationPermitted === false, 'guest intake never elevates authority');

    const multiplePayload = registration(machineKey);
    multiplePayload.machines.push({ machineKey: machines[1].machineKey, firstUseState: 'NOT_STARTED' });
    const multiple = await api(base, '/v1/intake/registration', { method: 'POST', body: multiplePayload });
    if (!multiple.data?.receipt) console.error('multiple debug', multiple.response.status, multiple.data, worker.output());
    passPositive(multiple.data.receipt.targetCount === 2, 'multiple machines create two governed registration projections');

    const ordinarySupport = await api(base, '/v1/intake/support', { method: 'POST', body: support(machineKey) });
    passPositive(ordinarySupport.response.status === 202 && ordinarySupport.data.receipt.targetCount === 1, 'support request persists a private case');
    const safetySupport = await api(base, '/v1/intake/support', { method: 'POST', body: support(machineKey, undefined, 'YES') });
    passPositive(safetySupport.response.status === 202, 'safety-relevant support enters governed processing');
    passNegative(!JSON.stringify(safetySupport.data).includes('SAFETY_HOLD'), 'public response does not expose private safety classification');

    const receiptRead = await api(base, `/v1/receipts/${first.data.receipt.receiptId}`, {
      headers: { Authorization: `Receipt ${first.data.receiptToken}` },
    });
    passPositive(receiptRead.response.status === 200 && receiptRead.data.receipt.state === 'COMPLETED', 'capability token reads restricted receipt projection');

    const duplicateKey = `browser-${crypto.randomUUID()}`;
    const duplicateOne = registration(machineKey, duplicateKey);
    const duplicateFirst = await api(base, '/v1/intake/registration', { method: 'POST', body: duplicateOne });
    duplicateOne.turnstileToken = token('private_registration');
    const duplicateSecond = await api(base, '/v1/intake/registration', { method: 'POST', body: duplicateOne });
    passPositive(duplicateFirst.data.receipt.receiptId === duplicateSecond.data.receipt.receiptId, 'logical retry returns one receipt');

    const concurrentKey = `browser-${crypto.randomUUID()}`;
    const concurrentA = registration(machineKey, concurrentKey);
    const concurrentB = { ...concurrentA, turnstileToken: token('private_registration') };
    const concurrent = await Promise.all([
      api(base, '/v1/intake/registration', { method: 'POST', body: concurrentA }),
      api(base, '/v1/intake/registration', { method: 'POST', body: concurrentB }),
    ]);
    passPositive(concurrent.every((item) => [200, 202].includes(item.response.status)) && concurrent[0].data.receipt.receiptId === concurrent[1].data.receipt.receiptId, 'concurrent identical deliveries converge');

    const interruptedKey = `browser-${crypto.randomUUID()}`;
    const interrupted = registration(machineKey, interruptedKey);
    const interruptedResult = await api(base, '/v1/intake/registration', {
      method: 'POST', body: interrupted, headers: { 'X-B08B2-Failure': 'after-receipt' },
    });
    passNegative(interruptedResult.response.status === 503, 'interruption after durable receipt does not acknowledge completion');
    interrupted.turnstileToken = token('private_registration');
    const resumed = await api(base, '/v1/intake/registration', { method: 'POST', body: interrupted });
    passPositive(resumed.response.status === 202 && resumed.data.receipt.state === 'COMPLETED', 'retry completes an interrupted durable receipt');

    const domainInterruptedKey = `browser-${crypto.randomUUID()}`;
    const domainInterrupted = support(machineKey, domainInterruptedKey);
    const domainFailure = await api(base, '/v1/intake/support', {
      method: 'POST', body: domainInterrupted, headers: { 'X-B08B2-Failure': 'after-domain' },
    });
    passNegative(domainFailure.response.status === 503, 'interruption before domain commit is not acknowledged');
    await new Promise((resolve) => setTimeout(resolve, 900));
    const recovery = await api(base, '/__local/recover', {
      method: 'POST', origin: null, headers: { 'X-B08B2-Local-Token': 'b08b2-local-recovery-only' },
    });
    passPositive(recovery.response.status === 200 && recovery.data.completed >= 1, 'expired processing lease recovers through durable payload');
    domainInterrupted.turnstileToken = token('private_support');
    const recovered = await api(base, '/v1/intake/support', { method: 'POST', body: domainInterrupted });
    passPositive(recovered.data.receipt.state === 'COMPLETED', 'recovered domain outcome is stable');

    const badToken = await api(base, `/v1/receipts/${first.data.receipt.receiptId}`, { headers: { Authorization: 'Receipt wrong' } });
    passNegative(badToken.response.status === 404, 'invalid receipt capability cannot read status');
    const noOrigin = await api(base, '/v1/intake/registration', { method: 'POST', origin: null, body: registration(machineKey) });
    passNegative(noOrigin.response.status === 403, 'missing browser origin is rejected');
    const wrongOrigin = await api(base, '/v1/intake/registration', { method: 'POST', origin: 'https://untrusted.invalid', body: registration(machineKey) });
    passNegative(wrongOrigin.response.status === 403, 'untrusted browser origin is rejected');
    const badContent = await api(base, '/v1/intake/registration', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(registration(machineKey)) });
    passNegative(badContent.response.status === 415, 'wrong content type is rejected');
    const tooLarge = await api(base, '/v1/intake/support', { method: 'POST', body: { ...support(machineKey), summary: 'x'.repeat(26000) } });
    passNegative(tooLarge.response.status === 413, 'oversized request is rejected');
    const missingVerification = registration(machineKey); delete missingVerification.turnstileToken;
    const missingToken = await api(base, '/v1/intake/registration', { method: 'POST', body: missingVerification });
    passNegative(missingToken.response.status === 400 && missingToken.data.error.code === 'TURNSTILE_TOKEN_REQUIRED', 'missing Turnstile token is rejected');
    const invalidToken = await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, undefined, 'b08b2-test-invalid') });
    passNegative(invalidToken.response.status === 403, 'invalid Turnstile result is rejected');
    const expiredToken = await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, undefined, 'b08b2-test-expired') });
    passNegative(expiredToken.response.status === 403, 'expired Turnstile result is rejected');
    const unavailableToken = await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, undefined, 'b08b2-test-unavailable') });
    passNegative(unavailableToken.response.status === 503, 'verification outage fails closed');
    const replayValue = token('private_registration');
    await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, undefined, replayValue) });
    const replay = await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, undefined, replayValue) });
    passNegative(replay.response.status === 409, 'Turnstile token replay is rejected');

    const unknown = await api(base, '/v1/intake/registration', { method: 'POST', body: registration('unknown:machine') });
    passNegative(unknown.response.status === 422 && unknown.data.error.code === 'UNKNOWN_OR_INACTIVE_MACHINE', 'unknown machine cannot become a registration');
    const conflictKey = `browser-${crypto.randomUUID()}`;
    await api(base, '/v1/intake/registration', { method: 'POST', body: registration(machineKey, conflictKey) });
    const conflictBody = registration(machines[1].machineKey, conflictKey);
    const conflict = await api(base, '/v1/intake/registration', { method: 'POST', body: conflictBody });
    passNegative(conflict.response.status === 409 && conflict.data.error.code === 'IDEMPOTENCY_CONFLICT', 'conflicting idempotency reuse is rejected');
    const extra = registration(machineKey); extra.staffRole = 'administrator';
    const selfAsserted = await api(base, '/v1/intake/registration', { method: 'POST', body: extra });
    passNegative(selfAsserted.response.status === 400, 'self-asserted role field is rejected');
    const attachment = await api(base, '/v1/attachments', { method: 'POST', body: {} });
    passNegative(attachment.response.status === 501, 'attachments remain disabled');
    const activation = await api(base, '/v1/activate', { method: 'POST', body: {} });
    passNegative(activation.response.status === 403, 'operational activation is denied');
    const privateRead = await api(base, '/v1/private/cases/example');
    passNegative(privateRead.response.status === 403, 'private records have no guest read surface');
    const storageFailure = await api(base, '/v1/intake/registration', {
      method: 'POST', body: registration(machineKey), headers: { 'X-B08B2-Failure': 'storage-unavailable' },
    });
    passNegative(storageFailure.response.status === 503, 'storage outage cannot produce acknowledgement');
    const methodDenied = await api(base, '/v1/catalog', { method: 'POST', body: {} });
    passNegative(methodDenied.response.status === 405, 'catalog mutation is denied');

    const page = await fetch(`${base}/`);
    passPositive(page.status === 200 && (await page.text()).includes('Register a machine'), 'functional local interface is served by the Worker');

    await stopWorker(worker); worker = null;
    const query = runWrangler(['d1', 'execute', DB_NAME, '--local', '--env', 'local', '--config', CONFIG, '--persist-to', persistPath,
      '--command', "SELECT (SELECT COUNT(*) FROM private_registrations) AS registrations, (SELECT COUNT(*) FROM private_support_cases) AS support_cases, (SELECT COUNT(*) FROM private_support_cases WHERE state = 'SAFETY_HOLD') AS safety_holds, (SELECT COUNT(*) FROM private_events) AS events;", '--json']);
    const rows = JSON.parse(query.slice(query.indexOf('[')));
    const counts = rows[0].results[0];
    passPositive(Number(counts.registrations) >= 7 && Number(counts.support_cases) >= 3 && Number(counts.safety_holds) >= 1 && Number(counts.events) > 10, 'complete domain projections and append-only history persist in D1');

    worker = startWorker(persistPath, port);
    await waitReady(base, worker);
    const afterRestart = await api(base, `/v1/receipts/${first.data.receipt.receiptId}`, { headers: { Authorization: `Receipt ${first.data.receiptToken}` } });
    passPositive(afterRestart.response.status === 200 && afterRestart.data.receipt.state === 'COMPLETED', 'receipt survives Worker and database restart');

    console.log(JSON.stringify({ suite: 'EPIC-L-POLICY2-B08B-2', positiveAssertions: positives, rejectedOperations: negatives, localD1: true, externalCalls: 0 }, null, 2));
  } finally {
    await stopWorker(worker);
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
