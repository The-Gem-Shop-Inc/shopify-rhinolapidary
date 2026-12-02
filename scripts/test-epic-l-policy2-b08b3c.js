'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = 'server/epic-l-policy2-intake/wrangler.jsonc';
const DB_NAME = 'rhino-policy2-intake-local';
const HOST = '127.0.0.1';
const CLI = path.join(ROOT, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js');
const RECOVERY_TOKEN = 'b08b2-local-recovery-only';
let assertions = 0;

function pass(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
}

function runWrangler(args) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`Wrangler failed (${result.status})\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function localD1(persistPath, command) {
  const output = runWrangler([
    'd1', 'execute', DB_NAME, '--local', '--env', 'local', '--config', CONFIG,
    '--persist-to', persistPath, '--command', command, '--json',
  ]);
  return JSON.parse(output.slice(output.indexOf('[')))[0].results || [];
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startWorker(persistPath, port) {
  const child = spawn(process.execPath, [CLI,
    'dev', '--local', '--env', 'local', '--config', CONFIG,
    '--persist-to', persistPath, '--port', String(port), '--ip', HOST,
    '--var', `ALLOWED_ORIGINS:http://${HOST}:${port}`,
    '--var', 'RECOVERY_BATCH_SIZE:1',
    '--var', 'PROCESSING_LEASE_MS:200',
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
    if (child.exitCode !== null) throw new Error(`Worker exited before ready\n${child.output()}`);
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Worker did not become ready\n${child.output()}`);
}

async function api(base, pathname, { method = 'GET', body, headers = {}, origin = base } = {}) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data = null;
  try { data = await response.json(); } catch {}
  return { response, data };
}

function token(action) {
  return `b08b2-test-pass:${action}:${HOST}:${crypto.randomUUID()}`;
}

function registration(machineKeys, idempotencyKey = `b08b3c-${crypto.randomUUID()}`) {
  return {
    schemaVersion: '1.0.0',
    kind: 'REGISTRATION',
    idempotencyKey,
    contact: { email: 'synthetic@example.invalid' },
    machines: machineKeys.map((machineKey) => ({ machineKey, firstUseState: 'UNKNOWN' })),
    turnstileToken: token('private_registration'),
  };
}

function support(machineKey, safetyConcern = 'NO', idempotencyKey = `b08b3c-${crypto.randomUUID()}`) {
  return {
    schemaVersion: '1.0.0',
    kind: 'SUPPORT',
    idempotencyKey,
    contact: { email: 'synthetic@example.invalid' },
    machineKey,
    category: 'TECHNICAL_GUIDANCE',
    summary: 'SYNTHETIC: B08B-3C recovery fixture',
    safetyConcern,
    turnstileToken: token('private_support'),
  };
}

async function interruptAfterReceipt(base, payload) {
  const result = await api(base, payload.kind === 'REGISTRATION' ? '/v1/intake/registration' : '/v1/intake/support', {
    method: 'POST',
    body: payload,
    headers: { 'X-B08B2-Failure': 'after-receipt' },
  });
  pass(result.response.status === 503, `${payload.kind} receipt interruption remains unacknowledged`);
}

async function recover(base) {
  return api(base, '/__local/recover', {
    method: 'POST',
    origin: null,
    headers: { 'X-B08B2-Local-Token': RECOVERY_TOKEN },
  });
}

async function main() {
  const persistPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-b08b3c-'));
  const port = await freePort();
  const base = `http://${HOST}:${port}`;
  runWrangler(['d1', 'migrations', 'apply', DB_NAME, '--local', '--env', 'local', '--config', CONFIG, '--persist-to', persistPath]);
  let worker = startWorker(persistPath, port);
  try {
    await waitReady(base, worker);
    const catalog = await api(base, '/v1/catalog');
    const machineKeys = catalog.data.machines.map((machine) => machine.machineKey);
    pass(machineKeys.length >= 5, 'representative active machine catalog supports the configured maximum');

    const empty = await recover(base);
    pass(empty.response.status === 200 && empty.data.examined === 0, 'empty recovery is bounded and successful');

    await interruptAfterReceipt(base, registration([machineKeys[0]]));
    const oneRegistration = await recover(base);
    pass(oneRegistration.data.examined === 1 && oneRegistration.data.completed === 1, 'one registration receipt recovers');

    await interruptAfterReceipt(base, support(machineKeys[0], 'NO'));
    const oneSupport = await recover(base);
    pass(oneSupport.data.examined === 1 && oneSupport.data.completed === 1, 'one ordinary support receipt recovers');

    await interruptAfterReceipt(base, support(machineKeys[0], 'YES'));
    const oneSafety = await recover(base);
    pass(oneSafety.data.examined === 1 && oneSafety.data.completed === 1, 'one safety-relevant support receipt recovers');
    const safetyCount = localD1(persistPath, "SELECT COUNT(*) AS count FROM private_support_cases WHERE state = 'SAFETY_HOLD'")[0];
    pass(Number(safetyCount.count) === 1, 'safety recovery retains the private safety hold');

    await interruptAfterReceipt(base, registration(machineKeys.slice(0, 5)));
    const maximumRegistration = await recover(base);
    pass(maximumRegistration.data.completed === 1, 'maximum configured machine registration recovers in one bounded receipt');
    const maximumCount = localD1(persistPath, 'SELECT MAX(target_count) AS count FROM intake_receipts')[0];
    pass(Number(maximumCount.count) === 5, 'maximum receipt creates exactly five targets');

    const multipleKeys = [support(machineKeys[1]), registration([machineKeys[2]]), support(machineKeys[3], 'YES')];
    for (const payload of multipleKeys) await interruptAfterReceipt(base, payload);
    const multipleRuns = [];
    for (let index = 0; index < multipleKeys.length; index += 1) multipleRuns.push((await recover(base)).data);
    pass(multipleRuns.every((run) => run.examined === 1 && run.completed === 1), 'multiple pending receipts make one-at-a-time progress without starvation');

    const interrupted = support(machineKeys[4]);
    const interruptedResult = await api(base, '/v1/intake/support', {
      method: 'POST',
      body: interrupted,
      headers: { 'X-B08B2-Failure': 'after-domain' },
    });
    pass(interruptedResult.response.status === 503, 'interrupted finalization is not acknowledged');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const expiredLease = await recover(base);
    pass(expiredLease.data.completed === 1, 'expired processing lease is safely reclaimed');
    const expiredAttempt = localD1(persistPath, "SELECT COUNT(*) AS count FROM processing_attempts WHERE error_code = 'PROCESSING_LEASE_EXPIRED'")[0];
    pass(Number(expiredAttempt.count) === 1, 'stale attempt is explicitly marked before replacement');

    const permanentlyFailing = support(machineKeys[0]);
    await interruptAfterReceipt(base, permanentlyFailing);
    const failingReceipt = localD1(persistPath, `SELECT receipt_id FROM intake_receipts WHERE idempotency_key = '${permanentlyFailing.idempotencyKey}'`)[0];
    localD1(persistPath, `UPDATE intake_receipts SET customer_reference = 'invalid' WHERE receipt_id = '${failingReceipt.receipt_id}'`);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await recover(base);
      pass(failed.data.examined === 1 && failed.data.failed === 1, `permanent failure attempt ${attempt + 1} remains isolated`);
      localD1(persistPath, `UPDATE intake_receipts SET retry_after_epoch = 0 WHERE receipt_id = '${failingReceipt.receipt_id}'`);
    }
    const attention = localD1(persistPath, `SELECT attention_required, attempt_count FROM intake_receipts WHERE receipt_id = '${failingReceipt.receipt_id}'`)[0];
    pass(Number(attention.attention_required) === 1 && Number(attention.attempt_count) === 5, 'permanent failure becomes terminal staff attention after the bounded retry count');

    const afterFailure = registration([machineKeys[1]]);
    await interruptAfterReceipt(base, afterFailure);
    const progressAfterFailure = await recover(base);
    pass(progressAfterFailure.data.completed === 1, 'terminal attention does not starve later recoverable work');

    const afterRedeploy = support(machineKeys[2]);
    await interruptAfterReceipt(base, afterRedeploy);
    await stopWorker(worker);
    worker = startWorker(persistPath, port);
    await waitReady(base, worker);
    const redeployedRecovery = await recover(base);
    pass(redeployedRecovery.data.completed === 1, 'durable recovery survives Worker restart or redeployment');

    const uniqueness = localD1(persistPath, `SELECT
      (SELECT COUNT(*) FROM domain_commands) AS command_count,
      (SELECT COUNT(DISTINCT command_id) FROM domain_commands) AS distinct_command_count,
      (SELECT COUNT(*) FROM private_registrations) AS registration_count,
      (SELECT COUNT(DISTINCT registration_id) FROM private_registrations) AS distinct_registration_count,
      (SELECT COUNT(*) FROM private_support_cases) AS support_count,
      (SELECT COUNT(DISTINCT case_reference) FROM private_support_cases) AS distinct_support_count`)[0];
    pass(Number(uniqueness.command_count) === Number(uniqueness.distinct_command_count), 'recovery never duplicates domain commands');
    pass(Number(uniqueness.registration_count) === Number(uniqueness.distinct_registration_count), 'recovery never duplicates registrations');
    pass(Number(uniqueness.support_count) === Number(uniqueness.distinct_support_count), 'recovery never duplicates support cases');

    console.log(JSON.stringify({
      suite: 'EPIC-L-POLICY2-B08B-3C-RECOVERY',
      assertions,
      scenarios: 10,
      recoveryBatchSize: 1,
      maximumMachines: 5,
      maximumAttempts: 5,
      localD1: true,
      externalCalls: 0,
      productionActivations: 0,
    }, null, 2));
  } finally {
    await stopWorker(worker);
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
