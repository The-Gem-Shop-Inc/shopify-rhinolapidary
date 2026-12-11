import domainAdapter from './domain-adapter.js';
import storeModule from './d1-store.js';
import turnstileModule from './turnstile.js';
import validationModule from './validation.js';
import accessModule from './access-auth.js';
import requestBodyModule from './request-body.js';
import supportContract from '../../data/epic-l-policy2-support-safety-contract.json';
import { RECOVERY_QUEUE, requireQueueProof, dispatchRecovery, consumeRecovery } from './queue-recovery.mjs';

const { listActiveMachineOptions, processGovernedSubmission, resolveMachine } = domainAdapter;
const { D1IntakeStore, publicReceipt } = storeModule;
const { verifyTurnstile, TurnstileError } = turnstileModule;
const { IntakeValidationError, validateRegistration, validateSupport } = validationModule;
const { AccessAuthorizationError, verifyAccessRequest } = accessModule;
const { readBoundedJson } = requestBodyModule;

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const SUPPORT_CATEGORIES = new Set(supportContract.supportCategories || [
  'WARRANTY_DECISION', 'TECHNICAL_GUIDANCE', 'PARTS_QUESTION', 'MANUFACTURER_REFERRAL', 'SHIPPING_CLAIM',
]);

function csv(value) {
  return new Set(String(value || '').split(',').map((entry) => entry.trim()).filter(Boolean));
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin');
  return origin && csv(env.ALLOWED_ORIGINS).has(origin) ? origin : null;
}

function json(body, status = 200, origin = null, extra = {}) {
  const headers = new Headers({ ...JSON_HEADERS, ...extra });
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function safeError(error, origin) {
  if (error instanceof AccessAuthorizationError) {
    return json({ error: { code: error.code, message: 'Authenticated proof access is required.' }, customerActivationPermitted: false }, error.status, null);
  }
  if (error instanceof IntakeValidationError || error instanceof TurnstileError) {
    return json({ error: { code: error.code, message: error.message }, customerActivationPermitted: false }, error.status || 400, origin);
  }
  if (error?.name === 'ValidationError' || error?.name === 'AuthorizationError' || error?.name === 'ConflictError') {
    return json({ error: { code: error.code || 'SUBMISSION_REJECTED', message: 'The submission could not be accepted.' }, customerActivationPermitted: false }, 422, origin);
  }
  const code = String(error?.message || '').startsWith('D1_') ? 'STORAGE_UNAVAILABLE' : 'PROCESSING_UNAVAILABLE';
  return json({ error: { code, message: 'The private intake service is temporarily unavailable. Please try again.' }, customerActivationPermitted: false }, 503, origin);
}

async function readJson(request, env) {
  const max = Number(env.MAX_BODY_BYTES || 24576);
  return readBoundedJson(request, max);
}

function requireService(env) {
  if (String(env.SERVICE_ENABLED).toLowerCase() !== 'true') {
    throw new IntakeValidationError('SERVICE_INACTIVE', 'Private intake is not active', 503);
  }
}

function maximumMachines(env) {
  return Number(env.MAX_MACHINES_PER_SUBMISSION || 5);
}

function requireEnvironment(request, env) {
  const mode = String(env.EXECUTION_MODE || '');
  const hostname = new URL(request.url).hostname;
  if (mode === 'isolated-synthetic') {
    if (!['127.0.0.1', 'localhost'].includes(hostname) || env.TURNSTILE_MODE !== 'synthetic') {
      throw new IntakeValidationError('ENVIRONMENT_CONFIGURATION_INVALID', 'Private intake is not active', 503);
    }
    return;
  }
  if (mode === 'hosted-synthetic-acceptance') {
    const required = ['ENVIRONMENT_ID', 'EXPECTED_HOSTNAME', 'TURNSTILE_SITE_KEY', 'RECEIPT_SIGNING_SECRET'];
    if (hostname !== env.EXPECTED_HOSTNAME || env.TURNSTILE_MODE !== 'remote' || required.some((key) => !String(env[key] || '').trim())) {
      throw new IntakeValidationError('ENVIRONMENT_CONFIGURATION_INVALID', 'Private intake is not active', 503);
    }
    return;
  }
  throw new IntakeValidationError('SERVICE_INACTIVE', 'Private intake is not active', 503);
}

function requireSyntheticHostedPayload(payload, env) {
  if (env.EXECUTION_MODE !== 'hosted-synthetic-acceptance') return;
  const allowedEmails = csv(env.SYNTHETIC_EMAIL_ALLOWLIST);
  if (!allowedEmails.has(payload.contact.email) || payload.contact.phone) {
    throw new IntakeValidationError('SYNTHETIC_DATA_REQUIRED', 'Use only the controlled synthetic proof identity', 422);
  }
  if (payload.kind === 'SUPPORT' && !payload.summary.startsWith('SYNTHETIC:')) {
    throw new IntakeValidationError('SYNTHETIC_DATA_REQUIRED', 'Prefix the synthetic description with SYNTHETIC:', 422);
  }
  if (payload.kind === 'REGISTRATION' && payload.machines.some((machine) => machine.physicalSerial && !machine.physicalSerial.startsWith('B08B-SYNTHETIC-'))) {
    throw new IntakeValidationError('SYNTHETIC_DATA_REQUIRED', 'Use only a B08B-SYNTHETIC serial value', 422);
  }
}

async function guardedStore(env) {
  const store = new D1IntakeStore(env.INTAKE_DB, {
    tokenSecret: env.RECEIPT_SIGNING_SECRET,
    receiptTtlSeconds: Number(env.RECEIPT_TOKEN_TTL_SECONDS || 86400),
  });
  await store.verifyDeploymentGuard(env.ENVIRONMENT_ID, env.EXECUTION_MODE);
  return store;
}

function receiptContext(opened) {
  return {
    receiptId: opened.receipt.receiptId,
    commandId: opened.receipt.commandId,
    customerReference: opened.receipt.customerReference,
    notificationDestinationReference: opened.receipt.notificationDestinationReference,
  };
}

async function processReceipt(store, opened, env, failurePoint = null) {
  if (opened.row.state === 'COMPLETED' || opened.row.state === 'REJECTED') return opened.row;
  if (failurePoint === 'after-receipt') throw new Error('B08B2_INJECTED_AFTER_RECEIPT');
  const lease = Number(env.PROCESSING_LEASE_MS || 30000);
  const claim = await store.claim(opened.receipt.receiptId, lease, opened.row);
  if (!claim || claim.busy || claim.alreadyFinal) return claim?.row || opened.row;
  try {
    const result = processGovernedSubmission({ receipt: receiptContext(opened), payload: opened.payload,
      deferNotifications: env.EXECUTION_MODE === 'isolated-synthetic' && env.INTAKE_DEFER_NOTIFICATIONS === true });
    if (failurePoint === 'after-domain') throw new Error('B08B2_INJECTED_AFTER_DOMAIN');
    const staffRouting = env.EXECUTION_MODE === 'isolated-synthetic' && env.INTAKE_STAFF_ROUTING;
    const routingWrites = typeof staffRouting === 'function' && result.targetType === 'SUPPORT_CASE' ? await staffRouting(result.results[0]) : undefined;
    return await store.finalize(opened.receipt, claim.attemptId, result, routingWrites);
  } catch (error) {
    if (String(error?.message || '').startsWith('B08B2_INJECTED_')) throw error;
    const rejectCodes = new Set([
      'UNKNOWN_OR_INACTIVE_MACHINE', 'INVALID_PRODUCT_IDENTITY', 'INVALID_VARIANT_IDENTITY',
      'VARIANT_PRODUCT_MISMATCH', 'INVALID_MACHINE_VERSION',
    ]);
    if (rejectCodes.has(error?.code)) await store.markRejected(opened.receipt.receiptId, claim.attemptId, error.code);
    else await store.markRetry(opened.receipt.receiptId, claim.attemptId, 'DOMAIN_PROCESSING_RETRY_REQUIRED', Number(env.MAX_RECOVERY_ATTEMPTS || 5));
    throw error;
  }
}

async function intake(request, env, origin, kind) {
  requireService(env);
  if (env.RECOVERY_MODE === 'queue') requireQueueProof(env);
  if (!origin) throw new IntakeValidationError('ORIGIN_NOT_ALLOWED', 'This site is not allowed to submit requests', 403);
  const raw = await readJson(request, env);
  const payload = kind === 'REGISTRATION'
    ? validateRegistration(raw, maximumMachines(env), {extendedSynthetic:env.EXECUTION_MODE === 'isolated-synthetic' && env.LOCAL_B11F2 === 'true'})
    : validateSupport(raw, SUPPORT_CATEGORIES);
  requireSyntheticHostedPayload(payload, env);
  try {
    if (kind === 'REGISTRATION') payload.machines.forEach((machine) => resolveMachine(machine.machineKey));
    else if (payload.machineKey) resolveMachine(payload.machineKey);
  } catch (error) {
    throw new IntakeValidationError(error.code || 'UNKNOWN_OR_INACTIVE_MACHINE', 'Select an available machine', 422);
  }
  if (env.EXECUTION_MODE === 'isolated-synthetic' && request.headers.get('X-B08B2-Failure') === 'storage-unavailable') {
    throw new Error('D1_SYNTHETIC_UNAVAILABLE');
  }
  const store = await guardedStore(env);
  const networkKey = env.EXECUTION_MODE === 'hosted-synthetic-acceptance'
    ? (request.headers.get('CF-Connecting-IP') || 'cloudflare-network-unknown')
    : 'local-development';
  await store.applyRateLimit(`${networkKey}:${kind}`, Number(env.RATE_LIMIT_REQUESTS || 20), Number(env.RATE_LIMIT_WINDOW_SECONDS || 60));
  const action = kind === 'REGISTRATION' ? 'private_registration' : 'private_support';
  const verification = await verifyTurnstile({
    token: payload.turnstileToken,
    action,
    remoteIp: request.headers.get('CF-Connecting-IP') || undefined,
    env,
  });
  await store.redeemTurnstile(payload.turnstileToken, verification);
  const opened = await store.createOrRecoverReceipt(payload);
  if (env.RECOVERY_MODE === 'queue') {
    if (opened.row.state === 'RECEIVED') {
      try {
        if (await store.reserveImmediateDispatch()) {
          const result = await dispatchRecovery(store, env.INTAKE_RECOVERY_QUEUE, 1, opened.receipt.receiptId);
          console.log(JSON.stringify({ event: 'intake_queue_dispatch', ...result }));
        }
      } catch {
        console.error(JSON.stringify({ event: 'intake_queue_dispatch_deferred' }));
      }
    }
    const status = opened.row.state === 'REJECTED' ? 200 : 202;
    return json({ receipt: publicReceipt(opened.row), receiptToken: opened.receipt.receiptToken }, status, origin);
  }
  const injected = env.EXECUTION_MODE === 'isolated-synthetic' ? request.headers.get('X-B08B2-Failure') : null;
  const row = await processReceipt(store, opened, env, injected);
  return json({ receipt: publicReceipt(row), receiptToken: opened.receipt.receiptToken }, row.state === 'COMPLETED' ? 202 : 200, origin);
}

async function recover(env, cron = 'LOCAL_MANUAL') {
  const started = Date.now();
  const store = await guardedStore(env);
  const listed = await store.listRecoverable(Number(env.RECOVERY_BATCH_SIZE || 10));
  let completed = 0;
  let failed = 0;
  let attention = 0;
  for (const row of listed.results || []) {
    const { receiptRow, payload } = row;
    try {
      const opened = {
        row: receiptRow,
        payload,
        receipt: {
          receiptId: receiptRow.receipt_id,
          commandId: receiptRow.command_id,
          customerReference: receiptRow.customer_reference,
          notificationDestinationReference: receiptRow.notification_destination_reference,
        },
      };
      const result = await processReceipt(store, opened, env);
      if (result.state === 'COMPLETED') completed += 1;
      if (Number(result.attention_required) === 1) attention += 1;
    } catch (error) {
      failed += 1;
      const failedRow = await store.getReceiptRow(receiptRow.receipt_id);
      if (Number(failedRow?.attention_required) === 1) attention += 1;
      console.error(JSON.stringify({ event: 'receipt_recovery_failed', receiptReference: receiptRow.receipt_id, code: error?.code || 'RECOVERY_FAILED' }));
    }
  }
  const result = { examined: (listed.results || []).length, completed, failed, attention, durationMs: Date.now() - started };
  return result;
}

async function serveAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  if (new URL(request.url).pathname !== '/' || !response.ok) return response;
  let html = await response.text();
  html = html
    .replace('__POLICY2_DEMO__', env.EXECUTION_MODE === 'isolated-synthetic' ? 'true' : 'false')
    .replace('__POLICY2_TURNSTILE_SITEKEY__', String(env.TURNSTILE_SITE_KEY || ''))
    .replace('__POLICY2_MAX_MACHINES__', String(maximumMachines(env)));
  return new Response(html, { status: response.status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function route(request, env) {
  const url = new URL(request.url);
  requireEnvironment(request, env);
  const origin = allowedOrigin(request, env);
  if (request.method === 'OPTIONS') {
    if (!origin) return json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not allowed' } }, 403);
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '600', Vary: 'Origin',
    } });
  }
  if (url.pathname === '/health' && request.method === 'GET') {
    if (String(env.SERVICE_ENABLED).toLowerCase() === 'true') await guardedStore(env);
    return json({ service: 'rhino-policy2-intake', enabled: String(env.SERVICE_ENABLED).toLowerCase() === 'true', environment: env.EXECUTION_MODE, productionAuthority: false });
  }
  if (url.pathname === '/v1/catalog' && request.method === 'GET') {
    requireService(env);
    await guardedStore(env);
    return json({ catalogVersion: '2026-11-23', machines: listActiveMachineOptions(), maxMachinesPerSubmission: maximumMachines(env), continuationAvailable: true }, 200, origin);
  }
  if (url.pathname === '/v1/intake/registration' && request.method === 'POST') return intake(request, env, origin, 'REGISTRATION');
  if (url.pathname === '/v1/intake/support' && request.method === 'POST') return intake(request, env, origin, 'SUPPORT');
  if (url.pathname.startsWith('/v1/intake/')) throw new IntakeValidationError('METHOD_NOT_ALLOWED', 'Method not allowed', 405);
  if (url.pathname.startsWith('/v1/receipts/') && request.method === 'GET') {
    requireService(env);
    const token = String(request.headers.get('Authorization') || '').replace(/^Receipt\s+/i, '');
    const receipt = await (await guardedStore(env)).readPublicReceipt(decodeURIComponent(url.pathname.slice('/v1/receipts/'.length)), token);
    return json({ receipt }, 200, origin);
  }
  if (url.pathname === '/__local/recover' && request.method === 'POST') {
    if (env.EXECUTION_MODE !== 'isolated-synthetic' || request.headers.get('X-B08B2-Local-Token') !== env.LOCAL_RECOVERY_TOKEN) {
      throw new IntakeValidationError('NOT_FOUND', 'Not found', 404);
    }
    return json(await recover(env));
  }
  if (url.pathname === '/v1/attachments') {
    throw new IntakeValidationError('ATTACHMENTS_DISABLED', 'Private attachments are not available yet', 501);
  }
  if (url.pathname === '/v1/activate' || url.pathname.startsWith('/v1/private/')) {
    throw new IntakeValidationError('AUTHORITY_UNAVAILABLE', 'This operation is not available', 403);
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) && (url.pathname === '/v1/catalog' || url.pathname.startsWith('/v1/receipts/'))) {
    throw new IntakeValidationError('METHOD_NOT_ALLOWED', 'Method not allowed', 405);
  }
  if (env.ASSETS && request.method === 'GET') return serveAsset(request, env);
  throw new IntakeValidationError('NOT_FOUND', 'Not found', 404);
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    try {
      await verifyAccessRequest(request, env);
      return await route(request, env);
    } catch (error) {
      if (env.EXECUTION_MODE === 'isolated-synthetic' && String(error?.message || '').startsWith('B08B2_INJECTED_')) {
        return json({ error: { code: 'INJECTED_INTERRUPTION', message: 'Synthetic processing interruption' } }, 503, origin);
      }
      return safeError(error, origin);
    }
  },
  async scheduled(controller, env) {
    if (env.EXECUTION_MODE !== 'hosted-synthetic-acceptance' || controller.cron !== env.RECOVERY_CRON) {
      throw new Error('SCHEDULED_ENVIRONMENT_NOT_AUTHORIZED');
    }
    if (String(env.SERVICE_ENABLED).toLowerCase() !== 'true') {
      console.log(JSON.stringify({ event: 'scheduled_recovery_skipped', reason: 'SERVICE_INACTIVE' }));
      return;
    }
    if (env.RECOVERY_MODE === 'queue') {
      requireQueueProof(env);
      const limit = Number(env.RECOVERY_DISPATCH_LIMIT);
      if (![1, 2, 3].includes(limit)) throw new Error('DISPATCH_LIMIT_NOT_AUTHORIZED');
      const store = await guardedStore(env);
      const result = await dispatchRecovery(store, env.INTAKE_RECOVERY_QUEUE, limit);
      const cleanup = await store.pruneExpiredRateWindows();
      console.log(JSON.stringify({ event: 'scheduled_queue_dispatch', ...result, rateWindowsPruned: cleanup.meta.changes }));
      return;
    }
    const result = await recover(env, controller.cron);
    console.log(JSON.stringify({ event: 'scheduled_recovery_completed', ...result }));
  },
  async queue(batch, env) {
    requireQueueProof(env);
    if (batch.queue !== RECOVERY_QUEUE || batch.messages.length !== 1) throw new Error('QUEUE_BATCH_NOT_AUTHORIZED');
    const [message] = batch.messages;
    try {
      const store = await guardedStore(env);
      const result = await consumeRecovery(message, store, (opened) => processReceipt(store, opened, env), 5);
      console.log(JSON.stringify({ event: 'queue_recovery', ...result }));
    } catch {
      message.retry({ delaySeconds: 30 });
      console.error(JSON.stringify({ event: 'queue_recovery_retry', reason: 'DURABLE_DISPOSITION_UNAVAILABLE' }));
    }
  },
};

export { recover, requireEnvironment };
