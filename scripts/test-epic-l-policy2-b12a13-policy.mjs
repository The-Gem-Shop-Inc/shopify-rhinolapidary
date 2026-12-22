// Proposal arithmetic and evidence only. No effect on the existing release gates.
import assert from 'node:assert/strict';
import test from 'node:test';
import policy from '../data/epic-l-policy2-b12a13-js-policy-proposed.json' with {type:'json'};
import inventory from '../data/epic-l-policy2-b12a13-js-inventory.json' with {type:'json'};
import measured from '../data/epic-l-policy2-b12a13-routes.json' with {type:'json'};
import budget from '../data/brand-performance-budget-v1.json' with {type:'json'};

const {scenarios}=inventory;
const within=(actual,limit)=>assert.ok(Number.isInteger(actual) && actual>=0 && actual<=limit,actual+' exceeds '+limit);
function check(label,s){
  const successor=['successor','combined'].includes(label);
  const kj=['consolidated','combined'].includes(label);
  within(s.aggregate,policy.aggregate);
  within(s.customerStream,successor?policy.groups.successorCustomer:policy.groups.currentCustomer);
  within(s.otherStream,kj?policy.groups.consolidatedOther:policy.groups.currentOther);
  for(const [name,route] of Object.entries(s.routes)){
    const rules=policy.customerRouteCaps[name];
    const [initial,complete]=Array.isArray(rules)?rules:rules[successor?'successor':'current'];
    within(route.initial,initial);
    within(route.complete,complete);
    within(route.complete-route.initial,policy.deferredEvidence.only.includes(name)?policy.deferredEvidence.maximum:0);
    within(route.rhinoInitial,initial+policy.shared);
    within(route.rhinoComplete,complete+policy.shared);
    within(route.rhinoComplete,policy.maximumRhinoPerRoute);
  }
  for(const [route,total] of Object.entries(s.otherRhinoRoutes)){
    within(total,policy.otherRhinoRouteCaps[route==='cart' && kj?'consolidatedCart':route]);
    within(total,policy.maximumRhinoPerRoute);
  }
}
test('proposed inventory caps and current limits are distinct',()=>{
  assert.equal(policy.status,'PROPOSED');
  assert.equal(policy.active,false);
  assert.equal(policy.aggregate,20*1024);
  assert.equal(policy.considered,24*1024);
  assert.equal(budget.static.rhinoJsGzipBytes,10240);
  assert.equal(budget.globalChrome.static.rhinoJsGzipBytes,10240);
  assert.equal(inventory.pins.base,policy.baseline);
  for(const [name,s] of Object.entries(scenarios)){
    assert.ok(s.aggregate>budget.static.rhinoJsGzipBytes);
    check(name,s);
  }
  assert.equal(scenarios.combined.aggregate,19129);
  assert.notEqual(scenarios.combined.aggregate,scenarios.successor.aggregate+scenarios.consolidated.aggregate-scenarios.current.aggregate);
});
test('route samples preserve independent customer, shared and native constraints',()=>{
  assert.deepEqual(Object.keys(measured).sort(),Object.keys(scenarios.successor.routes).sort());
  for(const [name,{first,last}] of Object.entries(measured)){
    const r=scenarios.successor.routes[name];
    assert.deepEqual([first.customer,last.customer,first.rhino,last.rhino],[r.initial,r.complete,r.rhinoInitial,r.rhinoComplete]);
    for(const phase of [first,last]){
      within(phase.allLocalExternalJS-phase.rhino,policy.serviceRouteNativeExternal);
      within(phase.rhino-phase.customer,policy.shared);
    }
  }
});
test('aggregate space cannot mask early evidence, unrelated loads, K/J backsliding or group growth',()=>{
  for(const mutate of [
    s=>s.aggregate=20481,
    s=>s.routes.contact.initial=1,
    s=>s.routes['machine-registration'].initial+=1246,
    s=>s.routes['support-request'].complete=s.routes['support-request'].initial+1281,
    s=>s.otherRhinoRoutes.cart=scenarios.current.otherRhinoRoutes.cart,
    s=>s.otherStream=11905,
    s=>s.customerStream=8065
  ]){
    const candidate=structuredClone(scenarios.combined);
    mutate(candidate);
    assert.throws(()=>check('combined',candidate),assert.AssertionError);
  }
});
