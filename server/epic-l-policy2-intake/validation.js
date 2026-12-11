'use strict';

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MACHINE_STATES = new Set(['UNKNOWN', 'DECLARED_DATE', 'NOT_STARTED']);
const SAFETY_ANSWERS = new Set(['YES', 'NO', 'UNSURE']);

class IntakeValidationError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'IntakeValidationError';
    this.code = code;
    this.status = status;
  }
}

function rejectUnknownKeys(value, allowed, label) {
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length) throw new IntakeValidationError('UNKNOWN_FIELD', `${label} contains unsupported fields`);
}

function requiredString(value, code, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw new IntakeValidationError(code, `${label} is required`);
  if (value.length > max) throw new IntakeValidationError('FIELD_TOO_LONG', `${label} is too long`);
  return value.trim();
}

function optionalString(value, label, max) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new IntakeValidationError('INVALID_FIELD', `${label} is invalid`);
  if (value.length > max) throw new IntakeValidationError('FIELD_TOO_LONG', `${label} is too long`);
  return value.trim() || null;
}

function validateContact(contact) {
  if (!contact || typeof contact !== 'object' || Array.isArray(contact)) {
    throw new IntakeValidationError('CONTACT_REQUIRED', 'Contact information is required');
  }
  rejectUnknownKeys(contact, new Set(['email', 'phone']), 'Contact information');
  const email = requiredString(contact.email, 'EMAIL_REQUIRED', 'Email', 254).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new IntakeValidationError('INVALID_EMAIL', 'Enter a valid email address');
  const phone = optionalString(contact.phone, 'Phone', 40);
  return { email, phone };
}

function validateCommon(body, expectedKind) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new IntakeValidationError('INVALID_REQUEST', 'The request must be a JSON object');
  }
  if (body.schemaVersion !== '1.0.0') throw new IntakeValidationError('UNSUPPORTED_SCHEMA', 'The submission version is not supported');
  if (body.kind !== expectedKind) throw new IntakeValidationError('SUBMISSION_KIND_MISMATCH', 'The submission type does not match this endpoint');
  const idempotencyKey = requiredString(body.idempotencyKey, 'IDEMPOTENCY_KEY_REQUIRED', 'Submission key', 128);
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) throw new IntakeValidationError('INVALID_IDEMPOTENCY_KEY', 'The submission key is invalid');
  const turnstileToken = requiredString(body.turnstileToken, 'TURNSTILE_TOKEN_REQUIRED', 'Verification token', 2048);
  return { idempotencyKey, turnstileToken, contact: validateContact(body.contact) };
}

function validateMachine(machine) {
  if (!machine || typeof machine !== 'object' || Array.isArray(machine)) {
    throw new IntakeValidationError('INVALID_MACHINE', 'Each machine entry must be an object');
  }
  rejectUnknownKeys(machine, new Set(['machineKey', 'firstUseState', 'firstUseDate', 'physicalSerial']), 'Machine entry');
  const machineKey = requiredString(machine.machineKey, 'MACHINE_REQUIRED', 'Machine', 160);
  const firstUseState = machine.firstUseState || 'UNKNOWN';
  if (!MACHINE_STATES.has(firstUseState)) throw new IntakeValidationError('INVALID_FIRST_USE_STATE', 'First-use information is invalid');
  const firstUseDate = optionalString(machine.firstUseDate, 'First-use date', 10);
  if (firstUseState === 'DECLARED_DATE' && !/^\d{4}-\d{2}-\d{2}$/.test(firstUseDate || '')) {
    throw new IntakeValidationError('FIRST_USE_DATE_REQUIRED', 'Enter a valid first-use date');
  }
  if (firstUseState !== 'DECLARED_DATE' && firstUseDate) {
    throw new IntakeValidationError('UNEXPECTED_FIRST_USE_DATE', 'A first-use date is only valid with a declared date');
  }
  return {
    machineKey,
    firstUseState,
    ...(firstUseDate ? { firstUseDate } : {}),
    ...(optionalString(machine.physicalSerial, 'Physical serial value', 120) ? { physicalSerial: machine.physicalSerial.trim() } : {}),
  };
}

function validateRegistration(body, maximumMachines = 5, {extendedSynthetic=false}={}) {
  if (body?.schemaVersion === '1.1.0') {
    if (!extendedSynthetic) throw new IntakeValidationError('UNSUPPORTED_SCHEMA', 'The submission version is not supported');
    return validateExtendedRegistration(body, maximumMachines);
  }
  rejectUnknownKeys(body, new Set(['schemaVersion', 'kind', 'idempotencyKey', 'contact', 'machines', 'turnstileToken']), 'Registration');
  const common = validateCommon(body, 'REGISTRATION');
  if (!Number.isInteger(maximumMachines) || maximumMachines < 1 || maximumMachines > 25) {
    throw new IntakeValidationError('MACHINE_LIMIT_CONFIGURATION_INVALID', 'Registration is temporarily unavailable', 503);
  }
  const exceedsConfiguredLimit = Array.isArray(body.machines) && body.machines.length > maximumMachines;
  const exceedsHistoricalDefault = maximumMachines === 5 && Array.isArray(body.machines) && body.machines.length > 5;
  if (!Array.isArray(body.machines) || body.machines.length < 1 || exceedsConfiguredLimit || exceedsHistoricalDefault) {
    throw new IntakeValidationError('MACHINE_COUNT_INVALID', `Add between one and ${maximumMachines} machines. Additional machines can be sent in another registration.`);
  }
  return {
    schemaVersion: '1.0.0', kind: 'REGISTRATION', idempotencyKey: common.idempotencyKey,
    contact: common.contact, machines: body.machines.map(validateMachine), turnstileToken: common.turnstileToken,
  };
}

// Local F2 extension: declarations only, never accepted evidence or ownership authority.
function validateExtendedRegistration(body, maximumMachines) {
  rejectUnknownKeys(body,new Set(['schemaVersion','kind','idempotencyKey','contact','machines','turnstileToken']),'Registration');
  const common=validateCommon({...body,schemaVersion:'1.0.0'},'REGISTRATION');
  if(common.contact.email!=='synthetic@example.invalid'||common.contact.phone)throw new IntakeValidationError('SYNTHETIC_DATA_REQUIRED','Use supplied example information');
  if(!Number.isInteger(maximumMachines)||maximumMachines<1||maximumMachines>25||!Array.isArray(body.machines)||body.machines.length<1||body.machines.length>maximumMachines)throw new IntakeValidationError('MACHINE_COUNT_INVALID','Choose an available number of machines');
  const paths=new Set(['NEW_REGISTRATION','PRIOR_PURCHASE_EXCEPTION','PRIOR_REGISTRATION_EXCEPTION']);
  const machines=body.machines.map(machine=>{
    if(!machine||typeof machine!=='object'||Array.isArray(machine))throw new IntakeValidationError('INVALID_MACHINE','Each machine entry must be an object');
    rejectUnknownKeys(machine,new Set(['machineKey','firstUseState','firstUseDate','registrationPath','purchaseEvidenceChoice','priorRegistrationChoice']),'Machine entry');
    const {registrationPath,purchaseEvidenceChoice,priorRegistrationChoice,...base}=machine;
    const validated=validateMachine(base);
    if(validated.firstUseDate){
      const date=new Date(validated.firstUseDate+'T00:00:00.000Z');
      if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==validated.firstUseDate||validated.firstUseDate>new Date().toISOString().slice(0,10))throw new IntakeValidationError('INVALID_FIRST_USE_DATE','Choose a valid date that is not in the future');
    }
    if(!paths.has(registrationPath)||!['AVAILABLE_SAMPLE','UNAVAILABLE'].includes(purchaseEvidenceChoice)||!['AVAILABLE_SAMPLE','UNAVAILABLE','NOT_APPLICABLE'].includes(priorRegistrationChoice)||
      (registrationPath==='PRIOR_REGISTRATION_EXCEPTION'?priorRegistrationChoice==='NOT_APPLICABLE':priorRegistrationChoice!=='NOT_APPLICABLE'))throw new IntakeValidationError('INVALID_REGISTRATION_DECLARATION','Review the registration and evidence choices');
    return {...validated,registrationPath,purchaseEvidenceChoice,priorRegistrationChoice};
  });
  return {schemaVersion:'1.1.0',kind:'REGISTRATION',idempotencyKey:common.idempotencyKey,contact:common.contact,machines,turnstileToken:common.turnstileToken};
}

function validateSupport(body, categories) {
  rejectUnknownKeys(body, new Set(['schemaVersion', 'kind', 'idempotencyKey', 'contact', 'machineKey', 'category', 'summary', 'safetyConcern', 'turnstileToken']), 'Support request');
  const common = validateCommon(body, 'SUPPORT');
  const category = requiredString(body.category, 'CATEGORY_REQUIRED', 'Support topic', 80);
  if (!categories.has(category)) throw new IntakeValidationError('INVALID_CATEGORY', 'Select an available support topic');
  const summary = requiredString(body.summary, 'SUMMARY_REQUIRED', 'Description', 4000);
  const safetyConcern = body.safetyConcern || 'UNSURE';
  if (!SAFETY_ANSWERS.has(safetyConcern)) throw new IntakeValidationError('INVALID_SAFETY_ANSWER', 'Select a safety answer');
  return {
    schemaVersion: '1.0.0', kind: 'SUPPORT', idempotencyKey: common.idempotencyKey,
    contact: common.contact,
    ...(optionalString(body.machineKey, 'Machine', 160) ? { machineKey: body.machineKey.trim() } : {}),
    category, summary, safetyConcern, turnstileToken: common.turnstileToken,
  };
}

module.exports = { IntakeValidationError, validateRegistration, validateSupport };
