import Ajv from 'ajv/dist/2020.js';
import schema from '../../schemas/epic-l-policy2-b11a-retention.schema.json' with { type: 'json' };
import policy from '../../data/epic-l-policy2-b11a-retention.json' with { type: 'json' };

export const validPolicy = new Ajv().compile(schema);
export const revision = policy.revision;
const clocks = ['created','lastActivity','closed','superseded'];

function canonical(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString() === value ? date : null;
}

function anniversary(date, years) {
  const result = new Date(date);
  const month = result.getUTCMonth();
  result.setUTCFullYear(result.getUTCFullYear() + years);
  if (result.getUTCMonth() !== month) result.setUTCDate(0);
  return result.toISOString();
}

export function evaluateRetention({ dataClass, policyRevision, asOf, dates = {}, state, holds, workspace, recordHasCase = false,
  safetyUnresolved = false, warrantyDisputed = false }) {
  const result = (status, nextAction, blockers, date = null, started = false) => ({ status, nextAction, blockers,
    eligibilityDate: date, clockStarted: started, approvalRequired: true, dispositionPermitted: false });
  const rule = Object.hasOwn(policy.rules, dataClass) && policy.rules[dataClass];
  if (workspace !== 'LOCAL_SYNTHETIC' || policyRevision !== revision || !rule || !validPolicy(policy)) {
    return result('blocked', 'verify_policy', ['POLICY_OR_WORKSPACE_UNVERIFIED']);
  }
  const now = canonical(asOf);
  const created = canonical(dates?.created);
  if (!now || !created || created > now || clocks.some((key) => dates[key] != null &&
    (!canonical(dates[key]) || canonical(dates[key]) < created || canonical(dates[key]) > now)) || !Array.isArray(holds) ||
    (recordHasCase && !['CLOSED','OPEN','SAFETY_HOLD'].includes(state)) || (state === 'OPEN' && dates.closed != null)) {
    return result('blocked', 'verify_record_dates', ['INCOMPLETE_OR_INCONSISTENT_RECORD']);
  }
  const blockers = holds.map(({ kind }) => kind);
  if (recordHasCase && state !== 'CLOSED') blockers.push('OPEN_SUPPORT');
  if (safetyUnresolved || state === 'SAFETY_HOLD') blockers.push('SERIOUS_SAFETY');
  if (warrantyDisputed) blockers.push('WARRANTY_DISPUTE');
  const anchor = canonical(dates[rule.clock]);
  const eligibleAt = rule.years !== null && anchor ? anniversary(anchor, rule.years) : null;
  if (eligibleAt && !canonical(eligibleAt)) return result('blocked','verify_record_dates',['CLOCK_OUTSIDE_SUPPORTED_RANGE']);
  if (blockers.length) return result('preserved', 'review_holds', [...new Set(blockers)].sort(), eligibleAt, !!anchor);
  if (rule.years === null) return result('blocked', 'confirm_retention_rule', ['DURATION_UNAPPROVED'], null, !!anchor);
  if (!anchor) return result('waiting', 'verify_clock_event', ['CLOCK_NOT_STARTED']);
  if (asOf < eligibleAt) return result('waiting', 'retain', [], eligibleAt, true);
  return result('eligible_for_review', rule.action, [], eligibleAt, true);
}

// Classification comes from the event contract. New private material stays separate from the general audit projection.
export function projectAudit({ eventId, eventType, occurredAt, reference }) {
  const known = ['HOLD_PLACED','HOLD_RELEASED','REQUEST_CREATED','REQUEST_STEP','EXPORT_PLANNED'];
  if (!known.includes(eventType) || !canonical(occurredAt) || ![eventId, reference].every((id) => /^[a-zA-Z0-9_-]{8,100}$/.test(id))) {
    throw new Error('Invalid lifecycle audit projection');
  }
  return { eventId, eventType, occurredAt, reference };
}
