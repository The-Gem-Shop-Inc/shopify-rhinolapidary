import { createHash } from 'node:crypto';
import Ajv from 'ajv/dist/2020.js';
import schema from '../../schemas/epic-l-policy2-b11a-export.schema.json' with { type: 'json' };
import inventory from '../../data/epic-l-policy2-b11a-inventory.json' with { type: 'json' };
import { revision } from './retention.mjs';

const validateSchema = new Ajv().compile(schema);
const dependencies = { case: ['receipt'], registration: ['receipt'], event: ['receipt'], narrative: ['receipt'],
  contact: ['receipt'], notification: ['case'], provider_evidence: ['notification'], safety_warranty: ['case'], attachment: ['case'],
  staff_audit: ['staff_identity'], privacy_audit: ['staff_identity'] };
const redactions = ['NO_PAYLOAD_CONTENT','NO_CREDENTIALS','NO_DIRECT_CONTACT_VALUES','NO_PRIVATE_PROVIDER_RESPONSES'];
const digest = (value) => createHash('sha256').update(JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) : item)).digest('hex');
const scopedIds = ['receipt','case','contact','narrative','event','notification','safety_warranty','attachment'];
const plans = Object.freeze({ portability: ['registration',...scopedIds], case: [...scopedIds,'provider_evidence'],
  archive: Object.keys(inventory.classes).filter((id) => !['credentials','diagnostic'].includes(id)),
  backup: Object.keys(inventory.classes).filter((id) => id !== 'credentials') });
const kinds = { portability: 'subject', case: 'case', archive: 'synthetic_workspace', backup: 'synthetic_workspace' };
const sourceRevisions = [inventory.revision,'D1-0001-0013','B09C2-AUTHORIZATION','B10D-NOTIFICATIONS','B07-RESOURCE-ARCHIVE'];

export function validateManifest(value) {
  if (!validateSchema(value) || value.scope.kind !== kinds[value.purpose] || value.policyRevision !== revision) return false;
  if (JSON.stringify(value.sourceRevisions) !== JSON.stringify(sourceRevisions)
    || (value.purpose === 'portability' && value.recipient !== value.scope.reference)) return false;
  const { artifactDigest, ...manifest } = value;
  if (artifactDigest !== digest(manifest)) return false;
  const ids = value.classes.map(({ id }) => id);
  return ids.length === plans[value.purpose].length && plans[value.purpose].every((id) => ids.includes(id))
    && value.classes.every(({ id, requires }) => JSON.stringify(requires) === JSON.stringify(dependencies[id] || [])
      && requires.every((reference) => ids.includes(reference)));
}

export function makeManifest({ purpose, scope, recipient, auditRef, classes }) {
  const manifest = { format: 'RHINO-LIFECYCLE-MANIFEST-1', purpose, scope, policyRevision: revision,
    sourceRevisions, classes,
    consistency: 'SINGLE_D1_READ_BATCH_SYNTHETIC_DRY_RUN', recipient, auditRef, redactions };
  const value = { ...manifest, artifactDigest: digest(manifest) };
  if (!validateManifest(value)) throw new Error('Invalid synthetic export manifest or dependency coverage');
  return value;
}

function scopedQuery(kind, id) {
  const cases = kind === 'case' ? 'SELECT case_reference,receipt_id FROM private_support_cases WHERE case_reference=?1'
    : 'SELECT case_reference,receipt_id FROM private_support_cases WHERE customer_reference=?1';
  const receipts = kind === 'case' ? 'SELECT receipt_id FROM cases' : 'SELECT receipt_id FROM intake_receipts WHERE customer_reference=?1';
  const queries = {
    receipt: 'SELECT count(*) AS n FROM receipts',
    registration: 'SELECT count(*) AS n FROM private_registrations WHERE receipt_id IN (SELECT receipt_id FROM receipts)',
    case: 'SELECT count(*) AS n FROM cases', contact: 'SELECT count(*) AS n FROM private_contact_values WHERE receipt_id IN (SELECT receipt_id FROM receipts)',
    narrative: 'SELECT count(*) AS n FROM private_submission_payloads WHERE receipt_id IN (SELECT receipt_id FROM receipts)',
    event: 'SELECT count(*) AS n FROM private_events WHERE receipt_id IN (SELECT receipt_id FROM receipts)',
    notification: 'SELECT count(*) AS n FROM notices',
    safety_warranty: 'SELECT count(*) AS n FROM b10d_warning_evidence WHERE case_reference IN (SELECT case_reference FROM cases)',
    attachment: 'SELECT 0 AS n',
    provider_evidence: 'SELECT count(*) AS n FROM notification_delivery_evidence WHERE notification_id IN (SELECT notification_id FROM notices)',
  };
  return `WITH cases AS (${cases}), receipts AS (${receipts}), notices AS
    (SELECT notification_id FROM notification_ledger WHERE case_reference IN (SELECT case_reference FROM cases)) ${queries[id]}`;
}

export async function planCounts(db, purpose, scope) {
  if (!Object.hasOwn(kinds,purpose) || scope.kind !== kinds[purpose]) throw new Error('Export scope is invalid');
  const ids = plans[purpose];
  const statements = ids.map((id) => {
    if (scope.kind !== 'synthetic_workspace') return db.prepare(scopedQuery(scope.kind,id)).bind(scope.reference);
    const tables = Object.entries(inventory.tables).filter(([,table]) => table.class === id)
      .map(([name]) => `(SELECT count(*) FROM "${name}")`);
    return db.prepare(`SELECT ${tables.join('+') || '0'} AS n`);
  });
  const response = await db.batch(statements);
  return ids.map((id,index) => ({ id, count: response[index].results[0].n, requires: dependencies[id] || [] }));
}
