// Stateful browser doubles only. No upstream URL, private implementation, durable
// store, proof provider, delivery channel or production secret.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import sharp from 'sharp';
import {shop,tradeHarness} from './b12a6-trade.mjs';
import baseline from '../../../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};

const random = n => randomBytes(n).toString('hex');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const challengeMessage = 'If recovery is available, use the verification code supplied by the separate local fixture.';
const denied = (status=403) => ({status,data:{code:'UNAVAILABLE'}});
const ok = (data,status=200) => ({status,data});
const cookie = value => '__Host-rhino_guest='+value+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(value?1200:0);

function drawing(){
  const commands = '0.1 0.4 0.6 rg 20 20 180 120 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>',
    '<< /Length '+commands.length+' >>\nstream\n'+commands+'endstream'
  ];
  let pdf = '%PDF-1.7\n';
  const offsets = [];
  for(const obj of objects){
    offsets.push(pdf.length);
    pdf += offsets.length+' 0 obj\n'+obj+'\nendobj\n';
  }
  return Buffer.from(pdf+'xref\n0 5\n0000000000 65535 f \n'+
    offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n');
}
const samples = {
  'machine-photo':await sharp({create:{width:640,height:480,channels:3,background:'#35657c'}}).jpeg().toBuffer(),
  'detail-photo':await sharp({create:{width:480,height:640,channels:3,background:'#a86e36'}}).png().toBuffer(),
  'purchase-document':drawing()
};
for (const [name,bytes] of Object.entries(samples)) assert.equal(hash(bytes),baseline.generatedSha256[name]);

export function hold() {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  return {entered:entered.promise,release:resume.resolve,async pause(){entered.resolve();await resume.promise;}};
}

export async function fixture(t) {
  const state = {
    ref:'rcpt_'+random(16), code:random(32), calls:[], denials:0, commits:[], starts:0, confirmations:0,
    version:0, deadline:Date.now()+1200000, uploads:[], attempts:[], reservations:[], wireReplays:0
  };
  const nonces = new Set(), failures = [];
  let current, challenge, binding, ordinary=0, targetCount=1, kind='SUPPORT', attached=false;
  const group = 'b11f4_'+randomUUID();
  const issue = () => ({token:random(32),csrf:random(32)});
  const session = () => ok({csrf:current.csrf,expiresAt:state.deadline});
  const result = () => {
    const time = new Date().toISOString();
    return ok({receipt:{receiptId:state.ref,kind,state:'COMPLETED',status:'RECEIVED_FOR_PRIVATE_REVIEW',
      targetCount,receivedAt:time,updatedAt:time,productionAuthority:false,customerActivationPermitted:false}});
  };
  function respond(id,h,input,bytes,url) {
    const valid = current && h.cookie === '__Host-rhino_guest='+current.token;
    if (id==='bootstrap') {
      if (input.mode==='START_OR_RESUME') {
        assert.deepEqual(input,{mode:'START_OR_RESUME'});
        if(valid)return session();
        current=issue();
        state.starts++;
        ordinary=0;
        binding=challenge=null;
        return {...session(),cookie:cookie(current.token)};
      }
      assert.deepEqual(Object.keys(input).sort(),['challenge','mode','verificationNonce']);
      if(!valid || input.mode!=='ROTATION_CONFIRM' || !binding || input.challenge!==binding.challenge ||
        input.verificationNonce!==binding.nonce || input.verificationNonce===h['x-rhino-nonce']) return denied();
      state.confirmations++;
      return session();
    }
    if(!valid || current.csrf!==h['x-rhino-csrf'])return denied();
    if(id==='revoke'){
      current=null;
      state.commits.push('revoke');
      return {status:204,cookie:cookie('')};
    }
    if(++ordinary>60)return denied();
    switch(id){
      case 'catalog':return ok({maxMachinesPerSubmission:5,machines:[{title:'Example',machineKey:'example:1'}]});
      case 'support':
      case 'registration':{
        const {turnstileToken,...payload}=input;
        assert.equal(payload.contact.email,'synthetic@example.invalid');
        state.attempts.push({snapshot:hash(JSON.stringify(payload)),proof:hash(turnstileToken)});
        kind=input.kind;
        targetCount=input.machines?.length??1;
        attached=true;
        return result();
      }
      case 'read':return input.receipt===state.ref?result():denied();
      case 'begin':
        challenge='f5c_'+random(16);
        return ok({challenge,message:challengeMessage},202);
      case 'verify':
        if(!challenge || challenge!==input.challenge || input.code!==state.code)return denied();
        binding={challenge,nonce:h['x-rhino-nonce']};
        challenge=null;
        current=issue();
        state.commits.push('rotate');
        return {...result(),cookie:cookie(current.token)};
      case 'options':return attached && input.receipt===state.ref ?
        ok({targets:Array.from({length:targetCount},(_,index)=>({index,purposes:['PURCHASE','MACHINE_PHOTO']}))}):denied();
      case 'reserve':
        if(!attached || input.receipt!==state.ref)return denied();
        state.reservations.push(hash(bytes));
        if(state.reservations[0]!==hash(bytes))return denied();
        state.files=input.samples;
        return ok({group,slots:state.files.length,version:state.version});
      case 'sample':return ok(Buffer.from(samples[url.split('/').at(-1)]));
      case 'upload':{
        const [, , , , ref, slot]=url.split('/');
        const version=Number(h['x-rhino-reservation-version']);
        const accepted=ref===group && version===state.version && bytes.equals(samples[state.files[slot]]);
        state.uploads.push({version,accepted,digest:hash(bytes),length:bytes.length});
        return accepted ? ok({state:'QUARANTINED',admission:false}) : denied();
      }
      default: throw Error('Unexpected operation');
    }
  }

  const harness=await tradeHarness(t,async(req,res)=>{
    const h=req.headers;
    const id=baseline.routes.find(r=>r.method===(h['access-control-request-method']||req.method) &&
      new RegExp(r.pathPattern).test(req.url))?.id;
    if(!id || h.origin!==shop)return res.writeHead(403).end();
    const headers=['x-rhino-gateway','x-rhino-time','x-rhino-nonce'];
    if(id!=='bootstrap')headers.push('x-rhino-csrf');
    if(!['catalog','sample'].includes(id))headers.push('content-type');
    if(id==='upload')headers.push('x-rhino-reservation-version');
    res.setHeader('Access-Control-Allow-Origin',shop);
    res.setHeader('Access-Control-Allow-Credentials','true');
    res.setHeader('Cache-Control','no-store');
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Headers',headers.join(','));
      res.setHeader('Access-Control-Allow-Methods',h['access-control-request-method']);
      return res.writeHead(204).end();
    }
    try {
      assert.deepEqual(Object.keys(h).filter(k=>k.startsWith('x-')||k==='content-type').sort(),headers.sort());
      assert.equal(h['x-rhino-gateway'],'1.2.0');
      assert.match(h['x-rhino-time'],/^\d{13}$/);
      assert.match(h['x-rhino-nonce'],/^[a-f0-9]{32}$/);
      // A browser can retransmit a request after a pooled socket closes.
      // Reject the duplicate before the operation or any fixture hook runs.
      if(nonces.has(h['x-rhino-nonce'])){
        state.wireReplays++;
        return res.writeHead(403,{'Content-Type':'application/json'}).end('{"code":"UNAVAILABLE"}');
      }
      nonces.add(h['x-rhino-nonce']);
      assert.ok(!h.authorization && !h.referer && !h['content-encoding']);
      if(id!=='bootstrap')assert.match(h['x-rhino-csrf'],/^[a-f0-9]{64}$/);
      if(id==='upload')assert.match(h['x-rhino-reservation-version'],/^[012]$/);
      if(req.method!=='GET')assert.equal(h['content-type'],id==='upload'?'application/octet-stream':'application/json');
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const bytes=Buffer.concat(chunks);
      const input=req.method==='POST'?JSON.parse(bytes):null;
      if(input)assert.equal(JSON.stringify(input),bytes.toString());
      if(req.method==='GET')assert.equal(bytes.length,0);
      const op=input?.mode==='ROTATION_CONFIRM'?'confirm':id;
      state.calls.push(op);
      await state.before?.(op,input);
      const reply=respond(id,h,input,bytes,req.url);
      if(reply.status===403)state.denials++;
      await state.after?.(op,reply);
      if(reply.drop==='before')return res.destroy();
      if(reply.cookie)res.setHeader('Set-Cookie',reply.cookie);
      if(reply.status===204)return res.writeHead(204).end();
      const binary=Buffer.isBuffer(reply.data);
      res.writeHead(reply.status,{'Content-Type':reply.type??(binary?'application/octet-stream':'application/json')});
      if(reply.drop==='after'){
        res.write('{"receipt":');
        await new Promise(resolve=>setTimeout(resolve,100));
        return res.destroy();
      }
      res.end(reply.raw??(binary?reply.data:JSON.stringify(reply.data)));
    } catch (error) {
      failures.push([id,error.name,error.stack.split('\n').find(line=>line.includes('b12a12-fixture.mjs:'))]);
      res.destroy();
    }
  });
  t.after(()=>assert.deepEqual(failures,[],'unexpected fixture envelope or test hook failure'));
  state.tab=async(existing,{noChannel=false,isolated=false,enabled=true}={})=>{
    const page=await harness.tab(existing);
    await page.addInitScript(({noChannel,isolated,enabled})=>{
      if(enabled)window.__rhinoDisposableTradeProfile='1.2.0';
      if(noChannel || isolated)window.BroadcastChannel=undefined;
      if(isolated)Storage.prototype.setItem=()=>{throw Error('Blocked');};
    },{noChannel,isolated,enabled});
    for(const name of ['gateway','evidence']){
      const file='rhino-customer-'+name+'.js';
      await page.route(shop+'/assets/'+file,route=>route.fulfill({path:'scripts/fixtures/epic-l-policy2-b12a12/'+file,
        contentType:'application/javascript'}));
    }
    return page;
  };
  return state;
}
