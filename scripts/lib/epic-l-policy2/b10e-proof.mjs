import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import { startB10C } from './b10c-local.mjs';
import { submitB09B } from './b09b-local.mjs';
import policy from '../../../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };
import audiencesDecision from '../../../data/epic-l-policy2-b10e-discord-audiences.json' with { type: 'json' };
import schema from '../../../schemas/epic-l-policy2-b10d-routing.schema.json' with { type: 'json' };
import audiences from '../../../server/epic-l-policy2-staff/notification-audiences.js';
import { ORIGIN } from '../../../server/epic-l-policy2-staff/notification-worker.mjs';

export const databaseName = 'rhino-policy2-notifications-proof-d1';
export const channelId = '1506684202706403510';
export const schedule = '*/5 * * * *';
export const webhookEvents = Object.freeze([
  'email.sent', 'email.delivered', 'email.bounced', 'email.complained',
  'email.delivery_delayed', 'email.failed', 'email.suppressed',
]);
const validate = new Ajv({ strict: true, strictRequired: false }).compile(schema);
export function routingConfiguration({ guildId, webhookId, roleIds, mentionable, restrictedChannelConfirmed }) {
  if (restrictedChannelConfirmed !== true || mentionable?.inspector !== true) {
    throw new Error('Restricted channel and Inspector mentionability require confirmation.');
  }
  const keys = Object.keys(audiencesDecision.roles);
  if ([roleIds, mentionable].some((values) => Object.keys(values || {}).sort().join() !== [...keys].sort().join())) {
    throw new Error('Supply exactly the four approved Discord roles.');
  }
  const config = {
    mode: 'HOSTED_SYNTHETIC', policyRevision: policy.revision, audienceRevision: audiencesDecision.revision, revision: 'b10e-v2-' + randomUUID(),
    verificationReference: 'operator-confirmed-' + randomUUID(), guildId, channelId, webhookId,
    roles: Object.fromEntries(keys.map((name) => [name, {
      id: roleIds?.[name], approved: true, mentionable: mentionable?.[name],
    }])), membership: structuredClone(audiencesDecision.membership),
  };
  if (!validate(config)) throw new Error('Invalid proof routing metadata.');
  audiences.consolidatedRouting(config, 'HOSTED_SYNTHETIC');
  const bytes = JSON.stringify(config);
  return { config, bytes, digest: createHash('sha256').update(bytes).digest('hex') };
}

export async function callbackConfiguration(databaseId) {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(databaseId)
    || ['6e0147a4-8a69-426a-ad61-a7918ecef357', 'b9b9865d-d573-471e-9f6f-7a0ef3c57386',
      '2a63307d-b07f-43f1-a6be-85418781fb6c'].includes(databaseId.toLowerCase())) throw new Error('Use the newly approved proof D1 identity.');
  const config = JSON.parse(await readFile(new URL('../../../server/epic-l-policy2-staff/wrangler.b10d.jsonc', import.meta.url), 'utf8'));
  delete config.$schema;
  config.main = fileURLToPath(new URL('../../../server/epic-l-policy2-staff/notification-worker.mjs', import.meta.url));
  config.workers_dev = true;
  config.keep_vars = true;
  config.vars.NOTIFICATION_MODE = 'hosted-synthetic-notifications';
  config.vars.NOTIFICATION_AUDIENCE_REVISION = audiencesDecision.revision;
  config.vars.RESEND_PROOF_SENDER = 'onboarding@resend.dev';
  config.d1_databases = [{ binding: 'NOTIFICATION_DB', database_name: databaseName, database_id: databaseId }];
  return config;
}

const tables = [
  'staff_responsibility_policy', 'staff_departments', 'staff_individual_roles', 'staff_role_permissions',
  'staff_role_responsibility_scopes', 'intake_receipts', 'private_contact_values', 'private_submission_payloads',
  'processing_attempts', 'domain_commands', 'private_support_cases', 'private_events', 'staff_case_routing_intents',
  'notification_ledger', 'b10c_notification_intents', 'b10d_notification_provenance', 'b10d_warning_revisions',
];
const scenarios = [
  { permit: 'DISCORD', outcome: null, class: 'INCIDENT_ALERT', safety: 'YES' },
  ...['delivered','bounced','complained'].map((outcome) => ({ permit: 'RESEND', outcome, safety: 'NO',
    class: 'SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES' })),
];
const insert = (table, row) => ({ sql: `INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`,
  params: Object.values(row) });

export async function prepareSeed(routing, expiresAt) {
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(expiresAt) || expiresAt - now < 900 || expiresAt - now > 14400) {
    throw new Error('Choose a proof expiry between 15 minutes and four hours from now.');
  }
  if (!validate(routing.config) || routing.config.audienceRevision !== audiencesDecision.revision
    || routing.config.mode !== 'HOSTED_SYNTHETIC' || routing.config.channelId !== channelId
    || JSON.stringify(routing.config) !== routing.bytes
    || createHash('sha256').update(routing.bytes).digest('hex') !== routing.digest) throw new Error('Proof routing digest mismatch.');
  audiences.consolidatedRouting(routing.config, 'HOSTED_SYNTHETIC');
  const runtime = await startB10C({ b10d: true, seedStaff: false });
  try {
    const manifest = [];
    for (const scenario of scenarios) {
      const key = scenario.outcome || 'incident';
      const { receipt } = await submitB09B(runtime.url, {
        submissionKey: 'b10e-proof-' + key, safety: scenario.safety, summary: 'Provider acceptance fixture ' + key,
      });
      if (receipt.state !== 'COMPLETED') throw new Error('Synthetic case did not commit.');
      const row = await runtime.db.prepare(`SELECT n.notification_id,n.case_reference,n.event_id FROM notification_ledger n
        JOIN private_support_cases c USING(case_reference) JOIN b10d_notification_provenance p USING(notification_id)
        WHERE c.receipt_id=? AND n.message_class=? AND p.policy_revision=?`).bind(receipt.receiptId, scenario.class, policy.revision).first();
      if (!row) throw new Error('Expected notification provenance is missing.');
      manifest.push({ ...row, channel: scenario.permit, testOutcome: scenario.outcome });
    }
    const guard = await runtime.db.prepare('SELECT * FROM staff_workspace_guard').first();
    const statements = [insert('b10d_processor_scope', { singleton: 1, purpose: 'HOSTED_SYNTHETIC_NOTIFICATIONS',
      policy_revision: policy.revision, config_revision: routing.config.revision, config_digest: routing.digest,
      dispatch_expires: expiresAt, suspended: 1 })];
    for (const table of tables) {
      const { results } = await runtime.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
      statements.push(...results.map((row) => insert(table, row)));
    }
    statements.splice(statements.findIndex(({ sql }) => sql.startsWith('INSERT INTO staff_case_routing_intents ')), 0,
      insert('staff_workspace_guard', { ...guard, purpose: 'HOSTED_SYNTHETIC' }));
    for (const row of manifest) statements.push(insert('b10d_send_permits', { notification_id: row.notification_id,
      permit_channel: row.channel, test_outcome: row.testOutcome, approval_reference: routing.config.verificationReference }));
    return { statements, manifest };
  } finally { await runtime.close(); }
}

export function exportSql(statements) {
  return statements.map(({ sql, params }) => {
    let index = 0;
    return sql.replaceAll('?', () => {
      const value = params[index++];
      if (value === null) return 'NULL';
      if (Number.isSafeInteger(value)) return String(value);
      if (typeof value === 'string' && !value.includes('\0')) return "'" + value.replaceAll("'", "''") + "'";
      throw new Error('Invalid proof seed value.');
    }) + ';';
  }).join('\n') + '\n';
}

export const callback = ORIGIN + '/provider/resend/events';
