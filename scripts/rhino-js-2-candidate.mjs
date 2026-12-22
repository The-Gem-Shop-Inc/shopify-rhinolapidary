// Inactive RHINO-JS 2.0.0 design review. No budget file writes or release entry point.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {runStaticValidation} from './validate-brand-performance-budget.js';

const hash=b=>createHash('sha256').update(b).digest('hex');
const gzip=b=>gzipSync(b,{level:9}).length;
const pin=(suffix,sha)=>{
  const bytes=readFileSync('data/epic-l-policy2-b12a13-'+suffix+'.json');
  assert.equal(hash(bytes),sha,'frozen '+suffix);
  return JSON.parse(bytes);
};
const policy=pin('js-policy-proposed','572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310');
const baseline=pin('js-inventory','ff5b0b1f6b588a7371e3e225596a3f867090f2a5b00b3f71e0961fdaefa7cef8');
const routes=pin('routes','d5f3d239e7422bdf4b6d82cc03799ceab040380f919b8c44bae9ffebd2db27fc');
const git=(...args)=>execFileSync('git',args);
assert.equal(policy.active,false);
assert.equal(policy.baseline,baseline.pins.base);
const shared='rhino-storefront.js', evidence='rhino-customer-evidence.js';
const cart=['rhino-quote-draft-client.js','rhino-quote-mode.js'];
const replacements=[evidence,'rhino-customer-gateway.js'];
const customer=n=>n.startsWith('rhino-customer-');
const within=(n,limit,label)=>assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=limit,label+' '+n+' / '+limit);

export function staticComparison(){
  const budget=JSON.parse(readFileSync('data/brand-performance-budget.json'));
  const candidate=structuredClone(budget);
  for(const section of [candidate.static,candidate.globalChrome.static]){
    assert.equal(section.rhinoJsGzipBytes,10240);
    section.rhinoJsGzipBytes=policy.aggregate;
  }
  // Preserve every other assertion, including header/footer. Both use the same measured stream.
  const original=runStaticValidation(budget), proposed=runStaticValidation(candidate);
  return {original,proposed,active:false,hostedQualified:false,release:false};
}

export function selection(label){
  assert.ok(Object.hasOwn(baseline.scenarios,label));
  const next=['successor','combined'].includes(label), kj=['consolidated','combined'].includes(label);
  const order=readdirSync('assets').filter(n=>/^rhino-.*\.js$/i.test(n));
  assert.deepEqual(order,baseline.order,'inventory review required');
  const files={};
  for(const name of order){
    files[name]=next&&replacements.includes(name)?readFileSync('scripts/fixtures/epic-l-policy2-b12a12/'+name):
      kj&&cart.includes(name)?git('show',baseline.pins.kj+':assets/'+name):readFileSync('assets/'+name);
  }
  return {label,files};
}

export function checkInventory({label,files}){
  const {order}=baseline, expected=baseline.scenarios[label];
  assert.deepEqual(Object.keys(files),order,'inventory or order');
  const next=['successor','combined'].includes(label), kj=['consolidated','combined'].includes(label);
  const stream=names=>Buffer.concat(names.map(n=>files[n]));
  const all=stream(order);
  within(gzip(all),policy.aggregate,'aggregate');
  within(gzip(stream(order.filter(customer))),next?policy.groups.successorCustomer:policy.groups.currentCustomer,'customer');
  within(gzip(stream(order.filter(n=>!customer(n)))),kj?policy.groups.consolidatedOther:policy.groups.currentOther,'other');
  const sizes={};
  for(const name of order){
    const alternate=(next&&replacements.includes(name))||(kj&&cart.includes(name));
    // Baseline records original first. Cross-check the complete selected SHA below.
    const digests=Object.keys(baseline.sources[name]);
    const sha=digests[Number(alternate)];
    const ref=baseline.sources[name][sha].gzip;
    const size=sizes[name]=gzip(files[name]);
    within(size,Math.ceil(ref/policy.fileRoundUp)*policy.fileRoundUp,name);
    assert.ok(size<=ref,'positive growth needs separate review '+name);
    assert.equal(hash(files[name]),sha,'source review '+name);
  }
  assert.equal(hash(all),expected.streamSha256);
  within(sizes[shared],policy.shared,'shared');
  within(sizes[shared],10240,'retained B-030 branding');
  return {sizes,next,kj,aggregate:gzip(all)};
}

const placements={shared:[],cart,directory:['rhino-g-catalog.js'],productFit:['rhino-g-fit.js'],
  configuredB08:['rhino-policy2-private-intake.js'],inactive:[],unrelated:[]};
export function checkRoute({sizes,next,kj},route,{initial,afterReview=[],reviewed=false}){
  const service=Object.hasOwn(routes,route);
  assert.ok(service||Object.hasOwn(placements,route),'unreviewed placement');
  const expected=service?routes[route].files:[shared,...placements[route]];
  const complete=initial.concat(afterReview);
  const deferred=policy.deferredEvidence;
  assert.equal(initial.filter(n=>n===evidence).length,deferred.initial,'early evidence');
  within(afterReview.length,deferred.maximumRequests,'deferred count');
  if(afterReview.length){
    assert.ok(reviewed===true&&deferred.only.includes(route),'no deliberate review');
    assert.deepEqual(afterReview,[evidence]);
    within(sizes[evidence],deferred.maximum,'deferred bytes');
  }
  assert.deepEqual(complete.slice().sort(),expected.slice().sort(),'missing, duplicate or unexpected script');
  const rules=policy.customerRouteCaps[route]??policy.customerRouteCaps.unrelated;
  const caps=Array.isArray(rules)?rules:rules[next?'successor':'current'];
  for(const [phase,names] of [initial,complete].entries()){
    const sum=filter=>names.filter(filter).reduce((n,f)=>n+sizes[f],0);
    const total=sum(n=>n.startsWith('rhino-'));
    within(total,policy.maximumRhinoPerRoute,'all Rhino');
    within(sum(customer),caps[phase],'customer route');
    if(service){
      within(total,caps[phase]+policy.shared,'service');
      const native=names.filter(n=>!n.startsWith('rhino-'));
      const bytes=native.reduce((n,f)=>n+gzip(readFileSync('assets/'+f)),0);
      within(bytes,policy.serviceRouteNativeExternal,'Trade external');
      within(bytes,routes[route].first.allLocalExternalJS-routes[route].first.rhino,'native growth review');
    }else{
      const key=route==='cart'&&kj?'consolidatedCart':['inactive','unrelated'].includes(route)?'shared':route;
      within(total,policy.otherRhinoRouteCaps[key],key);
    }
  }
}

export function review(){
  // Fail closed for inline, alternate loading or renamed resources pending owner attribution.
  const theme=['layout','templates','assets','snippets','sections','config'];
  git('diff','--exit-code','--quiet',policy.baseline,'--',...theme);
  assert.equal(git('ls-files','--others','--exclude-standard','--',...theme).length,0);
  const comparison=staticComparison();
  assert.deepEqual(comparison.proposed.violations,[]);
  const aggregates={};
  for(const label of Object.keys(baseline.scenarios)){
    const inv=checkInventory(selection(label));
    aggregates[label]=inv.aggregate;
    for(const [route,{files}] of Object.entries(routes)){
      checkRoute(inv,route,{initial:files.filter(n=>n!==evidence),afterReview:files.filter(n=>n===evidence),
        reviewed:policy.deferredEvidence.only.includes(route)});
    }
    for(const [route,files] of Object.entries(placements))checkRoute(inv,route,{initial:[shared,...files]});
  }
  assert.equal(comparison.proposed.details.rhinoJsGzipBytes,aggregates.current);
  return {aggregates,routeBasis:'manifest only',active:false,hostedQualified:false,release:false};
}
