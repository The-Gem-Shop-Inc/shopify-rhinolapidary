import { randomUUID } from 'node:crypto';
import { evaluateRetention, projectAudit, revision } from './retention.mjs';
import { makeManifest, planCounts } from './exports.mjs';

export const mode = 'b11a-loopback-synthetic';
export const holdKinds = ['LEGAL','INVESTIGATION','WARRANTY_DISPUTE','PRIVACY_REQUEST','RESTORE_REVIEW'];
const transitions = { CREATED: ['VERIFIED'], VERIFIED: ['AUTHORIZED'], AUTHORIZED: ['DISCOVERED'],
  DISCOVERED: ['ASSESSED'], ASSESSED: ['APPROVED','REJECTED'], APPROVED: ['READY'], READY: ['RECORDED'] };
const approvalSteps = ['APPROVED','REJECTED','READY'];
const policyId = (prefix) => prefix + randomUUID();
const safe = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{8,120}$/.test(value);
const fail = (code) => { throw Object.assign(new Error(code), { code }); };

export function createLifecycleStore(db, { environment, now = () => new Date().toISOString(), beforeCommit = async () => {} } = {}) {
  if (environment !== mode || process.env.NODE_ENV === 'production') fail('LIFECYCLE_INACTIVE');
  const statement = (sql,...params) => db.prepare(sql).bind(...params);
  const one = (sql,...params) => statement(sql,...params).first();
  const many = async (sql,...params) => (await statement(sql,...params).all()).results;

  async function authorize(actor, operation, subject) {
    const binding = await one(`SELECT b.version AS binding_version,g.version AS grant_version,g.subject_ref AS grant_subject
      FROM staff_bindings b JOIN b11_grants g USING(staff_ref) CROSS JOIN b11_workspace w CROSS JOIN staff_workspace_guard s
      WHERE w.singleton=1 AND w.purpose='LOCAL_SYNTHETIC' AND w.policy_revision=? AND s.singleton=1 AND s.purpose='LOCAL_SYNTHETIC'
        AND b.staff_ref=? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human'
        AND g.active=1 AND g.operation=? AND g.subject_ref IN ('*',?) ORDER BY g.subject_ref DESC LIMIT 1`, revision, actor, operation, subject);
    if (!binding) fail('LIFECYCLE_ACCESS_DENIED');
    return binding;
  }
  async function commit({ actor, subject, operation, kind, target, expectedVersion = null, writes, ref = policyId('b11audit_'), authority }) {
    const grant = authority ?? await authorize(actor, operation, subject);
    const time = now();
    await beforeCommit({ actor, kind });
    await db.batch([statement('INSERT INTO b11_actions VALUES (?,?,?,?,?,?,?,?,?,?,?)', ref, kind, target, subject, actor,
      operation, grant.binding_version, grant.grant_subject, grant.grant_version, expectedVersion, time), ...writes(time, ref)]);
    return ref;
  }
  const readCase = (reference) => one(`SELECT c.case_reference,c.customer_reference,c.state,
    json_extract(c.record_json,'$.createdAt') AS created_at,
    MAX(CASE WHEN e.event_type<>'RECORD_ACCESSED' THEN e.occurred_at END) AS last_activity,
    MAX(CASE WHEN e.event_type='B11_SYNTHETIC_CASE_CLOSED' OR
      (e.event_type='SUPPORT_CASE_ORDINARY_TRANSITION' AND json_extract(e.details_json,'$.toState')='CLOSED')
      THEN e.occurred_at END) AS closed_at,
    MAX(CASE WHEN c.safety_disposition='SAFETY_HOLD' OR c.state='SAFETY_HOLD' THEN 1 ELSE 0 END) AS safety
    FROM private_support_cases c LEFT JOIN private_events e ON e.domain_reference=c.case_reference
    WHERE c.case_reference=? GROUP BY c.case_reference`, reference);
  const activeHolds = (subject, caseRef) => many(`SELECT h.reference,h.kind,h.release_rule FROM b11_holds h
    WHERE h.subject_ref=? AND (h.case_ref IS NULL OR ? IS NULL OR h.case_ref=?)
      AND NOT EXISTS(SELECT 1 FROM b11_hold_releases r WHERE r.hold_ref=h.reference) ORDER BY h.reference`, subject, caseRef, caseRef);

  async function inspectCase(actor, reference, asOf) {
    const record = await readCase(reference);
    if (!record) fail('LIFECYCLE_ACCESS_DENIED');
    await authorize(actor, 'inspect', record.customer_reference);
    const holds = await activeHolds(record.customer_reference, reference);
    if (await pendingPrivacy(record.customer_reference)) holds.push({ kind: 'PRIVACY_REQUEST' });
    const state = ['CLOSED','SAFETY_HOLD'].includes(record.state) ? record.state : 'OPEN';
    const result = evaluateRetention({ dataClass: 'case', policyRevision: revision, asOf, workspace: 'LOCAL_SYNTHETIC',
      dates: { created: record.created_at, lastActivity: record.last_activity, closed: state === 'CLOSED' ? record.closed_at : null }, state,
      recordHasCase: true, safetyUnresolved: !!record.safety, holds });
    return { reference, category: 'Support case', state, policyRevision: revision, ...result, holds };
  }
  async function listCases(actor, asOf) {
    const allowed = await many(`SELECT DISTINCT c.case_reference FROM private_support_cases c JOIN b11_grants g
      ON g.subject_ref IN ('*',c.customer_reference) JOIN staff_bindings b USING(staff_ref)
      WHERE g.staff_ref=? AND g.operation='inspect' AND g.active=1 AND b.state='ACTIVE' AND b.verification='VERIFIED'
        AND b.principal_type='human' ORDER BY c.case_reference LIMIT 30`, actor);
    if (!allowed.length) await authorize(actor, 'inspect', '*');
    return Promise.all(allowed.map(({ case_reference }) => inspectCase(actor, case_reference, asOf)));
  }

  async function placeHold(actor, { subject, caseRef = null, kind, evidence }) {
    if (!safe(subject) || !safe(evidence) || !holdKinds.includes(kind)) fail('HOLD_INPUT_INVALID');
    const operation = kind === 'LEGAL' ? 'legal_hold' : 'manage_hold';
    const authority = await authorize(actor, operation, subject);
    if (caseRef && (await readCase(caseRef))?.customer_reference !== subject) fail('LIFECYCLE_ACCESS_DENIED');
    if (!await one('SELECT 1 FROM intake_receipts WHERE customer_reference=? LIMIT 1', subject)) fail('LIFECYCLE_ACCESS_DENIED');
    const reference = policyId('b11hold_');
    await commit({ actor, subject, operation, authority, kind: 'HOLD_PLACED', target: reference,
      writes: (time) => [statement('INSERT INTO b11_holds VALUES (?,?,?,?,?,?,?,?)', reference, subject, caseRef, kind,
        actor, time, evidence, kind === 'LEGAL' ? 'INDEPENDENT_LEGAL_REVIEW' : 'MANUAL_REVIEW')] });
    return { reference };
  }
  async function releaseHold(actor, reference, evidence) {
    const hold = await one('SELECT subject_ref,release_rule FROM b11_holds WHERE reference=?', reference);
    if (!hold || !safe(evidence)) fail('HOLD_INPUT_INVALID');
    const operation = hold.release_rule === 'INDEPENDENT_LEGAL_REVIEW' ? 'legal_hold' : 'manage_hold';
    await commit({ actor, subject: hold.subject_ref, operation, kind: 'HOLD_RELEASED', target: reference,
      writes: (time) => [statement('INSERT INTO b11_hold_releases VALUES (?,?,?,?)', reference, actor, time, evidence)] });
    return { nextAction: 'reevaluate' };
  }

  async function createRequest(actor, subject, kind) {
    if (!safe(subject) || !['access','correction','export','deletion'].includes(kind)) fail('REQUEST_INPUT_INVALID');
    const authority = await authorize(actor, 'privacy_review', subject);
    if (!await one('SELECT 1 FROM intake_receipts WHERE customer_reference=? LIMIT 1', subject)) fail('LIFECYCLE_ACCESS_DENIED');
    const reference = policyId('b11request_');
    await commit({ actor, subject, operation: 'privacy_review', authority, kind: 'REQUEST_CREATED', target: reference,
      writes: (time) => [statement("INSERT INTO b11_requests VALUES (?,?,?,'CREATED',1,?,?)", reference, subject, kind, actor, time)] });
    return { reference };
  }
  async function readRequest(actor, reference) {
    const request = await one('SELECT * FROM b11_requests WHERE reference=?', reference);
    if (!request) fail('LIFECYCLE_ACCESS_DENIED');
    await authorize(actor, 'inspect', request.subject_ref);
    return request;
  }
  async function listRequests(actor) {
    const rows = await many(`SELECT DISTINCT r.reference,r.kind,r.state FROM b11_requests r JOIN b11_grants g
      ON g.subject_ref IN ('*',r.subject_ref) WHERE g.staff_ref=? AND g.operation='inspect' AND g.active=1
      ORDER BY r.created_at DESC LIMIT 25`,actor);
    if (!rows.length) {
      const scope = await one("SELECT subject_ref FROM b11_grants WHERE staff_ref=? AND operation='inspect' AND active=1 LIMIT 1",actor);
      await authorize(actor,'inspect',scope?.subject_ref || '*');
    }
    for (const row of rows) await readRequest(actor,row.reference);
    return rows;
  }
  async function advanceRequest(actor, { reference, version, state, evidence }) {
    const request = await readRequest(actor, reference);
    const operation = approvalSteps.includes(state) ? 'privacy_approve' : 'privacy_review';
    const authority = await authorize(actor, operation, request.subject_ref);
    if (version !== request.version || !transitions[request.state]?.includes(state)) fail('REQUEST_TRANSITION_DENIED');
    if (operation === 'privacy_approve' && request.created_by === actor) fail('INDEPENDENT_APPROVAL_REQUIRED');
    if (state === 'VERIFIED' && !await one('SELECT 1 FROM b11_subject_verifications WHERE subject_ref=? AND evidence_ref=? AND verified_until>=?',
      request.subject_ref, evidence, now())) fail('SUBJECT_UNVERIFIED');
    if (['VERIFIED','APPROVED','REJECTED','RECORDED'].includes(state) && !safe(evidence)) fail('EVIDENCE_REQUIRED');
    const scope = { kind: 'subject', reference: request.subject_ref };
    const discovery = state === 'DISCOVERED' ? await planCounts(db, 'portability', scope) : null;
    const preserve = state === 'ASSESSED' || state === 'READY' ? await preservation(request.subject_ref, reference) : null;
    const destructive = request.kind === 'deletion' || request.kind === 'correction';
    const proposal = state === 'ASSESSED' ? destructive ? 'review_' + request.kind : 'review_scoped_export' : null;
    if (state === 'READY' && destructive) fail(preserve?.length ? 'PRESERVATION_REQUIRED' : 'DISPOSITION_DISABLED');
    const auditRef = await commit({ actor, subject: request.subject_ref, operation, authority, kind: 'REQUEST_STEP', target: reference,
      expectedVersion: version, writes: (_time, id) => [statement('UPDATE b11_requests SET state=?,version=version+1 WHERE reference=?', state, reference),
        statement("INSERT INTO b11_request_decisions VALUES (?,?,?,?,?,?,'DRY_RUN_ONLY')",id,reference,state,
          discovery ? JSON.stringify(discovery) : null,preserve ? JSON.stringify(preserve) : null,proposal),
        ...(safe(evidence) ? [statement('INSERT INTO b11_request_evidence VALUES (?,?,?)', id, reference, evidence)] : [])] });
    return { state, auditRef, discovery, preservation: preserve, execution: 'DRY_RUN_ONLY' };
  }
  const pendingPrivacy = (subject, excluded = '') => one(`SELECT 1 FROM b11_requests WHERE subject_ref=? AND reference<>?
    AND state NOT IN ('REJECTED','RECORDED') LIMIT 1`, subject, excluded);
  async function preservation(subject, reference) {
    const holds = await activeHolds(subject, null);
    const cases = await many('SELECT state,safety_disposition FROM private_support_cases WHERE customer_reference=?', subject);
    return [...new Set([...holds.map(({ kind }) => kind), ...(await pendingPrivacy(subject, reference) ? ['PRIVACY_REQUEST'] : []), ...cases.flatMap((c) => [
      ...(c.state === 'CLOSED' ? [] : ['OPEN_SUPPORT']), ...(c.state === 'SAFETY_HOLD' || c.safety_disposition === 'SAFETY_HOLD' ? ['SERIOUS_SAFETY'] : []),
    ])])].sort();
  }

  async function exportPlan(actor, { purpose, reference }) {
    if (!['portability','case','archive','backup'].includes(purpose)) fail('EXPORT_SCOPE_DENIED');
    const scope = { kind: 'synthetic_workspace', reference: 'b11_synthetic_workspace' };
    let subject = '*';
    let recipient = actor;
    let operation = purpose === 'backup' ? 'backup_review' : 'archive_review';
    if (purpose === 'portability') {
      const request = await readRequest(actor, reference);
      if (!['export','access'].includes(request.kind) || !['READY','RECORDED'].includes(request.state)) fail('EXPORT_SCOPE_DENIED');
      subject = recipient = request.subject_ref;
      Object.assign(scope, { kind: 'subject', reference: subject });
      operation = 'privacy_review';
    }
    if (purpose === 'case') {
      const record = await readCase(reference);
      if (!record) fail('EXPORT_SCOPE_DENIED');
      subject = record.customer_reference;
      Object.assign(scope, { kind: 'case', reference });
    }
    if (scope.kind === 'synthetic_workspace' && reference != null) fail('EXPORT_SCOPE_DENIED');
    const authority = await authorize(actor, operation, subject);
    const classes = await planCounts(db, purpose, scope);
    const auditRef = policyId('b11audit_');
    const manifest = makeManifest({ purpose, scope, recipient, auditRef, classes });
    await commit({ actor, subject, operation, authority, kind: 'EXPORT_PLANNED', target: scope.reference, ref: auditRef,
      writes: () => [statement('INSERT INTO b11_export_manifests VALUES (?,?)', auditRef, JSON.stringify(manifest))] });
    return manifest;
  }
  async function audit(actor, subject) {
    await authorize(actor, 'inspect', subject);
    const rows = await many(`SELECT audit_id AS eventId,kind AS eventType,occurred_at AS occurredAt,target_ref AS reference
      FROM b11_actions WHERE subject_ref=? ORDER BY occurred_at,audit_id LIMIT 100`, subject);
    return rows.map(projectAudit);
  }
  return { authorize, inspectCase, listCases, placeHold, releaseHold, createRequest, readRequest, listRequests, advanceRequest, exportPlan, audit };
}
