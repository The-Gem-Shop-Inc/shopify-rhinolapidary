// Offline review only. Accept bytes from the reviewers, never a URL, adapter or executable schema.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {impactReport} from './b12a8-impact.mjs';
import proposal from '../../../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

const pending = Object.freeze({
  connected:false, hosted:false, consentRecording:'UNRESOLVED', decision:'AWAIT_MUTUAL_REVIEW'
});
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const cases = {
  bootstrap:'consent-before-bootstrap', revoke:'family-revoke-during-commit',
  catalog:'consented-catalog', registration:'immutable-concurrent-retry', support:'safety-and-warranty',
  read:'foreign-receipt-denied', begin:'generic-bounded-delivery', verify:'rotate-at-original-deadline',
  options:'status-only-denied', reserve:'immutable-renewal', sample:'generated-digest', upload:'interrupted-quarantine'
};

export function prepareSuccessor(input) {
  if (!input) return {...pending, candidate:false};
  const {storefrontRevision, backendRevision, bytes, sha256} = input;
  if (!revision(storefrontRevision) || !revision(backendRevision) || !Buffer.isBuffer(bytes) ||
      bytes.length > 1024 * 1024 || createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw Error('Unpinned contract input');
  }
  let spec;
  try {
    spec = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
  } catch {
    throw Error('Unreadable contract');
  }
  if (typeof spec?.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(spec.version) ||
      spec.profile !== proposal.profile || spec.authorizedForRelease !== false ||
      spec.readinessBlockersRemaining !== 8 || !Array.isArray(spec.routes) ||
      spec.routes.some(r => typeof r?.id !== 'string') ||
      new Set(spec.routes.map(r => r.id)).size !== spec.routes.length) {
    throw Error('Unsupported review profile');
  }

  // Compare data only. Never compile candidate regexes, resolve schema references,
  // log supplied values or pass a candidate into the browser or gateway.
  const scenarios = proposal.routes.map(route => {
    const candidate = spec.routes.find(r => r.id === route.id);
    return {route:route.id, scenario:cases[route.id], comparison:!candidate ? 'missing'
      : isDeepStrictEqual(route, candidate) ? 'unchanged' : 'changed'};
  });
  const changed = Object.keys(proposal).filter(k => k !== 'routes' && !isDeepStrictEqual(proposal[k], spec[k]));
  return {...pending, candidate:true, storefrontRevision, backendRevision, sha256,
    version:spec.version, sameVersion:spec.version === proposal.version, scenarios, changed,
    impact:impactReport(spec, scenarios),
    extraFields:Object.keys(spec).filter(k => !Object.hasOwn(proposal, k)).length,
    extraRoutes:spec.routes.filter(r => !proposal.routes.some(p => p.id === r.id)).length};
}

// R4 adapter seam. Match observed wire envelopes against the checked-in
// methods and templates. Never retain a path, identifier, header or body.
export function compareObservedRoutes(plan) {
  const observations = new Map();
  let unknown = 0;
  return {
    observe(method, path) {
      const route = proposal.routes.find(r => r.method === method && new RegExp(r.pathPattern).test(path));
      if (!route) {
        unknown++;
        return;
      }
      observations.set(route.id, (observations.get(route.id) ?? 0) + 1);
    },
    summary() {
      return {...pending, unknown, observed: Object.fromEntries(observations),
        review:plan.impact.affected.filter(s => observations.has(s.route)).map(s => s.route),
        affected: plan.scenarios.filter(s => s.comparison !== 'unchanged' && observations.has(s.route))
          .map(s => s.scenario)};
    }
  };
}
