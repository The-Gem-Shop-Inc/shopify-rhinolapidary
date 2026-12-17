import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from '@playwright/test';
import Axe from '@axe-core/playwright';
import {startUnifiedStaffJourney} from './start-epic-l-policy2-b11g1.mjs';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';
const {C1}=identity;const AxeBuilder=Axe.default??Axe;

test('G1 shared customer records and isolated scoped staff workspace',{timeout:180000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'rhino-g1-'));let app,browser;
 t.after(async()=>{await browser?.close();await app?.close();await rm(dir,{recursive:true,force:true});});
 await mkdir(join(dir,'unmarked'));await assert.rejects(startUnifiedStaffJourney({directory:join(dir,'unmarked')}),/new dedicated B11G1/);
 const start=Date.now(),deliveries=[],external=[];
 app=await startUnifiedStaffJourney({directory:join(dir,'workspace'),recoveryOptions:{deliverFixture:async proof=>deliveries.push(proof)}});
 browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1140,height:900}}),customer=await context.newPage(),staff=await context.newPage();
 const outsider=await (await browser.newContext()).newPage();
 const track=p=>{p.setDefaultTimeout(15000);p.on('request',r=>{if(![app.customerUrl,app.staffUrl].includes(new URL(r.url()).origin))external.push(r.url());});};
 [customer,staff,outsider].forEach(track);
 const q=(s,...a)=>app.db.prepare(s).bind(...a);
 const get=async(p,path)=>p.request.get(app.staffUrl+path);
 const post=(p,origin,path,data,from=origin,headers={})=>p.request.post(origin+path,{headers:{Origin:from,'Content-Type':'application/json',...headers},data});
 const enter=async name=>{await customer.goto(app.customerUrl+'/pages/support');await customer.getByRole('link',{name,exact:true}).click();};
 const receipt=async()=>{const id=await customer.locator('[data-receipt-id]').innerText();assert.match(id,/^rcpt_[a-f0-9]{32}$/);return id;};
 await enter('Register a machine');await customer.locator('[name=machineKey] option:nth-child(2)').waitFor({state:'attached'});
 await customer.locator('[name=machineKey]').first().selectOption({index:1});await customer.getByRole('button',{name:'Review registration'}).click();
 await customer.getByRole('button',{name:'Send registration',exact:true}).click();await customer.getByRole('heading',{name:'Registration received for review'}).waitFor();const reg=await receipt();
 await enter('Get machine support');await customer.getByLabel('Topic',{exact:true}).selectOption('TECHNICAL_GUIDANCE');await customer.getByRole('radio',{name:'Yes',exact:true}).check();
 await customer.getByRole('button',{name:'Review request'}).click();await customer.getByRole('button',{name:'Send request',exact:true}).click();await customer.getByRole('heading',{name:'Request received for review'}).waitFor();const hazard=await receipt();
 await enter('Warranty assistance');await customer.getByRole('radio',{name:'No',exact:true}).check();await customer.getByRole('button',{name:'Review request'}).click();await customer.getByRole('button',{name:'Send request',exact:true}).click();await customer.getByRole('heading',{name:'Request received for review'}).waitFor();const warranty=await receipt();
 const h=await q('SELECT case_reference,state FROM private_support_cases WHERE receipt_id=?',hazard).first();
 const w=await q('SELECT case_reference,state FROM private_support_cases WHERE receipt_id=?',warranty).first();
 const r=await q('SELECT registration_id FROM private_registrations WHERE receipt_id=?',reg).first();
 assert.equal(h.state,'SAFETY_HOLD');assert.ok(w.case_reference&&r.registration_id);
 const routing=(await q('SELECT case_reference,initial_assignee FROM staff_case_routing_intents').all()).results;
 assert.equal(routing.find(x=>x.case_reference===h.case_reference).initial_assignee,C1.kevin);
 assert.equal(routing.find(x=>x.case_reference===w.case_reference).initial_assignee,C1.avery);
 // Same browser context, different hosts; a receipt is not a staff session.
 assert.equal(new URL(app.customerUrl).hostname,'127.0.0.1');assert.equal(new URL(app.staffUrl).hostname,'localhost');
 const cold=await get(outsider,'/api/cases');assert.ok([401,403].includes(cold.status()));
 assert.ok([401,403].includes((await get(customer,'/api/cases')).status()));
 assert.equal((await post(customer,app.staffUrl,'/api/session',{identity:C1.veronica},app.customerUrl)).status(),403);
 await staff.goto(app.staffUrl);await staff.locator('#identity option[value="'+C1.veronica+'"]').waitFor({state:'attached'});
 await staff.locator('#identity').selectOption(C1.veronica);await staff.getByRole('button',{name:'Switch identity'}).click();
 await staff.locator('#records [data-record="'+h.case_reference+'"]').waitFor();
 await staff.locator('#records [data-record="'+w.case_reference+'"]').waitFor();
 let session=await (await get(staff,'/api/session')).json();assert.equal(session.actor.id,C1.veronica);assert.equal(session.actor.registration,false);
 const list=await (await get(staff,'/api/cases')).json();assert.deepEqual(new Set(list.items.map(x=>x.id)),new Set([h.case_reference,w.case_reference]));
 const hazardDetail=await (await get(staff,'/api/cases/'+h.case_reference)).json();assert.equal(hazardDetail.id,h.case_reference);assert.equal(hazardDetail.safetyHold,true);assert.equal(hazardDetail.receipt,null);
 assert.equal((await get(staff,'/api/registrations')).status(),403);assert.equal((await get(staff,'/api/registrations/'+r.registration_id)).status(),403);
 assert.equal(await staff.getByRole('button',{name:'Machine registrations',exact:true}).isVisible(),false);
 const staffCookies=await context.cookies(app.staffUrl),customerCookies=await context.cookies(app.customerUrl);
 assert.ok(staffCookies.some(c=>c.name==='b09b_staff_fixture'&&c.httpOnly&&c.sameSite==='Strict'));
 assert.ok(customerCookies.some(c=>c.name==='rhino_f4'&&c.httpOnly));
 assert.ok(!staffCookies.some(c=>c.name.startsWith('rhino_f')));assert.ok(!customerCookies.some(c=>c.name==='b09b_staff_fixture'));
 assert.equal((await customer.request.get(app.customerUrl+'/api/session')).status(),404);
 assert.equal((await get(staff,'/v1/catalog')).status(),404);
 assert.equal((await get(staff,'/pages/support')).status(),404);
 assert.equal((await get(staff,'/v1/customer-status/read')).status(),404);
 assert.equal((await post(staff,app.staffUrl,'/api/session',{identity:C1.kevin},app.staffUrl,{'Cf-Access-Jwt-Assertion':'injected'})).status(),403);
 // Existing native authorization service is the only source of staff privileges.
 const switchRole=async role=>{const response=await post(staff,app.staffUrl,'/api/session',{identity:role});assert.equal(response.status(),200);return (await response.json()).actor;};
 assert.equal((await switchRole(C1.kevin)).id,C1.kevin);
 assert.equal((await get(staff,'/api/cases/'+h.case_reference)).status(),200);
 assert.equal((await get(staff,'/api/cases/'+w.case_reference)).status(),404);
 assert.equal((await switchRole(C1.avery)).id,C1.avery);assert.equal((await get(staff,'/api/cases/'+w.case_reference)).status(),200);assert.equal((await get(staff,'/api/cases/'+h.case_reference)).status(),404);
 assert.equal((await switchRole(C1.stephanie)).id,C1.stephanie);assert.equal((await get(staff,'/api/recovery')).status(),200);
 for(const role of [C1.veronica,C1.avery,C1.kevin,C1.stephanie,C1.sarah,C1.warehouse_employee]){
  const actor=await switchRole(role);assert.equal(actor.registration,false);assert.equal((await get(staff,'/api/registrations')).status(),403);
 }
 assert.equal(await switchRole(C1.pending),null);assert.ok([401,403].includes((await get(staff,'/api/cases')).status()));
 await switchRole(C1.veronica);await staff.reload();await staff.locator('#records [data-record="'+h.case_reference+'"]').waitFor();
 for(const width of [1140,768,390]){await staff.setViewportSize({width,height:900});assert.equal(await staff.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual((await new AxeBuilder({page:staff}).analyze()).violations.map(x=>x.id),[]);}
 // An independently recovered receipt remains status only even beside an authenticated staff browser.
 await outsider.goto(app.customerUrl+'/pages/request-status');
 const begin=await post(outsider,app.customerUrl,'/v1/customer-status/begin',{receipt:reg});assert.equal(begin.status(),202);assert.equal(deliveries.length,1);
 const proof=deliveries[0];assert.equal((await post(outsider,app.customerUrl,'/v1/customer-status/verify',{challenge:proof.challenge,code:proof.code})).status(),200);
 assert.ok([401,403].includes((await get(outsider,'/api/cases')).status()));assert.equal((await post(outsider,app.customerUrl,'/v1/customer-evidence/options',{receipt:reg})).status(),403);
 assert.equal(await q('SELECT count(*) n FROM intake_receipts').first('n'),3);assert.equal(await q("SELECT count(*) n FROM staff_grants WHERE operation IN ('registration','receipt') AND state='ACTIVE'").first('n'),0);
 assert.equal((await post(staff,app.staffUrl,'/api/sign-out',{})).status(),200);assert.ok([401,403].includes((await get(staff,'/api/cases')).status()));
 assert.deepEqual(external,[]);
 console.log('G1_METRICS '+JSON.stringify({customerReceipts:3,privateRecords:3,staffVisibleCases:2,exactRoutings:2,individualRoleRegistrationDenials:6,unapprovedIdentityDenied:true,receiptProjectionDenied:true,staffCookieIsolated:true,customerRecoveryStaffAccessDenied:true,accessibilityChecks:3,axeViolations:0,externalRequests:0,productionActivations:0,durationMs:Date.now()-start}));
});
