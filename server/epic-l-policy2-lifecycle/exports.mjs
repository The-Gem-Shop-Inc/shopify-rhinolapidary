import { createHash } from 'node:crypto';
import Ajv from 'ajv/dist/2020.js';
import schema from '../../schemas/epic-l-policy2-b11a-export.schema.json' with { type: 'json' };
import evidenceSchema from '../../schemas/epic-l-policy2-b11b-export.schema.json' with { type: 'json' };
import inventory from '../../data/epic-l-policy2-b11a-inventory.json' with { type: 'json' };
import evidencePolicy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with { type: 'json' };
import { revision } from './retention.mjs';

const validator = new Ajv();
const validateSchema = validator.compile(schema);
const validateEvidenceSchema = validator.compile(evidenceSchema);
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
  if (!value || typeof value !== 'object') return false;
  const extended = Object.hasOwn(value,'objects');
  const { objects, custodyWarnings, ...base } = value;
  if (!validateSchema(base) || value.scope.kind !== kinds[value.purpose] || value.policyRevision !== revision) return false;
  if (extended && (!validateEvidenceSchema(objects) || new Set(objects.map(({reference}) => reference)).size !== objects.length ||
    objects.length !== value.classes.find(({id}) => id==='attachment')?.count ||
    objects.some((object) => (value.purpose === 'portability') !== !Object.hasOwn(object,'storageReference') ||
      (value.purpose === 'portability' && (object.caseReference || object.eventReference || object.holdReferences || object.holds.length ||
        object.representation !== 'PORTABILITY_REVIEW')) ||
      (value.purpose !== 'portability' && (!object.caseReference || !object.eventReference || !object.holdReferences)) ||
      (value.purpose === 'case' && (object.caseReference !== value.scope.reference || object.representation !== 'AUTHORIZED_COPY')) ||
      (['backup','archive'].includes(value.purpose) && object.representation !== 'PRIVATE_CUSTODY')))) return false;
  const workspaceEvidence = extended && ['backup','archive'].includes(value.purpose);
  if (workspaceEvidence ? !Number.isInteger(custodyWarnings?.unlinkedObjects) || custodyWarnings.unlinkedObjects<0 ||
    Object.keys(custodyWarnings).length!==1 : custodyWarnings!==undefined) return false;
  if (JSON.stringify(value.sourceRevisions) !== JSON.stringify(extended ? [...sourceRevisions,'D1-0014','B11B-SYNTHETIC-1'] : sourceRevisions)
    || (value.purpose === 'portability' && value.recipient !== value.scope.reference)) return false;
  const { artifactDigest, ...manifest } = value;
  if (artifactDigest !== digest(manifest)) return false;
  const ids = value.classes.map(({ id }) => id);
  return ids.length === plans[value.purpose].length && plans[value.purpose].every((id) => ids.includes(id))
    && value.classes.every(({ id, requires }) => JSON.stringify(requires) === JSON.stringify(dependencies[id] || [])
      && requires.every((reference) => ids.includes(reference)));
}

export function makeManifest({ purpose, scope, recipient, auditRef, classes, objects, custodyWarnings }) {
  const manifest = { format: 'RHINO-LIFECYCLE-MANIFEST-1', purpose, scope, policyRevision: revision,
    sourceRevisions:objects ? [...sourceRevisions,'D1-0014','B11B-SYNTHETIC-1'] : sourceRevisions, classes,
    ...(objects ? {objects} : {}), ...(custodyWarnings ? {custodyWarnings} : {}),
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

// Legacy manifests cannot describe successor group/derivative custody. Fail closed
// before generating an incomplete disclosure or an inaccurate discovery count.
async function assertLegacyEvidenceCoverage(db){
  const successor=await db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND (name GLOB 'b11d2_*' OR name GLOB 'b11f4_*') LIMIT 1").first();
  if(successor)throw Object.assign(Error('EXPORT_EVIDENCE_SCHEMA_CHANGED'),{code:'EXPORT_EVIDENCE_SCHEMA_CHANGED'});
}
export async function planCounts(db, purpose, scope, objectsStatement, custodyStatement) {
  await assertLegacyEvidenceCoverage(db);
  if (!Object.hasOwn(kinds,purpose) || scope.kind !== kinds[purpose]) throw new Error('Export scope is invalid');
  const ids = plans[purpose];
  const statements = ids.map((id) => {
    if (scope.kind !== 'synthetic_workspace') return db.prepare(scopedQuery(scope.kind,id)).bind(scope.reference);
    const tables = Object.entries(inventory.tables).filter(([name,table]) => table.class === id && !name.startsWith('b11c_') &&
      (objectsStatement || !name.startsWith('b11_evidence_')))
      .map(([name]) => `(SELECT count(*) FROM "${name}")`);
    return db.prepare(`SELECT ${tables.join('+') || '0'} AS n`);
  });
  if (objectsStatement) statements.push(objectsStatement);
  if (custodyStatement) statements.push(custodyStatement);
  const response = await db.batch(statements);
  const classes = ids.map((id,index) => ({ id, count: id==='attachment' && objectsStatement ?
    response[ids.length].results.length : response[index].results[0].n, requires: dependencies[id] || [] }));
  return objectsStatement ? { classes, objects:response[ids.length].results,
    ...(custodyStatement ? {custodyWarnings:{unlinkedObjects:response.at(-1).results[0].n}} : {}) } : classes;
}

export async function planEvidenceDependencies(db,purpose,scope,actor) {
  await assertLegacyEvidenceCoverage(db);
  const portable = purpose === 'portability';
  const singleCase = purpose === 'case';
  const workspace = !portable && !singleCase;
  const approvedPurposes = Object.entries(evidencePolicy.purposes).filter(([,rule])=>rule.portability).map(([id])=>id);
  const where = portable ? `WHERE c.customer_reference=? AND v.reference IS NOT NULL
    AND r.purpose IN (${approvedPurposes.map(()=>'?').join(',')})` : singleCase ? `WHERE r.case_ref=? AND v.reference IS NOT NULL
    AND EXISTS(SELECT 1 FROM b11_evidence_grants WHERE case_ref=r.case_ref AND staff_ref=? AND operation='download' AND active=1)` : '';
  const query = db.prepare(`SELECT r.reference,r.case_ref,r.storage_ref,r.digest,r.size_bytes,r.retention_class,r.event_ref,
    r.declared_type,v.detected_type,v.revision,c.state,c.safety_disposition,
    (SELECT json_group_array(DISTINCT h.kind) FROM b11_holds h WHERE h.subject_ref=c.customer_reference
      AND (h.case_ref IS NULL OR h.case_ref=r.case_ref)
      AND NOT EXISTS (SELECT 1 FROM b11_hold_releases x WHERE x.hold_ref=h.reference)) AS holds,
    (SELECT json_group_array(h.reference) FROM b11_holds h WHERE h.subject_ref=c.customer_reference
      AND (h.case_ref IS NULL OR h.case_ref=r.case_ref)
      AND NOT EXISTS (SELECT 1 FROM b11_hold_releases x WHERE x.hold_ref=h.reference)) AS hold_refs,
    EXISTS (SELECT 1 FROM b11_requests q WHERE q.subject_ref=c.customer_reference AND q.state NOT IN ('REJECTED','RECORDED')) AS privacy
    FROM b11_evidence_reservations r JOIN private_support_cases c ON c.case_reference=r.case_ref
    LEFT JOIN b11_evidence_revisions v USING(reference) ${where} ORDER BY r.reference`);
  const statement = portable ? query.bind(scope.reference,...approvedPurposes) : singleCase ? query.bind(scope.reference,actor) : query;
  const custody = workspace ? db.prepare(`SELECT count(*) AS n FROM b11_evidence_orphans o
    WHERE NOT EXISTS(SELECT 1 FROM b11_evidence_reservations r WHERE r.storage_ref=o.storage_ref)`) : null;
  const {objects,...plan} = await planCounts(db,purpose,scope,statement,custody);
  return { ...plan, objects:objects.map((row) => ({
    reference:row.reference,revision:row.revision,digest:row.digest,size:row.size_bytes,mediaType:row.detected_type || row.declared_type,
    retentionClass:row.retention_class,classification:'RESTRICTED_CASE_EVIDENCE',
    ...(portable ? {} : { caseReference:row.case_ref,storageReference:row.storage_ref,eventReference:row.event_ref,
      holdReferences:JSON.parse(row.hold_refs).sort() }),
    holds:portable ? [] : [...new Set([...JSON.parse(row.holds),...(row.privacy?['PRIVACY_REQUEST']:[]),
      ...(row.state!=='CLOSED'?['OPEN_SUPPORT']:[]),...(row.safety_disposition==='SAFETY_HOLD'||row.state==='SAFETY_HOLD'?['SERIOUS_SAFETY']:[])])].sort(),
    representation:portable ? 'PORTABILITY_REVIEW' : singleCase ? 'AUTHORIZED_COPY' : 'PRIVATE_CUSTODY',
    state:row.revision ? 'ADMITTED' : 'QUARANTINED_OR_INCOMPLETE',
  })) };
}
