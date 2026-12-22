// RHINO-JS 2.0.0 ratification checks. K/J inventory replay needs the separate local Git objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runStaticValidation,createNetworkRecorder} from './validate-brand-performance-budget.js';
import {evaluate,selection,checkInventory,checkRoute,validatePolicy,checkHostedInitial,verifyHostedScripts} from './lib/rhino-js-2.mjs';
import routes from '../data/epic-l-policy2-b12a13-routes.json' with {type:'json'};
import budget from '../data/brand-performance-budget.json' with {type:'json'};

test('approved transition is exact, historical bytes and both independent assertions are retained',()=>{
  const old=readFileSync('data/brand-performance-budget-v1.json');
  assert.equal(createHash('sha256').update(old).digest('hex'),'6fc5f3faedee086f3429f85de3f46a17d87b981e3bd368a12a14339c51d0eb76');
  const historical=JSON.parse(old);
  const result=runStaticValidation(budget);
  assert.deepEqual(result.violations,[]);
  assert.equal(result.details.rhinoJsGzipBytes,18535);
  assert.equal(result.details.globalChrome.details.rhinoJsGzipBytes,18535);
  assert.equal(result.details.rhinoJsPolicy.hostedQualified,false);
  assert.equal(result.details.rhinoJsPolicy.hostedEvidenceRequired,true);
  const prior=runStaticValidation(historical);
  assert.ok(prior.violations.some(v=>v.includes('Rhino JavaScript')));
  assert.ok(prior.violations.some(v=>v.includes('global chrome: rhinoJsGzipBytes')));
  for(const mutate of [
    b=>b.static.rhinoJsGzipBytes++, b=>b.globalChrome.static.rhinoJsGzipBytes++,
    b=>b.rhinoJs.maximumRhinoPerRoute++, b=>b.rhinoJs.sha256='0'.repeat(64), b=>b.rhinoJs.status='PENDING'
  ]){
    const invalid=structuredClone(budget);
    mutate(invalid);
    assert.throws(()=>validatePolicy(invalid,18535),assert.AssertionError);
  }
});
test('four independent measurements include both groups and thirteen route models',()=>{
  const results={};
  for(const label of ['current','consolidated','successor','combined']){
    const {aggregate,customerStream,otherStream,models}=evaluate(label);
    assert.equal(Object.keys(models).length,13);
    results[label]=[aggregate,customerStream,otherStream];
  }
  assert.deepEqual(results,{current:[18535,6606,12473],consolidated:[17702,6606,11791],
    successor:[19973,8023,12473],combined:[19129,8023,11791]});
  console.table(results);
});
test('hosted initial sample guard rejects customer assets, missing, duplicate and unreviewed combinations',()=>{
  const check=(names,path='/')=>checkHostedInitial(names.map(name=>({status:200,completed:true,url:'https://shop.invalid/assets/'+name+'?v=1'})),path);
  const cart=['rhino-quote-mode.js','rhino-quote-draft-client.js'];
  assert.equal(check([shared,...cart],'/cart').bytes,9359);
  assert.equal(check([shared]).bytes,1649);
  for(const names of [[],[shared,shared],[shared,evidence],[shared,...cart],[shared,'rhino-new.js'],
    [shared,'rhino-customer-gateway.js'],[shared,'rhino-g-fit.js','rhino-g-catalog.js']]){
    assert.throws(()=>check(names),assert.AssertionError);
  }
  assert.throws(()=>checkHostedInitial([{status:404,url:'https://shop.invalid/'+shared}],'/'),assert.AssertionError);
});
test('new, missing, substituted and enlarged files require review',()=>{
  const selected=selection('successor'), name='rhino-customer-evidence.js';
  for(const mutate of [
    f=>delete f[name], f=>f['rhino-extra.js']=Buffer.alloc(0),
    f=>f[name]=selection('current').files[name],
    f=>f[name]=Buffer.concat([f[name],Buffer.from('abc')]),
    f=>f[name]=Buffer.concat([f[name],Buffer.from(Array.from({length:25000},(_,i)=>Math.sin(i*i)*128))])
  ]){
    const files={...selected.files};
    mutate(files);
    assert.throws(()=>checkInventory({...selected,files}),assert.AssertionError);
  }
});
const inv=checkInventory(selection('combined'));
const shared='rhino-storefront.js',evidence='rhino-customer-evidence.js';
const initial=routes['machine-registration'].files.filter(n=>n!==evidence);
const valid={initial,afterReview:[evidence],reviewed:true};
test('early, unreviewed, repeated or missing evidence and cross-route scripts fail',()=>{
  const check=sample=>checkRoute(inv,'machine-registration',sample);
  check(valid);
  for(const sample of [{initial:[...initial,evidence]},{...valid,reviewed:false},{initial},
    {...valid,afterReview:[evidence,evidence]},{...valid,initial:[...initial,shared]}]){
    assert.throws(()=>check(sample),assert.AssertionError);
  }
  for(const route of ['inactive','support','contact','unrelated','request-status','cart','unknown']){
    assert.throws(()=>checkRoute(inv,route,{initial:[shared,evidence]}),assert.AssertionError);
    assert.throws(()=>checkRoute(inv,route,{initial:[shared,'rhino-customer-gateway.js']}),assert.AssertionError);
  }
});
test('route cap, absolute ceiling, evidence and consolidated cart apply independently',()=>{
  const changed=(name,delta)=>({...inv,sizes:{...inv.sizes,[name]:inv.sizes[name]+delta}});
  for(const [file,delta,reason] of [['rhino-customer-intake.js',110,/customer route/],
    [shared,700,/service/],[shared,1700,/all Rhino/],[evidence,35,/deferred bytes/]]){
    assert.throws(()=>checkRoute(changed(file,delta),'machine-registration',valid),reason);
  }
  const cart='rhino-quote-mode.js';
  assert.throws(()=>checkRoute(changed(cart,100),'cart',{initial:[shared,cart,'rhino-quote-draft-client.js']}),/consolidatedCart/);
});

test('hosted controls require measured, complete, matching scripts without redirects',async()=>{
  const sample={url:'https://shop.invalid/assets/'+shared+'?v=1',completed:true,status:200};
  const read=()=>readFileSync('assets/'+shared);
  assert.equal((await verifyHostedScripts([sample],'/',read)).bytes,1649);
  await assert.rejects(verifyHostedScripts([sample],'/',()=>Buffer.from('changed')),/unverified/);
  for(const change of [{completed:false},{failed:true},{redirected:true}]){
    await assert.rejects(verifyHostedScripts([{...sample,...change}],'/',read),assert.AssertionError);
  }
  await assert.rejects(verifyHostedScripts([sample],'/cart',read),assert.AssertionError);
});

// Exercise the recorder on a disconnected native hub. No hosted URL or private operation.
test('Chromium recorder verifies the local shared asset response without a second fetch',async t=>{
  const {tradeHarness,shop}=await import('./lib/epic-l-policy2/b12a6-trade.mjs');
  const {tab}=await tradeHarness(t,async()=>assert.fail('unexpected API traffic'));
  const p=await tab();
  const recorder=await createNetworkRecorder(p.context(),p);
  recorder.start();
  await p.goto(shop+'/pages/support');
  const records=recorder.stop();
  const result=await verifyHostedScripts(records,'/pages/support',recorder.scriptBytes);
  assert.deepEqual(result,{placement:'shared',bytes:1649});
});
