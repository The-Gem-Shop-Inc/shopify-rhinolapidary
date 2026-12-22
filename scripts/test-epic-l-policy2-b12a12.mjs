import {confirmedEndNotice} from './lib/epic-l-policy2/revocation-notice.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import Axe from '@axe-core/playwright';
import {fixture,hold} from './lib/epic-l-policy2/b12a12-fixture.mjs';
import {shop,api,visit,consent,confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';

const AxeBuilder=Axe.default??Axe;
const status='request-status', support='support-request';
const notice='[data-guest-notice]', end='[data-guest-end]', result='[data-status-result]';
const send='[data-evidence-send]', evidence='[data-evidence-status]';
const text=(p,selector,hasText)=>p.locator(selector).filter({hasText}).waitFor();
const lost=p=>text(p,notice,'Session unavailable');
const ended=p=>confirmedEndNotice(p).waitFor();
const hidden=p=>p.locator('[data-service-content]').isHidden();
const ref=p=>p.locator('#StatusReceipt');
const cookie=async p=>(await p.context().cookies(api))[0]?.value;
async function challenge(p,f){
  await ref(p).fill(f.ref);
  await p.locator('[data-status-begin]').press('Enter');
  await p.locator('#StatusCode').waitFor();
  await p.locator('#StatusCode').fill(f.code);
}
const verify=p=>p.locator('#StatusCode').press('Enter');
async function submit(p,handle=support,answer='No'){
  await visit(p,handle);
  if(handle==='machine-registration'){
    await p.locator('[name=machineKey]').selectOption({index:1});
    await p.locator('[data-add-machine]').press('Enter');
    await p.locator('[name=machineKey]').nth(1).selectOption({index:1});
  }else{
    if(handle===support)await p.locator('#SupportTopic').selectOption('TECHNICAL_GUIDANCE');
    await p.getByRole('radio',{name:answer,exact:true}).check();
  }
  await p.locator('[data-review]').press('Enter');
  await p.locator('[data-send]').press('Enter');
}
async function ready(p){
  await text(p,evidence,'Optional.');
  await p.getByLabel('Sample JPEG photograph').check();
}
async function audit(p){
  for(const width of [1140,768,390,320]){
    await p.setViewportSize({width,height:900});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
    assert.deepEqual((await new AxeBuilder({page:p}).analyze()).violations.map(v=>v.id),[]);
    await confidential(p);
  }
}

test('explicit profile, keyboard opt-in, durable deadline on resume and exact rotation before display',async t=>{
  const f=await fixture(t);
  const inactive=await f.tab(null,{enabled:false});
  await inactive.goto(shop+'/pages/'+status);
  await inactive.locator('[data-guest-start] input').check();
  assert.ok(await inactive.locator('[data-guest-open]').isDisabled());
  const p=await f.tab();
  await p.goto(shop+'/pages/'+status);
  assert.equal(f.calls.length,0);
  await audit(p);
  await consent(p);
  const original=await cookie(p);
  const peer=await f.tab(p.context());
  await visit(peer,status);
  assert.ok(original && original===await cookie(peer) && f.starts===1);
  const gate=hold();
  f.before=async op=>{if(op==='confirm')await gate.pause();};
  await challenge(p,f);
  await verify(p);
  await gate.entered;
  assert.ok(await p.locator(result).isHidden());
  gate.release();
  await p.locator(result).waitFor();
  await lost(peer);
  assert.ok(await cookie(p)!==original && f.confirmations===1);
  assert.ok(await p.locator('#StatusResultHeading:focus').count());
  await audit(p);
  await ref(p).press('Enter');
  await p.locator(result).waitFor();
  await p.locator(end).press('Enter');
  await ended(p);
  assert.ok((await cookie(p))===undefined,'guest cookie still present');
  assert.deepEqual(f.calls,['bootstrap','bootstrap','begin','verify','confirm','read','revoke']);
});

test('stale verification nonce, wrong challenge, extended deadline and leaked fields never authorize UI',async t=>{
  const f=await fixture(t),p=await f.tab();
  for(const fault of ['nonce','challenge','deadline','private','wrongReceipt','confirmDenied','proof422']){
    f.before=(op,body)=>{
      if(op==='confirm' && fault==='nonce')body.verificationNonce='0'.repeat(32);
      if(op==='confirm' && fault==='challenge')body.challenge='f5c_'+'0'.repeat(32);
    };
    f.after=(op,r)=>{
      if(op==='confirm' && fault==='deadline')r.data.expiresAt+=1000;
      if(op==='verify' && fault==='private')r.data.session={credential:'synthetic-staff-canary'};
      if(op==='verify' && fault==='wrongReceipt')r.data.receipt.receiptId='rcpt_'+'0'.repeat(32);
      if((op==='confirm' && fault==='confirmDenied')||(op==='verify' && fault==='proof422')){
        delete r.cookie;
        r.status=fault==='proof422'?422:503;
        r.data={code:'UNAVAILABLE'};
      }
    };
    await visit(p,status);
    await challenge(p,f);
    await verify(p);
    await lost(p);
    assert.ok(await hidden(p) && await p.locator(end).isHidden());
    assert.equal(await p.locator('#StatusCode').count(),0);
    await confidential(p);
  }
  assert.equal(f.denials,2);
  assert.equal(f.calls.filter(op=>op==='verify').length,7);
});

for(const loss of ['before','after'])test('verify body lost '+loss+' cookie installation clears active and starting tabs',async t=>{
  const f=await fixture(t),p=await f.tab(null,{noChannel:true});
  await visit(p,status);
  const old=await cookie(p);
  const peer=await f.tab(p.context(),{noChannel:true});
  await visit(peer,status);
  const starting=await f.tab(p.context(),{noChannel:true});
  const gate=hold();
  f.after=async(op,r)=>{
    if(op==='bootstrap')await gate.pause();
    if(op==='verify')r.drop=loss;
  };
  await starting.goto(shop+'/pages/'+status);
  await starting.locator('[data-guest-start] input').check();
  await starting.locator('[data-guest-open]').click();
  await gate.entered;
  await challenge(p,f);
  await verify(p);
  await Promise.all([lost(p),lost(peer),lost(starting)]);
  gate.release();
  assert.equal((await cookie(p))===old,loss==='before');
  assert.equal(f.confirmations,0);
  assert.deepEqual(f.commits,['rotate']);
  assert.deepEqual(f.calls,['bootstrap','bootstrap','bootstrap','begin','verify']);
  await confidential(p);
  f.after=null;
  await visit(p,status);
  assert.equal(f.starts,loss==='before'?2:1);
  assert.ok(await p.locator(result).isHidden() && await hidden(starting));
});

test('simultaneous confirmation and competing rotation cannot accept an obsolete binding',async t=>{
  const f=await fixture(t),p=await f.tab(null,{isolated:true});
  await visit(p,status);
  const gate=hold();
  let first=true;
  f.before=async op=>{if(op==='confirm' && first){first=false;await gate.pause();}};
  await challenge(p,f);
  await verify(p);
  await gate.entered;
  const other=await f.tab(p.context(),{isolated:true});
  await visit(other,status);
  await challenge(other,f);
  await verify(other);
  await other.locator(result).waitFor();
  gate.release();
  await lost(p);
  assert.equal(f.confirmations,1);
  assert.equal(f.denials,1);
  assert.ok(await hidden(p));
});

for(const winner of ['verify','revoke'])test(winner+' commits first with response held across competing operation',async t=>{
  const f=await fixture(t),p=await f.tab(null,{isolated:true});
  await visit(p,status);
  const peer=await f.tab(p.context(),{isolated:true});
  await visit(peer,status);
  const gate=hold();
  f.after=async op=>{if(op===winner)await gate.pause();};
  await challenge(p,f);
  if(winner==='verify'){
    await verify(p);
    await gate.entered;
    const failed=peer.waitForResponse(r=>r.url().endsWith('/revoke') && r.status()===403);
    await peer.locator(end).click();
    await failed;
    gate.release();
    await p.locator(result).waitFor();
    await text(peer,notice,'could not confirm');
    assert.deepEqual(f.commits,['rotate']);
  }else{
    await peer.locator(end).click();
    await gate.entered;
    await verify(p);
    await lost(p);
    gate.release();
    await ended(peer);
    assert.deepEqual(f.commits,['revoke']);
  }
  assert.equal(f.denials,1);
});

test('delayed revoke cookie can erase a fresh cookie but cannot restore access',async t=>{
  const f=await fixture(t),p=await f.tab(null,{isolated:true});
  await visit(p,status);
  const gate=hold();
  f.after=async op=>{if(op==='revoke')await gate.pause();};
  await p.locator(end).click();
  await gate.entered;
  // Old cookie is now stale. A separate explicit start installs a different family.
  const peer=await f.tab(p.context(),{isolated:true});
  await visit(peer,status);
  const newer=await cookie(peer);
  assert.equal(f.starts,2);
  gate.release();
  await ended(p);
  assert.ok(newer && await cookie(peer)===undefined);
  await ref(peer).fill(f.ref);
  await ref(peer).press('Enter');
  await lost(peer);
  assert.ok(await hidden(peer) && await hidden(p));
  assert.equal(f.confirmations,0);
});

test('page freeze, delayed read and invalidation without BroadcastChannel suppress late UI',async t=>{
  const f=await fixture(t),p=await f.tab(null,{noChannel:true});
  await visit(p,status);
  const peer=await f.tab(p.context(),{noChannel:true});
  await visit(peer,status);
  const frozen=await f.tab(p.context(),{noChannel:true});
  await visit(frozen,status);
  const cdp=await frozen.context().newCDPSession(frozen);
  await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
  const gate=hold();
  f.after=async op=>{if(op==='read')await gate.pause();};
  await ref(p).fill(f.ref);
  await ref(p).press('Enter');
  await gate.entered;
  await peer.locator(end).press('Enter');
  await ended(peer);
  await lost(p);
  gate.release();
  await cdp.send('Page.setWebLifecycleState',{state:'active'});
  await lost(frozen);
  for(const page of [p,frozen]){
    assert.equal(await page.locator(result).count(),0);
    assert.ok(await hidden(page));
    await confidential(page);
  }
});

test('60 ordinary admissions, explicit keyboard revoke-only exit and unconfirmed reply',async t=>{
  const f=await fixture(t),p=await f.tab();
  await visit(p,status);
  const rejected=await p.evaluate(async receipt=>{
    const request=await rhinoCustomerGateway;
    let failures=0;
    for(let i=0;i<62;i++){
      try{await request('/v1/customer-status/read',{method:'POST',body:JSON.stringify({receipt})});}
      catch{failures++;}
    }
    return failures;
  },f.ref);
  assert.equal(rejected,2);
  assert.equal(f.calls.filter(op=>op==='read').length,61);
  await lost(p);
  assert.ok(await hidden(p) && await p.locator(end).isEnabled());
  await audit(p);
  await p.locator(end).press('Enter');
  await ended(p);
  assert.ok((await cookie(p))===undefined,'guest cookie still present');
  await visit(p,status);
  f.after=(op,r)=>{if(op==='revoke')r.drop='before';};
  const dropped=p.waitForRequest(req=>req.url().endsWith('/revoke'));
  await p.locator(end).click();
  const outcome=await (await dropped).response();
  assert.ok(!outcome || (outcome.status()===403 && f.wireReplays===1));
  await text(p,notice,'could not confirm');
  assert.equal(await confirmedEndNotice(p).count(),0,'uncertainty must never count as confirmation');
  assert.ok(await hidden(p));
  assert.deepEqual(f.commits,['revoke','revoke']);
});

test('intake retry, interrupted PUT, exact three samples, immutable versioned renewal',async t=>{
  const f=await fixture(t),p=await f.tab();
  f.after=(op,r)=>{
    if(op==='registration' && f.attempts.length===1)r.drop='after';
    if(op==='upload' && f.uploads.length===1)r.drop='after';
  };
  await submit(p,'machine-registration');
  assert.ok(await p.locator('[data-edit]').isDisabled());
  await p.getByRole('button',{name:'Retry same submission'}).press('Enter');
  await ready(p);
  assert.equal(f.attempts[0].snapshot,f.attempts[1].snapshot);
  assert.notEqual(f.attempts[0].proof,f.attempts[1].proof);
  await p.locator('[data-evidence-target]').selectOption('1');
  await p.locator('[data-evidence-purpose]').selectOption('MACHINE_PHOTO');
  assert.ok(await p.getByLabel('Sample PDF document').isDisabled());
  await p.locator('[data-evidence-purpose]').selectOption('PURCHASE');
  await p.getByLabel('Sample PNG photograph').check();
  await p.getByLabel('Sample PDF document').check();
  await p.locator(send).press('Enter');
  await text(p,evidence,'could not be confirmed');
  await audit(p);
  f.version=1;
  await p.locator(send).press('Enter');
  await text(p,evidence,'private quarantine');
  assert.equal(f.reservations.length,2);
  assert.equal(new Set(f.reservations).size,1);
  assert.deepEqual(f.uploads.map(r=>r.version),[0,1,1,1]);
  assert.deepEqual(f.uploads.map(r=>r.length),[2068,2068,5835,465]);
  assert.equal(f.uploads[0].digest,f.uploads[1].digest);
  assert.ok(f.uploads.every(r=>r.accepted));
  await confidential(p);
});

test('old acknowledged PUT delayed across renewal denied, no automatic retry',async t=>{
  const f=await fixture(t),p=await f.tab();
  await submit(p);
  await ready(p);
  const gate=hold();
  f.before=async op=>{if(op==='upload')await gate.pause();};
  await p.locator(send).click();
  await gate.entered;
  f.version=1; // Advance the fixture while the original request is still in transit.
  gate.release();
  await lost(p);
  assert.ok(await hidden(p));
  assert.deepEqual(f.uploads.map(r=>[r.version,r.accepted]),[[0,false]]);
  assert.equal(f.reservations.length,1);
});

test('invalid options, samples, group drift and version rollback cannot produce confirmed uploads',async t=>{
  const f=await fixture(t),p=await f.tab();
  for(const bad of [{index:1,purposes:['PURCHASE']},{index:0,purposes:['PURCHASE','PURCHASE']},
    {index:0,purposes:['PURCHASE'],employee:'synthetic-staff-canary'}]){
    f.after=(op,r)=>{if(op==='options')r.data.targets=[bad];};
    await submit(p);
    await text(p,evidence,'unavailable');
    assert.ok(await p.locator(send).isDisabled());
    await confidential(p);
  }
  f.after=null;
  await submit(p);
  await ready(p);
  const fail=async()=>{
    await p.locator(send).click();
    await p.getByRole('button',{name:'Retry same examples'}).waitFor();
    await p.waitForFunction(()=>!document.querySelector('[data-evidence-send]').disabled);
    await text(p,evidence,'could not be confirmed');
  };
  for(const fault of ['short','digest','group','excess','receipt','rollback']){
    f.after=(op,r)=>{
      if(op==='sample' && fault==='short')r.data=r.data.subarray(1);
      if(op==='sample' && fault==='digest')r.data[0]^=1;
      if(op==='reserve' && fault==='group')r.data.group='b11f4_01234567-1234-4123-8123-123456789abc';
      if(op==='reserve' && fault==='excess')r.data.version=3;
      if(op==='upload' && fault==='receipt')r.data.privateKey='synthetic-staff-canary';
    };
    if(fault==='receipt')f.version=1;
    if(fault==='rollback')f.version=0;
    await fail();
    assert.equal(f.uploads.length,['receipt','rollback'].includes(fault)?1:0);
    await confidential(p);
  }
  assert.equal(new Set(f.reservations).size,1);
});

test('malformed and employee projections fail closed, 422 cannot unlock an ambiguous submission',async t=>{
  const f=await fixture(t),p=await f.tab();
  for(const fault of ['extra','duplicate','type','state','timestamp','authority']){
    f.after=(op,r)=>{
      if(op!=='read')return;
      const receipt=r.data.receipt;
      if(fault==='extra')receipt.staff='synthetic-staff-canary';
      if(fault==='duplicate')r.raw='{"receipt":{},"receipt":'+JSON.stringify(receipt)+'}';
      if(fault==='type')r.type='text/html';
      if(fault==='state')receipt.state='REJECTED';
      if(fault==='timestamp')receipt.receivedAt='bad';
      if(fault==='authority')receipt.productionAuthority=true;
    };
    await visit(p,status);
    await ref(p).fill(f.ref);
    await ref(p).press('Enter');
    await text(p,'[data-status-message]','could not be verified');
    assert.ok(await p.locator(result).isHidden());
    await confidential(p);
  }
  f.after=(op,r)=>{
    if(op==='support'){
      r.status=422;
      r.data=f.attempts.length===1?{code:'UNAVAILABLE',detail:'synthetic-staff-canary'}:{code:'UNAVAILABLE'};
    }
  };
  await submit(p,'warranty-inquiry','Yes');
  const retry=p.getByRole('button',{name:'Retry same submission'});
  await retry.waitFor();
  assert.ok(await p.locator('[data-review-warning]').isVisible());
  await retry.press('Enter');
  await p.waitForFunction(()=>!document.querySelector('[data-send]').disabled);
  assert.ok(await p.locator('[data-edit]').isDisabled());
  assert.equal(f.attempts[0].snapshot,f.attempts[1].snapshot);
  await confidential(p);
});

test('structural rejection permits correction, pending and uncertain intake retain one identity',async t=>{
  const f=await fixture(t),p=await f.tab();
  f.after=(op,r)=>{
    if(op!=='support')return;
    if(f.attempts.length===1){r.status=422;r.data={code:'UNAVAILABLE'};}
    if(f.attempts.length===2){r.status=202;r.data.receipt.state='PROCESSING';r.data.receipt.status='PROCESSING';}
  };
  await submit(p,'warranty-inquiry','Yes');
  await p.locator('[data-edit]').press('Enter');
  await p.locator('[data-review]').press('Enter');
  await p.locator('[data-send]').press('Enter');
  const again=p.getByRole('button',{name:'Check submission again'});
  await again.waitFor();
  assert.ok(await p.locator('[data-edit]').isDisabled());
  await again.press('Enter');
  await ready(p);
  assert.ok(await p.locator('[data-receipt-warning]').isVisible());
  assert.equal(f.attempts.length,3);
  assert.equal(f.attempts[1].snapshot,f.attempts[2].snapshot);
  assert.notEqual(f.attempts[1].proof,f.attempts[2].proof);
  await confidential(p);
});

test('expiry clears authority and a sibling storefront cannot bootstrap',async t=>{
  const f=await fixture(t),p=await f.tab();
  await p.goto('https://sibling.rhino.test:4443/pages/request-status');
  assert.ok(await p.locator('main a[href="/pages/contact"]').isVisible());
  assert.equal(await p.locator('[data-guest-session]').count(),0);
  assert.deepEqual(f.calls,[]);
  f.deadline=Date.now()+3000;
  await visit(p,status);
  await lost(p);
  assert.ok(await hidden(p) && await p.locator(end).isHidden());
  assert.deepEqual(f.calls,['bootstrap']);
});

test('catalog cap, malformed session and explicit restart after denial',async t=>{
  const f=await fixture(t),p=await f.tab();
  f.after=(op,r)=>{
    if(op==='bootstrap' && f.calls.length===1)r.data.credential='synthetic-staff-canary';
    if(op==='catalog')r.data.maxMachinesPerSubmission=6;
  };
  await p.goto(shop+'/pages/machine-registration');
  const checkbox=p.locator('[data-guest-start] input');
  await checkbox.press('Space');
  await p.locator('[data-guest-open]').press('Enter');
  await text(p,notice,'could not start');
  assert.ok(await hidden(p) && !await checkbox.isChecked());
  await confidential(p);
  await consent(p);
  await p.locator('[data-catalog-retry]').waitFor();
  assert.ok(await p.locator('[data-review]').isDisabled());
  f.after=null;
  await p.locator('[data-catalog-retry]').press('Enter');
  await p.locator('[name=machineKey]').waitFor();
  assert.equal(f.starts,1);
});

test('late revoke confirmation after a freeze cannot repaint a cleared page',async t=>{
  const f=await fixture(t),p=await f.tab();
  await visit(p,status);
  const gate=hold();
  f.after=async op=>{if(op==='revoke')await gate.pause();};
  const response=p.waitForResponse(r=>r.url().endsWith('/revoke') && r.status()===204);
  await p.locator(end).press('Enter');
  await gate.entered;
  await p.evaluate(()=>document.dispatchEvent(new Event('freeze')));
  await lost(p);
  gate.release();
  // A 204 has no response body. Wait for the actual HTTP status, cookie
  // effect and browser resource timing entry, then allow a paint.
  assert.equal((await response).status(),204);
  assert.ok((await cookie(p))===undefined,'guest cookie still present');
  await p.waitForFunction(()=>performance.getEntriesByType('resource').some(entry=>entry.name.endsWith('/revoke')));
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.match(await p.locator(notice).innerText(),/Session unavailable/);
  assert.ok(await hidden(p));
});

test('missing rotation cookie never confirms, including a lost confirmation response',async t=>{
  const f=await fixture(t),p=await f.tab();
  for(const fault of ['no-cookie','lost-confirm']){
    f.after=(op,r)=>{
      if(op==='verify' && fault==='no-cookie')delete r.cookie;
      if(op==='confirm' && fault==='lost-confirm')r.drop='after';
    };
    await visit(p,status);
    await challenge(p,f);
    await verify(p);
    await lost(p);
    assert.ok(await hidden(p) && await p.locator(end).isHidden());
    assert.equal(await p.locator(result).count(),0);
    await confidential(p);
  }
  assert.equal(f.calls.filter(op=>op==='confirm').length,2);
  assert.equal(f.confirmations,1);
  assert.equal(f.denials,1);
});
