import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer,request} from 'node:https';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {chromium} from '@playwright/test';
import {customerGateway} from './lib/epic-l-policy2/b12a-gateway.mjs';
import {renderStorefront} from './lib/epic-l-policy2/storefront.mjs';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
import contract from '../data/epic-l-policy2-b12a-gateway.json' with {type:'json'};


const boot='/v1/customer-session/bootstrap', revoke='/v1/customer-session/revoke';
const catalog='/v1/catalog',registration='/v1/intake/registration',support='/v1/intake/support';
const status='/v1/customer-status/',evidence='/v1/customer-evidence/';
const hex=n=>randomBytes(n).toString('hex');
const token=kind=>'b08b2-test-pass:private_'+kind+':127.0.0.1:'+randomUUID();
const version={'X-Rhino-Gateway':contract.version};

async function browserProof(authority,shop){
  const browser=await chromium.launch({args:['--no-proxy-server','--host-resolver-rules=MAP *.rhino.test 127.0.0.1, MAP * ~NOTFOUND']});
  try{
    const context=await browser.newContext({ignoreHTTPSErrors:true});
    const page=await context.newPage();
    // Use the actual rendered page as the caller. Exercise the proposed transport
    // in test code only, with no overrides of deployed theme activation checks.
    await page.goto(shop+'/pages/machine-registration');
    assert.equal(await page.locator('main h1').innerText(),'Register a machine');
    const result=await page.evaluate(async ({authority,version,boot,catalog,status})=>{
      const send=(path,options)=>fetch('https://'+authority+path,{credentials:'include',redirect:'error',referrerPolicy:'no-referrer',...options});
      const response=await send(boot,{method:'POST',headers:{...version,'Content-Type':'application/json'},body:'{}'});
      const {csrf}=await response.json();
      const headers={...version,'X-Rhino-Time':String(Date.now()),'X-Rhino-CSRF':csrf,
        'X-Rhino-Nonce':crypto.randomUUID().replaceAll('-','')};
      const ok=await send(catalog,{headers});
      const unreadable=await send(status+'read',{method:'POST',headers:{...headers,
        'Content-Type':'application/json','X-Rhino-Nonce':crypto.randomUUID().replaceAll('-','')},
        body:JSON.stringify({receipt:'rcpt_'+crypto.randomUUID().replaceAll('-','')})});
      const missing=await send(catalog,{headers,credentials:'omit'});
      return [response.status,ok.status,(await ok.json()).machines.length,missing.status,unreadable.status,
        document.cookie,localStorage.length,sessionStorage.length,response.headers.get('set-cookie')];
    },{authority,version,boot,catalog,status});
    assert.deepEqual(result,[200,200,8,403,404,'',0,0,null]);
    const [cookie]=await context.cookies('https://'+authority);
    assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite==='Strict' && cookie.domain==='api.rhino.test');
    assert.equal((await context.cookies(shop)).length,0);
    assert.equal(page.url(),shop+'/pages/machine-registration');
    await page.goto(shop.replace('shop.','sibling.')+'/pages/machine-registration');
    const blocked=await page.evaluate(async ({authority,boot,version})=>{
      try{
        await fetch('https://'+authority+boot,{method:'POST',credentials:'include',
          headers:{...version,'Content-Type':'application/json'},body:'{}'});
        return false;
      }catch(err){return err.name==='TypeError';}
    },{authority,boot,version});
    assert.equal(blocked,true);
  }finally{await browser.close();}
}

test('B12A same-site transport, private custody and guest authority',{timeout:240000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'rhino-b12a-'));
  let server,app;
  t.after(async()=>{
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    await app?.close();
    await rm(dir,{recursive:true,force:true});
  });
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=api.rhino.test','-addext','subjectAltName=DNS:api.rhino.test,DNS:shop.rhino.test,DNS:sibling.rhino.test',
    '-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore'});
  const cert=await readFile(join(dir,'cert.pem'));
  const deliveries=[],upstreamPaths=[];
  let drift=0,loseIntake=true,loseUpload=true,leak=false;
  const now=()=>Date.now()+drift;
  const pending=Promise.withResolvers(),resume=Promise.withResolvers();
  let suspend=false;
  app=await startCustomerJourney({directory:join(dir,'workspace'),extendedRegistration:true,extendedSupport:true,
    customerEvidence:true,customerRecovery:true,recoveryOptions:{now,deliverFixture:async proof=>deliveries.push(proof)},
    evidenceOptions:{now,afterWrite:async()=>{if(loseUpload){
      loseUpload=false;
      throw Object.assign(new Error('fixture interruption'),{status:503});
    }}},
    testResponse:({path,result})=>{
      if(loseIntake && path===registration && result.receipt?.state==='COMPLETED'){loseIntake=false;return true;}
      return false;
    }});
  server=createServer({cert,key:await readFile(join(dir,'key.pem'))});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port,authority='api.rhino.test:'+port,shop='https://shop.rhino.test:'+port;
  const gateway=customerGateway({upstream:app.url,authority,shop,now,transport:async(url,options)=>{
    assert.equal(new URL(url).origin,app.url);
    upstreamPaths.push(new URL(url).pathname);
    const h=new Headers(options.headers);
    assert.ok(!h.has('Authorization') && !h.has('X-Employee') && !h.get('cookie')?.includes('staff'));
    const r=await fetch(url,options);
    if(suspend && url.endsWith(status+'read')){
      pending.resolve();
      await resume.promise;
    }
    if(leak && url.endsWith(status+'read')){
      const data=await r.json();
      data.receipt.employee={privateNotes:'synthetic-staff-canary'};
      return Response.json(data,{headers:{'x-employee':'synthetic-staff-canary','set-cookie':'staff=synthetic-staff-canary'}});
    }
    return r;
  }});
  const pageHtml=await renderStorefront('/pages/machine-registration');
  server.on('request',(req,res)=>{
    if(['shop.rhino.test:'+port,'sibling.rhino.test:'+port].includes(req.headers.host) && req.url==='/pages/machine-registration' && req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; connect-src https://"+authority});
      return res.end(pageHtml);
    }
    return gateway.handle(req,res);
  });
  const sql=(query,...args)=>app.db.prepare(query).bind(...args);
  const count=table=>sql('SELECT count(*) n FROM '+table).first('n');
  const send=(path,method,headers,bytes)=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',servername:'api.rhino.test',port,ca:cert,path,method,
      headers:{Host:authority,Origin:shop,...headers},agent:false},res=>{
      const chunks=[];
      res.on('data',b=>chunks.push(b));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
    });
    req.on('error',reject);
    req.end(bytes);
  });
  let checks=0,denials=0;
  function guest(){
    let cookie='',csrf='';
    return async(path,body,expected=200,extra={},method=body===undefined?'GET':Buffer.isBuffer(body)?'PUT':'POST')=>{
      const headers={...version,Cookie:cookie+'; staff=synthetic-staff-canary','X-Employee':'synthetic-staff-canary',
        ...(path===boot?{}:{'X-Rhino-CSRF':csrf,'X-Rhino-Time':String(now()),'X-Rhino-Nonce':hex(16)}),
        ...(body===undefined?{}:{'Content-Type':Buffer.isBuffer(body)?'application/octet-stream':'application/json'}),...extra};
      const bytes=body===undefined?undefined:Buffer.isBuffer(body)||typeof body==='string'?body:JSON.stringify(body);
      const r=await send(path,method,headers,bytes);
      assert.equal(r.status,expected,method+' '+path.split('/').slice(0,3).join('/'));
      assert.equal(r.headers['cache-control'],'no-store');
      assert.equal(r.headers['referrer-policy'],'no-referrer');
      assert.ok(!r.bytes.includes('synthetic-staff-canary') && !JSON.stringify(r.headers).includes('synthetic-staff-canary'));
      checks++;
      if(expected>=400){
        denials++;
        assert.deepEqual(JSON.parse(r.bytes),{code:'UNAVAILABLE'});
        assert.ok(!r.headers['set-cookie']);
        return;
      }
      const set=r.headers['set-cookie']?.[0];
      if(set){
        assert.match(set,/^__Host-rhino_guest=(?:[a-f0-9]{64})?; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=\d+$/);
        cookie=set.split(';')[0];
      }
      if(expected===204)return;
      if(r.headers['content-type']==='application/octet-stream')return r.bytes;
      const data=JSON.parse(r.bytes);
      if(path===boot)csrf=data.csrf;
      return data;
    };
  }

  await browserProof(authority,shop);
  const preflight={'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-rhino-gateway,content-type'};
  const ok=await send(boot,'OPTIONS',preflight);
  assert.equal(ok.status,204);
  assert.equal(ok.headers['access-control-allow-origin'],shop);
  assert.equal(ok.headers['access-control-allow-credentials'],'true');
  const cross=await send(boot,'OPTIONS',{...preflight,Origin:'https://other.rhino.test'});
  assert.equal(cross.status,403);
  assert.ok(!cross.headers['access-control-allow-origin']);
  assert.equal((await send(boot,'OPTIONS',{...preflight,'Access-Control-Request-Headers':'authorization'})).status,403);
  console.log('B12A Chromium credentialed CORS and host-only cookie passed');

  const owner=guest(),other=guest();
  const initialSession=await owner(boot,{});
  assert.deepEqual(await owner(boot,{}),initialSession);
  await other(boot,{});
  const initial=upstreamPaths.length;
  for(const headers of [{Origin:'null'},{Origin:'https://other.rhino.test'},{Origin:shop+':444'},
    {Host:'other.rhino.test'},{Authorization:'Bearer synthetic'},{'X-Rhino-CSRF':hex(32)},
    {'X-Rhino-Gateway':'0.9.0'},{'X-Rhino-Time':String(now()-61000)},{'X-Rhino-Time':String(now()+65000)},
    {'X-Rhino-Nonce':'invalid'},{'X-HTTP-Method-Override':'DELETE'}]){
    await owner(catalog,undefined,403,headers);
  }
  for(const p of ['/api/queue','/v1/receipts/example',catalog+'?receipt=example','/v1/customer-evidence/samples','/v1/catalog/']){
    await owner(p,undefined,404);
  }
  await owner(support,{employee:'synthetic'},422);
  await owner(status+'read','{"receipt":"x","receipt":"y"}',422);
  await owner(status+'begin','x'.repeat(4097),413);
  await owner(boot,{},415,{'Content-Type':'text/plain'});
  assert.equal(upstreamPaths.length,initial);
  const nonce={'X-Rhino-Nonce':hex(16)};
  const {machines}=await owner(catalog,undefined,200,nonce);
  await owner(catalog,undefined,403,nonce);
  const machine={machineKey:machines[0].machineKey,registrationPath:'NEW_REGISTRATION',firstUseState:'UNKNOWN',
    purchaseEvidenceChoice:'UNAVAILABLE',priorRegistrationChoice:'NOT_APPLICABLE'};
  const contact={email:'synthetic@example.invalid'};
  const reg={kind:'REGISTRATION',schemaVersion:'1.1.0',contact,idempotencyKey:'browser-'+randomUUID(),machines:[machine,machine]};
  const submit=()=>({...reg,turnstileToken:token('registration')});
  await owner(registration,{...reg,turnstileToken:token('support')},422);
  await owner(registration,submit(),503);
  assert.equal(await count('private_registrations'),2);
  const retry=submit();
  const [a,b]=await Promise.all([owner(registration,retry,202),owner(registration,submit(),202)]);
  assert.deepEqual(a,b);
  assert.equal(a.receipt.targetCount,2);
  const ref={receipt:a.receipt.receiptId};
  await owner(registration,retry,409);
  await owner(registration,{...submit(),machines:[machine]},409);
  await other(registration,submit(),403);
  assert.equal(await count('intake_receipts'),1);
  const hazard={kind:'SUPPORT',schemaVersion:'1.0.0',contact,idempotencyKey:'browser-'+randomUUID(),
    category:'TECHNICAL_GUIDANCE',summary:'SYNTHETIC: Example machine question',safetyConcern:'YES'};
  const first=()=>owner(support,{...hazard,turnstileToken:token('support')},202);
  const [caseA,caseB]=await Promise.all([first(),first()]);
  assert.deepEqual(caseA,caseB);
  assert.equal(await count('private_support_cases'),1);
  assert.equal(await count('intake_receipts'),2);
  assert.equal(await sql('SELECT state FROM private_support_cases').first('state'),'SAFETY_HOLD');
  await owner(status+'read',ref);
  leak=true;
  await owner(status+'read',ref,503);
  leak=false;
  console.log('B12A exact retries, concurrent writes and response suppression passed');

  await other(evidence+'options',ref,403);
  const options=await owner(evidence+'options',ref);
  assert.equal(options.targets.length,2);
  const manifest={...ref,targetIndex:1,purpose:'PURCHASE',samples:['purchase-document']};
  const {group}=await owner(evidence+'reserve',manifest);
  const put=evidence+'upload/'+group+'/0';
  const pdf=await owner(evidence+'sample/purchase-document');
  await owner(put,undefined,404);
  await other(put,pdf,403);
  await owner(put,Buffer.from('synthetic mismatch'),422);
  await owner(evidence+'reserve',{...manifest,samples:['machine-photo']},409);
  await owner(put,pdf,503);
  assert.equal(await count('b11f4_stored'),0);
  const key='b11f4/'+group+'/0/original';
  const stored=await app.bucket.head(key);
  assert.ok(stored);
  drift+=601000;
  await owner(put,pdf,403);
  assert.equal((await owner(evidence+'reserve',manifest)).group,group);
  assert.deepEqual(await owner(put,pdf),{state:'QUARANTINED',admission:false});
  await owner(put,pdf);
  assert.equal(await count('b11f4_stored'),1);
  assert.equal(await count('b11f4_renewals'),1);
  const object=await app.bucket.get(key);
  assert.equal(object.version,stored.version);
  assert.equal(createHash('sha256').update(Buffer.from(await object.arrayBuffer())).digest('hex'),contract.generatedSha256['purchase-document']);
  console.log('B12A interrupted object write, exact renewal and immutable readback passed');

  // Revoke after private read but before the response crosses the gateway.
  suspend=true;
  const lateRead=owner(status+'read',ref,403);
  await Promise.race([pending.promise,lateRead.then(()=>assert.fail('read was not suspended'))]);
  try{await owner(revoke,{},204);}finally{suspend=false;resume.resolve();}
  await lateRead;
  await owner(status+'read',ref,403);
  await owner(boot,{});
  await owner(status+'read',ref,404);
  await owner(evidence+'options',ref,403);
  const unknown={receipt:'rcpt_'+hex(16)};
  await other(status+'read',unknown,404);
  await other(status+'read',ref,404);
  const dummy=await other(status+'begin',unknown,202);
  assert.equal(deliveries.length,0);
  const real=await other(status+'begin',ref,202);
  assert.equal(deliveries.length,1);
  assert.equal(dummy.message,real.message);
  assert.deepEqual(Object.keys(dummy),Object.keys(real));
  assert.notEqual(dummy.challenge,real.challenge);
  const proof={challenge:real.challenge,code:deliveries[0].code};
  await owner(status+'verify',proof,404);
  await other(status+'verify',{...proof,code:hex(32)},404);
  const recovered=await other(status+'verify',proof);
  assert.deepEqual(recovered,a);
  await other(status+'read',ref,403); // CSRF rotated
  await other(boot,{});
  await other(status+'verify',proof,404);
  await other(status+'read',ref);
  await other(status+'read',{receipt:caseA.receipt.receiptId},404);
  await other(evidence+'options',ref,403);
  await other(evidence+'reserve',manifest,403);
  await other(put,pdf,403);
  await sql('UPDATE intake_receipts SET receipt_token_revoked_at=? WHERE receipt_id=?',new Date(now()).toISOString(),ref.receipt).run();
  await other(status+'read',ref,404);
  for(let i=0;i<5;i++)await owner(status+'begin',unknown,202);
  await owner(status+'begin',unknown,429);
  const expired=await other(status+'begin',{receipt:caseA.receipt.receiptId},202);
  assert.equal(deliveries.length,2);
  drift+=301000;
  await other(status+'verify',{challenge:expired.challenge,code:deliveries[1].code},404);
  drift+=1801000;
  await other(status+'read',ref,403);
  await owner(catalog,undefined,403);
  const metrics=gateway.metrics();
  assert.ok(Object.keys(metrics).every(key=>/^[a-z]+ \d{3}$/.test(key)));
  assert.equal(await count('private_registrations'),2);
  assert.equal(await count('b11f4_groups'),1);
  assert.equal((await app.bucket.list({prefix:'b11f4/'})).objects.length,1);
  console.log('B12A_METRICS',JSON.stringify({checks,denials,deliveries:deliveries.length,metrics}));
});
