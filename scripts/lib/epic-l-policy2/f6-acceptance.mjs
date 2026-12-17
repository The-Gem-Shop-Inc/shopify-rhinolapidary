import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from '@playwright/test';
import Axe from '@axe-core/playwright';
import {startCustomerJourney,renderJourney} from '../../start-epic-l-policy2-b11f1.mjs';
import journey from '../../../data/epic-l-policy2-b11f1-journey.json' with {type:'json'};
import {sha256} from '../../../server/epic-l-policy2-lifecycle/evidence-image.mjs';
const AxeBuilder=Axe.default??Axe;
export async function acceptCustomerJourney(t,theme){
 const dir=await mkdtemp(join(tmpdir(),'rhino-b11f6-'));let app,browser;
 t.after(async()=>{await browser?.close();await app?.close();await rm(dir,{recursive:true,force:true});});
 const start=Date.now(),deliveries=[],external=[],intakes=[],audits=[],receipts={};let intakeLoss=true,writeLoss=true;
 const open=()=>startCustomerJourney({directory:join(dir,'workspace'),extendedRegistration:true,extendedSupport:true,customerEvidence:true,customerRecovery:true,
  recoveryOptions:{deliverFixture:async proof=>deliveries.push(proof)},
  evidenceOptions:{afterWrite:async()=>{if(writeLoss){writeLoss=false;throw Error('F6 synthetic response loss after object write');}}},
  testResponse:({path,result})=>{if(intakeLoss&&path==='/v1/intake/registration'&&result.receipt?.state==='COMPLETED'){intakeLoss=false;return true;}return false;}});
 app=await open();browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1140,height:900}}),page=await context.newPage();
 const errors=[];
 const track=async p=>{if(theme)await theme.mountStorefront(p,app.url,errors);p.setDefaultTimeout(15000);p.setDefaultNavigationTimeout(15000);p.on('request',r=>{if(!r.url().startsWith(app.url+'/'))external.push(r.url());if(r.method()==='POST'&&r.url().includes('/v1/intake/'))intakes.push(r.postDataJSON());});};await track(page);
 const q=(s,...a)=>app.db.prepare(s).bind(...a),count=(table)=>q('SELECT count(*) n FROM '+table).first('n');
 const post=(p,path,data,origin=app.url)=>p.request.post(app.url+path,{headers:{Origin:origin,'Content-Type':'application/json'},data});
 const hub=async()=>{await page.goto(app.url+'/pages/support');};
 const enter=async name=>{await hub();await page.getByRole('link',{name,exact:true}).click();};
 const audit=async(p,state)=>{for(const width of (theme?[1140,768,390,320]:[1140,768,390])){
  await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,state+' overflow '+width);
  const violations=(await new AxeBuilder({page:p}).analyze()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]);
  if(theme)await theme.checkState(p,state,width,errors);
  assert.deepEqual(violations,[],state+' axe '+width);audits.push({state,width});
 }};
 const receipt=async(p,key)=>{const id=await p.locator('[data-receipt-id]').innerText();assert.match(id,/^rcpt_[a-f0-9]{32}$/);receipts[key]=id;return id;};
 // Normal storefront must not publish the candidate route links or forms.
 for(const route of journey.routes){const html=await renderJourney(route,{host:'rhinolapidary.com',receiptRecovery:true});assert.match(html,/href="\/pages\/contact"/);assert.doesNotMatch(html,/href="\/pages\/(?:machine-registration|support-request|warranty-inquiry|request-status|support)"|<form\b|rhino-customer-status\.js/);}
 if(theme)await theme.checkFallback(page,app.url);
 await hub();await audit(page,'hub');
 for(const route of journey.routes.slice(1))assert.equal(await page.locator('main a[href="/pages/'+route.handle+'"]').count(),1);
 await page.locator('main a[href="/pages/contact"]').click();assert.equal(new URL(page.url()).pathname,'/pages/contact');if(theme)await page.locator('#ContactForm').waitFor();else assert.equal(await page.locator('form').count(),0);await audit(page,'contact fallback');
 if(theme)await page.goBack();else await page.getByRole('link',{name:'Return to machine support'}).click();
 assert.equal(new URL(page.url()).pathname,'/pages/support');
 await page.getByRole('link',{name:'Register a machine',exact:true}).click();
 await page.locator('[name=machineKey] option:nth-child(2)').waitFor({state:'attached'});
 await page.locator('[name=machineKey]').first().selectOption({index:1});
 await page.getByRole('button',{name:'Add another machine'}).click();await page.locator('[name=machineKey]').nth(1).selectOption({index:1});
 await audit(page,'registration form');
 await page.getByRole('button',{name:'Review registration'}).click();await page.getByRole('heading',{name:'Review your registration'}).waitFor();
 await audit(page,'registration review');
 if(theme)await theme.correctRegistration(page);
 await page.getByRole('button',{name:'Send registration',exact:true}).click();
 await page.getByRole('button',{name:'Retry same submission'}).waitFor();assert.equal(await count('private_registrations'),2);assert.equal(await count('intake_receipts'),1);
 await page.getByRole('button',{name:'Retry same submission'}).click();
 await page.getByRole('heading',{name:'Registration received for review'}).waitFor();const reg=await receipt(page,'registration');
 assert.equal(intakes.length,2);assert.equal(intakes[0].idempotencyKey,intakes[1].idempotencyKey);assert.deepEqual(intakes[0].machines,intakes[1].machines);assert.notEqual(intakes[0].turnstileToken,intakes[1].turnstileToken);
 assert.equal(await count('private_registrations'),2);assert.equal(await count('intake_receipts'),1);
 await page.getByLabel('Attach to',{exact:true}).selectOption('1');await page.getByLabel('Evidence purpose',{exact:true}).selectOption('PURCHASE');
 await page.getByRole('checkbox',{name:'Sample PDF document'}).check();await page.getByRole('button',{name:'Upload selected examples'}).click();
 await page.getByRole('button',{name:'Retry same examples'}).waitFor();assert.equal(await count('b11f4_stored'),0);
 await page.getByRole('button',{name:'Retry same examples'}).click();await page.getByRole('button',{name:'Examples received'}).waitFor();
 assert.equal(await count('b11f4_stored'),1);
 const group=await q('SELECT * FROM b11f4_groups WHERE receipt_id=?',reg).first();
 assert.equal(group.target_ref,await q("SELECT registration_id FROM private_registrations WHERE receipt_id=? AND command_id LIKE '%:registration:2'",reg).first('registration_id'));
 await audit(page,'registration receipt and evidence');
 console.log('F6 registration and two interruption retries passed');
 await enter('Get machine support');await page.getByLabel('Topic',{exact:true}).selectOption('TECHNICAL_GUIDANCE');
 await page.getByRole('radio',{name:'Yes',exact:true}).check();await page.locator('[data-safety-warning]').waitFor({state:'visible'});
 assert.match(await page.locator('[data-safety-warning]').innerText(),/stop using the machine immediately/);assert.equal(await count('private_support_cases'),0);
 await audit(page,'support precaution');
 await page.getByRole('button',{name:'Review request'}).click();await page.getByRole('heading',{name:'Review your request'}).waitFor();assert.equal(await page.locator('[data-review-warning]').isVisible(),true);await audit(page,'support review');
 await page.getByRole('button',{name:'Send request',exact:true}).click();await page.getByRole('heading',{name:'Request received for review'}).waitFor();
 const hazard=await receipt(page,'hazard');assert.equal(await page.locator('[data-receipt-warning]').isVisible(),true);
 assert.equal(await page.getByLabel('Evidence purpose',{exact:true}).inputValue(),'SAFETY');
 await page.getByRole('checkbox',{name:'Sample JPEG photograph'}).check();await page.getByRole('checkbox',{name:'Sample PNG photograph'}).check();await page.getByRole('button',{name:'Upload selected examples'}).click();await page.getByRole('button',{name:'Examples received'}).waitFor();
 await audit(page,'support receipt and evidence');
 await enter('Get machine support');await page.getByLabel('Topic',{exact:true}).selectOption('PARTS_QUESTION');await page.getByRole('radio',{name:'Not sure',exact:true}).check();
 await page.getByRole('button',{name:'Review request'}).click();await page.getByRole('button',{name:'Send request',exact:true}).click();await page.getByRole('heading',{name:'Request received for review'}).waitFor();await receipt(page,'ambiguous');
 await enter('Warranty assistance');assert.equal(await page.locator('input[name=category]').inputValue(),'WARRANTY_DECISION');await page.getByRole('radio',{name:'No',exact:true}).check();await audit(page,'warranty form');
 await page.getByRole('button',{name:'Review request'}).click();await page.getByRole('heading',{name:'Review your request'}).waitFor();await audit(page,'warranty review');
 await page.getByRole('button',{name:'Send request',exact:true}).click();await page.getByRole('heading',{name:'Request received for review'}).waitFor();const warranty=await receipt(page,'warranty');await audit(page,'warranty receipt');
 assert.equal(intakes.at(-1).category,'WARRANTY_DECISION');assert.equal(await count('private_support_cases'),3);assert.equal(await count('intake_receipts'),4);
 assert.equal(await q("SELECT count(*) n FROM private_support_cases WHERE state='SAFETY_HOLD' AND safety_disposition='PRIVATE_SAFETY_HOLD'").first('n'),1);
 assert.equal(await q("SELECT count(*) n FROM private_support_cases WHERE safety_disposition='PRIVATE_SAFETY_REVIEW_REQUIRED'").first('n'),1);
 const registrations=(await q('SELECT record_json FROM private_registrations').all()).results.map(r=>JSON.parse(r.record_json).data);
 assert.ok(registrations.every(r=>!r.warrantyEligibility.determined&&!r.warrantyEligibility.automaticDenial&&r.ownershipVerification.status==='UNVERIFIED'));
 assert.equal(await count('b11f4_groups'),2);assert.equal(await count('b11f4_stored'),3);
 const groups=(await q('SELECT * FROM b11f4_groups').all()).results;
 const safety=groups.find(g=>g.purpose==='SAFETY');assert.equal(safety.receipt_id,hazard);
 assert.equal((await app.bucket.list({prefix:'b11f4/'})).objects.length,3);
 for(const g of groups){const manifest=JSON.parse(g.manifest_json);for(let i=0;i<manifest.length;i++){const object=await app.bucket.get('b11f4/'+g.reference+'/'+i+'/original');assert.ok(object);assert.equal(await sha256(Buffer.from(await object.arrayBuffer())),manifest[i].digest);}}
 console.log('F6 safety, ambiguity, warranty and three exact R2 objects passed');
 await enter('Check a request');await page.getByRole('heading',{name:'Check your request',exact:true}).waitFor();await audit(page,'status form');
 await page.getByLabel('Request reference').fill(warranty);await page.getByRole('button',{name:'Check status',exact:true}).click();await page.getByText('Received for private review',{exact:true}).waitFor();await audit(page,'initiating status');
 const foreign=await (await browser.newContext()).newPage();await track(foreign);await foreign.goto(app.url+'/pages/request-status');
 for(const id of Object.values(receipts)){assert.equal((await post(foreign,'/v1/customer-status/read',{receipt:id})).status(),404);}
 for(const path of ['/api/queue','/v1/receipts/'+reg,'/v1/customer-evidence/upload/'+group.reference+'/0'])assert.ok([403,404].includes((await foreign.request.get(app.url+path)).status()));
 assert.equal((await post(foreign,'/v1/customer-status/read',{receipt:warranty},'http://example.invalid')).status(),403);
 await foreign.getByLabel('Request reference').fill(reg);await foreign.getByRole('button',{name:'Request recovery code'}).click();await foreign.getByLabel('Recovery code').waitFor();assert.equal(deliveries.length,1);
 await audit(foreign,'recovery challenge');
 await foreign.getByLabel('Recovery code').fill(deliveries[0].code);await foreign.getByRole('button',{name:'Verify recovery code'}).click();await foreign.getByText('Received for private review',{exact:true}).waitFor();await audit(foreign,'recovered status');
 const result=await post(foreign,'/v1/customer-status/read',{receipt:reg});assert.equal(result.status(),200);const publicReceipt=(await result.json()).receipt;
 assert.deepEqual(Object.keys(publicReceipt).sort(),['receiptId','kind','state','status','targetCount','receivedAt','updatedAt','customerActivationPermitted','productionAuthority'].sort());assert.equal(publicReceipt.targetCount,2);assert.equal(publicReceipt.customerActivationPermitted,false);assert.equal(publicReceipt.productionAuthority,false);
 assert.equal((await post(foreign,'/v1/customer-status/read',{receipt:hazard})).status(),404);
 assert.equal((await post(foreign,'/v1/customer-evidence/options',{receipt:reg})).status(),403);
 assert.equal((await post(foreign,'/v1/customer-status/verify',{challenge:deliveries[0].challenge,code:deliveries[0].code})).status(),404);
 assert.equal(await q('SELECT count(*) n FROM intake_receipts WHERE production_authority<>0 OR customer_activation_permitted<>0').first('n'),0);
 assert.deepEqual(external,[]);assert.equal(audits.length,theme?60:45);assert.deepEqual(errors,[]);
 console.log((theme?'SF05_METRICS ':'F6_METRICS ')+JSON.stringify({routes:6,normalHostDenials:5,receipts:4,registrations:2,supportCases:3,safetyHolds:1,safetyReviews:1,warrantyInquiries:1,objectGroups:2,objects:3,committedRetryRecoveries:2,verificationDeliveries:deliveries.length,accessibilityStates:audits.length/(theme?4:3),accessibilityChecks:audits.length,axisWidths:theme?[1140,768,390,320]:[1140,768,390],axeViolations:0,horizontalOverflow:0,externalBrowserRequests:external.length,productionActivations:0,restoredEvidenceAuthority:0,durationMs:Date.now()-start}));
}
