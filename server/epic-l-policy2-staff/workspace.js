'use strict';

const { createHash, randomUUID } = require('node:crypto');
const contract = require('../../data/epic-l-policy2-support-safety-contract.json');
const { stableStringify, DisabledOperationalActivationGate } = require('../../scripts/lib/epic-l-policy2/common');
const { READINESS_BLOCKERS } = require('../../scripts/lib/epic-l-policy2/foundation');
const { InMemoryPrivateRecordStore } = require('../../scripts/lib/epic-l-policy2/private-records');
const { InMemoryNotificationOutbox } = require('../../scripts/lib/epic-l-policy2/notifications');
const { GovernedSupportIntakeService } = require('../../scripts/lib/epic-l-policy2/support-intake');
const { SupportSafetyService } = require('../../scripts/lib/epic-l-policy2/support-safety');
const { resolveMachine, listActiveMachineOptions } = require('../epic-l-policy2-intake/domain-adapter');
const { StaffError } = require('./authorization');
const { scopeLabel } = require('./responsibilities');
const { createNotificationProcessing, notificationWrites, projection } = require('./notification-processing');
const { b10cNotificationWrites } = require('./b10c-notifications');
const { recordStaffWarningContact } = require('./warning-evidence');
const { warningEvidence } = require('../../data/epic-l-policy2-b10d-notification-decisions.json');

const { stateMachine } = contract;
const categories = contract.routes.map(({ category }) => category);
const opaque = /^[a-z]+_[a-zA-Z0-9_-]{8,80}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const system = Object.freeze({ actorId: 'B09A_SYNTHETIC_WORKSPACE', permissions: [
  'PRIVATE_RECORD_READ', 'PRIVATE_RECORD_UPDATE', 'NOTIFICATION_QUEUE', 'NOTIFICATION_ATTEMPT', 'NOTIFICATION_RECOVERY',
] });
const unavailableTargets = new Set(['MANUFACTURER_ESCALATED', 'CARRIER_CLAIM_ASSISTANCE']);
const fields = Object.freeze({
  assign: ['owner', 'reason'], note: ['text'], evidence: ['text'], acknowledge: [],
  transition: ['toState', 'evidence'], reopen: ['reason', 'evidence'],
  'safety-interrupt': ['text'], 'safety-disposition': ['reason', 'evidence'],
  'request-reopening-review': ['reason'],
});
const safetyPermissions = {
  SUPPORT_CASE_ASSIGN_OWNER: 'assign', SUPPORT_ACKNOWLEDGE: 'acknowledge', SUPPORT_CASE_TRANSITION: 'transition',
  SUPPORT_CASE_REOPEN: 'reopen', SAFETY_INTERRUPT: 'safety-interrupt', SAFETY_DISPOSITION: 'safety-disposition',
};
const LEGACY_MACHINE_TITLES = new Map(listActiveMachineOptions().map(({ machineKey, title }) => {
  const m = resolveMachine(machineKey);
  return [m.variantGid, title];
}));
const ASG = "json_extract(c.record_json, '$.data.assignedOwnerReference')";
const CATEGORY = "json_extract(c.record_json, '$.data.syntheticFacts.supportIntake.category')";
const FIXTURE_LABEL = "json_extract(c.record_json, '$.data.workspaceFixtureLabel')";
const SAFETY = "json_extract(c.record_json, '$.data.safetyHoldActive') = 1";
const UNAVAILABLE = `(${ASG} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM staff_assignable WHERE staff_ref = ${ASG}))`;
const ROUTING_COLUMNS = ', r.department_key, r.route_key, r.primary_role, r.fallback_role, r.policy_revision, r.disposition AS routing_disposition';
const ROUTING_JOIN = ' LEFT JOIN staff_case_routing_intents r ON r.case_reference = c.case_reference';

function invalid(code, message) { throw new StaffError(422, code, message); }
function missing() { throw new StaffError(404, 'WORKSPACE_RECORD_NOT_FOUND', 'This record is unavailable.'); }
function readText(value, name, max = 800) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) invalid('INVALID_STAFF_INPUT', `Enter ${name} of 1–${max} characters.`);
  return value.trim();
}
function caseRecord(row) {
  const record = JSON.parse(row.record_json);
  if (record.state !== row.state || !Number.isSafeInteger(record.version)) throw new Error('Inconsistent case projection');
  // Scope metadata belongs to the indexed routing row, not the durable case JSON.
  Object.defineProperty(record, 'routingDepartment', { value: row.department_key });
  Object.defineProperty(record, 'responsibilityOperations', { value: JSON.parse(row.responsibility_operations || '[]') });
  return record;
}
function machineTitle(variantGid) { return LEGACY_MACHINE_TITLES.get(variantGid) || 'Machine context unavailable'; }

function page(rows, project, key) {
  return {
    items: rows.slice(0, 8).map((row) => project(row)),
    next: rows.length > 8 ? rows[7][key] : null,
  };
}
function cursor(query) {
  const after = query.get('after') || '';
  if (after && !opaque.test(after)) invalid('INVALID_PAGE_CURSOR', 'Open the first page and try again.');
  return after;
}

function createStaffWorkspace({ store, authorization: auth, notificationEnabled = false, discordProof = false, b10c = false, b10d = false,
  clock = () => new Date().toISOString() }) {
  const delivery = notificationEnabled ? createNotificationProcessing(store, { discordProof, b10c, b10d, clock }) : null;
  const routingColumns = store.responsibilities ? ROUTING_COLUMNS : '';
  const routingJoin = store.responsibilities ? ROUTING_JOIN : '';
  const responsibilityProjection = `, (SELECT json_group_array(z.operation) FROM staff_case_responsibility_access z
    WHERE z.case_reference = c.case_reference AND z.staff_ref = ?) AS responsibility_operations`;
  const responsibilityAccess = `EXISTS (SELECT 1 FROM staff_case_responsibility_access z
    WHERE z.case_reference = c.case_reference AND z.operation = 'case' AND z.staff_ref = ?)`;
  const departmentScope = `NOT (${SAFETY}) AND EXISTS (
    SELECT 1 FROM staff_department_members m WHERE m.department_key = r.department_key AND m.staff_ref = ? AND m.active = 1
  )`;
  async function getCase(actor, reference) {
    auth.requireAllowed(actor, 'case');
    const row = await store.get(`SELECT c.*, json_extract(p.payload_json, '$.summary') AS summary${routingColumns}
      ${actor.responsibility ? responsibilityProjection : ''}
      FROM private_support_cases c JOIN private_submission_payloads p ON p.receipt_id = c.receipt_id${routingJoin}
      WHERE c.case_reference = ?`, ...(actor.responsibility ? [actor.id, reference] : [reference]));
    if (!row) missing();
    const record = caseRecord(row);
    if (!auth.can(actor, 'case', record)) missing();
    if (delivery) projection(record, await store.all(`SELECT notification_id,state FROM notification_ledger
      WHERE case_reference = ? AND required = 1 AND state = 'DELIVERY_CONFIRMED'`, reference));
    return { row, record };
  }
  async function pendingNotification(record) {
    if (delivery) return !!await store.get(`SELECT 1 FROM notification_ledger WHERE case_reference = ?
      AND required = 1 AND state <> 'DELIVERY_CONFIRMED' LIMIT 1`, record.data.syntheticFacts.supportIntake.caseReference)
      || !!await store.get(`SELECT 1 FROM json_each(?) old WHERE NOT EXISTS (
        SELECT 1 FROM notification_ledger n WHERE n.notification_id = old.value AND n.case_reference = ?
          AND n.state = 'DELIVERY_CONFIRMED') LIMIT 1`, JSON.stringify(record.data.unresolvedNotificationIds),
      record.data.syntheticFacts.supportIntake.caseReference);
    if (record.data.unresolvedNotificationIds.length) return true;
    return !!await store.get('SELECT 1 FROM staff_notification_obligations WHERE case_reference = ? LIMIT 1',
      record.data.syntheticFacts.supportIntake.caseReference);
  }
  async function caseSummary(row, record = caseRecord(row)) {
    const intake = record.data.syntheticFacts.supportIntake;
    const safetyHold = record.data.safetyHoldActive === true;
    const notificationPending = await pendingNotification(record);
    const unavailableOwner = !!record.data.assignedOwnerReference && !!auth.unavailable?.(record.data.assignedOwnerReference);
    return {
      id: row.case_reference, title: record.data.workspaceFixtureLabel || `Support · ${machineTitle(intake.machineIdentity?.variantGid)}`,
      subject: record.data.workspaceFixtureLabel || null, category: intake.category,
      state: row.state, version: record.version, owner: auth.label(record.data.assignedOwnerReference),
      unavailableOwner,
      machine: machineTitle(intake.machineIdentity?.variantGid),
      lastActivity: record.modifiedAt, safetyHold, notificationPending,
      department: row.department_key ? scopeLabel(row.department_key) : null,
      attention: safetyHold || notificationPending || unavailableOwner || record.state === 'RECOVERY_REQUIRED'
        || intake.safetyDisclosure === 'AMBIGUOUS_REVIEW_REQUIRED',
    };
  }
  async function listCases(actor, query) {
    auth.requireAllowed(actor, 'case');
    const params = [cursor(query)];
    const conditions = ['c.case_reference > ?'];
    if (actor.scope === 'assigned') {
      if (actor.departments?.length) { conditions.push(`(${ASG} = ? OR (${departmentScope}))`); params.push(actor.id, actor.id); }
      else if (actor.responsibility) { conditions.push(`(${ASG} = ? OR ${responsibilityAccess})`); params.push(actor.id, actor.id); }
      else { conditions.push(`${ASG} = ?`); params.push(actor.id); }
    }
    if (actor.scope === 'safety') conditions.push(SAFETY);
    const state = query.get('state');
    if (state) {
      if (!stateMachine.states.includes(state)) invalid('INVALID_STATE_FILTER', 'Select a supported case state.');
      conditions.push('c.state = ?'); params.push(state);
    }
    const category = query.get('category');
    if (category) {
      if (!categories.includes(category)) invalid('INVALID_CATEGORY_FILTER', 'Select a supported case category.');
      conditions.push(`${CATEGORY} = ?`); params.push(category);
    }
    const assignment = query.get('assignment');
    if (assignment === 'mine') { conditions.push(`${ASG} = ?`); params.push(actor.id); }
    if (assignment === 'assigned') conditions.push(`${ASG} IS NOT NULL`);
    if (assignment === 'unassigned') conditions.push(`${ASG} IS NULL`);
    if (assignment === 'unavailable') conditions.push(store.persistentIdentity ? UNAVAILABLE : '0');
    if (query.get('work') === 'department') {
      if (store.responsibilities && actor.scope === 'all') conditions.push('r.department_key IS NOT NULL');
      else if (actor.departments?.length) { conditions.push(departmentScope); params.push(actor.id); }
      else conditions.push('0');
    }
    if (query.get('work') === 'awaiting') conditions.push(store.responsibilities ? `(${ASG} IS NULL OR ${UNAVAILABLE})` : `${ASG} IS NULL`);
    if (query.get('work') === 'responsibility') {
      if (actor.responsibility) { conditions.push(responsibilityAccess); params.push(actor.id); }
      else conditions.push('0');
    }
    if (query.get('work') === 'notification-recovery') {
      if (!delivery) conditions.push('0');
      else {
        conditions.push(`EXISTS (SELECT 1 FROM notification_recovery_grants g
          WHERE g.staff_ref = ? AND g.active = 1 AND ((g.scope = 'all' AND ? = 'all')
            OR (g.scope = 'assigned' AND ${ASG} = g.staff_ref)))
          AND EXISTS (SELECT 1 FROM notification_ledger n WHERE n.case_reference = c.case_reference
            AND n.state IN ('DELIVERY_FAILED','RECOVERY_REQUIRED'))`);
        params.push(actor.id, actor.scope ?? null);
      }
    }
    if (query.get('safety') === 'true') conditions.push(`(${SAFETY}
      OR json_extract(c.record_json, '$.data.syntheticFacts.supportIntake.safetyDisclosure') = 'AMBIGUOUS_REVIEW_REQUIRED')`);
    if (query.get('attention') === 'true') conditions.push(`(${SAFETY} OR c.state = 'RECOVERY_REQUIRED'
      ${delivery ? "OR EXISTS (SELECT 1 FROM notification_ledger n WHERE n.case_reference = c.case_reference AND n.required = 1 AND n.state <> 'DELIVERY_CONFIRMED')"
        : "OR json_array_length(c.record_json, '$.data.unresolvedNotificationIds') > 0 OR EXISTS (SELECT 1 FROM staff_notification_obligations n WHERE n.case_reference = c.case_reference)"}
      OR json_extract(c.record_json, '$.data.syntheticFacts.supportIntake.safetyDisclosure') = 'AMBIGUOUS_REVIEW_REQUIRED'
      ${store.persistentIdentity ? `OR ${UNAVAILABLE}` : ''})`);
    const search = (query.get('search') || '').trim().slice(0, 120);
    if (search) {
      const variantMatches = [...LEGACY_MACHINE_TITLES].filter(([, title]) => title.toLowerCase().includes(search.toLowerCase())).map(([variant]) => variant);
      const categoryMatches = categories.filter((item) => query.getAll('searchCategory').includes(item));
      const matchMachine = variantMatches.length
        ? `OR json_extract(c.record_json, '$.data.syntheticFacts.supportIntake.machineIdentity.variantGid') IN (${variantMatches.map(() => '?').join(',')})` : '';
      const matchCategory = categoryMatches.length ? `OR ${CATEGORY} IN (${categoryMatches.map(() => '?').join(',')})` : '';
      conditions.push(`(instr(lower(COALESCE(${FIXTURE_LABEL},'')), lower(?)) > 0 OR instr(lower(c.case_reference),lower(?)) > 0
        OR instr(lower(${CATEGORY}),lower(?)) > 0 ${matchMachine} ${matchCategory})`);
      params.push(search, search, search, ...variantMatches, ...categoryMatches);
    }
    const rows = await store.all(`SELECT c.*${routingColumns} FROM private_support_cases c${routingJoin}
      WHERE ${conditions.join(' AND ')} ORDER BY c.case_reference LIMIT 9`, ...params);
    const result = page(rows, (row) => caseSummary(row), 'case_reference');
    return { ...result, items: await Promise.all(result.items) };
  }
  async function timeline(actor, reference, receipt, query, record) {
    const sequence = Number(query.get('before') || Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(sequence) || sequence < 1) invalid('INVALID_HISTORY_CURSOR', 'Reload the latest activity.');
    const rows = await store.all(`SELECT rowid AS sequence, event_id, event_type, occurred_at, details_json, staff_actor_reference
      FROM private_events WHERE receipt_id = ? AND domain_reference IN (?,?) AND rowid < ?
      ORDER BY rowid DESC LIMIT 25`, receipt, reference, receipt, sequence);
    const restricted = auth.can(actor, 'restricted', record);
    const context = auth.can(actor, 'context', record);
    return {
      older: rows.length > 24 ? rows[23].sequence : null,
      events: rows.slice(0, 24).reverse().map((row) => {
        const details = JSON.parse(row.details_json);
        const text = row.event_type === 'STAFF_PRIVATE_NOTE' && context ? details.text
          : row.event_type === 'STAFF_EVIDENCE_REFERENCE' && restricted ? details.text
            : row.event_type === 'STAFF_COMMAND_RECORDED' && context ? details.reason : null;
        return {
          id: row.event_id, type: row.event_type, at: row.occurred_at,
          actor: row.staff_actor_reference ? auth.label(row.staff_actor_reference)
            : ['STAFF_INITIAL_ROUTING', 'SUPPORT_CASE_OWNER_ASSIGNED'].includes(row.event_type) ? 'Routing system' : 'Intake system',
          text: text || null, state: details.toState || null, priorState: details.fromState || null,
          owner: details.ownerReference ? auth.label(details.ownerReference) : null,
          evidence: restricted ? (row.event_type === 'STAFF_EVIDENCE_REFERENCE' ? details.reference
            : row.event_type === 'STAFF_COMMAND_RECORDED' ? details.evidence : null) : null,
          decision: restricted && row.event_type === 'STAFF_COMMAND_RECORDED' && details.evidence ? details.operation : null,
        };
      }),
    };
  }
  async function detail(actor, reference, query = new URLSearchParams()) {
    const { row, record } = await getCase(actor, reference);
    const summary = await caseSummary(row, record);
    const intake = record.data.syntheticFacts.supportIntake;
    const transition = !discordProof && auth.can(actor, 'transition', record);
    const owner = record.data.assignedOwnerReference === actor.id;
    const transitions = stateMachine.ordinaryTransitions.filter(({ from, to }) => transition && !summary.safetyHold
      && from === record.state && to !== 'ACKNOWLEDGED' && !unavailableTargets.has(to)
      && (!stateMachine.transitionGuards.notificationDeliveryFailureBlocks.includes(to) || !summary.notificationPending)
      && (to !== 'RESOLVED' || owner)).map(({ to }) => to);
    const allowed = Object.keys(fields).filter((operation) => !discordProof && operation !== 'request-reopening-review' && auth.can(actor, operation, record)
      && (!['reopen', 'safety-disposition'].includes(operation) || (auth.decisionAllowed?.(actor, operation) ?? actor.evidence))
      && (operation !== 'assign' || record.state !== 'CLOSED')
      && (operation !== 'acknowledge' || (record.state === 'SUBMITTED' && !summary.safetyHold))
      && (operation !== 'transition' || transitions.length > 0)
      && (operation !== 'reopen' || (stateMachine.reopening.fromStates.includes(record.state) && !summary.safetyHold))
      && (operation !== 'safety-interrupt' || stateMachine.globalSafetyInterruption.relevantNonterminalStates.includes(record.state))
      && (operation !== 'safety-disposition' || (summary.safetyHold && !summary.notificationPending)));
    if (!discordProof && store.scopedProof && mayRequestReopening(actor, record)
      && !await store.get('SELECT 1 FROM staff_active_reopening_reviews WHERE case_reference = ?', reference)
      && await reopeningReviewer()) allowed.push('request-reopening-review');
    const blocked = [];
    if (summary.safetyHold) blocked.push('SAFETY_HOLD');
    if (summary.notificationPending) blocked.push('NOTIFICATION_PENDING');
    if (summary.unavailableOwner) blocked.push('ASSIGNEE_UNAVAILABLE');
    if (['reopen', 'safety-disposition'].some((operation) => auth.can(actor, operation, record)
      && !(auth.decisionAllowed?.(actor, operation) ?? actor.evidence))) blocked.push('DECISION_AUTHORITY_REQUIRED');
    if (!summary.safetyHold && !summary.notificationPending && !owner
      && stateMachine.ordinaryTransitions.some(({ from, to }) => from === record.state && to === 'RESOLVED')) blocked.push('ASSIGNED_EMPLOYEE_REQUIRED');
    if (!allowed.length) blocked.push('READ_ONLY');
    const restricted = auth.can(actor, 'restricted', record);
    const context = auth.can(actor, 'context', record);
    const technical = context && (!store.responsibilities || actor.scope !== 'assigned' || owner);
    const evidence = restricted ? await store.all(`SELECT json_extract(details_json, '$.reference') AS id,
      json_extract(details_json, '$.text') AS label, occurred_at AS at FROM private_events
      WHERE domain_reference = ? AND event_type = 'STAFF_EVIDENCE_REFERENCE' ORDER BY rowid DESC LIMIT 30`, reference) : [];
    const notifications = delivery ? await delivery.list(actor, reference, record, query.get('notificationAfter'), restricted) : null;
    return {
      ...summary, receipt: auth.can(actor, 'receipt', record) ? row.receipt_id : null,
      issue: context ? row.summary : null,
      version: technical || allowed.length ? record.version : null,
      reportedSafety: intake.safetyDisclosure, machineIdentity: technical ? intake.machineIdentity : null,
      originalEvidence: restricted ? intake.evidenceRefs : [], acknowledgement: intake.acknowledgement.status,
      allowed, transitions, blocked, evidence, mayViewEvidence: restricted,
      ...(delivery ? { notifications } : {}),
      ...(b10d && notifications && restricted && summary.safetyHold && evidence.length
        && notifications.items.some((item) => item.warning && !item.warning.satisfied) ? { warningContactRevision: warningEvidence.revision } : {}),
      owners: allowed.includes('assign') ? auth.assignees() : [],
      routing: context && row.route_key ? {
        primary: scopeLabel(row.primary_role), fallback: scopeLabel(row.fallback_role), outcome: row.routing_disposition,
        ...(auth.can(actor, 'assign', record) ? { policy: row.policy_revision, route: row.route_key } : {}),
      } : null,
      ...await timeline(actor, reference, row.receipt_id, query, record),
    };
  }
  function registrationSummary(row) {
    return { id: row.registration_id, machine: machineTitle(row.variant_gid), product: row.product_gid, variant: row.variant_gid,
      machineVersion: row.machine_version, state: row.state, createdAt: row.created_at };
  }
  async function registrations(actor, query) {
    auth.requireAllowed(actor, 'registration');
    const rows = await store.all('SELECT * FROM private_registrations WHERE registration_id > ? ORDER BY registration_id LIMIT 9', cursor(query));
    return page(rows, registrationSummary, 'registration_id');
  }
  async function registration(actor, reference) {
    auth.requireAllowed(actor, 'registration');
    const row = await store.get('SELECT * FROM private_registrations WHERE registration_id = ?', reference);
    if (!row) missing();
    const record = JSON.parse(row.record_json);
    return { ...registrationSummary(row), version: record.version, receipt: auth.can(actor, 'receipt') ? row.receipt_id : null,
      historicSerial: auth.can(actor, 'restricted') ? record.data.legacyPhysicalSerialEvidence : null,
      firstUse: record.data.firstUseDeclaration, ownership: record.data.ownershipVerification.status,
      history: (await timeline(actor, reference, row.receipt_id, new URLSearchParams())).events };
  }
  async function recovery(actor, query) {
    auth.requireAllowed(actor, 'recovery');
    const rows = await store.all(`SELECT receipt_id AS id, submission_kind AS kind, state, attempt_count AS attempts,
      attention_required AS attention, updated_at AS updatedAt, error_code AS error FROM intake_receipts
      WHERE receipt_id > ? AND (state IN ('RECEIVED','PROCESSING','RETRY_REQUIRED') OR attention_required = 1)
      ORDER BY receipt_id LIMIT 9`, cursor(query));
    const result = page(rows, async (row) => ({ ...row, history: await store.all(`SELECT sequence,state,error_code AS error,started_at AS startedAt,completed_at AS completedAt
      FROM processing_attempts WHERE receipt_id = ? ORDER BY sequence`, row.id) }), 'id');
    return { ...result, items: await Promise.all(result.items) };
  }
  async function authorityReference(record, actor, input) {
    if (!auth.can(actor, 'restricted', record)) invalid('CASE_EVIDENCE_REQUIRED', 'Restricted evidence access is required for this decision.');
    const row = await store.get(`SELECT 1 FROM private_events WHERE domain_reference = ? AND event_type = 'STAFF_EVIDENCE_REFERENCE'
      AND json_extract(details_json, '$.reference') = ?`, record.data.syntheticFacts.supportIntake.caseReference, input.evidence || '');
    if (!row) invalid('CASE_EVIDENCE_REQUIRED', 'Select a recorded evidence reference for this case.');
    return input.evidence;
  }

  function mayRequestReopening(actor, record) {
    return auth.can(actor, 'assign', record) && actor.scope === 'all' && actor.operations?.get('assign')?.scope === 'all'
      && stateMachine.reopening.fromStates.includes(record.state) && !record.data.safetyHoldActive;
  }

  async function reopeningReviewer() {
    const reviewers = await store.all(`SELECT i.staff_ref FROM staff_individual_accounts i
      JOIN staff_effective_grants g ON i.staff_ref = g.staff_ref
      WHERE i.role_key = 'kevin' AND g.operation = 'reopen' AND g.decision_evidence IS NOT NULL LIMIT 2`);
    return reviewers.length === 1 ? reviewers[0].staff_ref : null;
  }
  async function runDomain({ actor, record, commandId, input }) {
    const reference = record.data.syntheticFacts.supportIntake.caseReference;
    const domainActor = { actorId: actor.id, permissions: ['PRIVATE_RECORD_READ', 'PRIVATE_RECORD_UPDATE'] };
    const domainAuthorize = (candidate, permission) => candidate === system || (
      candidate?.actorId === actor.id && (candidate.permissions.includes(permission)
        || auth.can(actor, safetyPermissions[permission], record))
    );
    const privateRecords = new InMemoryPrivateRecordStore({ authorize: domainAuthorize, clock });
    privateRecords.records.set(record.recordId, record);
    const notifications = new InMemoryNotificationOutbox({
      authorize: domainAuthorize, clock, transport: { deliver: () => ({ outcome: 'UNCERTAIN', reasonCode: 'B09A_DELIVERY_DISABLED' }) },
      deferAttempts: !!delivery,
    });
    const safety = new SupportSafetyService({ contract, privateRecords, notifications, authorize: domainAuthorize, systemActor: system, clock });
    const intake = new GovernedSupportIntakeService({
      contract, privateRecords, safety, notifications, authorize: domainAuthorize, systemActor: system, clock,
      // Staff rehydrates existing cases. Registration and catalog creation ports have no staff entry point.
      registration: Object.freeze({}), catalog: Object.freeze({}), activationGate: new DisabledOperationalActivationGate(READINESS_BLOCKERS),
    });
    intake.recordIdsByCase.set(reference, record.recordId);
    const args = { actor: domainActor, commandId, caseReference: reference, expectedVersion: record.version };
    switch (input.operation) {
      case 'assign':
        if (!auth.assignees().some(({ id }) => id === input.owner)) invalid('INVALID_ASSIGNEE', 'Choose an eligible synthetic case owner.');
        intake.assignCaseOwner({ ...args, ownerReference: input.owner, assignmentEvidenceReference: `assignment_${commandId}` });
        break;
      case 'acknowledge':
        if (record.state !== 'SUBMITTED' || record.data.safetyHoldActive) invalid('ACKNOWLEDGEMENT_BLOCKED', 'Only submitted cases without a safety hold can be acknowledged.');
        intake.createAcknowledgement(args);
        break;
      case 'transition': {
        if (unavailableTargets.has(input.toState)) invalid('EXTERNAL_WORKFLOW_BLOCKED', 'This transition requires a separately approved operational capability.');
        if (input.toState === 'ACKNOWLEDGED') invalid('USE_CASE_ACKNOWLEDGEMENT', 'Record acknowledgement through the acknowledgement action.');
        if (stateMachine.transitionGuards.notificationDeliveryFailureBlocks.includes(input.toState) && await pendingNotification(record)) {
          invalid('UNRESOLVED_NOTIFICATION_BLOCKS_CASE_COMPLETION', 'An unresolved notification obligation blocks resolution or closure.');
        }
        let authorityProof = null;
        if (input.toState === 'RESOLVED') {
          if (record.data.assignedOwnerReference !== actor.id) invalid('ASSIGNED_OWNER_RESOLUTION_REQUIRED', 'The assigned case owner must confirm resolution.');
          authorityProof = { action: 'CONFIRM_RESOLUTION', verified: true, actorId: actor.id,
            ownerReference: actor.id, evidenceReference: await authorityReference(record, actor, input) };
        }
        intake.transitionCase({ ...args, toState: input.toState, authorityProof });
        break;
      }
      case 'reopen': {
        const binding = auth.authorityEvidence(actor, input.operation, record);
        const evidence = await authorityReference(record, actor, input);
        intake.reopenCase({ ...args, authorityProof: { authorityName: 'Kevin', verificationStatus: 'VERIFIED_IDENTITY_BINDING',
          actorId: actor.id, evidenceReference: evidence, bindingReference: binding } });
        break;
      }
      case 'safety-interrupt':
        safety.interruptForHazard({ ...args, caseRecordId: record.recordId,
          hazard: { reportedAt: clock(), sourceChannel: 'SYNTHETIC_STAFF_WORKSPACE', reportedSymptoms: input.text } });
        break;
      case 'safety-disposition': {
        const binding = auth.authorityEvidence(actor, input.operation, record);
        const evidence = await authorityReference(record, actor, input);
        if (await pendingNotification(record)) invalid('WARNING_DELIVERY_UNRESOLVED', 'The unresolved warning keeps the hold active.');
        intake.authorizedSafetyDisposition({ ...args, toState: 'TRIAGED', dispositionRecord: {
          responsibleAuthority: actor.id, authorityRole: 'SYNTHETIC_TECHNICAL_AUTHORITY', authorityName: 'Kevin',
          authorityBindingStatus: 'VERIFIED_IDENTITY_BINDING', authorityEvidenceReference: binding,
          reason: input.reason, evidenceRefs: [evidence], disposition: 'CLEARED_FOR_GOVERNED_SUPPORT', dispositionAt: clock(),
        } });
        break;
      }
      case 'note':
      case 'evidence':
        privateRecords.update({ actor: domainActor, commandId, recordId: record.recordId, expectedVersion: record.version,
          eventType: input.operation === 'note' ? 'STAFF_PRIVATE_NOTE' : 'STAFF_EVIDENCE_REFERENCE',
          eventDetails: { text: input.text, ...(input.operation === 'evidence' ? { reference: `evidence_${randomUUID()}` } : {}) } });
        break;
      case 'request-reopening-review':
        privateRecords.update({ actor: domainActor, commandId, recordId: record.recordId, expectedVersion: record.version,
          eventType: 'STAFF_REOPENING_REVIEW_REQUESTED', eventDetails: {} });
        break;
    }
    return {
      record: privateRecords.requireRecord(record.recordId),
      events: (privateRecords.audit.get(record.recordId) || []).filter(({ eventType }) => eventType !== 'RECORD_ACCESSED'),
      notifications: [...notifications.notifications.values()],
    };
  }
  async function mutate(actor, reference, body) {
    if (discordProof) missing();
    if (!body || !Object.hasOwn(fields, body.operation) || !Number.isSafeInteger(body.expectedVersion)
      || body.expectedVersion < 1 || typeof body.commandId !== 'string' || !uuid.test(body.commandId)) {
      invalid('INVALID_STAFF_COMMAND', 'Reload the current case and select an authorized action.');
    }
    const reviewRequest = body.operation === 'request-reopening-review';
    if (reviewRequest && !store.scopedProof) invalid('INVALID_STAFF_COMMAND', 'Reopening review requests are unavailable here.');
    const permission = reviewRequest ? 'assign' : body.operation;
    const allowedFields = fields[body.operation];
    if (Object.keys(body).some((key) => !['operation', 'commandId', 'expectedVersion', ...allowedFields].includes(key))) {
      invalid('INVALID_STAFF_COMMAND_FIELDS', 'The action contains unsupported fields.');
    }
    const input = { operation: body.operation, expectedVersion: body.expectedVersion };
    for (const key of allowedFields) {
      if (key === 'evidence' && body[key] === undefined) continue;
      input[key] = readText(body[key], { text: 'an observation', reason: 'a reason', owner: 'an owner', toState: 'a state', evidence: 'an evidence reference' }[key]);
    }
    const commandId = `staff_cmd_${body.commandId}`;
    const fingerprint = createHash('sha256').update(stableStringify({ reference, actor: actor?.id || null, input })).digest('hex');
    const { row, record } = await getCase(actor, reference);
    auth.requireAllowed(actor, permission, record);
    const replay = async () => {
      const prior = await store.get('SELECT fingerprint, committed_version FROM staff_commands WHERE command_id = ?', commandId);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new StaffError(409, 'STAFF_COMMAND_REUSE', 'The command was already used with different input.');
        return { commandId, version: prior.committed_version, replayed: true };
      }
      return null;
    };
    const original = await replay();
    if (original) return original;
    if (record.version !== input.expectedVersion) throw new StaffError(409, 'RECORD_VERSION_CONFLICT', 'This case changed. Reload it before repeating your decision.');
    const reviewer = reviewRequest && mayRequestReopening(actor, record) ? await reopeningReviewer() : null;
    if (reviewRequest && !reviewer) throw new StaffError(403, 'REOPENING_REVIEW_DENIED', 'No eligible reopening review is available.');
    const result = await runDomain({ actor, record, commandId, input });
    const next = result.record;
    if (next.version <= record.version) invalid('STAFF_ACTION_ALREADY_RECORDED', 'This action is already recorded for the case.');
    const updates = [[`UPDATE private_support_cases SET state = ?, safety_disposition = ?, record_json = ?
      WHERE case_reference = ? AND json_extract(record_json, '$.version') = ?`,
    next.state, next.data.safetyHoldActive ? 'PRIVATE_SAFETY_HOLD'
      : record.data.safetyHoldActive ? 'PRIVATE_AUTHORIZED_DISPOSITION' : row.safety_disposition,
    JSON.stringify(next), reference, record.version]];
    const addEvent = `INSERT INTO private_events
        (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json,staff_command_id,staff_actor_reference)
        VALUES (?,?,?,?,?,?,?,?)`;
    for (const event of result.events) {
      updates.push([addEvent, event.auditEventId, row.receipt_id, reference, event.eventType, event.occurredAt, JSON.stringify(event.details), commandId, actor.id]);
    }
    updates.push([addEvent, `evt_${randomUUID()}`, row.receipt_id, reference, 'STAFF_COMMAND_RECORDED', clock(),
      JSON.stringify({ operation: input.operation, version: next.version, reason: input.reason || null,
        evidence: input.evidence || null, authority: auth.commandEvidence ? auth.commandEvidence(actor, input.operation) || null : actor.evidence || null }), commandId, actor.id]);
    if (delivery) {
      updates.push(...(b10c ? b10cNotificationWrites : notificationWrites)({ reference, record: next, now: clock(), notifications: result.notifications,
        previousOwner: record.data.assignedOwnerReference, b10d,
        events: result.events.map((event) => ({ ...event, eventId: event.auditEventId })) }));
    } else {
      for (const notification of result.notifications) {
        updates.push(['INSERT INTO staff_notification_obligations VALUES (?,?,?,?,?)',
          notification.notificationId, reference, commandId, notification.state, JSON.stringify(notification)]);
      }
    }
    if (reviewer) updates.push([`INSERT INTO staff_reopening_reviews
      (command_id,case_reference,requester_reference,reviewer_reference,expires_at)
      VALUES (?,?,?,?,unixepoch()+86400)`, commandId, reference, actor.id, reviewer]);
    try {
      auth.requireAllowed(actor, permission, record);
      await store.commit({
        command: [commandId, reference, actor.id, fingerprint, record.version, next.version, input.operation, clock()],
        updates, actor, operation: permission, assignee: input.owner || null,
      });
    } catch (error) {
      const completed = await replay();
      if (completed) return completed;
      throw error;
    }
    return { commandId, version: next.version, replayed: false };
  }
  async function recoverNotification(actor, reference, input) {
    if (!delivery) missing();
    const { record } = await getCase(actor, reference);
    return delivery.recover(actor, reference, record, input);
  }
  async function recordWarningContact(actor, reference, input) {
    const { record } = await getCase(actor, reference);
    if (!b10d || !auth.can(actor, 'restricted', record)) throw new StaffError(403, 'WARNING_EVIDENCE_DENIED', 'Warning evidence requires restricted case access.');
    return recordStaffWarningContact(store, actor, reference, input);
  }
  return { listCases, detail, registrations, registration, recovery, mutate, recoverNotification, recordWarningContact };
}

module.exports = { createStaffWorkspace, states: stateMachine.states, categories };
