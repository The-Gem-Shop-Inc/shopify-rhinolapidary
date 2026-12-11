import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,randomUUID,generateKeyPairSync} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {canonical,digest,signedBytes,openArchive} from '../server/epic-l-policy2-lifecycle/archive-format.mjs';
import {APPLICATION,ENVIRONMENT,AUDIENCE,ISSUER,POLICY,scopeDigest,signSyntheticTransport} from '../server/epic-l-policy2-security/protocol.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const mode='B11S2_LOCAL_SYNTHETIC';
const archiveRef='b11s2_fixture_archive_1';
const target='b11s_isolated_target_fixture_1';
const doc={manifest:{archiveRef,purpose:'backup'},sets:[{name:'fixture',records:[{note:'generated synthetic only'}]}]};
const pair=()=>generateKeyPairSync('ed25519');
const pub=k=>k.publicKey.export({format:'der',type:'spki'}).toString('base64');
const priv=k=>k.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
const binding=(key)=>key.toString('base64');
const harness=`export default {async fetch(req,env){
  if(req.method!=='POST')return new Response(null,{status:404});
  const path=new URL(req.url).pathname;
  if(!['/issue','/execute','/status','/revoke'].includes(path))return new Response(null,{status:404});
  const a=await req.json();
  try{
    const value=path==='/issue'?await env.CUSTODY.issue(...a):path==='/execute'?await env.CUSTODY.execute(...a):path==='/status'?await env.CONTROL.status(...a):await env.CONTROL.revoke(...a);
    return Response.json(value);
  }catch{return Response.json({ok:false,code:'CUSTODY_OUTCOME_UNCERTAIN'},{status:503});}
}};`;
const base={applicationId:APPLICATION,environment:ENVIRONMENT,audience:AUDIENCE};
test('real local workerd private RPC and SQLite Durable Object custody; restart, rotation and revocation', {timeout:120000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'rhino-b11s2-'));
  const identity=pair(),control=pair(),sign1=pair(),sign2=pair(),wrap1=randomBytes(32),wrap2=randomBytes(32),transport=randomBytes(32);
  const catalog1={revision:'b11s2_catalog_1',environment:ENVIRONMENT,wrapping:[{ref:'b11s_wrap_v1',state:'ACTIVE',binding:'RHINO_SYNTHETIC_WRAP_V1'}],attestors:[{ref:'b11s_sign_v1',state:'ACTIVE',privateBinding:'RHINO_SYNTHETIC_SIGN_V1',publicKey:pub(sign1)}]};
  const catalog2={revision:'b11s2_catalog_2',environment:ENVIRONMENT,wrapping:[{...catalog1.wrapping[0],state:'READ_ONLY'},{ref:'b11s_wrap_v2',state:'ACTIVE',binding:'RHINO_SYNTHETIC_WRAP_V2'}],attestors:[{...catalog1.attestors[0],state:'VERIFY_ONLY',privateBinding:null},{ref:'b11s_sign_v2',state:'ACTIVE',privateBinding:'RHINO_SYNTHETIC_SIGN_V2',publicKey:pub(sign2)}]};
  const grants=['SEAL_ARCHIVE','OPEN_ARCHIVE'].flatMap(action=>[{principalRef:'fixture_requester',authority:'REQUEST'},{principalRef:'fixture_approver',authority:'APPROVE'}].map(x=>({...x,archiveRef,action,expiresMs:Date.now()+3600000})));
  const {outputFiles}=await build({absWorkingDir:root,entryPoints:['server/epic-l-policy2-security/workerd-custody.mjs'],bundle:true,platform:'node',format:'esm',external:['cloudflare:workers'],write:false});
  let mf;
  t.after(async()=>{await mf?.dispose();wrap1.fill(0);wrap2.fill(0);transport.fill(0);await rm(dir,{recursive:true,force:true});});
  async function start(catalog,omitKey=false,keyGate){
    const options=convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[
      {name:'harness',compatibilityDate:'2026-10-30',modules:true,script:harness,serviceBindings:{CUSTODY:{name:'custody',entrypoint:'CustodyService'},CONTROL:{name:'custody',entrypoint:'FixtureControl'}}},
      {name:'custody',compatibilityDate:'2026-10-30',compatibilityFlags:['nodejs_compat'],modules:[{type:'ESModule',path:join(root,'b11s2-bundle.mjs'),contents:outputFiles[0].text}],
       durableObjects:{COORDINATOR:{className:'CustodyCoordinator',useSQLite:true}},...(keyGate?{serviceBindings:{FIXTURE_KEY_GATE:keyGate}}:{}),bindings:{CUSTODY_MODE:mode,CUSTODY_ENVIRONMENT:ENVIRONMENT,FIXTURE_GRANTS:JSON.stringify(grants),
        FIXTURE_IDENTITY_PUBLIC_KEY:pub(identity),FIXTURE_CONTROL_PUBLIC_KEY:pub(control),FIXTURE_TRANSPORT_KEY:binding(transport),FIXTURE_TARGET_REF:target,FIXTURE_CATALOG:JSON.stringify(catalog),
        RHINO_SYNTHETIC_WRAP_V1:binding(wrap1),...(!omitKey?{RHINO_SYNTHETIC_WRAP_V2:binding(wrap2)}:{}),RHINO_SYNTHETIC_SIGN_V1:priv(sign1),RHINO_SYNTHETIC_SIGN_V2:priv(sign2)}}]});
    options.resourcePersistencePath=dir;
    mf=new Miniflare(options);
    await mf.ready;
  }
  async function call(path,...args){const w=await mf.getWorker('harness');const r=await w.fetch('http://localhost/'+path,{method:'POST',body:JSON.stringify(args)});return r.json();}
  const ok=r=>{assert.equal(r.ok,true,JSON.stringify(r));return r.value;};
  const denied=(r,code)=>assert.deepEqual(r,{ok:false,code});
  function scope(input=doc,{action='SEAL_ARCHIVE',catalog=catalog1,version=1,changes={}}={}){
    return {applicationId:APPLICATION,environment:ENVIRONMENT,operationId:'b11s2_op_'+randomUUID(),action,archiveRef,purpose:'backup',payloadDigest:digest(Buffer.isBuffer(input)?input:canonical(input)),policyRevision:POLICY,catalogRevision:catalog.revision,keyRef:'b11s_wrap_v'+version,signerRef:'b11s_sign_v'+version,targetRef:action==='OPEN_ARCHIVE'?target:null,...changes};
  }
  function proof(s,principalRef,authority,key=identity){const claim={...base,issuer:'rhino-b11s2-fixture-identity',kind:'human',authority,scopeDigest:scopeDigest(s),principalRef,issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000};return {claim,signature:signedBytes(claim,key.privateKey)};}
  const issue=async s=>ok(await call('issue',s,proof(s,'fixture_requester','REQUEST'),proof(s,'fixture_approver','APPROVE')));
  function wire(s,p,changes={}){return signSyntheticTransport({version:'RHINO-CUSTODY-TRANSPORT-1',issuer:ISSUER,...base,keyRef:'b11s_transport_1',method:'POST',path:'/archive/execute',permitId:p.permitRef,scopeDigest:scopeDigest(s),issuedAtMs:Date.now(),nonce:'b11s2_nonce_'+randomUUID(),...changes},transport);}
  await start(catalog1);
  const direct=await mf.getWorker('custody');
  for(const path of ['/','/issue','/execute','/revoke','/status'])assert.equal((await direct.fetch('http://localhost'+path,{method:'POST',body:'{}'})).status,404);
  const s=scope();
  denied(await call('issue',s,proof(s,'fixture_requester','REQUEST',control),proof(s,'fixture_approver','APPROVE')),'CUSTODY_IDENTITY');
  denied(await call('issue',s,proof(s,'fixture_requester','REQUEST'),proof(s,'fixture_requester','APPROVE')),'CUSTODY_INDEPENDENT_APPROVAL');
  const p=await issue(s),w=wire(s,p);
  denied(await call('execute',s,doc,{...w,signature:randomBytes(32).toString('base64url')}),'CUSTODY_TRANSPORT');
  denied(await call('execute',{...s,applicationId:'sunder'},doc,w),'CUSTODY_SCOPE');
  const outcomes=await Promise.all([call('execute',s,doc,w),call('execute',s,doc,w)]);
  assert.equal(outcomes.filter(x=>x.ok).length,1);
  assert.equal(outcomes.find(x=>!x.ok).code,'CUSTODY_ALREADY_CLAIMED');
  const old=Buffer.from(outcomes.find(x=>x.ok).value.archive,'base64');
  assert.deepEqual(openArchive(old,{wrappingKey:()=>wrap1,archiveTrust:()=>sign1.publicKey}).document,doc);
  assert.equal(ok(await call('status',p.permitRef)).state,'CONFIRMED');
  const pending=scope(),pp=await issue(pending);
  await mf.dispose();mf=null;
  await start(catalog2,true);
  assert.equal(ok(await call('status',p.permitRef)).claims,1);
  denied(await call('execute',s,doc,wire(s,p)),'CUSTODY_ALREADY_CLAIMED');
  denied(await call('execute',pending,doc,wire(pending,pp)),'CUSTODY_CATALOG_CHANGED');
  const oldScope=scope(old,{action:'OPEN_ARCHIVE',catalog:catalog2}),op=await issue(oldScope);
  const opened=ok(await call('execute',oldScope,old.toString('base64'),wire(oldScope,op)));
  assert.deepEqual(opened,{documentDigest:digest(canonical(doc)),targetRef:target,restored:false});
  const badTarget=scope(old,{action:'OPEN_ARCHIVE',catalog:catalog2,changes:{targetRef:'b11s_isolated_target_wrong'}}),bp=await issue(badTarget);
  denied(await call('execute',badTarget,old.toString('base64'),wire(badTarget,bp)),'CUSTODY_TARGET');
  const retired=scope(doc,{catalog:catalog2}),rp=await issue(retired);
  denied(await call('execute',retired,doc,wire(retired,rp)),'CUSTODY_KEY_RETIRED');
  const unavailable=scope(doc,{catalog:catalog2,version:2}),up=await issue(unavailable);
  denied(await call('execute',unavailable,doc,wire(unavailable,up)),'CUSTODY_KEY_UNAVAILABLE');
  assert.equal(ok(await call('status',up.permitRef)).state,'UNCERTAIN');
  await mf.dispose();mf=null;
  await start(catalog2);
  denied(await call('execute',unavailable,doc,wire(unavailable,up)),'CUSTODY_ALREADY_CLAIMED');
  const current=scope(doc,{catalog:catalog2,version:2}),cp=await issue(current);
  const created=ok(await call('execute',current,doc,wire(current,cp)));
  const bytes=Buffer.from(created.archive,'base64');
  assert.equal(JSON.parse(bytes).header.keyRef,'b11s_wrap_v2');
  assert.deepEqual(openArchive(bytes,{wrappingKey:()=>wrap2,archiveTrust:()=>sign2.publicKey}).document,doc);
  const next=scope(doc,{catalog:catalog2,version:2}),np=await issue(next);
  const claim={...base,issuer:'rhino-b11s2-fixture-control',action:'REVOKE_FIXTURE_GRANT',principalRef:'fixture_approver',archiveRef,operation:'SEAL_ARCHIVE',authority:'APPROVE',expectedRevision:1,issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000};
  denied(await call('revoke',{claim,signature:signedBytes(claim,identity.privateKey)}),'CUSTODY_IDENTITY');
  const signed={claim,signature:signedBytes(claim,control.privateKey)};
  ok(await call('revoke',signed));
  denied(await call('revoke',signed),'CUSTODY_AUTHORITY_CHANGED');
  denied(await call('execute',next,doc,wire(next,np)),'CUSTODY_AUTHORITY');
  await mf.dispose();mf=null;
  await start(catalog2);
  denied(await call('execute',next,doc,wire(next,np)),'CUSTODY_AUTHORITY');
  denied(await call('issue',next,proof(next,'fixture_requester','REQUEST'),proof(next,'fixture_approver','APPROVE')),'CUSTODY_AUTHORITY');

  // Revocation after a durable claim, while the provider awaits its synthetic lookup.
  await mf.dispose();mf=null;
  let reached,release;
  const atGate=new Promise(resolve=>{reached=resolve;});
  const continueGate=new Promise(resolve=>{release=resolve;});
  await start(catalog2,false,async()=>{reached();await continueGate;return new Response(null,{status:204});});
  const race=scope(old,{action:'OPEN_ARCHIVE',catalog:catalog2}),racePermit=await issue(race);
  const execution=call('execute',race,old.toString('base64'),wire(race,racePermit));
  let timer;
  try{
    await Promise.race([atGate,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('lookup gate not reached')),10000);})]);
    assert.equal(ok(await call('status',racePermit.permitRef)).state,'PENDING');
    const revokeOpen={...claim,operation:'OPEN_ARCHIVE',issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000};
    ok(await call('revoke',{claim:revokeOpen,signature:signedBytes(revokeOpen,control.privateKey)}));
  }finally{clearTimeout(timer);release();}
  denied(await execution,'CUSTODY_AUTHORITY');
  const final=ok(await call('status',racePermit.permitRef));
  assert.equal(final.state,'UNCERTAIN');assert.equal(final.resultDigest,null);
});
