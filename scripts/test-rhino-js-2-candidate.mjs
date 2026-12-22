// Run with the disconnected B12A13 routes suite. This branch cannot issue a release decision.
import test from 'node:test';
import assert from 'node:assert/strict';
import {review,staticComparison,selection,checkInventory,checkRoute} from './rhino-js-2-candidate.mjs';
import routes from '../data/epic-l-policy2-b12a13-routes.json' with {type:'json'};

test('the same measured stream reaches both budget references and other static controls remain binding',()=>{
  const {original,proposed}=staticComparison();
  assert.equal(original.violations.length,2);
  assert.match(original.violations[0],/Rhino JavaScript/);
  assert.match(original.violations[1],/global chrome: rhinoJsGzipBytes/);
  for(const result of [original,proposed]){
    assert.equal(result.details.rhinoJsGzipBytes,18535);
    assert.equal(result.details.globalChrome.details.rhinoJsGzipBytes,18535);
  }
  assert.deepEqual(proposed.violations,[]);
});
test('all four frozen selections and thirteen placement models remain inactive',()=>{
  assert.deepEqual(review(),{aggregates:{current:18535,consolidated:17702,successor:19973,combined:19129},
    routeBasis:'manifest only',active:false,hostedQualified:false,release:false});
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
