// All paths, test names, selectors and dependencies come from the accepted storefront.
// A diff assigns review work. It never chooses new API behavior or an endpoint.
import {isDeepStrictEqual as equal} from 'node:util';
import proposal from '../../../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

const test = (suite, name) => ({file:'scripts/test-epic-l-policy2-' + suite + '.mjs', name});
const tests = {
  wire:test('b12a', 'B12A same-site transport, private custody and guest authority'),
  denial:test('b12a6', 'standalone client rejects extended rotation, stale results and untrusted disclosures'),
  journey:test('b12a6', 'native Trade panels through the local synthetic gateway only'),
  loading:test('b12a7', 'Trade loads only the selected form and defers evidence through consent and entry'),
  inactive:test('storefront', 'inactive hosts, mismatched template and governed destinations'),
  trade:test('storefront', 'Trade page and section rendering through F6 acceptance'),
  registration:test('b11f2', 'customer registration review, lost receipt response and exact retry through actual D1'),
  support:test('b11f3', 'customer support, immediate precaution, exact retry and warranty routing in actual local D1'),
  evidence:test('b11f4', 'customer exact receipt/target custody, lost write response, cross-session denial and optional evidence'),
  status:test('b11f5', 'F5 receipt status and independently delivered synthetic recovery proof'),
};
const client = (name, area) => ({source:'scripts/lib/epic-l-policy2/trade-client/' + name + '.js',
  rebuild:'assets/rhino-customer-' + name + '.js', area});
const snippet = name => 'snippets/rhino-customer-' + name + '.liquid';
const guest = ['snippets/rhino-service-panel.liquid', 'sections/rhino-service-task.liquid', 'locales/en.default.json'];
const intake = client('intake', 'rhinoIntake / send / retry lock');
const registration = client('registration', 'populate / capture / message');
const support = client('support', 'populate / capture / safety and warranty message');
const status = action => client('status', 'post / ' + action);
const evidence = action => client('evidence', 'request / ' + action);

function target(gateway, components, markup, checks, verify) {
  return {components:[client('gateway', gateway), ...components], markup,
    acceptance:['wire','journey',...checks].map(key => tests[key]), verify};
}

const targets = {
  bootstrap:target('establish / consent / wire', [], guest, ['denial','loading','inactive'],
    'No activity before consent, closed bootstrap projection, expiry and original deadline on rebootstrap.'),
  revoke:target('end click / clear / wire', [], guest, ['denial'],
    'Clear tabs, abort pending work and distinguish confirmed termination from a denied or lost revoke.'),
  catalog:target('request / validate catalog', [client('intake','loadCatalog'), registration, support],
    [snippet('registration'), snippet('support')], ['loading','trade','registration','support'],
    'Catalog uniqueness and bounds, retry and optional model on support.'),
  registration:target('request / validate receipt', [intake, registration], [snippet('registration')],
    ['trade','registration'], 'Multiple targets, correction, exact snapshot and fresh attempt proof on concurrent retry.'),
  support:target('request / validate receipt', [intake, support], [snippet('support')],
    ['loading','trade','support'], 'Safety and uncertain answers, warranty inquiry and retry without a duplicate case.'),
  read:target('request / validate receipt', [status('show')], [snippet('status')],
    ['denial','trade','status'], 'Exact reference, foreign denial and suppression of extra staff fields.'),
  begin:target('request / validate challenge', [status('begin click')], [snippet('status'), 'locales/en.default.json'],
    ['denial','trade','status'], 'Generic challenge, delivery bounds, repeat and unknown reference.'),
  verify:target('request / rotation / establish', [status('verifyForm submit / show')], [snippet('status'), ...guest],
    ['denial','trade','status','evidence'], 'Single use, old generation denial, fixed deadline and status-only access.'),
  options:target('request / validate targets', [evidence('reset / updatePurpose')], [snippet('evidence')],
    ['trade','evidence','status'], 'Only initiating targets and purposes, no authority via recovery.'),
  reserve:target('request / validate group', [evidence('submitted snapshot / reservation')], [snippet('evidence')],
    ['trade','evidence'], 'Same target and manifest on renewal, changed target and expired group denied.'),
  sample:target('sample allowlist / request', [evidence('sample bytes')], [snippet('evidence')],
    ['trade','evidence'], 'Generated examples only, pinned bytes and no file chooser.'),
  upload:target('request / upload path / validate quarantine', [evidence('slot PUT / retry')], [snippet('evidence')],
    ['trade','evidence'], 'Lost acknowledgement, one quarantined object per slot, no admission or public retrieval.')
};

const authenticated = proposal.routes.map(r => r.id).filter(id => id !== 'bootstrap');
const limits = {
  bootstrapPerMinutePerSource:['bootstrap'], attemptsPerMinutePerSession:authenticated,
  sessionCapacity:['bootstrap'], beginPerSession:['begin'], deliveryPerReceiptPer600s:['begin'],
  verificationAttempts:['verify'], challengeSeconds:['begin','verify'], grantSeconds:['verify','read'],
  reservationSeconds:['reserve','upload'], renewals:['reserve','upload']
};
const definitions = proposal.schemas.definitions;
const extra = (value, base) => Object.keys(value ?? {}).some(k => !Object.hasOwn(base, k));

// Follow only the checked-in local references, including registration -> machine.
function dependencies(route) {
  const refs = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.$ref) include(node.$ref.slice('#/definitions/'.length));
    for (const part of Object.values(node)) walk(part);
  }
  function include(name) {
    if (!Object.hasOwn(definitions, name) || refs.has(name)) return;
    refs.add(name);
    walk(definitions[name]);
  }
  include(route.input);
  include(route.output);
  return [...refs];
}

export function impactReport(spec, scenarios) {
  const changedLimits = Object.keys(limits).filter(key => !equal(proposal.limits[key], spec.limits?.[key]));
  const manual = [];
  if (extra(spec, proposal)) manual.push('unknown envelope field');
  if (spec.routes.some(r => !Object.hasOwn(targets, r.id))) manual.push('unmapped route');
  if (extra(spec.limits, limits)) manual.push('unmapped limit');
  if (extra(spec.schemas, proposal.schemas) || extra(spec.schemas?.definitions, definitions) ||
      spec.schemas?.$schema !== proposal.schemas.$schema) manual.push('schema envelope or definitions');
  if (spec.status !== proposal.status) manual.push('proposal status');
  const versionChanged = spec.version !== proposal.version;
  const affected = [];
  for (const route of proposal.routes) {
    const id = route.id;
    const next = spec.routes.find(r => r.id === id);
    const reasons = [];
    if (!next) reasons.push('missing route');
    else {
      for (const k of Object.keys(route)) if (!equal(route[k], next[k])) reasons.push('route.' + k);
      if (extra(next, route)) reasons.push('additional route field');
    }
    for (const name of dependencies(route)) {
      if (!equal(definitions[name], spec.schemas?.definitions?.[name])) reasons.push('schema.' + name);
    }
    for (const key of changedLimits) if (limits[key].includes(id)) reasons.push('limits.' + key);
    if (spec.skewSeconds !== proposal.skewSeconds && authenticated.includes(id)) reasons.push('skewSeconds');
    if (spec.sessionSeconds !== proposal.sessionSeconds) reasons.push('sessionSeconds');
    if (['sample','upload','reserve'].includes(id) && !equal(proposal.generatedSha256, spec.generatedSha256))
      reasons.push('generatedSha256');
    if (reasons.length) affected.push({route:id, scenario:scenarios.find(s => s.route === id).scenario,
      reasons, ...targets[id]});
  }
  // Shared header/version review is separate from changes to individual route consumers.
  const transport = versionChanged || affected.length || manual.length
    ? target('wire / X-Rhino-Gateway / active', [], [], ['denial','loading','trade','inactive'],
      'Reconcile the version, cookie and origin boundary, CSRF, nonce, expiry, error redaction and Contact fallback.')
    : null;
  if (!versionChanged && (affected.length || manual.length)) manual.push('drift without a version change');
  return {versionChanged, transport, affected, manual,
    fixtures:transport ? ['scripts/lib/epic-l-policy2/b12a-gateway.mjs',
      'scripts/lib/epic-l-policy2/b12a6-trade.mjs','scripts/lib/epic-l-policy2/storefront-browser.mjs',
      'scripts/lib/epic-l-policy2/f6-acceptance.mjs'] : []};
}
