// Source review only. No CLI, import-time fixture setup or runtime unlock.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:https';
import {basename,join} from 'node:path';
import {pathToFileURL} from 'node:url';

const executionPermitted=false;
const shop='https://shop.rhino.test:4443', sibling='https://sibling.rhino.test:4443';
const api='https://api.rhino.test:4443', local='127.0.0.1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const contract='b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e';
const backend='0b6b8f12e7de838b53f668d98c3c32a3291d9bea';

async function frontend(lab,port,stop){
  const {renderStorefront}=await import('../storefront.mjs');
  const proposal=JSON.parse(await readFile('data/epic-l-policy2-storefront-proposal.json'));
  const pages=new Set([...proposal.routes.map(r=>r.path),proposal.retain]);
  const assets=new Map();
  for(const pin of lab.entry.pins.profile){
    const bytes=await readFile(pin.path);
    assert.equal(sha(bytes),pin.sha256);
    assets.set('/assets/'+basename(pin.path),bytes);
  }
  assert.equal(assets.size,6);
  const server=createServer({key:lab.front.key,cert:lab.front.cert},async(req,res)=>{
    try{
      const host=req.headers.host,origin='https://'+host;
      if(![shop,sibling].includes(origin)||req.headersDistinct.host?.length!==1||
        req.socket.servername!==new URL(origin).hostname||req.socket.localAddress!==local||
        req.socket.remoteAddress!==local||req.socket.localPort!==port||req.method!=='GET'||
        req.headers.cookie||req.headers.authorization)return res.writeHead(403).end();
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      if(pages.has(req.url)){
        const html=await renderStorefront(req.url,{host});
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':
          "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'; connect-src "+api});
        return res.end(html);
      }
      if(/^\/assets\/[\w.-]+\.(css|js|svg)$/.test(req.url)){
        const type={js:'application/javascript',css:'text/css',svg:'image/svg+xml'}[req.url.split('.').pop()];
        if(/^\/assets\/rhino-customer-.*\.js$/.test(req.url)&&(!assets.has(req.url)||origin!==shop)){
          stop();
          return res.writeHead(403).end();
        }
        const body=assets.get(req.url)??await readFile(req.url.slice(1));
        return res.writeHead(200,{'Content-Type':type}).end(body);
      }
      res.writeHead(404).end();
    }catch{stop();res.destroy();}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,local,ok));
  return server;
}

async function privateListener(lab,state){
  // Owner attests read-only export incl. transitive source, migrations, contract and dependencies.
  assert.equal(await lab.verifyExport(backend,'6695efb559840248204c6b8eb5dfd1bb25efba77'),true);
  const moduleURL=name=>pathToFileURL(join(lab.backendRoot,'server/epic-l-policy2-lifecycle',name)).href;
  const {createPrivateGatewayService}=await import(moduleURL('gateway-private-service.mjs'));
  const {createLocalGatewayTransport,contractDigest}=await import(moduleURL('gateway-r4b-transport.mjs'));
  assert.equal(contractDigest,contract);
  const serviceBinding=Object.freeze({});
  const {db,bucket,now,perimeterNow,deliverFixture,beforeCommit,beforeDomain,beforeVerifyCommit,
    beforeEvidenceWrite,afterEvidenceWrite}=state;
  const service=await createPrivateGatewayService(db,{serviceBinding,now,bucket,deliverFixture,
    tokenSecret:randomBytes(32).toString('hex'),beforeCommit,beforeDomain,beforeVerifyCommit,
    beforeEvidenceWrite,afterEvidenceWrite});
  return createLocalGatewayTransport({mode:'LOCAL_SYNTHETIC_R4B',service,serviceBinding,now,perimeterNow,
    csrfSecret:randomBytes(32),key:lab.api.key,cert:lab.api.cert});
}

function tabs(browser,state,stop){
  return async (handle,{context,enabled=true,negative=false,silent=false,isolated=false,js=true,width=1140}={})=>{
    const ctx=context??await browser.newContext({serviceWorkers:'block',javaScriptEnabled:js,viewport:{width,height:900}});
    if(!context){
      ctx.on('request',req=>{
        const u=new URL(req.url());
        if(![api,shop,sibling].includes(u.origin)||u.username||u.password||u.search||u.hash)stop();
        if(u.origin===api)state.monitor.apiAttempt(req.method()); // counter only
      });
      await ctx.addInitScript(({shop,enabled,silent,isolated})=>{
        if(enabled&&location.origin===shop&&window.top===window)window.__rhinoDisposableTradeProfile='1.2.0';
        if(isolated)Object.defineProperty(window,'localStorage',{get(){throw Error('Unavailable');}});
        if(silent)Object.defineProperty(window,'BroadcastChannel',{value:undefined});
      },{shop,enabled,silent,isolated});
    }
    const p=await ctx.newPage();
    p.setDefaultTimeout(25000);
    p.on('pageerror',stop);
    await state.clock.attach(p);
    const url=(negative?sibling:shop)+'/pages/'+handle;
    const before=state.monitor.attempts();
    const response=await p.goto(url,{waitUntil:'load'});
    assert.ok(response?.ok()&&p.url()===url&&!response.request().redirectedFrom());
    assert.equal((await response.serverAddr())?.ipAddress,local);
    assert.ok(await response.securityDetails());
    assert.equal(state.monitor.attempts(),before);
    return p;
  };
}

async function trial(lab,scenario,variant){
  const port=lab.front.port;
  assert.ok(Number.isInteger(port)&&port>=1024&&port<=65535&&port!==4443);
  let state,transport,server,browser,stopped=false,completed=false,summary;
  const stop=()=>{if(!stopped){stopped=true;lab.freezeAdmissions();}};
  try{
    state=await lab.fresh({scenario:scenario.id,variant,compatibilityDate:'2026-10-30',persistent:false});
    assert.equal(await state.verifyEmptyD1R2AndGuards(),true);
    assert.equal(await state.clock.verifyEpochAndBarriers(),true);
    transport=await privateListener(lab,state);
    assert.deepEqual(await transport.start(),{address:local,port:4443});
    server=await frontend(lab,port,stop);
    const {chromium}=await import('@playwright/test');
    const resolver='MAP shop.rhino.test 127.0.0.1:'+port+', MAP sibling.rhino.test 127.0.0.1:'+port+
      ', MAP api.rhino.test 127.0.0.1:4443, MAP * ~NOTFOUND';
    browser=await chromium.launch({executablePath:lab.shell,args:['--no-proxy-server','--host-resolver-rules='+resolver]});
    assert.equal(browser.version(),'149.0.7827.55');
    assert.equal(await lab.verifyBrowserTrustAndListeners(browser,port),true);
    assert.equal(stopped,false);
    const tab=tabs(browser,state,stop);
    const observation=await scenario.exercise({tab,variant,control:state.control,monitor:state.monitor});
    await browser.close();
    browser=undefined;
    await state.drain();
    assert.equal(await state.monitor.noUnexpectedTrafficOrDisclosures(),true);
    assert.equal(transport.counts().active,0);
    // Custodian reads private authority independently, including late or partial effects.
    const review=await state.reconcile(scenario.id,variant,transport.counts());
    assert.ok(!stopped&&review.authoritySettled===true&&review.custodySettled===true);
    assert.equal(review.id,scenario.id);
    assert.equal(review.variant,variant);
    assert.deepEqual(review.observedChecks,scenario.required);
    assert.equal(review.allSatisfied,true);
    summary={id:scenario.id,variant,checks:scenario.required.length};
    if(scenario.id==='R4-C05'){
      assert.ok(['OBSERVED','UNOBSERVED'].includes(observation));
      summary.automatic=observation;
    }
    completed=true;
  }catch{stop();}
  finally{
    const steps=[()=>browser?.close(),()=>state?.drain(),()=>transport?.stop(),
      ()=>server?.listening?new Promise((ok,fail)=>server.close(e=>e?fail(e):ok())):undefined,
      async()=>assert.equal(await lab.portsReleased([4443,port]),true)];
    for(const close of steps)try{await close();}catch{stop();}
    if(!completed||stopped)throw Error('STOP');
    assert.equal(await state.verifyFinalSettlement(),true);
    assert.equal(await state.disposeAndVerify(),true);
  }
  return summary;
}

export async function reviewOnly(lab){
  if(!executionPermitted)throw Error('R4C SOURCE REVIEW ONLY');
  // No custodian adapter supplied. A new reviewed source pin is mandatory.
  try{
    assert.equal(lab.mode,'LOCAL_SYNTHETIC_R4C');
    for(const id of ['G01','G02','G03','G04','G05','G06','G07','G08']){
      assert.equal(await lab.verifySignedGate(id),true);
    }
    assert.equal(await lab.verifyRunnerAndTradeExport(),true);
    assert.equal(await lab.verifyEnclosureAndNegativeTrust(),true);
    assert.equal(sha(await readFile(process.execPath)),'58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f');
    assert.equal(sha(await readFile(lab.shell)),'28016df6864d302434c9231e1f9f1a8a7ecc512cb2fe3faabb2a36130b96bcf1');
    const {cases}=await import('./cases.mjs');
    assert.deepEqual(cases.map(c=>[c.id,c.name]),lab.entry.caseGroups.map(c=>[c.id,c.name]));
    const results=[];
    for(const scenario of cases)for(const variant of scenario.variants)results.push(await trial(lab,scenario,variant));
    assert.equal(await lab.verifyKeysTrustAndWorkspaceDestroyed(),true);
    return results;
  }catch{
    try{await lab.isolateAndPreserveIncident();}catch{/* Stop authority remains external. */}
    throw Error('STOP AND RECONCILE');
  }
}
