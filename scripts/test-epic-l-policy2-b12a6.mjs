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
  let deadline=Date.now()+120000,stale=false,failRevoke=false;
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
    if(req.url===verify){
      deadline+=60000; // A successor must never extend the original window.
      return reply(200,{receipt:{receiptId:ref,kind:'SUPPORT',state:'COMPLETED',status:'RECEIVED_FOR_PRIVATE_REVIEW',
        targetCount:1,receivedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),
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
