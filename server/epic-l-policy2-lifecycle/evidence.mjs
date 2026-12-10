import policy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with { type: 'json' };
import { evidenceError, inspectPng, limits, readExactly, sha256 } from './evidence-image.mjs';
import { evaluateRetention, revision as retentionRevision } from './retention.mjs';

export const evidenceMode = 'LOCAL_SYNTHETIC_EVIDENCE';
const fail = (code) => { throw evidenceError(code); };
const purposeAllowed = (purpose) => Object.hasOwn(policy.purposes,purpose) && policy.purposes[purpose].syntheticUpload;
const token = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(value);
const reasons = ['CORRECTED_CAPTURE','ADDITIONAL_CLARITY'];

export function createEvidenceRepository(db, objects, {
  environment, now = () => new Date().toISOString(), inspect = async () => ({status:'unavailable'}),
  beforeAdmission = async () => {}, dispositionAware = false,
} = {}) {
  if (environment !== evidenceMode) fail('EVIDENCE_INACTIVE');
  const stmt = (sql, ...params) => db.prepare(sql).bind(...params);
  const one = (sql, ...params) => stmt(sql,...params).first();
  const many = async (sql,...params) => (await stmt(sql,...params).all()).results;
  const current = `FROM b11_evidence_grants g JOIN staff_bindings b USING(staff_ref)
    CROSS JOIN b11_evidence_workspace w CROSS JOIN staff_workspace_guard s
    WHERE g.staff_ref=? AND g.case_ref=? AND g.operation=? AND g.active=1 AND b.state='ACTIVE'
      AND b.verification='VERIFIED' AND b.principal_type='human' AND s.purpose='LOCAL_SYNTHETIC'
      AND w.purpose='LOCAL_SYNTHETIC' AND w.policy_revision=?`;

  async function authorize(actor, reference, operation) {
    const grant = await one('SELECT b.version AS binding_version,g.version AS grant_version ' + current,actor,reference,operation,policy.revision);
    if (!grant) fail('EVIDENCE_ACCESS_DENIED');
    return grant;
  }
  async function capabilities(actor, caseRef) {
    const rows = await many(`SELECT g.operation ${current.replace('g.operation=?','1=1')}`,actor,caseRef,policy.revision);
    return rows.map(({operation}) => operation);
  }
  const lookup = (reference) => one('SELECT * FROM b11_evidence_reservations WHERE reference=?',reference);
  const events = (reference) => many('SELECT kind,detail_code,occurred_at FROM b11_evidence_events WHERE evidence_ref=? ORDER BY id',reference);
  const caseRow = (reference) => one(`SELECT case_reference,customer_reference,state,safety_disposition,created_at,
    json_extract(record_json,'$.version') AS version,json_extract(record_json,'$.data.assignedOwnerReference') AS owner
    FROM private_support_cases WHERE case_reference=?`,reference);
  const disposed = (reference) => dispositionAware && one(`SELECT 1 FROM b11c_removal_claims c
    JOIN b11c_job_events e ON e.job_ref=c.job_ref WHERE c.evidence_ref=? AND e.action='DISPOSITION_COMPLETED'`,reference);

  async function reserve(actor, {caseRef,eventRef,purpose,command,digest,size,mediaType,replaces = null}) {
    await authorize(actor,caseRef,'upload');
    if (!purposeAllowed(purpose) || !token(command) || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) fail('EVIDENCE_REQUEST');
    if (mediaType !== limits.mediaType) fail('EVIDENCE_UNSUPPORTED_TYPE');
    if (!Number.isInteger(size) || size < 1 || size > limits.bytesPerReservation) fail('EVIDENCE_SIZE');
    if (replaces !== null) {
      await authorize(actor,caseRef,'replace');
      if (await disposed(replaces)) fail('EVIDENCE_DISPOSED');
      const previous = await one(`SELECT 1 FROM b11_evidence_revisions e JOIN b11_evidence_reservations r USING(reference)
        WHERE e.reference=? AND r.case_ref=? AND r.purpose=?`,replaces,caseRef,purpose);
      if (!previous) fail('EVIDENCE_ACCESS_DENIED');
    }
    const prior = () => one('SELECT * FROM b11_evidence_reservations WHERE uploader=? AND command_ref=?',actor,command);
    const replay = (row) => {
      if (row.case_ref !== caseRef || (eventRef != null && row.event_ref !== eventRef) || row.purpose !== purpose ||
        row.digest !== digest || row.size_bytes !== size || row.replacement_of !== replaces) fail('EVIDENCE_REPLAY_MISMATCH');
      return { reference:row.reference, expires:row.expires_at };
    };
    const existing = await prior();
    if (existing) return replay(existing);
    const reference = 'b11ev_' + crypto.randomUUID();
    const time = now();
    const expires = new Date(Date.parse(time) + limits.reservationSeconds * 1000).toISOString();
    // The INSERT sees current staff permissions, exact event relationship and case version in one D1 statement.
    await stmt(`INSERT OR IGNORE INTO b11_evidence_reservations
      SELECT ?,c.case_reference,(SELECT e.event_id FROM private_events e WHERE e.domain_reference=c.case_reference
      AND e.receipt_id=c.receipt_id AND (? IS NULL OR e.event_id=?) ORDER BY e.occurred_at,e.event_id LIMIT 1),
      ?,'STAFF',b.staff_ref,?,json_extract(c.record_json,'$.version'),json_extract(c.record_json,'$.data.assignedOwnerReference'),
      ?,?,?,?, ?,?,?,'attachment','RESTRICTED_CASE_EVIDENCE' ${current.replace('JOIN staff_bindings b USING(staff_ref)',
      'JOIN staff_bindings b USING(staff_ref) JOIN private_support_cases c ON c.case_reference=g.case_ref')}
      AND c.state<>'CLOSED' AND (? IS NULL OR EXISTS (SELECT 1 FROM b11_evidence_grants rep WHERE rep.staff_ref=b.staff_ref
        AND rep.case_ref=c.case_reference AND rep.operation='replace' AND rep.active=1))`,
    reference,eventRef ?? null,eventRef ?? null,purpose,command,'b11obj_' + crypto.randomUUID(),digest,size,mediaType,replaces,time,expires,
    actor,caseRef,'upload',policy.revision,replaces).run();
    const saved = await prior();
    if (!saved) fail('EVIDENCE_RESERVATION_DENIED');
    return replay(saved);
  }

  async function find(actor, reference, operation) {
    const row = await lookup(reference);
    if (!row) fail('EVIDENCE_ACCESS_DENIED');
    const grant = await authorize(actor,row.case_ref,operation);
    return { row, grant };
  }
  async function assertReservation(row) {
    const record = await caseRow(row.case_ref);
    await authorize(row.uploader,row.case_ref,'upload');
    if (row.replacement_of) await authorize(row.uploader,row.case_ref,'replace');
    if (row.expires_at <= now()) fail('EVIDENCE_EXPIRED');
    if (!record || record.state === 'CLOSED' || record.version !== row.case_version || record.owner !== row.case_owner) fail('EVIDENCE_CASE_CHANGED');
  }
  function event(row, actor, operation, grant, kind, detail = null, repeat = true) {
    return stmt(`INSERT ${repeat ? 'OR IGNORE ' : ''}INTO b11_evidence_events
      (evidence_ref,kind,actor_ref,operation,binding_version,grant_version,detail_code,occurred_at) VALUES (?,?,?,?,?,?,?,?)`,
      row.reference,kind,actor,operation,grant.binding_version,grant.grant_version,detail,now());
  }
  async function verifyStored(row, actor, grant, operation) {
    const bytes = await objects.verified(row.storage_ref,row.size_bytes,row.digest);
    let mediaType;
    try { mediaType = await inspectPng(bytes); }
    catch (error) {
      if (!error.code) throw error;
      await event(row,actor,operation,grant,'STRUCTURE_REJECTED',error.code).run();
      throw error;
    }
    await event(row,actor,operation,grant,'STORED').run();
    return mediaType;
  }
  async function upload(actor, reference, stream, contentType) {
    const {row,grant} = await find(actor,reference,'upload');
    if (row.uploader !== actor) fail('EVIDENCE_ACCESS_DENIED');
    if (await one('SELECT 1 FROM b11_evidence_revisions WHERE reference=?',reference)) return {reference,state:'ADMITTED'};
    await assertReservation(row);
    if (contentType !== row.declared_type) fail('EVIDENCE_UNSUPPORTED_TYPE');
    const bytes = await readExactly(stream,row.size_bytes);
    if (await sha256(bytes) !== row.digest) fail('EVIDENCE_INTEGRITY');
    await assertReservation(row);
    try {
      await objects.create(row.storage_ref,bytes,row.digest);
      await verifyStored(row,actor,grant,'upload');
    } catch (error) {
      if (error.code) throw error;
      fail('EVIDENCE_STORAGE_UNCERTAIN');
    }
    return { reference,state:'QUARANTINED' };
  }
  async function reconcile(actor, reference) {
    const {row,grant} = await find(actor,reference,'recover');
    const metadata = await objects.head(row.storage_ref);
    if (!metadata) {
      await event(row,actor,'recover',grant,'STORAGE_MISSING').run();
      return { state:'STORAGE_MISSING' };
    }
    await verifyStored(row,actor,grant,'recover');
    await event(row,actor,'recover',grant,'RECONCILED').run();
    return { state:'RECONCILED' };
  }
  async function orphanReview(actor, cursor) {
    const coverage = () => one(`SELECT 1 FROM b11_grants g JOIN staff_bindings b USING(staff_ref)
      CROSS JOIN b11_evidence_workspace w CROSS JOIN staff_workspace_guard s
      WHERE g.staff_ref=? AND g.operation='backup_review' AND g.subject_ref='*' AND g.active=1
        AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human'
        AND w.purpose='LOCAL_SYNTHETIC' AND w.policy_revision=? AND s.purpose='LOCAL_SYNTHETIC'`,actor,policy.revision);
    if (!await coverage()) fail('EVIDENCE_ACCESS_DENIED');
    const page = await objects.list(cursor);
    if (!await coverage()) fail('EVIDENCE_ACCESS_DENIED');
    if (!page.references.length) return {state:'PRESERVE_FOR_REVIEW',recorded:0,cursor:page.cursor};
    const changes = await db.batch(page.references.map((reference)=>stmt(`INSERT OR IGNORE INTO b11_evidence_orphans
      SELECT ?,?,?,'PRESERVE_UNCONFIRMED' WHERE NOT EXISTS(SELECT 1 FROM b11_evidence_reservations WHERE storage_ref=?)
      AND EXISTS (SELECT 1 FROM b11_grants g JOIN staff_bindings b USING(staff_ref) WHERE g.staff_ref=? AND g.operation='backup_review'
        AND g.subject_ref='*' AND g.active=1 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human')`,
    reference,actor,now(),reference,actor)));
    return { state:'PRESERVE_FOR_REVIEW', recorded:changes.reduce((sum,entry)=>sum+entry.meta.changes,0),cursor:page.cursor };
  }

  async function admit(actor,reference, reason = null) {
    const {row,grant} = await find(actor,reference,'inspect');
    if (await one('SELECT 1 FROM b11_evidence_revisions WHERE reference=?',reference)) return { reference,state:'ADMITTED' };
    await assertReservation(row);
    if (row.replacement_of ? !reasons.includes(reason) : reason !== null) fail('EVIDENCE_REPLACEMENT_REASON');
    const history = await events(reference);
    if (!history.some(({kind}) => kind === 'STORED') ||
      history.some(({kind}) => ['STRUCTURE_REJECTED','INSPECTION_REJECTED'].includes(kind))) fail('EVIDENCE_QUARANTINED');
    const bytes = await objects.verified(row.storage_ref,row.size_bytes,row.digest);
    const detected = await inspectPng(bytes);
    const result = await inspect({reference,bytes,digest:row.digest,detected});
    const inspectionEvents = {rejected:'INSPECTION_REJECTED',uncertain:'INSPECTION_UNCERTAIN',unavailable:'INSPECTION_UNAVAILABLE'};
    if (result?.status !== 'accepted' || result?.source !== 'SYNTHETIC_FIXTURE' || result?.digest !== row.digest) {
      await event(row,actor,'inspect',grant,inspectionEvents[result?.status] || 'INSPECTION_UNAVAILABLE').run();
      fail('EVIDENCE_INSPECTION_PENDING');
    }
    const previous = row.replacement_of && await one('SELECT * FROM b11_evidence_revisions WHERE reference=?',row.replacement_of);
    await beforeAdmission({reference});
    try {
      await db.batch([
        event(row,actor,'inspect',grant,'ADMITTED','SYNTHETIC_FIXTURE',false),
        stmt('INSERT INTO b11_evidence_revisions VALUES (?,?,?,?,?,?,?)',reference,
          previous ? previous.revision + 1 : 1,previous ? previous.root_ref : reference,row.replacement_of,reason,detected,now()),
      ]);
    } catch {
      await authorize(actor,row.case_ref,'inspect');
      if (!await one('SELECT 1 FROM b11_evidence_revisions WHERE reference=?',reference)) fail('EVIDENCE_ADMISSION_CHANGED');
    }
    return { reference,state:'ADMITTED' };
  }

  async function retrieve(actor, reference) {
    const {row} = await find(actor,reference,'download');
    if (await disposed(reference)) fail('EVIDENCE_DISPOSED');
    const admitted = await one('SELECT detected_type FROM b11_evidence_revisions WHERE reference=?',reference);
    if (!admitted) fail('EVIDENCE_QUARANTINED');
    const bytes = await objects.verified(row.storage_ref,row.size_bytes,row.digest);
    await authorize(actor,row.case_ref,'download');
    return new Response(bytes,{headers:{
      'Content-Type':admitted.detected_type,'Content-Disposition':'attachment; filename="rhino-evidence.png"',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",
    }});
  }
  async function preservation(row, asOf) {
    const record = await caseRow(row.case_ref);
    const holds = await many(`SELECT h.kind,h.reference FROM b11_holds h WHERE h.subject_ref=?
      AND (h.case_ref IS NULL OR h.case_ref=?) AND NOT EXISTS(SELECT 1 FROM b11_hold_releases x WHERE x.hold_ref=h.reference)`,
    record.customer_reference,row.case_ref);
    const request = await one(`SELECT 1 FROM b11_requests WHERE subject_ref=? AND state NOT IN ('REJECTED','RECORDED') LIMIT 1`,record.customer_reference);
    if (request) holds.push({kind:'PRIVACY_REQUEST'});
    const safety = record.state==='SAFETY_HOLD' || record.safety_disposition==='SAFETY_HOLD';
    const state = safety ? 'SAFETY_HOLD' : record.state === 'CLOSED' ? 'CLOSED' : 'OPEN';
    return evaluateRetention({ dataClass:'attachment',policyRevision:retentionRevision,asOf,dates:{created:row.created_at},
      workspace:'LOCAL_SYNTHETIC',recordHasCase:true,state,safetyUnresolved:safety,holds });
  }
  async function reviewDisposition(actor,reference,asOf = now()) {
    const {row} = await find(actor,reference,'disposition_review');
    return preservation(row,asOf);
  }
  async function inspectMetadata(actor,reference) {
    const {row} = await find(actor,reference,'inspect');
    const history = (await events(reference)).map(({kind})=>kind);
    const version = await one('SELECT revision FROM b11_evidence_revisions WHERE reference=?',reference);
    const validation = history.includes('STRUCTURE_REJECTED')?'REJECTED':history.includes('STORED')?'ACCEPTED':'PENDING';
    const result = ['REJECTED','UNCERTAIN','UNAVAILABLE'].find((state)=>history.includes('INSPECTION_'+state));
    return {reference,caseReference:row.case_ref,eventReference:row.event_ref,purpose:row.purpose,source:row.source,
      uploadedBy:row.uploader,storageReference:row.storage_ref,sha256:row.digest,sizeBytes:row.size_bytes,declaredMediaType:row.declared_type,
      detectedMediaType:validation==='ACCEPTED'?'image/png':null,validation,inspection:version?'ACCEPTED_SYNTHETIC':result||'PENDING',
      revision:version?.revision ?? null,replaces:row.replacement_of,retentionClass:row.retention_class,accessScope:row.scope,
      preservation:(await preservation(row,now())).blockers};
  }
  async function list(actor,caseRef) {
    await authorize(actor,caseRef,'metadata');
    const rows = await many(`SELECT r.*,v.revision,v.detected_type FROM b11_evidence_reservations r
      LEFT JOIN b11_evidence_revisions v USING(reference) WHERE case_ref=? ORDER BY r.created_at DESC,r.reference LIMIT 50`,caseRef);
    return Promise.all(rows.map(async (row) => {
      const history=await events(row.reference);
      return {reference:row.reference,purpose:row.purpose,date:row.created_at,revision:row.revision,size:row.size_bytes,replaces:row.replacement_of,
        history,preservation:await preservation(row,now()),expired:row.expires_at<=now(),disposed:!!await disposed(row.reference),
        storageReview:history.findLast(({kind})=>['STORAGE_MISSING','RECONCILED','STORED'].includes(kind))?.kind==='STORAGE_MISSING'};
    }));
  }
  return { reserve, upload, reconcile, orphanReview, admit, retrieve, reviewDisposition, inspectMetadata, capabilities, list };
}
