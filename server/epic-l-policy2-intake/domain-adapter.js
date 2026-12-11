'use strict';

const catalogSnapshot = require('../../data/epic-l-policy2-shopify-product-snapshot-2026-11-23.json');
const supportContract = require('../../data/epic-l-policy2-support-safety-contract.json');
const {
  DisabledOperationalActivationGate,
  ExactProductVariantCatalog,
  ValidationError,
  clone,
  createOpaqueIdentifier,
  deepFreeze,
} = require('../../scripts/lib/epic-l-policy2/common');
const { READINESS_BLOCKERS, permissionAuthorizer } = require('../../scripts/lib/epic-l-policy2/foundation');
const { InMemoryPrivateRecordStore } = require('../../scripts/lib/epic-l-policy2/private-records');
const { InMemoryNotificationOutbox } = require('../../scripts/lib/epic-l-policy2/notifications');
const { SupportSafetyService } = require('../../scripts/lib/epic-l-policy2/support-safety');
const { MachineRegistrationService } = require('../../scripts/lib/epic-l-policy2/registration');
const { GovernedSupportIntakeService, UnresolvedSupportRouteResolver } = require('../../scripts/lib/epic-l-policy2/support-intake');
const { SubmissionIngestionService } = require('../../scripts/lib/epic-l-policy2/submission-ingestion');

const POLICY_VERSION = 'POLICY2_PROPOSED_NOT_EFFECTIVE';
const SYSTEM_ACTOR = Object.freeze({
  actorId: 'B08B2_PRIVATE_INTAKE_SYSTEM',
  permissions: [
    'PRIVATE_RECORD_CREATE', 'PRIVATE_RECORD_READ', 'PRIVATE_RECORD_UPDATE', 'PRIVATE_AUDIT_READ',
    'NOTIFICATION_QUEUE', 'NOTIFICATION_ATTEMPT', 'NOTIFICATION_RECOVERY', 'NOTIFICATION_RECONCILE',
    'SUPPORT_CASE_CREATE', 'SAFETY_INTERRUPT', 'SAFETY_DISPOSITION',
  ],
});

function machineEntries() {
  return catalogSnapshot.products
    .filter((product) => product.technicalProductClass === 'machine')
    .flatMap((product) => product.variants.map((variant) => ({
      machineKey: `${product.handle}:${String(variant.variantGid).split('/').at(-1)}`,
      productGid: product.productGid,
      variantGid: variant.variantGid,
      productVersion: 'UNKNOWN_REQUIRES_CLARIFICATION',
      machineVersionDisposition: 'CATALOG_DOES_NOT_ESTABLISH_HARDWARE_REVISION',
      productTitle: product.title,
      variantTitle: variant.title,
      lifecycleStatus: product.status,
    })));
}

const ALL_MACHINE_ENTRIES = Object.freeze(machineEntries().map(Object.freeze));
const ACTIVE_MACHINE_ENTRIES = Object.freeze(ALL_MACHINE_ENTRIES.filter((entry) => entry.lifecycleStatus === 'ACTIVE'));
const MACHINE_BY_KEY = new Map(ACTIVE_MACHINE_ENTRIES.map((entry) => [entry.machineKey, entry]));
const IMMUTABLE_SUPPORT_CONTRACT = deepFreeze(supportContract);
const IMMUTABLE_CATALOG = new ExactProductVariantCatalog(ALL_MACHINE_ENTRIES);
const IMMUTABLE_ACTIVATION_GATE = deepFreeze(new DisabledOperationalActivationGate(READINESS_BLOCKERS));
const IMMUTABLE_RESOURCES = Object.freeze({
  synthetic: false,
  resolveApprovedCustomerRevision() {
    throw new ValidationError('RESOURCE_APPROVAL_PENDING', 'Customer resource delivery is not authorized');
  },
});
const IMMUTABLE_NOTIFICATION_TRANSPORT = Object.freeze({
  deliver: () => ({ outcome: 'UNCERTAIN', reasonCode: 'CUSTOMER_NOTIFICATION_NOT_AUTHORIZED' }),
});
const IMMUTABLE_ROUTE_RESOLVER = deepFreeze(new UnresolvedSupportRouteResolver(IMMUTABLE_SUPPORT_CONTRACT.routes));

function listActiveMachineOptions() {
  return ACTIVE_MACHINE_ENTRIES.map((entry) => ({
    machineKey: entry.machineKey,
    title: entry.variantTitle === 'Default Title' ? entry.productTitle : `${entry.productTitle} — ${entry.variantTitle}`,
    machineVersion: null,
    machineVersionDisposition: entry.machineVersionDisposition,
  }));
}

function resolveMachine(machineKey) {
  return clone(resolveMachineReference(machineKey));
}

function resolveMachineReference(machineKey) {
  const entry = MACHINE_BY_KEY.get(machineKey);
  if (!entry) throw new ValidationError('UNKNOWN_OR_INACTIVE_MACHINE', 'Select an available machine');
  return entry;
}

function createRecordServices(clock, deferAttempts = false) {
  const privateRecords = new InMemoryPrivateRecordStore({ authorize: permissionAuthorizer, clock });
  const notifications = new InMemoryNotificationOutbox({
    authorize: permissionAuthorizer,
    clock,
    transport: IMMUTABLE_NOTIFICATION_TRANSPORT,
    deferAttempts,
  });
  return { notifications, privateRecords };
}

function createRegistrationServices(clock) {
  const services = createRecordServices(clock);
  const registration = new MachineRegistrationService({
    ...services,
    resources: IMMUTABLE_RESOURCES,
    activationGate: IMMUTABLE_ACTIVATION_GATE,
    catalog: IMMUTABLE_CATALOG,
    authorize: permissionAuthorizer,
    systemActor: SYSTEM_ACTOR,
    clock,
  });
  return { ...services, registration };
}

function createSupportServices(clock, deferAttempts) {
  const services = createRecordServices(clock, deferAttempts);
  const safety = new SupportSafetyService({
    contract: IMMUTABLE_SUPPORT_CONTRACT,
    immutableContract: true,
    ...services,
    authorize: permissionAuthorizer,
    systemActor: SYSTEM_ACTOR,
    clock,
  });
  const registration = new MachineRegistrationService({
    ...services,
    resources: IMMUTABLE_RESOURCES,
    activationGate: IMMUTABLE_ACTIVATION_GATE,
    catalog: IMMUTABLE_CATALOG,
    authorize: permissionAuthorizer,
    systemActor: SYSTEM_ACTOR,
    clock,
  });
  const supportIntake = new GovernedSupportIntakeService({
    ...services,
    safety,
    registration,
    activationGate: IMMUTABLE_ACTIVATION_GATE,
    catalog: IMMUTABLE_CATALOG,
    contract: IMMUTABLE_SUPPORT_CONTRACT,
    immutableContract: true,
    authorize: permissionAuthorizer,
    systemActor: SYSTEM_ACTOR,
    routeResolver: IMMUTABLE_ROUTE_RESOLVER,
    clock,
  });
  return { ...services, registration, safety, supportIntake };
}

function normalizedInput(envelope, principal) {
  return SubmissionIngestionService.prototype.normalize.call({ policyVersion: POLICY_VERSION }, envelope, principal);
}

function domainActor(principal, submissionType) {
  return SubmissionIngestionService.prototype.domainActor.call({}, principal, submissionType);
}

function internalEnvelope(submissionType, payload, commandId, now) {
  return {
    envelopeVersion: '1.0.0',
    submissionType,
    delivery: {
      transportId: 'SYNTHETIC_API_FIXTURE',
      deliveryId: `syn_delivery_${commandId.replace(/[^A-Za-z0-9_-]/g, '_')}`,
      sourceEventAt: now,
    },
    payload,
  };
}

function principalFor(receipt) {
  return {
    principalId: `guest_${receipt.receiptId}`,
    customerReference: receipt.customerReference,
    notificationDestinationReference: receipt.notificationDestinationReference,
    synthetic: true,
    authorityScope: 'ISOLATED_B08B2_GUEST_INTAKE_ONLY',
  };
}

function auditFor(privateRecords, recordId) {
  return privateRecords.auditTrail({ actor: SYSTEM_ACTOR, recordId }).map((event) => ({
    eventId: event.auditEventId,
    eventType: event.eventType,
    occurredAt: event.occurredAt,
    details: event.details,
  }));
}

function registrationPayload(machine) {
  const resolved = resolveMachineReference(machine.machineKey);
  const firstUseDeclaration = machine.firstUseState === 'DECLARED_DATE'
    ? { state: 'DECLARED_DATE', declaredDate: machine.firstUseDate }
    : { state: machine.firstUseState || 'UNKNOWN' };
  return {
    resolved,
    payload: {
      productGid: resolved.productGid,
      variantGid: resolved.variantGid,
      productVersion: resolved.productVersion,
      firstUseDeclaration,
      registrationPath: machine.registrationPath || 'NEW_REGISTRATION',
      purchaseEvidence: machine.purchaseEvidenceChoice === 'AVAILABLE_SAMPLE' ? [{evidenceId:'synthetic_purchase_'+crypto.randomUUID(),source:'THE_GEM_SHOP_PURCHASE_ORDER',verificationStatus:'SUPPLIED',evidenceReference:'synthetic:purchase:example-order'}] : [],
      ...(machine.priorRegistrationChoice === 'AVAILABLE_SAMPLE' ? {priorRegistrationReference:'synthetic:prior-registration:example-reference'} : {}),
      firstUseEvidence: [],
      legacyPhysicalSerialEvidence: machine.physicalSerial
        ? { value: machine.physicalSerial, source: 'CUSTOMER_SUBMITTED_HISTORICAL_VALUE' }
        : null,
    },
  };
}

function processRegistration({ receipt, payload, clock = () => new Date().toISOString() }) {
  const services = createRegistrationServices(clock);
  const principal = principalFor(receipt);
  const actor = domainActor(principal, 'REGISTRATION');
  const results = payload.machines.map((machine, index) => {
    const commandId = `${receipt.commandId}:registration:${index + 1}`;
    const prepared = registrationPayload(machine);
    const envelope = internalEnvelope('REGISTRATION', prepared.payload, commandId, clock());
    const normalized = normalizedInput(envelope, principal);
    const result = services.registration.createRegistration({ actor, commandId, input: normalized });
    return {
      commandId,
      commandType: 'CREATE_REGISTRATION',
      outcome: result.submissionOutcome,
      targetReference: result.registration.data.registrationId,
      record: result.registration,
      productGid: prepared.resolved.productGid,
      variantGid: prepared.resolved.variantGid,
      machineVersion: prepared.resolved.productVersion,
      events: auditFor(services.privateRecords, result.registration.recordId),
    };
  });
  return { targetType: 'REGISTRATION', results };
}

function processSupport({ receipt, payload, deferNotifications = false, clock = () => new Date().toISOString() }) {
  const services = createSupportServices(clock, deferNotifications);
  const principal = principalFor(receipt);
  const actor = domainActor(principal, 'SUPPORT');
  const resolved = payload.machineKey ? resolveMachineReference(payload.machineKey) : null;
  const commandId = `${receipt.commandId}:support`;
  const hazardDisclosure = payload.safetyConcern === 'YES'
    ? 'REPORTED'
    : payload.safetyConcern === 'NO'
      ? 'NOT_REPORTED'
      : 'UNSURE';
  const envelope = internalEnvelope('SUPPORT', {
    category: payload.category,
    ...(resolved ? {
      productGid: resolved.productGid,
      variantGid: resolved.variantGid,
      productVersion: resolved.productVersion,
    } : {}),
    issueSummary: 'SYNTHETIC_PRIVATE_INTAKE_NARRATIVE_RECORDED',
    evidenceRefs: ['synthetic:private-intake:NARRATIVE_REFERENCE'],
    hazardDisclosure,
    ...(hazardDisclosure === 'REPORTED' ? { hazardEvidenceRef: 'synthetic:hazard:PRIVATE_INTAKE_RECORDED' } : {}),
  }, commandId, clock());
  const normalized = normalizedInput(envelope, principal);
  const result = services.supportIntake.createCase({ actor, commandId, input: normalized });
  if (deferNotifications && hazardDisclosure === 'NOT_REPORTED') {
    services.supportIntake.createAcknowledgement({
      actor: { ...SYSTEM_ACTOR, permissions: [...SYSTEM_ACTOR.permissions, 'SUPPORT_ACKNOWLEDGE'] },
      commandId: commandId + ':intake-acknowledgement',
      caseReference: result.case.data.syntheticFacts.supportIntake.caseReference, expectedVersion: result.case.version,
    });
    result.case = services.privateRecords.requireRecord(result.case.recordId);
  }
  return {
    targetType: 'SUPPORT_CASE',
    results: [{
      commandId,
      commandType: 'CREATE_SUPPORT_CASE',
      outcome: result.intakeOutcome,
      targetReference: result.case.data.syntheticFacts.supportIntake.caseReference,
      record: result.case,
      safetyDisposition: result.intakeOutcome === 'SAFETY_HOLD'
        ? 'PRIVATE_SAFETY_HOLD'
        : result.intakeOutcome === 'SAFETY_REVIEW_REQUIRED'
          ? 'PRIVATE_SAFETY_REVIEW_REQUIRED'
          : 'NO_HAZARD_REPORTED',
      events: auditFor(services.privateRecords, result.case.recordId),
      ...(deferNotifications ? { notifications: [...services.notifications.notifications.values()] } : {}),
    }],
  };
}

function processGovernedSubmission(input) {
  return input.payload.kind === 'REGISTRATION' ? processRegistration(input) : processSupport(input);
}

function assignRoutedIntakeCase(item, owner, evidence, clock) {
  const services = createSupportServices(clock);
  const actor = { actorId: 'STAFF_ROUTING_SYSTEM', permissions: [
    'SUPPORT_CASE_ASSIGN_OWNER', 'PRIVATE_RECORD_READ', 'PRIVATE_RECORD_UPDATE',
  ] };
  services.privateRecords.records.set(item.record.recordId, item.record);
  services.safety.assignCaseOwner({
    actor, commandId: item.commandId + ':initial-assignment', caseRecordId: item.record.recordId,
    expectedVersion: item.record.version, ownerReference: owner, assignmentEvidenceReference: evidence,
  });
  item.record = services.privateRecords.requireRecord(item.record.recordId);
  item.events.push(...auditFor(services.privateRecords, item.record.recordId).filter(({ eventType }) => eventType === 'SUPPORT_CASE_OWNER_ASSIGNED'));
}

module.exports = {
  ACTIVE_MACHINE_ENTRIES,
  POLICY_VERSION,
  listActiveMachineOptions,
  processGovernedSubmission,
  assignRoutedIntakeCase,
  resolveMachine,
};
