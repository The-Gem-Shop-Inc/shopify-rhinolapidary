// Disconnected measurement only. The normal inventory validator must reject the changed source.
import {checkRoute,checkInventory,selection,evaluate} from './lib/rhino-js-2.mjs';
import {fixture} from './lib/epic-l-policy2/b12a12-fixture.mjs';
import {shop,consent,confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {hash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import routes from '../data/epic-l-policy2-b12a13-routes.json' with {type:'json'};
import policy from '../data/epic-l-policy2-b12a13-js-policy-proposed.json' with {type:'json'};

const name='rhino-customer-gateway.js', deferred='rhino-customer-evidence.js';
const candidate=execFileSync('git',['show','e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1:scripts/fixtures/epic-l-policy2-b12a12/rhino-customer-gateway.js']);
assert.equal(hash('sha256',candidate),'d09fb9420c4dafdfa9ffdccd2f68eb223d42900e6d09dc3bb1a60a5c3615eea3');
const gzip=b=>gzipSync(b,{level:9}).length;
const customer=n=>n.startsWith('rhino-customer-');
const totals=(sizes,files)=>files.reduce((a,n)=>a+sizes[n],0);
const {measurements}=JSON.parse(readFileSync('data/epic-l-policy2-b12a18-joint-review.json'));
const comparisons={};
for(const label of ['current','consolidated','successor','combined']){
  const {aggregate,customerStream,otherStream,sizes}=evaluate(label);
  comparisons[label]={aggregate,customerStream,otherStream,sizes};
}
function measure(label){
  const selected=selection(label),original=comparisons[label];
  const files=selected.files;
  files[name]=candidate;
  assert.throws(()=>checkInventory(selected),/positive growth needs separate review rhino-customer-gateway\.js/);
  const keys=Object.keys(files);
  const stream=filter=>gzip(Buffer.concat(keys.filter(filter).map(n=>files[n])));
  const sizes=Object.fromEntries(keys.map(n=>[n,gzip(files[n])]));
  assert.deepEqual(sizes,{...original.sizes,[name]:3879});
  assert.equal(sizes[name]-original.sizes[name],23);
  const cap=Math.ceil(original.sizes[name]/policy.fileRoundUp)*policy.fileRoundUp;
  assert.ok(sizes[name]<=cap);
  const aggregate=stream(()=>true),customerStream=stream(customer),otherStream=stream(n=>!customer(n));
  assert.ok(aggregate<=policy.aggregate&&customerStream<=policy.groups.successorCustomer);
  assert.equal(otherStream,original.otherStream);
  const kj=label==='combined', inv={sizes,next:true,kj};
  const service={};
  for(const [route,{files:list}] of Object.entries(routes)){
    const initial=list.filter(n=>n!==deferred),afterReview=list.filter(n=>n===deferred);
    const rhino=checkRoute(inv,route,{initial,afterReview,reviewed:!!afterReview.length});
    service[route]={customer:[initial,list].map(x=>totals(sizes,x.filter(customer))),rhino};
  }
  return {aggregate,customerStream,otherStream,sizes,service,cap,review:'BLOCKED_POSITIVE_GROWTH'};
}
const review=measure('successor'),combined=measure('combined');
test('all six exact inventories, independent caps and mandatory growth rejection',()=>{
  assert.deepEqual([review.aggregate,combined.aggregate,review.customerStream,combined.customerStream],[19996,19151,8047,8047]);
  assert.deepEqual(review.service,combined.service);
  assert.deepEqual({...comparisons,review,combinedReview:combined},measurements.inventories);
  console.log('B12A18 inventory '+JSON.stringify({...comparisons,review,combinedReview:combined}));
});

test('six cold candidate journeys from opt-in through completion with exact decoded bytes',{timeout:150000},async t=>{
  const f=await fixture(t),results={},selected=selection('successor').files;
  selected[name]=candidate;
  for(const [route,ref] of Object.entries(routes)){
    const p=await f.tab(),requests=[],responses=[];
    await p.route(shop+'/assets/'+name,r=>r.fulfill({body:candidate,contentType:'application/javascript'}));
    p.on('request',req=>{if(req.resourceType()==='script')requests.push(new URL(req.url()).pathname);});
    p.on('response',r=>{
      if(r.request().resourceType()!=='script')return;
      const file=new URL(r.url()).pathname.split('/').at(-1);
      responses.push(r.body().then(bytes=>({file,size:gzip(bytes),exact:r.status()===200&&
        bytes.equals(selected[file]??readFileSync('assets/'+file))})));
    });
    const before=f.calls.length;
    await p.goto(shop+'/pages/'+route);
    const initial=await Promise.all(responses);
    assert.equal(f.calls.length,before);
    if(ref.files.includes(name))await consent(p);
    const form=ref.files.includes(deferred);
    if(form){
      if(route==='machine-registration')await p.locator('[name=machineKey]').selectOption({index:1});
      else{
        if(route==='support-request')await p.locator('#SupportTopic').selectOption('TECHNICAL_GUIDANCE');
        await p.getByRole('radio',{name:'No',exact:true}).check();
      }
      assert.ok(!requests.includes('/assets/'+deferred));
      const loaded=p.waitForResponse(r=>r.url().endsWith('/'+deferred));
      await p.locator('[data-review]').press('Enter');
      await loaded;
      for(const action of ['edit','review','send'])await p.locator('[data-'+action+']').press('Enter');
      await p.getByLabel('Sample JPEG photograph').check();
      await p.locator('[data-evidence-send]').press('Enter');
      await p.locator('[data-evidence-status]').filter({hasText:'private quarantine'}).waitFor();
    }else if(route==='request-status'){
      await p.locator('#StatusReceipt').fill(f.ref);
      await p.locator('[data-status-begin]').press('Enter');
      await p.locator('#StatusCode').fill(f.code);
      await p.locator('#StatusCode').press('Enter');
      await p.locator('[data-status-result]').waitFor();
    }
    await confidential(p);
    const all=await Promise.all(responses);
    assert.ok(all.every(row=>row.exact));
    assert.equal(requests.length,new Set(requests).size);
    assert.equal(all.length,requests.length);
    const names=xs=>xs.map(r=>r.file);
    const phases={initial:names(initial),afterReview:names(all.slice(initial.length)),reviewed:form};
    const sizes=Object.fromEntries(all.map(r=>[r.file,r.size]));
    const rhino=checkRoute({next:true,kj:false,sizes},route,phases);
    const measured={customer:[initial,all].map(xs=>totals(sizes,names(xs).filter(customer))),rhino};
    assert.deepEqual(measured,review.service[route]);
    results[route]={...measured,allExternal:[initial,all].map(xs=>totals(sizes,names(xs)))};
    await p.context().close();
  }
  assert.deepEqual(results,measurements.browser);
  console.log('B12A18 browser '+JSON.stringify(results));
});
