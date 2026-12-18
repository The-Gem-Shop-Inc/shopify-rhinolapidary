import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:https';
import Axe from '@axe-core/playwright';
import {tradeHarness,api,shop,authority,consent,visit,confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';
import contract from '../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

const AxeBuilder=Axe.default??Axe;
const random=n=>randomBytes(n).toString('hex');
const hash=x=>createHash('sha256').update(x).digest('hex');
const boot='/v1/customer-session/bootstrap', revoke='/v1/customer-session/revoke';
const read='/v1/customer-status/read',begin='/v1/customer-status/begin',verify='/v1/customer-status/verify';
const registration='/v1/intake/registration',support='/v1/intake/support',options='/v1/customer-evidence/options';
const notice='[data-guest-notice]';

async function challenge(page,ref){
  await page.getByLabel('Request reference').fill(ref);
  await page.locator('[data-status-begin]').click();
  await page.locator('#StatusCode').waitFor({state:'visible'});
}
async function submitCode(page,code){
  await page.locator('#StatusCode').fill(code);
  await page.locator('#StatusCode').press('Enter');
}

// No private processor required. Only the proposed JSON wire boundary exists.
test('standalone client rejects extended rotation, stale results and untrusted disclosures',{timeout:120000},async t=>{
  const paths=[];
  const ref='rcpt_'+random(16),proof=random(32);
  let deadline=Date.now()+120000,stale=false,failRevoke=false,extraField=false;
  const {tab}=await tradeHarness(t,async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin',shop);
    res.setHeader('Access-Control-Allow-Credentials','true');
    res.setHeader('Cache-Control','no-store');
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','POST');
      res.setHeader('Access-Control-Allow-Headers','content-type,x-rhino-gateway,x-rhino-csrf,x-rhino-time,x-rhino-nonce');
      return res.writeHead(204).end();
    }
    paths.push(req.url);
    const reply=(status,data)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
    if(req.url===boot)return reply(200,{csrf:random(32),expiresAt:deadline});
    if(req.url===begin)return reply(202,{challenge:'f5c_'+random(16),message:'synthetic-staff-canary'});
    if(req.url===verify || (req.url===read && extraField)){
      if(req.url===verify)deadline+=60000; // A successor must never extend the original window.
      return reply(200,{receipt:{receiptId:ref,kind:'SUPPORT',state:'COMPLETED',status:'RECEIVED_FOR_PRIVATE_REVIEW',
        ...(extraField?{staffNote:'synthetic-staff-canary'}:{}),targetCount:1,receivedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),
        productionAuthority:false,customerActivationPermitted:false}});
    }
    if(req.url===revoke && !failRevoke)return res.writeHead(204).end();
    if(stale)return reply(403,{code:'synthetic-staff-canary'});
    return reply(503,{message:'synthetic-staff-canary'});
  });
  const page=await tab();
  await page.goto(shop+'/pages/request-status');
  assert.equal(paths.length,0);
  await consent(page);
  await challenge(page,ref);
  await confidential(page);
  await submitCode(page,proof);
  await page.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  assert.equal(await page.locator('#StatusCode').count(),0);
  assert.deepEqual(paths,[boot,begin,verify,boot]);
  await visit(page,'request-status');
  await page.locator('#StatusReceipt').fill(ref);
  await page.locator('#StatusReceipt').press('Enter');
  await page.locator('[data-status-message]').filter({hasText:'could not be verified'}).waitFor();
  await confidential(page);
  extraField=true;
  await page.locator('#StatusReceipt').press('Enter');
  await page.waitForFunction(()=>!document.querySelector('#StatusReceipt').disabled);
  assert.equal(paths.filter(path=>path===read).length,2);
  assert.ok(await page.locator('[data-status-result]').isHidden());
  await confidential(page);
  extraField=false;
  stale=true;
  await page.locator('#StatusReceipt').press('Enter');
  await page.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  await confidential(page);
  await visit(page,'request-status');
  failRevoke=true;
  await page.locator('[data-guest-end]').click();
  await page.locator(notice).filter({hasText:'could not confirm'}).waitFor();
  assert.equal(await page.locator('#StatusReceipt').count(),0);
  await confidential(page);
  assert.ok(paths.every(path=>[boot,read,revoke,begin,verify].includes(path)));
});

function obsolete({port,cert},auth){
  // Re-present the old envelope with a fresh timestamp and nonce after rotation.
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,ca:cert,servername:'api.rhino.test',agent:false,
      method:'GET',path:'/v1/catalog',headers:{Host:authority,Origin:shop,Cookie:auth.cookie,
        'X-Rhino-Gateway':contract.version,'X-Rhino-CSRF':auth.csrf,'X-Rhino-Time':String(Date.now()),
        'X-Rhino-Nonce':random(16)}},res=>{
      res.resume();
      res.on('end',()=>resolve(res.statusCode));
    });
    req.on('error',reject);
    req.end();
  });
}

test('native Trade panels through the local synthetic gateway only',{timeout:360000},async t=>{
  const {customerGateway}=await import('./lib/epic-l-policy2/b12a-gateway.mjs');
  const {startCustomerJourney}=await import('./start-epic-l-policy2-b11f1.mjs');
  const dir=await mkdtemp(join(tmpdir(),'b12a6-client-'));
  let app,loseRegistration=true,loseWrite=true;
  const deliveries=[];
  t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
  app=await startCustomerJourney({directory:join(dir,'workspace'),extendedRegistration:true,extendedSupport:true,
    customerEvidence:true,customerRecovery:true,recoveryOptions:{deliverFixture:async p=>deliveries.push(p)},
    evidenceOptions:{afterWrite:async()=>{
      if(loseWrite){loseWrite=false;throw Object.assign(new Error('synthetic interruption'),{status:503});}
    }},
    testResponse:({path,result})=>{
      if(loseRegistration && path===registration && result.receipt?.state==='COMPLETED'){loseRegistration=false;return true;}
      return false;
    }});
  const gateway=customerGateway({upstream:app.url,shop,authority});
  const nonces=new Set(),routes=new Set(),intakes=[],reservations=[],deadlines=[];
  let beforeRotation,afterRotation,rotated=false,revoked,wireFailures=0;
  const harness=await tradeHarness(t,async(req,res)=>{
    if(req.method!=='OPTIONS'){
      const h=req.headers;
      const route=contract.routes.find(r=>r.method===req.method && new RegExp(r.pathPattern).test(req.url));
      if(!route || h.origin!==shop || h.authorization || h.referer || h['x-rhino-gateway']!==contract.version)wireFailures++;
      routes.add(route?.id);
      if(req.url!==boot){
        const nonce=h['x-rhino-nonce'];
        if(!/^[0-9a-f]{32}$/.test(nonce)||nonces.has(nonce)||!h['x-rhino-time'])wireFailures++;
        nonces.add(nonce);
        const auth={cookie:h.cookie,csrf:h['x-rhino-csrf']};
        if(req.url===verify)beforeRotation=auth;
        if(req.url===read && rotated && !afterRotation)afterRotation=auth;
        if(req.url===revoke)revoked=auth;
      }
      const finish=res.end.bind(res);
      res.end=(value,...args)=>{
        if(req.url===boot && res.statusCode===200)deadlines.push(JSON.parse(value).expiresAt);
        if(req.url===verify && res.statusCode===200)rotated=true;
        return finish(value,...args);
      };
    }
    return gateway.handle(req,res);
  });
  const count=table=>app.db.prepare('SELECT count(*) n FROM '+table).first('n');
  const p=await harness.tab();
  p.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(req.method()!=='POST')return;
    if(path===registration || path===support){
      const {turnstileToken,...snapshot}=req.postDataJSON();
      intakes.push({snapshot,proof:hash(turnstileToken)});
    }
    if(path==='/v1/customer-evidence/reserve')reservations.push(hash(req.postData()));
  });
  let audits=0;
  const audit=async(page,state)=>{
    for(const width of [1140,768,390,320]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),state+' overflow '+width);
      assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v=>v.id),[],state+' axe '+width);
      await confidential(page);
      audits++;
    }
  };
  await p.goto(shop+'/pages/support');
  await p.getByRole('link',{name:'Register a machine',exact:true}).click();
  await audit(p,'consent');
  assert.equal(routes.size,0);
  await consent(p);
  await p.locator('[name=machineKey] option:nth-child(2)').waitFor({state:'attached'});
  await p.locator('[name=machineKey]').selectOption({index:1});
  await p.locator('[data-add-machine]').click();
  await p.locator('[name=machineKey]').nth(1).selectOption({index:1});
  await p.locator('[data-review]').press('Enter');
  await p.locator('[data-send]').press('Enter');
  const retry=p.getByRole('button',{name:'Retry same submission'});
  await retry.waitFor();
  assert.ok(await p.locator('[data-edit]').isDisabled());
  assert.equal(await count('private_registrations'),2);
  await audit(p,'uncertain registration');
  await retry.click();
  await p.locator('#RegistrationReceipt').waitFor();
  const ref=await p.locator('[data-receipt-id]').innerText();
  assert.deepEqual(intakes[0].snapshot,intakes[1].snapshot);
  assert.notEqual(intakes[0].proof,intakes[1].proof);
  assert.equal(await count('intake_receipts'),1);
  // Two independent fresh attempts with the same logical request must converge.
  const same=await p.evaluate(async snapshot=>{
    const transport=await rhinoCustomerGateway;
    const attempt=async()=>{
      const body=JSON.stringify({...snapshot,turnstileToken:'b08b2-test-pass:private_registration:127.0.0.1:'+crypto.randomUUID()});
      return (await (await transport('/v1/intake/registration',{method:'POST',body})).json()).receipt.receiptId;
    };
    const ids=await Promise.all([attempt(),attempt()]);
    return ids.every(id=>id===document.querySelector('[data-receipt-id]').textContent);
  },intakes[0].snapshot);
  assert.ok(same);
  assert.equal(await count('private_registrations'),2);
  assert.equal(await count('intake_receipts'),1);
  await p.locator('[data-evidence-target]').selectOption('1');
  await p.locator('[data-evidence-purpose]').selectOption('PURCHASE');
  await p.getByLabel('Sample PDF document').check();
  await p.locator('[data-evidence-send]').click();
  await p.getByRole('button',{name:'Retry same examples'}).waitFor();
  assert.equal(await count('b11f4_stored'),0);
  assert.ok(await p.locator('[data-evidence-target]').isDisabled());
  await p.locator('[data-evidence-send]').click();
  await p.getByRole('button',{name:'Examples received'}).waitFor();
  assert.ok(reservations.length===2 && reservations[0]===reservations[1]);
  assert.equal(await count('b11f4_groups'),1);
  assert.equal(await count('b11f4_stored'),1);
  const objects=await app.bucket.list({prefix:'b11f4/'});
  assert.equal(objects.objects.length,1);
  assert.ok(hash(Buffer.from(await (await app.bucket.get(objects.objects[0].key)).arrayBuffer()))===contract.generatedSha256['purchase-document']);
  await audit(p,'quarantine receipt');
  console.log('B12A6 registration, concurrent idempotency and upload retry passed');

  for(const warranty of [false,true]){
    await visit(p,warranty?'warranty-inquiry':'support-request');
    if(!warranty)await p.locator('#SupportTopic').selectOption('TECHNICAL_GUIDANCE');
    await p.getByRole('radio',{name:warranty?'No':'Yes',exact:true}).check();
    await p.locator('[data-review]').click();
    if(!warranty){
      assert.ok(await p.locator('[data-review-warning]').isVisible());
      await audit(p,'safety review');
    }
    await p.locator('[data-send]').click();
    await p.locator('#SupportReceipt').waitFor();
    if(warranty)assert.equal(intakes.at(-1).snapshot.category,'WARRANTY_DECISION');
  }
  assert.equal(await count('intake_receipts'),3);
  assert.equal(await count('private_support_cases'),2);
  assert.equal(await app.db.prepare("SELECT count(*) n FROM private_support_cases WHERE state='SAFETY_HOLD'").first('n'),1);
  const otherRef=await p.locator('[data-receipt-id]').innerText();
  await visit(p,'request-status');
  const check=async(page,id)=>{
    await page.locator('#StatusReceipt').fill(id);
    await page.locator('#StatusReceipt').press('Enter');
  };
  await check(p,ref);
  await p.locator('#StatusResultHeading').waitFor();
  const second=await harness.tab();
  await visit(second,'request-status');
  const originalDeadline=deadlines.at(-1);
  const denied=page=>page.locator('[data-status-message]').filter({hasText:'could not be verified'}).waitFor();
  await check(second,ref);
  await denied(second);
  await challenge(second,ref);
  assert.equal(deliveries.length,1);
  await audit(second,'recovery challenge');
  await submitCode(second,random(32));
  await denied(second);
  assert.equal(await second.locator('#StatusCode').inputValue(),'');
  const preRotationTab=await harness.tab(second.context());
  await visit(preRotationTab,'request-status');
  await submitCode(second,deliveries[0].code);
  await preRotationTab.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  assert.equal(await preRotationTab.locator('#StatusReceipt').count(),0);
  await second.locator('#StatusResultHeading').waitFor();
  assert.equal(deadlines.at(-1),originalDeadline);
  assert.ok(await second.locator('#StatusResultHeading:focus').count());
  await audit(second,'recovered status');
  await check(second,otherRef);
  await denied(second);
  await check(second,ref);
  await second.locator('#StatusResultHeading').waitFor();
  assert.ok(beforeRotation.cookie!==afterRotation.cookie && beforeRotation.csrf!==afterRotation.csrf);
  assert.equal(await obsolete(harness,beforeRotation),403);
  const blocked=await second.evaluate(async ({path,ref})=>{
    const send=await rhinoCustomerGateway;
    try{await send(path,{method:'POST',body:JSON.stringify({receipt:ref})});return false;}
    catch{return true;}
  },{path:options,ref});
  assert.ok(blocked);
  await second.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  await confidential(second);
  console.log('B12A6 recovery rotation and status-only authority passed');

  const stale=await harness.tab(p.context());
  await visit(stale,'request-status');
  await check(stale,ref);
  await stale.locator('#StatusResultHeading').waitFor();
  await p.locator('[data-guest-end]').click();
  await p.locator(notice).filter({hasText:'Session ended'}).waitFor();
  assert.equal(await obsolete(harness,revoked),403);
  await stale.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  assert.equal(await stale.locator('#StatusReceipt, [data-status-result]').count(),0);
  await audit(p,'revoked');
  await p.goto('https://sibling.rhino.test:4443/pages/request-status');
  assert.equal(await p.locator('[data-guest-session],main form').count(),0);
  assert.equal(await p.locator('main a[href="/pages/contact"]').count(),1);
  const refused=await p.evaluate(async url=>{
    try{
      await fetch(url,{method:'POST',credentials:'include',headers:{'X-Rhino-Gateway':'1.0.0','Content-Type':'application/json'},body:'{}'});
      return false;
    }catch(err){return err.name==='TypeError';}
  },api+boot);
  assert.ok(refused);
  const expiry=await harness.tab();
  await expiry.clock.install();
  await visit(expiry,'request-status');
  const prior=nonces.size;
  await expiry.clock.fastForward(1801000);
  await expiry.locator(notice).filter({hasText:'Session unavailable'}).waitFor();
  assert.equal(await expiry.locator('#StatusReceipt').count(),0);
  assert.equal(nonces.size,prior);
  assert.equal(wireFailures,0);
  assert.equal(routes.size,contract.routes.length);
  assert.equal(audits,28);
  console.log('B12A6_METRICS',JSON.stringify({routes:routes.size,distinctNonces:nonces.size,audits,
    widths:[1140,768,390,320],axeViolations:0,overflow:0,receipts:3,registrations:2,cases:2,objects:1,
    concurrentAttempts:2,authorityRestored:0,hosted:false}));
});
