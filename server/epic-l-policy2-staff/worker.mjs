import intake from '../epic-l-policy2-intake/worker.mjs';
import requestBody from '../epic-l-policy2-intake/request-body.js';
import authentication from './authorization.js';
import provider from './provider.js';
import registry from './identity-registry.js';
import persistence from './d1-administration.js';
import services from './workspace.js';
import localIdentity from './synthetic-identity.js';
import staffing from './responsibilities.js';
import proofEnrollment from './proof-enrollment.js';
import singleIdentityProof from './single-identity-proof.js';
import hostedOriginApproval from '../../data/epic-l-policy2-b09c2-hosted-origin-approval.json';
import notificationProcessing from './notification-processing.js';
import b10cNotifications from './b10c-notifications.js';

const { StaffError } = authentication;
const { createStaffProvider } = provider;
const { createIdentityRegistry } = registry;
const { createD1StaffStore } = persistence;
const { createStaffWorkspace, states, categories } = services;
const { LOCAL_MODE, LOCAL_ISSUER, LOCAL_AUDIENCE, fixtures, responsibilityFixtures, signFixture } = localIdentity;
const { revision, authorizationRevision, createRoutingIntent, scopeLabel } = staffing;
const { createProofEnrollment, renderEnrollment } = proofEnrollment;
const { SINGLE_IDENTITY_MODE, createSingleIdentityProof, renderSingleIdentityProof } = singleIdentityProof;
const { createNotificationProcessing, notificationWrites, syntheticTransport } = notificationProcessing;
const { b10cNotificationWrites, createB10CSimulation } = b10cNotifications;
const proofRoutes = new Map([['/proof/enrollment', 'status'], ['/proof/register', 'register'], ['/proof/approve', 'approve']]);
const localCookie = 'b09b_staff_fixture';
const assets = new Set(['/', '/workspace.js', '/presentation.js', '/styles.css']);
const intakeRoutes = /^\/v1\/(catalog|intake\/(registration|support)|receipts\/rcpt_[a-zA-Z0-9_-]{8,80})$/;
const referenceFormat = /^[a-z]+_[A-Za-z0-9_-]{8,80}$/;
const baseHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { ...baseHeaders, ...headers } });
}
function cookie(value, age) {
  return `${localCookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`;
}
function tokenFrom(request, local) {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (assertion || !local) return assertion;
  return request.headers.get('Cookie')?.split(/;\s*/).find((entry) => entry.startsWith(`${localCookie}=`))?.slice(localCookie.length + 1);
}
async function session(auth, store, notificationEnabled) {
  const { actor } = auth;
  return {
    id: actor.id, label: actor.label, scope: actor.scope, cases: auth.can(actor, 'case'), registry: auth.can(actor, 'identity-admin'),
    registration: auth.can(actor, 'registration'), recovery: auth.can(actor, 'recovery'),
    ...(actor.departments?.length ? { departments: actor.departments.map(scopeLabel) } : {}),
    offboarding: actor.offboarding, responsibilities: !!actor.businessRole, responsibilityWork: actor.responsibility,
    ...(notificationEnabled ? { notificationRecovery: !!await store.get(
      'SELECT 1 FROM notification_recovery_grants WHERE staff_ref = ? AND active = 1', actor.id) } : {}),
  };
}
async function readBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') throw new StaffError(415, 'JSON_REQUIRED', 'A JSON request is required.');
  const body = await requestBody.readBoundedJson(request, 12_288);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new StaffError(400, 'INVALID_BODY', 'A JSON object is required.');
  return body;
}
function syntheticIntake(env, origin, responsibilities, notificationEnabled, b10c, b10d) {
  const routing = responsibilities ? createRoutingIntent(env.STAFF_DB) : null;
  return {
    INTAKE_DB: env.STAFF_DB, SERVICE_ENABLED: 'true', EXECUTION_MODE: 'isolated-synthetic',
    ENVIRONMENT_ID: 'epic-l-policy2-intake-local', ALLOWED_ORIGINS: origin,
    TURNSTILE_MODE: 'synthetic', TURNSTILE_EXPECTED_ACTIONS: 'private_registration,private_support',
    TURNSTILE_EXPECTED_HOSTNAMES: '127.0.0.1', RECEIPT_SIGNING_SECRET: env.LOCAL_RECEIPT_KEY, ATTACHMENTS_ENABLED: 'false',
    ...(routing ? { INTAKE_STAFF_ROUTING: async (item) => {
      const writes = await routing(item);
      if (!notificationEnabled) return writes;
      const notices = (b10c ? b10cNotificationWrites : notificationWrites)({
        ...item, reference: item.targetReference, now: new Date().toISOString(), b10d,
      });
      return [...writes, ...notices.map(([sql, ...args]) => env.STAFF_DB.prepare(sql).bind(...args))];
    } } : {}),
    INTAKE_DEFER_NOTIFICATIONS: notificationEnabled,
    ...(env.LOCAL_B11F2 === 'true' ? {LOCAL_B11F2:'true'} : {}),
  };
}
function routeAccess(request, url, env) {
  const local = env.STAFF_MODE === LOCAL_MODE && url.protocol === 'http:' && url.hostname === '127.0.0.1'
    && env.LOCAL_FIXTURE_KEY && env.LOCAL_PUBLIC_JWK && env.LOCAL_RECEIPT_KEY;
  const hosted = ['hosted-synthetic-staff-proof', SINGLE_IDENTITY_MODE].includes(env.STAFF_MODE) && url.protocol === 'https:'
    && url.origin === env.STAFF_ORIGIN && url.origin === hostedOriginApproval.origin
    && !env.LOCAL_FIXTURE_KEY && !env.LOCAL_PUBLIC_JWK;
  if (!local && !hosted) throw new StaffError(403, 'STAFF_WORKSPACE_DISABLED', 'This staff workspace is inactive.');
  const origin = request.headers.get('Origin');
  const proofNavigation = env.STAFF_MODE === SINGLE_IDENTITY_MODE && request.method === 'GET' && url.pathname === '/proof/enrollment'
    && origin === null && request.headers.get('Sec-Fetch-Mode') === 'navigate' && request.headers.get('Sec-Fetch-Dest') === 'document';
  if ((origin && origin !== url.origin) || (request.method === 'POST' && origin !== url.origin)
    || (request.headers.get('Sec-Fetch-Site') === 'cross-site' && !proofNavigation)) {
    throw new StaffError(403, 'ORIGIN_DENIED', 'Use the exact workspace origin.');
  }
  return !!local;
}

export function createStaffWorker({ executeCaseBatch, proofKeys } = {}) {
  return {
    async scheduled(_event, env) {
      if (env.STAFF_MODE !== LOCAL_MODE || env.LOCAL_B10A !== 'true' || env.LOCAL_DISCORD_PROOF === 'true' || !env.SYNTHETIC_NOTIFICATIONS
        || !env.LOCAL_FIXTURE_KEY || !env.LOCAL_PUBLIC_JWK
        || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(env.LOCAL_NOTIFICATION_ORIGIN)) return;
      const store = createD1StaffStore(env.STAFF_DB);
      const guard = await store.get('SELECT * FROM staff_workspace_guard WHERE singleton = 1');
      if (!notificationScope(env, guard, true, env.LOCAL_NOTIFICATION_ORIGIN)) return;
      const b10c = env.LOCAL_B10C === 'true';
      const b10d = b10c && env.LOCAL_B10D === 'true';
      const transport = b10c ? b10cSimulation(store, env) : syntheticTransport({
        binding: env.SYNTHETIC_NOTIFICATIONS, origin: env.LOCAL_NOTIFICATION_ORIGIN,
      });
      await createNotificationProcessing(store, { transport, b10c, b10d }).tick();
    },
    async fetch(request, env) {
      let diagnostics = false;
      try {
        const url = new URL(request.url);
        const local = routeAccess(request, url, env);
        const responsibilities = env.STAFF_RESPONSIBILITIES_REVISION === revision;
        const scopedProof = responsibilities && env.STAFF_AUTHORIZATION_REVISION === authorizationRevision;
        const store = createD1StaffStore(env.STAFF_DB,
          executeCaseBatch ? (statements) => executeCaseBatch(env, request, statements) : undefined, responsibilities, scopedProof);
        const guard = await store.get('SELECT * FROM staff_workspace_guard WHERE singleton = 1');
        const scopedMismatch = (env.STAFF_AUTHORIZATION_REVISION || guard?.authorization_revision || !local)
          && (!scopedProof || guard?.authorization_revision !== authorizationRevision);
        if (local && url.pathname === '/health' && request.method === 'GET') {
          const ready = guard?.purpose === 'LOCAL_SYNTHETIC' && !scopedMismatch && (!responsibilities || guard.policy_revision === revision)
            && (env.LOCAL_C1_DEMO !== 'true'
              || !!await store.get("SELECT name FROM b09b_local_migrations WHERE name = 'c1-demonstration-ready'"));
          return json({ mode: LOCAL_MODE, responsibilities, ready }, ready ? 200 : 503);
        }
        if (guard?.purpose !== (local ? 'LOCAL_SYNTHETIC' : 'HOSTED_SYNTHETIC')) throw new StaffError(403, 'STAFF_DATABASE_DENIED', 'The staff database is outside the approved proof scope.');
        const responsibilityMismatch = (env.STAFF_RESPONSIBILITIES_REVISION || guard.policy_revision || !local)
          && (!responsibilities || guard.policy_revision !== revision);
        if (responsibilityMismatch || scopedMismatch) {
          throw new StaffError(403, 'STAFF_DATABASE_DENIED', 'The staff responsibilities policy is outside the approved proof scope.');
        }
        const notificationEnabled = notificationScope(env, guard, local, url.origin);
        const discordProof = notificationEnabled && env.LOCAL_DISCORD_PROOF === 'true';
        const b10c = notificationEnabled && !discordProof && env.LOCAL_B10C === 'true';
        const b10d = b10c && env.LOCAL_B10D === 'true';
        if (b10c && url.pathname === '/fixture/resend-events' && request.method === 'POST') {
          return json(await b10cSimulation(store, env).ingest(request));
        }
        if (local && intakeRoutes.test(url.pathname)) {
          if (discordProof && request.method === 'POST' && await store.get('SELECT 1 FROM private_support_cases LIMIT 1')) {
            throw new StaffError(403, 'DISCORD_PROOF_INTAKE_CLOSED', 'The single synthetic proof case already exists.');
          }
          return intake.fetch(request, syntheticIntake(env, url.origin, responsibilities, notificationEnabled && !discordProof, b10c, b10d));
        }
        const singleProof = env.STAFF_MODE === SINGLE_IDENTITY_MODE;
        const secondsUntilDiagnosticsExpire = (Date.parse(env.STAFF_PROOF_ASSERTION_DIAGNOSTICS_UNTIL) - Date.now()) / 1000;
        diagnostics = !local && singleProof && env.STAFF_PROOF_ENROLLMENT === 'disabled'
          && url.pathname === '/proof/enrollment' && request.method === 'GET'
          && secondsUntilDiagnosticsExpire > 0 && secondsUntilDiagnosticsExpire <= 7200
          && !!await store.get(`SELECT 1 FROM staff_single_identity_proof p WHERE expires_at > unixepoch() AND
            NOT EXISTS (SELECT 1 FROM staff_single_identity_proof_revocation r WHERE r.singleton = p.singleton)`);
        const verify = createStaffProvider(local ? {
          issuer: LOCAL_ISSUER, audience: LOCAL_AUDIENCE,
          fetchKeys: async () => Response.json({ keys: [JSON.parse(env.LOCAL_PUBLIC_JWK)] }),
        } : {
          issuer: env.STAFF_ISSUER, audience: env.STAFF_AUDIENCE,
          includeEmail: singleProof || env.STAFF_PROOF_ENROLLMENT === 'reserved-testers',
          diagnostics,
          // The pinned compatibility date supports manual redirect handling. The verifier rejects non-2xx responses.
          fetchKeys: (url, options) => {
            const requestOptions = { ...options, redirect: 'manual' };
            return proofKeys ? proofKeys(url, requestOptions) : fetch(url, requestOptions);
          },
        });
        const identities = createIdentityRegistry(store);
        const token = tokenFrom(request, local);
        const { pathname } = url;
        const enrollmentAction = proofRoutes.get(pathname);
        if (singleProof) {
          if (env.STAFF_PROOF_ENROLLMENT !== 'disabled' || !['status', 'register'].includes(enrollmentAction)
            || request.method !== (enrollmentAction === 'status' ? 'GET' : 'POST')) {
            throw new StaffError(404, 'STAFF_ROUTE_NOT_FOUND', 'This staff route does not exist.');
          }
          const proof = createSingleIdentityProof(store, env.STAFF_PROOF_ROSTER_KEY);
          const record = await proof[enrollmentAction](await verify(token));
          return new Response(renderSingleIdentityProof(record), { headers: {
            ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin',
          } });
        }
        if (enrollmentAction) {
          if (local || !scopedProof || env.STAFF_PROOF_ENROLLMENT !== 'reserved-testers'
            || request.method !== (enrollmentAction === 'status' ? 'GET' : 'POST')) {
            throw new StaffError(404, 'STAFF_ROUTE_NOT_FOUND', 'This staff route does not exist.');
          }
          const proof = createProofEnrollment({ store, registry: identities, key: env.STAFF_PROOF_ROSTER_KEY });
          const stage = await proof[enrollmentAction](await verify(token));
          return new Response(renderEnrollment(stage), { headers: { ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
        }
        const choices = local ? (responsibilities ? responsibilityFixtures.filter((item) => !item.notificationOnly && !item.external) : fixtures)
          .map(({ id, label }) => ({ id, label })) : [];
        if (request.method === 'GET' && assets.has(pathname)) {
          if (!local) await identities.forPrincipal(await verify(token));
          const asset = await env.ASSETS.fetch(request);
          const headers = new Headers(asset.headers);
          for (const [name, value] of Object.entries(baseHeaders)) headers.set(name, value);
          return new Response(asset.body, { status: asset.status, headers });
        }
        if (local && pathname === '/api/session' && request.method === 'POST') {
          const body = await readBody(request);
          if (Object.keys(body).length !== 1 || !choices.some(({ id }) => id === body.identity)) {
            throw new StaffError(400, 'FIXTURE_UNKNOWN', 'Choose a known local fixture.');
          }
          const assertion = await signFixture(JSON.parse(env.LOCAL_FIXTURE_KEY), body.identity);
          const principal = await verify(assertion);
          await identities.observe(principal);
          try {
            return json({ actor: await session(await identities.forPrincipal(principal), store, notificationEnabled) }, 200, { 'Set-Cookie': cookie(assertion, 3600) });
          } catch (error) {
            if (error.status !== 403) throw error;
            return json({ actor: null, error: { code: error.code } }, 200, { 'Set-Cookie': cookie(assertion, 3600) });
          }
        }
        if (local && pathname === '/api/sign-out' && request.method === 'POST') return json({ signedOut: true }, 200, { 'Set-Cookie': cookie('', 0) });
        if (pathname === '/api/session' && request.method === 'GET') {
          if (local && !token) return json({ actor: null, choices, states, categories, local });
          try {
            return json({ actor: await session(await identities.forPrincipal(await verify(token)), store, notificationEnabled), choices, states, categories, local });
          } catch (error) {
            if (!local || ![401, 403].includes(error.status)) throw error;
            return json({ actor: null, choices, states, categories, local, error: { code: error.code } });
          }
        }
        const auth = await identities.forPrincipal(await verify(token));
        const { actor } = auth;
        const workspace = createStaffWorkspace({ store, authorization: auth, notificationEnabled, discordProof, b10c, b10d });
        const [, api, area, reference, action, ...extra] = pathname.split('/');
        if (api === 'api' && !extra.length && (!reference || referenceFormat.test(reference))) {
          if (area === 'identities') {
            if (request.method === 'GET' && !action) {
              if (!reference) return json(await identities.review(auth, url.searchParams.get('after') || '', url.searchParams.get('state') || ''));
              return json(await (url.searchParams.get('view') === 'details' ? identities.details(auth, reference) : identities.history(auth, reference)));
            }
            if (request.method === 'POST' && reference && action === 'actions') {
              return json(await identities.administer(auth, reference, await readBody(request)));
            }
          }
          if (request.method === 'GET' && !action) {
            if (area === 'cases') return json(await (reference ? workspace.detail(actor, reference, url.searchParams) : workspace.listCases(actor, url.searchParams)));
            if (area === 'registrations') return json(await (reference ? workspace.registration(actor, reference) : workspace.registrations(actor, url.searchParams)));
            if (area === 'recovery' && !reference) return json(await workspace.recovery(actor, url.searchParams));
          }
          if (request.method === 'POST' && area === 'cases' && reference && action === 'commands') {
            return json(await workspace.mutate(actor, reference, await readBody(request)));
          }
          if (request.method === 'POST' && area === 'cases' && reference && action === 'notifications') {
            return json(await workspace.recoverNotification(actor, reference, await readBody(request)));
          }
          if (b10d && request.method === 'POST' && area === 'cases' && reference && action === 'warning-contact') {
            return json(await workspace.recordWarningContact(actor, reference, await readBody(request)));
          }
        }
        throw new StaffError(404, 'WORKSPACE_ROUTE_NOT_FOUND', 'This workspace route is unavailable.');
      } catch (error) {
        const status = error.status || (error.name === 'AuthorizationError' ? 403 : error.name === 'ConflictError' ? 409
          : ['ValidationError', 'TransitionError'].includes(error.name) ? 422 : 500);
        const diagnostic = diagnostics && error.assertionStage ? {
          stage: error.assertionStage,
          assertionHeaderPresent: request.headers.has('Cf-Access-Jwt-Assertion'),
          accessCookiePresent: /(?:^|;\s*)CF_Authorization=/.test(request.headers.get('Cookie') || ''),
        } : undefined;
        return json({ error: { code: status === 500 ? 'WORKSPACE_UNAVAILABLE' : error.code,
          message: status === 500 ? 'The workspace could not save or read the record.' : error.message }, ...(diagnostic ? { diagnostic } : {}) }, status);
      }
    },
  };
}

function b10cSimulation(store, env) {
  return createB10CSimulation({ store, binding: env.B10C_PROVIDER_FIXTURE, signingSecret: env.B10C_FIXTURE_SIGNING_SECRET,
    digestKey: env.LOCAL_RECEIPT_KEY, config: JSON.parse(env.B10C_FIXTURE_ROUTING), b10d: env.LOCAL_B10D === 'true' });
}

function notificationScope(env, guard, local, origin) {
  return local && env.LOCAL_B10A === 'true' && !!env.SYNTHETIC_NOTIFICATIONS && origin === env.LOCAL_NOTIFICATION_ORIGIN
    && guard?.purpose === 'LOCAL_SYNTHETIC' && guard.policy_revision === revision && guard.authorization_revision === authorizationRevision;
}

export default createStaffWorker();
