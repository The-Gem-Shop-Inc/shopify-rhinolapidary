// Ratified RHINO-JS 2.0.0. The signed-off proposal remains byte-identical, including its historical status.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const read=relative=>readFileSync(root+relative);

const hash=b=>createHash('sha256').update(b).digest('hex');
const gzip=b=>gzipSync(b,{level:9}).length;
const pin=(suffix,sha)=>{
  const bytes=read('data/epic-l-policy2-b12a13-'+suffix+'.json');
  assert.equal(hash(bytes),sha,'frozen '+suffix);
  return JSON.parse(bytes);
};
const approved='572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310';
const policy=pin('js-policy-proposed',approved);
const baseline=pin('js-inventory','ff5b0b1f6b588a7371e3e225596a3f867090f2a5b00b3f71e0961fdaefa7cef8');
const routes=pin('routes','d5f3d239e7422bdf4b6d82cc03799ceab040380f919b8c44bae9ffebd2db27fc');
const git=(...args)=>execFileSync('git',args,{cwd:root});
assert.equal(policy.version,'2.0.0');
assert.equal(policy.baseline,baseline.pins.base);
const shared='rhino-storefront.js', evidence='rhino-customer-evidence.js';
const cart=['rhino-quote-draft-client.js','rhino-quote-mode.js'];
const replacements=[evidence,'rhino-customer-gateway.js'];
const customer=n=>n.startsWith('rhino-customer-');
const within=(n,limit,label)=>assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=limit,label+' '+n+' / '+limit);

export function selection(label){
  assert.ok(Object.hasOwn(baseline.scenarios,label));
  const next=['successor','combined'].includes(label), kj=['consolidated','combined'].includes(label);
  const order=readdirSync(root+'assets').filter(n=>/^rhino-.*\.js$/i.test(n));
  assert.deepEqual(order,baseline.order,'inventory review required');
  const files={};
  for(const name of order){
    files[name]=next&&replacements.includes(name)?read('scripts/fixtures/epic-l-policy2-b12a12/'+name):
      kj&&cart.includes(name)?git('show',baseline.pins.kj+':assets/'+name):read('assets/'+name);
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
  return {sizes,next,kj,aggregate:gzip(all),customerStream:gzip(stream(order.filter(customer))),
    otherStream:gzip(stream(order.filter(n=>!customer(n))))};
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
  const totals=[];
  for(const [phase,names] of [initial,complete].entries()){
    const sum=filter=>names.filter(filter).reduce((n,f)=>n+sizes[f],0);
    const total=sum(n=>n.startsWith('rhino-'));
    totals.push(total);
    within(total,policy.maximumRhinoPerRoute,'all Rhino');
    within(sum(customer),caps[phase],'customer route');
    if(service){
      within(total,caps[phase]+policy.shared,'service');
      const native=names.filter(n=>!n.startsWith('rhino-'));
      const bytes=native.reduce((n,f)=>n+gzip(read('assets/'+f)),0);
      within(bytes,policy.serviceRouteNativeExternal,'Trade external');
      within(bytes,routes[route].first.allLocalExternalJS-routes[route].first.rhino,'native growth review');
    }else{
      const key=route==='cart'&&kj?'consolidatedCart':['inactive','unrelated'].includes(route)?'shared':route;
      within(total,policy.otherRhinoRouteCaps[key],key);
    }
  }
  return totals;
}

// Keep the normal validator usable in shallow checkouts. Only offline comparison needs K/J objects.
export function evaluate(label){
  const inv=checkInventory(selection(label));
  const models={};
  for(const [route,{files}] of Object.entries(routes)){
    models[route]=checkRoute(inv,route,{initial:files.filter(n=>n!==evidence),afterReview:files.filter(n=>n===evidence),
      reviewed:policy.deferredEvidence.only.includes(route)});
  }
  for(const [route,files] of Object.entries(placements)){
    models[route]=checkRoute(inv,route,{initial:[shared,...files]});
  }
  return {...inv,models};
}

// Freeze loading surfaces, including inline scripts and alternate names, without freezing unrelated CSS or copy.
export function loadingDigest(){
  const dependencies=[];
  const loaders=/<script\b[^>]*>[\s\S]*?<\/script\s*>|{%-?\s*javascript\b[\s\S]*?endjavascript\s*-?%}|<link\b[^>]*\b(?:modulepreload|preload|prefetch)\b[^>]*>|[^\n]*(?:\.m?js\b|script_tag|rhino-service-(?:task|panel)|rhino-(?:g-catalog-directory|policy2-private-intake|g-product-detail)|main-cart-footer|on(?:load|error|click)\s*=)[^\n]*/gi;
  for(const folder of ['assets','layout','sections','snippets','templates','config']){
    for(const file of readdirSync(root+folder,{recursive:true}).map(f=>f.replaceAll('\\','/')).sort()){
      const path=folder+'/'+file;
      if(/\.(?:[cm]?js|wasm)(?:\.liquid)?$/i.test(file)){
        dependencies.push([path,hash(read(path))]);
      }else if(/\.(liquid|json|html)$/i.test(file)){
        const text=read(path).toString().replaceAll('\r\n','\n');
        const fragments=text.match(loaders);
        if(fragments)dependencies.push([path,hash(JSON.stringify(fragments))]);
      }
    }
  }
  return hash(JSON.stringify(dependencies));
}

export function validatePolicy(budget,aggregate){
  assert.deepEqual(budget.rhinoJs,{version:policy.version,status:'APPROVED',
    policy:'epic-l-policy2-b12a13-js-policy-proposed.json',sha256:approved,
    maximumRhinoPerRoute:policy.maximumRhinoPerRoute},'approval binding');
  for(const section of [budget.static,budget.globalChrome.static]){
    assert.equal(section.rhinoJsGzipBytes,policy.aggregate,'aggregate policy drift');
  }
  const current=evaluate('current');
  assert.equal(current.aggregate,aggregate,'inconsistent inventory');
  assert.equal(loadingDigest(),'0d11c0202613e39da55eecab75f403a127781e7db72c81ff4f5955d1ae4f49a2','script dependencies changed, owner review required');
  return {version:policy.version,sha256:approved,aggregateLimit:policy.aggregate,maximumRoute:policy.maximumRhinoPerRoute,
    ...current,routeBasis:'cold file model',browserEvidenceRequired:true,hostedEvidenceRequired:policy.requiresHostedEvidence,
    hostedQualified:false,releaseAuthorized:false};
}

// Hosted page-load samples precede deliberate interaction. Service panels remain inactive outside the lab.
// Use repository gzip for attributable Rhino files. Network transfer budgets are checked separately.
export function checkHostedInitial(resources,path){
  const scripts=resources.map(r=>({r,name:decodeURIComponent(new URL(r.url).pathname.split('/').at(-1))}))
    .filter(({name})=>/^rhino-.*\.js$/i.test(name));
  assert.ok(scripts.every(({r})=>!r.failed&&r.completed===true&&!r.redirected&&r.status===200),'failed or redirected Rhino script');
  const names=scripts.map(s=>s.name);
  assert.ok(!names.some(customer),'inactive or unrelated customer load');
  const isCart=/^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?cart\/?$/.test(path);
  const matched=Object.entries(placements).find(([key,files])=>{
    if((key==='cart')!==isCart)return false;
    return [shared,...files].sort().join('|')===names.slice().sort().join('|');
  });
  assert.ok(matched,'unknown, duplicate or combined placement requires review');
  const [bytes]=checkRoute(checkInventory(selection('current')),matched[0],{initial:names});
  return {placement:matched[0],bytes};
}

// Inspect only already-downloaded recognized public JS. Never refetch a resource or retain payloads.
export async function verifyHostedScripts(resources,path,readBody){
  const initial=checkHostedInitial(resources,path);
  for(const r of resources){
    const name=decodeURIComponent(new URL(r.url).pathname.split('/').at(-1));
    if(!baseline.order.includes(name))continue;
    const bytes=await readBody(r);
    assert.ok(read('assets/'+name).equals(bytes),'unverified Rhino asset '+name);
  }
  return initial;
}
