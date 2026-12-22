import {checkInventory,checkRoute,selection} from './lib/rhino-js-2.mjs';
// Browser measurement against B12A12 doubles only. The R4B listener is never used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {fixture} from './lib/epic-l-policy2/b12a12-fixture.mjs';
import {shop,consent,confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';
import {renderStorefront} from './lib/epic-l-policy2/storefront.mjs';
import inventory from '../data/epic-l-policy2-b12a13-js-inventory.json' with {type:'json'};

const routes=inventory.scenarios.successor.routes;
const gzip=bytes=>gzipSync(bytes,{level:9}).length;
const formRoutes=['machine-registration','support-request','warranty-inquiry'];
const evidence='rhino-customer-evidence.js';
const shared='rhino-storefront.js';
function totals(scripts){
  const sum=prefix=>scripts.filter(s=>s.name.startsWith(prefix)).reduce((n,s)=>n+s.gzip,0);
  return {customer:sum('rhino-customer-'),rhino:sum('rhino-'),allLocalExternalJS:sum('')};
}

test('only the four dedicated templates reference the Trade panel and inactive renders have no intake scripts',async()=>{
  const references=pattern=>execFileSync('git',['grep','-lE',pattern,'--','layout','sections','snippets','templates'])
    .toString().trim().split(/\r?\n/).sort();
  assert.deepEqual(references('rhino-customer-.*\\.js'),['snippets/rhino-service-panel.liquid']);
  assert.deepEqual(references('rhino-service-panel'),['sections/rhino-service-task.liquid']);
  assert.deepEqual(references('"rhino-service-task"'),[...formRoutes,'request-status'].map(n=>'templates/page.rhino-'+n+'.json').sort());
  assert.deepEqual(references('rhino-policy2-private-intake\\.js'),['sections/rhino-policy2-private-intake.liquid']);
  for(const handle of Object.keys(routes)){
    const html=await renderStorefront('/pages/'+handle,{host:'rhinolapidary.com'});
    assert.doesNotMatch(html,/rhino-(customer-.*?|policy2-private-intake)\.js/);
    if(handle!=='contact')assert.match(html,/href="\/pages\/contact"/);
  }
});

test('cold independent route measurements from actual external script responses, including deferred review and completion',
  {timeout:120000},async t=>{
    const f=await fixture(t), observations={};
    const successor=checkInventory(selection('successor'));
    for(const [handle,expected] of Object.entries(routes)){
      const p=await f.tab(), requests=[], responses=[];
      const form=formRoutes.includes(handle);
      p.on('request',req=>{if(req.resourceType()==='script')requests.push(new URL(req.url()).pathname);});
      p.on('response',res=>{
        if(res.request().resourceType()!=='script')return;
        const name=new URL(res.url()).pathname.split('/').at(-1);
        responses.push(res.body().then(bytes=>{
          const root=[evidence,'rhino-customer-gateway.js'].includes(name)?'scripts/fixtures/epic-l-policy2-b12a12/':'assets/';
          return {name,gzip:gzip(bytes),exact:res.status()===200 && bytes.equals(readFileSync(root+name))};
        }));
      });
      const before=f.calls.length;
      await p.goto(shop+'/pages/'+handle);
      assert.equal(f.calls.length,before);
      const initial=await Promise.all(responses);
      const first=totals(initial);
      assert.equal(first.customer,expected.initial);
      assert.equal(first.rhino,expected.rhinoInitial);
      assert.ok(!requests.includes('/assets/'+evidence));
      if(form || handle==='request-status')await consent(p);
      if(form){
        if(handle==='machine-registration')await p.locator('[name=machineKey]').selectOption({index:1});
        else{
          if(handle==='support-request')await p.locator('#SupportTopic').selectOption('TECHNICAL_GUIDANCE');
          await p.getByRole('radio',{name:'No',exact:true}).check();
        }
        assert.ok(!requests.includes('/assets/'+evidence));
        const loaded=p.waitForResponse(r=>r.url().endsWith('/'+evidence));
        await p.locator('[data-review]').press('Enter');
        await loaded;
        await p.locator('[data-edit]').press('Enter');
        await p.locator('[data-review]').press('Enter');
        await p.locator('[data-send]').press('Enter');
        await p.locator('[data-evidence-status]').filter({hasText:'Optional.'}).waitFor();
        await p.getByLabel('Sample JPEG photograph').check();
        await p.locator('[data-evidence-send]').press('Enter');
        await p.locator('[data-evidence-status]').filter({hasText:'private quarantine'}).waitFor();
      }else if(handle==='request-status'){
        await p.locator('#StatusReceipt').fill(f.ref);
        await p.locator('[data-status-begin]').press('Enter');
        await p.locator('#StatusCode').fill(f.code);
        await p.locator('#StatusCode').press('Enter');
        await p.locator('[data-status-result]').waitFor();
      }
      await confidential(p);
      const completed=await Promise.all(responses);
      assert.ok(completed.every(s=>s.exact));
      assert.equal(requests.length,completed.length);
      assert.equal(requests.length,new Set(requests).size);
      assert.equal(requests.filter(n=>n.endsWith('/'+evidence)).length,Number(form));
      const names=completed.map(s=>s.name);
      const allowed=[shared];
      if(expected.initial)allowed.push('rhino-customer-gateway.js');
      if(form)allowed.push('rhino-customer-intake.js',evidence,
        'rhino-customer-'+(handle==='machine-registration'?'registration':'support')+'.js');
      if(handle==='request-status')allowed.push('rhino-customer-status.js');
      assert.deepEqual(names.filter(n=>n.startsWith('rhino-')).sort(),allowed.sort());
      checkRoute(successor,handle,{initial:initial.map(s=>s.name),afterReview:names.slice(initial.length),reviewed:form});
      const last=totals(completed);
      assert.equal(last.customer,expected.complete);
      assert.equal(last.rhino,expected.rhinoComplete);
      observations[handle]={first,last,files:names.sort()};
      await p.context().close();
    }
    assert.deepEqual(observations,JSON.parse(readFileSync('data/epic-l-policy2-b12a13-routes.json','utf8')));
    console.log('Six cold routes match the recorded script names and decoded-byte gzip measurements.');
  });
