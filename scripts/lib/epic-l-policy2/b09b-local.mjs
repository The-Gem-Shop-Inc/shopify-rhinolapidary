import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import identity from '../../../server/epic-l-policy2-staff/synthetic-identity.js';
import staffing from '../../../server/epic-l-policy2-staff/responsibilities.js';
import { initializeC1 } from './b09c1-local.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const staff = path.join(root, 'server/epic-l-policy2-staff');
const { LOCAL_MODE, LOCAL_ISSUER, ALGORITHM, KEY_ID, fixtures, STAFF } = identity;
const migrations = [
  'epic-l-policy2-intake/0001_private_intake.sql',
  'epic-l-policy2-intake/0002_hosted_recovery.sql',
  'epic-l-policy2-intake/0003_queue_recovery.sql',
  'epic-l-policy2-staff/0004_staff_administration.sql',
  'epic-l-policy2-staff/0005_staff_identity_and_d1.sql',
];
const fixtureDbId = 'b09b0000-0000-4000-8000-000000000005';
const responsibilityMigration = 'epic-l-policy2-staff/0006_staff_responsibilities.sql';
const scopedProofMigration = 'epic-l-policy2-staff/0007_scoped_proof_authorization.sql';
const notificationMigration = 'epic-l-policy2-staff/0009_notification_processing.sql';
const contentTypes = { '/': 'text/html', '/styles.css': 'text/css', '/workspace.js': 'text/javascript', '/presentation.js': 'text/javascript' };

async function receiptKey(directory) {
  if (!directory) return randomBytes(32).toString('base64url');
  const filename = path.join(directory, 'local-receipt-key');
  const key = randomBytes(32).toString('base64url');
  try { await writeFile(filename, key, { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return readFile(filename, 'utf8');
}

async function migrate(db, responsibilities, scopedProof, notifications, discordProof, b10c) {
  await db.prepare('CREATE TABLE IF NOT EXISTS b09b_local_migrations (name TEXT PRIMARY KEY)').run();
  const selected = [...migrations, ...(responsibilities ? [responsibilityMigration] : []), ...(scopedProof ? [scopedProofMigration] : []),
    ...(notifications ? ['epic-l-policy2-staff/0008_single_identity_proof.sql', notificationMigration] : []),
    ...(discordProof || b10c ? ['epic-l-policy2-staff/0010_discord_connectivity_proof.sql'] : []),
    ...(b10c ? ['epic-l-policy2-staff/0011_customer_email_and_staff_routing.sql'] : []),
    ...(b10c?.b10d ? ['epic-l-policy2-staff/0012_notification_deployment_and_safety.sql'] : [])];
  for (const file of selected) {
    if (await db.prepare('SELECT name FROM b09b_local_migrations WHERE name = ?').bind(file).first()) continue;
    const source = await readFile(path.join(root, 'migrations', file), 'utf8');
    await db.batch([
      ...splitSql(source).filter((part) => !/^PRAGMA foreign_keys\b/i.test(part)).map((part) => db.prepare(part)),
      db.prepare('INSERT INTO b09b_local_migrations VALUES (?)').bind(file),
    ]);
  }
}

async function initializeBindings(db) {
  const guard = await db.prepare('SELECT purpose FROM staff_workspace_guard').first('purpose');
  if (guard === 'LOCAL_SYNTHETIC') return;
  if (guard) throw new Error('Database is outside the local B09B fixture boundary.');
  const writes = [db.prepare("INSERT INTO staff_workspace_guard VALUES (1,'LOCAL_SYNTHETIC')")];
  for (const fixture of fixtures.filter(({ state }) => state !== 'UNBOUND')) {
    const verified = fixture.state !== 'PENDING';
    const proof = verified ? `fixture_identity_${randomUUID()}` : null;
    const approval = verified ? `fixture_approval_${randomUUID()}` : null;
    writes.push(db.prepare(`INSERT INTO staff_bindings
      (staff_ref,issuer,subject,principal_type,role_label,state,verification,identity_evidence,approval_evidence)
      VALUES (?,?,?,?,?,?,?,?,?)`).bind(fixture.id, LOCAL_ISSUER, fixture.id, fixture.type, fixture.label, fixture.state,
      verified ? 'VERIFIED' : 'UNVERIFIED', proof, approval));
    // The role set is approved only as local fixture bootstrap. No hosted defaults.
    for (const action of fixture.grants) {
      writes.push(db.prepare('INSERT INTO staff_grants (staff_ref, operation, record_scope,state,decision_evidence) VALUES (?,?,?,?,?)')
        .bind(fixture.id, action, fixture.scope, fixture.state === 'PENDING' ? 'PROPOSED' : fixture.state,
          ['reopen', 'safety-disposition'].includes(action) ? fixture.evidence ?? null : null));
    }
    writes.push(db.prepare(`INSERT INTO staff_authorization_events
      (event_id,actor_ref,target_ref,actor_version,target_version,action,operation,evidence_ref,reason,occurred_at,session_expires)
      VALUES (?,?,?,?,?,'BOOTSTRAP',NULL,?,?,?,NULL)`).bind(
      `auth_evt_${randomUUID()}`, fixture.id, fixture.id, 1, 1 + fixture.grants.length,
      approval || `fixture_proposal_${randomUUID()}`, 'Isolated synthetic fixture', new Date().toISOString()));
  }
  await db.batch(writes);
}

async function loopbackPort() {
  const listener = createServer();
  return new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function syntheticEndpoint(getDb, selectOutcome) {
  return async (request) => {
    if (request.method !== 'POST' || request.url !== 'http://synthetic-notifications.invalid/deliver') return new Response(null, { status: 404 });
    const id = request.headers.get('X-Synthetic-Notification');
    const attempt = request.headers.get('X-Synthetic-Attempt');
    const db = getDb();
    const row = await db.prepare('SELECT message_class,channel FROM notification_ledger WHERE notification_id = ? AND current_attempt = ?').bind(id, attempt).first();
    if (!row) return new Response(null, { status: 409 });
    const payload = await request.json();
    const outcome = await selectOutcome(row, payload);
    const observation = {
      CONFIRMED: 'CONFIRMED', LOST_AFTER_ACCEPTANCE: 'CONFIRMED', ACCEPTED: 'ACCEPTED', PERMANENT_REJECTION: 'REJECTED',
    }[outcome];
    if (observation) {
      await db.prepare('INSERT INTO synthetic_notification_observations VALUES (?,?,?,?)')
        .bind(attempt, id, 'ntfevidence_' + randomUUID(), observation).run();
    }
    switch (outcome) {
      case 'CONFIRMED':
      case 'ACCEPTED':
        return new Response(null, { status: 204, headers: { 'X-Synthetic-Outcome': outcome } });
      case 'LOST_AFTER_ACCEPTANCE': return new Response(null, { status: 204, headers: { 'X-Synthetic-Outcome': 'LOST_RESPONSE' } });
      case 'TEMPORARY_REJECTION': return new Response(null, { status: 503 });
      case 'PERMANENT_REJECTION': return new Response(null, { status: 400 });
      case 'RATE_LIMITED': return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
      case 'TIMEOUT': return new Response(null, { status: 504 });
      case 'DESTINATION_UNAVAILABLE': return new Response(null, { status: 410 });
      default: return new Response(null, { status: 204 });
    }
  };
}

export async function startB09B({
  port = 0, directory, testControl, mode = LOCAL_MODE, responsibilities = false, scopedProof = false, demo = false, seedStaff = true,
  notifications = false, discordProof = false, b10c, evidence = false, extendedRegistration = false, customerEvidence = false, customerRecovery = false,
  notificationOutcome = (row) => row.channel === 'SYNTHETIC_EMAIL' ? 'LOST_AFTER_ACCEPTANCE' : 'ACCEPTED',
} = {}) {
  if (customerRecovery && !customerEvidence) throw Error('Dedicated local customer recovery workspace required');
    if (customerEvidence && (!evidence || !extendedRegistration || !directory || mode !== LOCAL_MODE || process.env.NODE_ENV === 'production')) throw Error('Dedicated local customer evidence workspace required');
  if (extendedRegistration && (mode !== LOCAL_MODE || process.env.NODE_ENV === 'production')) throw Error('Local registration fixture only');
  if (scopedProof && !responsibilities) throw new Error('Scoped proof requires the responsibility policy.');
  if (notifications && (!scopedProof || mode !== LOCAL_MODE || process.env.NODE_ENV === 'production')) {
    throw new Error('Notifications require the isolated B10A synthetic workspace.');
  }
  if (discordProof && !notifications) throw new Error('Discord proof requires isolated notification storage.');
  if (b10c && (!notifications || discordProof)) throw new Error('B10C requires its own isolated notification workspace.');
  if (evidence && (!scopedProof || mode !== LOCAL_MODE || process.env.NODE_ENV === 'production')) {
    throw new Error('Evidence requires isolated synthetic storage.');
  }
  if (notifications && !port) port = await loopbackPort();
  if (directory) {
    const batch = customerRecovery ? 'b11f5' : customerEvidence ? 'b11f4' : b10c?.b10d ? 'b10d' : b10c ? 'b10c' : discordProof ? 'b10b' : notifications ? 'b10a' : scopedProof ? 'b09c2' : responsibilities ? 'b09c1' : 'b09b';
    const marker = path.join(directory, '.' + batch + '-local');
    if (existsSync(directory) && !existsSync(marker)) throw new Error('Use a new dedicated synthetic database directory.');
    await mkdir(directory, { recursive: true });
    await writeFile(marker, 'rhino-policy2-' + batch + '-local\n');
  }
  const keys = await crypto.subtle.generateKey({
    ...ALGORITHM, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
  }, true, ['sign', 'verify']);
  const privateJwk = await crypto.subtle.exportKey('jwk', keys.privateKey);
  const publicJwk = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: KEY_ID };
  const entry = testControl ? 'tests/fixtures/epic-l-policy2-b09b-worker.mjs' : 'server/epic-l-policy2-staff/worker.mjs';
  const { outputFiles } = await build({
    absWorkingDir: root, entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', write: false,
    banner: { js: `import * as nodeCrypto from 'node:crypto';
      import * as nodeFs from 'node:fs';
      import * as nodePath from 'node:path';
      const workerBuiltins = {'node:crypto': nodeCrypto, 'node:fs': nodeFs, 'node:path': nodePath};
      const require = (id) => { if (Object.hasOwn(workerBuiltins, id)) return workerBuiltins[id]; throw new Error('Unsupported Worker import: ' + id); };` },
  });
  const staticAssets = async (request) => {
    const filename = new URL(request.url).pathname;
    if (!Object.hasOwn(contentTypes, filename)) return new Response(null, { status: 404 });
    const bytes = await readFile(path.join(staff, 'public', filename === '/' ? 'index.html' : filename.slice(1)));
    return new Response(bytes, { headers: { 'Content-Type': `${contentTypes[filename]}; charset=utf-8` } });
  };
  let notificationDb;
  const options = convertV4MiniflareOptions({
    host: '127.0.0.1', port, compatibilityDate: '2026-10-30', compatibilityFlags: ['nodejs_compat'],
    modules: [{ type: 'ESModule', path: path.join(root, 'b09b-local-bundle.mjs'), contents: outputFiles[0].text }],
    d1Databases: { STAFF_DB: fixtureDbId },
    ...(evidence ? { r2Buckets: { PRIVATE_EVIDENCE: 'b11b-local-custody' } } : {}),
    serviceBindings: { ASSETS: staticAssets, ...(testControl ? { TEST_CONTROL: testControl } : {}),
      ...(notifications ? { SYNTHETIC_NOTIFICATIONS: syntheticEndpoint(() => notificationDb, notificationOutcome) } : {}),
      ...(b10c ? { B10C_PROVIDER_FIXTURE: b10c.provider } : {}) },
    bindings: {
      ...(extendedRegistration ? {LOCAL_B11F2:'true'} : {}),
      STAFF_MODE: mode, LOCAL_FIXTURE_KEY: JSON.stringify(privateJwk),
      LOCAL_PUBLIC_JWK: JSON.stringify(publicJwk), LOCAL_RECEIPT_KEY: await receiptKey(directory),
      ...(responsibilities ? { STAFF_RESPONSIBILITIES_REVISION: staffing.revision } : {}),
      ...(scopedProof ? { STAFF_AUTHORIZATION_REVISION: staffing.authorizationRevision } : {}),
      ...(responsibilities && demo ? { LOCAL_C1_DEMO: 'true' } : {}),
      ...(notifications ? { LOCAL_B10A: 'true', LOCAL_NOTIFICATION_ORIGIN: 'http://127.0.0.1:' + port } : {}),
      ...(discordProof ? { LOCAL_DISCORD_PROOF: 'true' } : {}),
      ...(b10c ? { LOCAL_B10C: 'true', B10C_FIXTURE_SIGNING_SECRET: b10c.signingSecret, B10C_FIXTURE_ROUTING: JSON.stringify(b10c.routing) } : {}),
      ...(b10c?.b10d ? { LOCAL_B10D: 'true' } : {}),
    },
  });
  if (directory) options.resourcePersistencePath = path.join(directory, 'd1');
  const runtime = new Miniflare(options);
  try {
    const [url, db] = await Promise.all([runtime.ready, runtime.getD1Database('STAFF_DB')]);
    notificationDb = db;
    await migrate(db, responsibilities, scopedProof, notifications, discordProof, b10c);
    if (responsibilities) await initializeC1(db, scopedProof, seedStaff);
    else await initializeBindings(db);
    if (notifications && seedStaff) {
      await db.prepare(`INSERT OR IGNORE INTO notification_recovery_grants (staff_ref,scope,active)
        SELECT staff_ref,CASE role_key WHEN 'stephanie' THEN 'all' ELSE 'assigned' END,1 FROM staff_individual_accounts
        WHERE role_key IN ('stephanie','kevin','warehouse_employee','avery','sarah','veronica')`).run();
    }
    return { url: url.origin, db, privateJwk, publicJwk, close: () => runtime.dispose(),
      ...(evidence ? { bucket:await runtime.getR2Bucket('PRIVATE_EVIDENCE') } : {}),
      ...(notifications ? { tick: async () => {
        const result = await (await runtime.getWorker()).scheduled();
        if (result.outcome !== 'ok') throw new Error('Local notification processing did not complete.');
      } } : {}) };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}

export async function submitB09B(origin, {
  summary = 'Synthetic staff intake', safety = 'NO', kind = 'support', submissionKey = randomUUID(), machineCount = 1,
  category = 'TECHNICAL_GUIDANCE',
} = {}) {
  const catalog = await fetch(`${origin}/v1/catalog`).then((response) => response.json());
  const common = { schemaVersion: '1.0.0', kind: kind.toUpperCase(), contact: { email: 'fixture@example.invalid' },
    idempotencyKey: `b09b-${submissionKey}`, turnstileToken: `b08b2-test-pass:private_${kind}:127.0.0.1:${randomUUID()}` };
  const submission = kind === 'support' ? {
    ...common, machineKey: catalog.machines[0].machineKey, summary: `SYNTHETIC: ${summary}`, category, safetyConcern: safety,
  } : { ...common, machines: catalog.machines.slice(0, machineCount).map(({ machineKey }) => ({ machineKey, firstUseState: 'UNKNOWN' })) };
  const response = await fetch(`${origin}/v1/intake/${kind}`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(submission),
  });
  const data = await response.json();
  if (response.status !== 202) throw new Error(`Local intake fixture failed: ${data.error?.code || response.status}`);
  return data;
}

export async function seedDemo(runtime) {
  const seedVersion = 'demo-fixtures-v1';
  if (await runtime.db.prepare('SELECT name FROM b09b_local_migrations WHERE name = ?').bind(seedVersion).first()) return;
  const assigned = await submitB09B(runtime.url, { summary: 'Assigned case for staff review', submissionKey: 'demo-assigned-support' });
  const unassigned = await submitB09B(runtime.url, { summary: 'Unassigned intake', submissionKey: 'demo-unassigned-support' });
  await submitB09B(runtime.url, { summary: 'Synthetic private safety hold', safety: 'YES', submissionKey: 'demo-safety-support' });
  await submitB09B(runtime.url, { kind: 'registration', submissionKey: 'demo-single-registration' });
  await submitB09B(runtime.url, { kind: 'registration', machineCount: 2, submissionKey: 'demo-multiple-registration' });
  const token = await identity.signFixture(runtime.privateJwk, STAFF.dispatch);
  for (const [index, { receipt }] of [assigned, unassigned].entries()) {
    const commandId = `09090000-0000-4000-8000-00000000000${index}`;
    if (await runtime.db.prepare('SELECT 1 FROM staff_commands WHERE command_id = ?').bind(commandId).first()) continue;
    const row = await runtime.db.prepare('SELECT case_reference, record_json FROM private_support_cases WHERE receipt_id = ?').bind(receipt.receiptId).first();
    const cmd = index === 0 ? {
      operation: 'assign', owner: STAFF.owner, reason: 'Assigned synthetic intake fixture for demonstration',
    } : { operation: 'acknowledge' };
    const response = await fetch(`${runtime.url}/api/cases/${row.case_reference}/commands`, {
      method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': token, 'Content-Type': 'application/json', Origin: runtime.url },
      body: JSON.stringify({ ...cmd, commandId, expectedVersion: JSON.parse(row.record_json).version }),
    });
    if (!response.ok) throw new Error(`B09B demonstration command failed: ${response.status}`);
  }
  await runtime.db.prepare('INSERT INTO b09b_local_migrations VALUES (?)').bind(seedVersion).run();
}
