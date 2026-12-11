import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {chromium} from '@playwright/test';
import Axe from '@axe-core/playwright';
import {Liquid} from 'liquidjs';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
import validation from '../server/epic-l-policy2-intake/validation.js';
const AxeBuilder=Axe.default??Axe;
const {validateRegistration}=validation;
const base={schemaVersion:'1.1.0',kind:'REGISTRATION',contact:{email:'synthetic@example.invalid'},idempotencyKey:'browser-'+randomUUID(),turnstileToken:'synthetic',machines:[{machineKey:'fixture',firstUseState:'UNKNOWN',registrationPath:'NEW_REGISTRATION',purchaseEvidenceChoice:'UNAVAILABLE',priorRegistrationChoice:'NOT_APPLICABLE'}]};
test('extended format requires explicit local authority and exact conservative declarations',async()=>{
 const validate=p=>validateRegistration(p,5,{extendedSynthetic:true});
 assert.throws(()=>validateRegistration(base),{code:'UNSUPPORTED_SCHEMA'});
 assert.equal(validate(base).machines[0].registrationPath,'NEW_REGISTRATION');
 for(const patch of [
  {registrationPath:'AUTO_APPROVED'},
  {purchaseEvidenceChoice:'ACCEPTED_BY_AUTHORIZED_REVIEW'},
  {priorRegistrationChoice:'AVAILABLE_SAMPLE'},
  {firstUseState:'DECLARED_DATE',firstUseDate:'2026-02-30'},
  {firstUseState:'DECLARED_DATE',firstUseDate:'2099-01-01'},
  {firstUseDate:'2026-01-01'},
  {physicalSerial:'arbitrary'},
  {productGid:'gid://shopify/Product/123'},
  {purchaseEvidence:[{verificationStatus:'ACCEPTED_BY_AUTHORIZED_REVIEW'}]}
 ])assert.throws(()=>validate({...base,machines:[{...base.machines[0],...patch}]}));
 assert.throws(()=>validate({...base,contact:{email:'other@example.invalid'}}),{code:'SYNTHETIC_DATA_REQUIRED'});
 assert.throws(()=>validate({...base,machines:Array(6).fill(base.machines[0])}),{code:'MACHINE_COUNT_INVALID'});
 const snippet=await readFile('scripts/lib/epic-l-policy2/b11f2-registration.liquid','utf8');
 assert.equal((await new Liquid().parseAndRender(snippet,{request:{host:'rhinolapidary.com'}})).trim(),'');
});
test('customer registration review, lost receipt response and exact retry through actual D1',{timeout:120000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'rhino-b11f2-'));let app,browser;
 t.after(async()=>{await browser?.close();await app?.close();await rm(dir,{recursive:true,force:true});});
 let lose=true,requests=[];
 app=await startCustomerJourney({directory:join(dir,'workspace'),extendedRegistration:true,testResponse:({path,result})=>{
  if(path==='/v1/intake/registration'&&result.receipt?.state==='COMPLETED'&&lose){lose=false;return true;}return false;
 }});
 browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1140,height:900}}); const page=await context.newPage(),external=[];
 page.on('request',r=>{if(!r.url().startsWith(app.url+'/'))external.push(r.url());if(r.url().endsWith('/v1/intake/registration')&&r.method()==='POST')requests.push(r.postDataJSON());});
 await page.goto(app.url+'/pages/support');
 await page.getByRole('link',{name:'Register a machine',exact:true}).click();
 await page.getByRole('button',{name:'Review registration'}).waitFor();
 const review=page.getByRole('button',{name:'Review registration'});
 await page.locator('[name=machineKey] option:nth-child(2)').waitFor({state:'attached'});
 const a=page.locator('[data-machine-list] fieldset').first();
 await a.getByLabel('Machine model').selectOption({index:1});
 const key=await a.getByLabel('Machine model').inputValue();
 await a.getByLabel('Have you used this machine?').selectOption('DECLARED_DATE');
 await a.getByLabel('First use date',{exact:true}).fill('2026-01-01');
 await a.getByLabel('Have you used this machine?').selectOption('NOT_STARTED');
 assert.equal(await a.locator('[name=firstUseDate]').inputValue(),'');
 await a.getByLabel('Registration circumstances').selectOption('PRIOR_PURCHASE_EXCEPTION');
 await a.getByLabel('Purchase evidence').selectOption('AVAILABLE_SAMPLE');
 await page.getByRole('button',{name:'Add another machine'}).click();
 const b=page.locator('[data-machine-list] fieldset').nth(1);
 await b.getByLabel('Machine model').selectOption(key);
 await b.getByLabel('Registration circumstances').selectOption('PRIOR_REGISTRATION_EXCEPTION');
 await b.getByLabel('Earlier registration evidence').selectOption('AVAILABLE_SAMPLE');
 await b.getByLabel('Have you used this machine?').selectOption('DECLARED_DATE');
 await b.getByLabel('First use date',{exact:true}).fill('2026-01-02');
 await page.getByRole('button',{name:'Add another machine'}).click();
 await page.getByRole('button',{name:'Remove machine 3'}).click();
 for(const width of [1140,768,390]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v=>v.id),[]);
 }
 await review.click();
 await page.getByRole('heading',{name:'Review your registration'}).waitFor();
 assert.equal(await page.locator('[data-review-list] li').count(),2);
 await page.getByRole('button',{name:'Edit information'}).click();
 assert.equal(await b.getByLabel('First use date',{exact:true}).inputValue(),'2026-01-02');
 await review.click();
 await page.getByRole('button',{name:'Send registration',exact:true}).click();
 await page.getByRole('button',{name:'Retry same submission'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Edit information'}).isDisabled(),true);
 const q=s=>app.db.prepare(s);
 assert.equal(await q('SELECT count(*) n FROM private_registrations').first('n'),2);
 assert.equal(await q('SELECT count(*) n FROM intake_receipts').first('n'),1);
 await page.getByRole('button',{name:'Retry same submission'}).click();
 await page.getByRole('heading',{name:'Registration received for review'}).waitFor();
 assert.equal(requests.length,2);
 assert.equal(requests[0].idempotencyKey,requests[1].idempotencyKey);
 assert.deepEqual(requests[0].machines,requests[1].machines);
 assert.notEqual(requests[0].turnstileToken,requests[1].turnstileToken);
 assert.equal(await q('SELECT count(*) n FROM private_registrations').first('n'),2);
 assert.equal(await q('SELECT count(*) n FROM intake_receipts').first('n'),1);
 const records=(await q('SELECT record_json FROM private_registrations').all()).results.map(r=>JSON.parse(r.record_json).data);
 assert.equal(new Set(records.map(r=>r.registrationId)).size,2);
 assert.equal(new Set(records.map(r=>r.variantGid)).size,1);
 const earlier=records.find(r=>r.registrationPath==='PRIOR_PURCHASE_EXCEPTION'),prior=records.find(r=>r.registrationPath==='PRIOR_REGISTRATION_EXCEPTION');
 assert.equal(earlier.purchaseEvidence[0].verificationStatus,'SUPPLIED');
 assert.equal(earlier.purchaseEvidenceAssessment.status,'PENDING_VERIFICATION');
 assert.deepEqual(earlier.firstUseDeclaration,{state:'NOT_STARTED'});
 assert.deepEqual(prior.firstUseDeclaration,{state:'DECLARED_DATE',declaredDate:'2026-01-02'});
 assert.equal(prior.duplicateSignals.existingRegistrationEvidenceRef,'synthetic:prior-registration:example-reference');
 assert.equal(prior.purchaseEvidenceAssessment.status,'EXCEPTION_REVIEW_REQUIRED');
 assert.ok(records.every(r=>r.warrantyEligibility.determined===false&&r.warrantyEligibility.automaticDenial===false&&r.ownershipVerification.status==='UNVERIFIED'));
 assert.ok(records.every(r=>r.legacyPhysicalSerialEvidence===null));
 assert.equal(await page.locator('[data-receipt-id]').innerText(),await q('SELECT receipt_id FROM intake_receipts').first('receipt_id'));
 assert.doesNotMatch(await page.locator('main').innerText(),/receipt_access_|gid:\/\/shopify/);
 for(const width of [1140,768,390]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual((await new AxeBuilder({page}).analyze()).violations.map(v=>v.id),[]);
 }
 await page.getByRole('button',{name:'Register more machines'}).click();
 assert.equal(await page.locator('[data-machine-list] fieldset').count(),1);
 assert.equal(await page.locator('[name=machineKey]').inputValue(),'');
 assert.deepEqual(external,[]);
 console.log('Two distinct registrations, one receipt, exact retry after committed response loss, private exception/evidence fields and six accessibility exercises verified.');
});
