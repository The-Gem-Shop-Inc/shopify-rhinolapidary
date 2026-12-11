import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID,generateKeyPairSync} from 'node:crypto';
import {canonical,digest,openArchive,sealArchive} from '../server/epic-l-policy2-lifecycle/archive-format.mjs';
import {APPLICATION,ENVIRONMENT,AUDIENCE,ISSUER,POLICY,scopeDigest,signSyntheticTransport,createTransportVerifier} from '../server/epic-l-policy2-security/protocol.mjs';
import {createLocalCoordinator} from '../server/epic-l-policy2-security/local-coordinator.mjs';
import {createSyntheticArchiveProvider,createLocalCustodyService} from '../server/epic-l-policy2-security/archive-key-provider.mjs';

const record={manifest:{archiveRef:'b11s_fixture_archive_1',purpose:'backup'},sets:[{name:'synthetic_fixture',records:[{ref:'fixture_record_1'}]}]};
const transportRef='b11s_transport_1';
const expectedTables=['custody_grants','custody_nonces','custody_permits','custody_workspace'];
const makeKeys=()=>({wrap:randomBytes(32),pair:generateKeyPairSync('ed25519')});
const publicValue=keys=>keys.pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
const privateValue=keys=>keys.pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
const oldRef='b11s_wrap_v1',newRef='b11s_wrap_v2',oldSigner='b11s_sign_v1',newSigner='b11s_sign_v2';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'rhino-b11s-custody-'));
  const path=join(dir,'isolated.sqlite');
  let db=new DatabaseSync(path);
  let clock=Date.parse('2026-12-11T15:00:00.000Z');
  const now=()=>clock;
  const proofs=new Map();
  const key1=makeKeys(),key2=makeKeys(),transportKey=randomBytes(32);
  const verifyPrincipal=async evidence=>proofs.get(evidence)||null;
  const makeCoordinator=()=>createLocalCoordinator(db,{environment:ENVIRONMENT,verifyPrincipal,now});
  let coordinator=makeCoordinator();
  const wrappingBindings={RHINO_SYNTHETIC_WRAP_V1:{get:async()=>key1.wrap.toString('base64')},RHINO_SYNTHETIC_WRAP_V2:{get:async()=>key2.wrap.toString('base64')}};
  const attestationBindings={RHINO_SYNTHETIC_SIGN_V1:privateValue(key1),RHINO_SYNTHETIC_SIGN_V2:privateValue(key2)};
  const catalog1={revision:'b11s_catalog_v1',environment:ENVIRONMENT,
    wrapping:[{ref:oldRef,state:'ACTIVE',binding:'RHINO_SYNTHETIC_WRAP_V1'}],
    attestors:[{ref:oldSigner,state:'ACTIVE',privateBinding:'RHINO_SYNTHETIC_SIGN_V1',publicKey:publicValue(key1)}]};
  const catalog2={revision:'b11s_catalog_v2',environment:ENVIRONMENT,
    wrapping:[{ref:oldRef,state:'READ_ONLY',binding:'RHINO_SYNTHETIC_WRAP_V1'},{ref:newRef,state:'ACTIVE',binding:'RHINO_SYNTHETIC_WRAP_V2'}],
    attestors:[{ref:oldSigner,state:'VERIFY_ONLY',privateBinding:null,publicKey:publicValue(key1)},{ref:newSigner,state:'ACTIVE',privateBinding:'RHINO_SYNTHETIC_SIGN_V2',publicKey:publicValue(key2)}]};
  const verifyTransport=createTransportVerifier({keyRefs:[transportRef],readKey:async()=>transportKey,now});
  function service(catalog=catalog1,bindings=wrappingBindings,signers=attestationBindings){
    const provider=createSyntheticArchiveProvider({catalog,wrappingBindings:bindings,attestationBindings:signers,environment:ENVIRONMENT});
    return createLocalCustodyService({coordinator,provider,verifyTransport,environment:ENVIRONMENT});
  }
  function scope(input=record,{action='SEAL_ARCHIVE',catalog=catalog1,keyRef=oldRef,signerRef=oldSigner,changes={}}={}){
    return {applicationId:APPLICATION,environment:ENVIRONMENT,operationId:'b11s_op_'+randomUUID(),action,archiveRef:record.manifest.archiveRef,purpose:'backup',
      payloadDigest:digest(Buffer.isBuffer(input)?input:canonical(input)),policyRevision:POLICY,catalogRevision:catalog.revision,keyRef,signerRef,
      targetRef:action==='OPEN_ARCHIVE'?'b11s_isolated_target_'+randomUUID():null,...changes};
  }
  function proof(s,principalRef,authority,changes={}){
    const ref=randomUUID();
    proofs.set(ref,{kind:'human',applicationId:APPLICATION,environment:ENVIRONMENT,audience:AUDIENCE,authority,scopeDigest:scopeDigest(s),principalRef,expiresAtMs:now()+600000,...changes});
    return ref;
  }
  function grant(s,principalRef,authority,{revision=1,active=1}={}){
    db.prepare('INSERT OR REPLACE INTO custody_grants VALUES (?,?,?,?,?,?,?)').run(principalRef,s.archiveRef,s.action,authority,revision,now()+600000,active);
  }
  async function permit(s,{requester='fixture_requester',approver='fixture_approver'}={}){
    grant(s,requester,'REQUEST');grant(s,approver,'APPROVE');
    return coordinator.issue(s,proof(s,requester,'REQUEST'),proof(s,approver,'APPROVE'));
  }
  function wire(s,p,changes={}){
    return signSyntheticTransport({version:'RHINO-CUSTODY-TRANSPORT-1',issuer:ISSUER,audience:AUDIENCE,applicationId:APPLICATION,environment:ENVIRONMENT,
      keyRef:transportRef,method:'POST',path:'/archive/execute',permitId:p.permitRef,scopeDigest:scopeDigest(s),issuedAtMs:now(),nonce:'b11s_nonce_'+randomUUID(),...changes},transportKey);
  }
  const state=id=>db.prepare('SELECT state,result_digest FROM custody_permits WHERE permit_ref=?').get(id);
  t.after(async()=>{db.close();key1.wrap.fill(0);key2.wrap.fill(0);transportKey.fill(0);await rm(dir,{recursive:true,force:true});});
  return {key1,key2,transportKey,catalog1,catalog2,wrappingBindings,attestationBindings,service,scope,proof,grant,permit,wire,state,
    issue:(...args)=>coordinator.issue(...args),now,advance:ms=>clock+=ms,
    reopen(){db.close();db=new DatabaseSync(path);coordinator=makeCoordinator();},
    tables:()=>db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(x=>x.name),
    nonceCount:()=>db.prepare('SELECT count(*) AS n FROM custody_nonces').get().n};
}
test('exact archived bytes remain readable after version rotation; retired versions cannot encrypt',async t=>{
  const f=await fixture(t);
  const s=f.scope(),p=await f.permit(s);
  const bytes=await f.service().execute(s,record,f.wire(s,p));
  assert.deepEqual(openArchive(bytes,{wrappingKey:()=>f.key1.wrap,archiveTrust:()=>f.key1.pair.publicKey}).document,record);
  assert.equal(f.state(p.permitRef).state,'CONFIRMED');
  const rotated=f.service(f.catalog2);
  const old=f.scope(bytes,{action:'OPEN_ARCHIVE',catalog:f.catalog2}),op=await f.permit(old);
  assert.deepEqual(await rotated.execute(old,bytes,f.wire(old,op)),record);
  // An envelope generated by the accepted B11C format also remains compatible.
  const prior=sealArchive(record,{keyRef:oldRef,wrappingKey:f.key1.wrap,signerRef:oldSigner,signingKey:f.key1.pair.privateKey});
  const legacy=f.scope(prior,{action:'OPEN_ARCHIVE',catalog:f.catalog2}),lp=await f.permit(legacy);
  assert.deepEqual(await rotated.execute(legacy,prior,f.wire(legacy,lp)),record);
  const stale=f.scope(record,{catalog:f.catalog2}),sp=await f.permit(stale);
  await assert.rejects(rotated.execute(stale,record,f.wire(stale,sp)),{code:'CUSTODY_KEY_RETIRED'});
  const current=f.scope(record,{catalog:f.catalog2,keyRef:newRef,signerRef:newSigner}),cp=await f.permit(current);
  const newBytes=await rotated.execute(current,record,f.wire(current,cp));
  assert.equal(JSON.parse(newBytes).header.keyRef,newRef);
  assert.deepEqual(openArchive(newBytes,{wrappingKey:()=>f.key2.wrap,archiveTrust:()=>f.key2.pair.publicKey}).document,record);
  assert.deepEqual(f.tables(),expectedTables);
});
test('human approval, service authentication and exact operation scope are independently enforced',async t=>{
  const f=await fixture(t);const s=f.scope();
  f.grant(s,'fixture_requester','REQUEST');f.grant(s,'fixture_requester','APPROVE');
  await assert.rejects(f.issue(s,f.proof(s,'fixture_requester','REQUEST'),f.proof(s,'fixture_requester','APPROVE')),{code:'CUSTODY_INDEPENDENT_APPROVAL'});
  await assert.rejects(f.issue(s,{principalRef:'fixture_requester'},'unknown'),{code:'CUSTODY_IDENTITY'});
  await assert.rejects(f.issue(s,f.proof(s,'fixture_requester','REQUEST',{kind:'service'}),'unknown'),{code:'CUSTODY_IDENTITY'});
  const p=await f.permit(s),service=f.service(),signed=f.wire(s,p);
  await assert.rejects(service.execute({...s,applicationId:'filecabonet'},record,signed),{code:'CUSTODY_SCOPE'});
  await assert.rejects(service.execute({...s,environment:'PRODUCTION'},record,signed),{code:'CUSTODY_SCOPE'});
  await assert.rejects(service.execute({...s,payloadDigest:'a'.repeat(64)},record,signed),{code:'CUSTODY_TRANSPORT'});
  await assert.rejects(service.execute(s,record,{...signed,claim:{...signed.claim,audience:'foreign-audience'}}),{code:'CUSTODY_TRANSPORT'});
  await assert.rejects(service.execute(s,record,{...signed,signature:randomBytes(32).toString('base64url')}),{code:'CUSTODY_TRANSPORT'});
  await assert.rejects(service.execute(s,record,f.wire(s,p,{issuedAtMs:f.now()-30001})),{code:'CUSTODY_TRANSPORT'});
  assert.equal(f.state(p.permitRef).state,'READY');
  await assert.rejects(service.execute(s,{...record,sets:[]},signed),{code:'CUSTODY_PAYLOAD'});
  assert.equal(f.state(p.permitRef).state,'UNCERTAIN');
  await assert.rejects(service.execute(s,record,f.wire(s,p)),{code:'CUSTODY_ALREADY_CLAIMED'});
});
test('single claims and nonce consumption are durable across restart; revocation fences execution',async t=>{
  const f=await fixture(t);const s=f.scope(),p=await f.permit(s),signed=f.wire(s,p);
  const results=await Promise.allSettled([f.service().execute(s,record,signed),f.service().execute(s,record,signed)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(f.nonceCount(),1);
  f.reopen();
  await assert.rejects(f.service().execute(s,record,f.wire(s,p)),{code:'CUSTODY_ALREADY_CLAIMED'});
  await assert.rejects(f.permit(s),{code:'CUSTODY_OPERATION_EXISTS'});
  const second=f.scope(),sp=await f.permit(second);
  await assert.rejects(f.service().execute(second,record,f.wire(second,sp,{nonce:signed.claim.nonce})),{code:'CUSTODY_REPLAY'});
  assert.equal(f.state(sp.permitRef).state,'READY');
  f.grant(second,'fixture_approver','APPROVE',{revision:2,active:0});
  await assert.rejects(f.service().execute(second,record,f.wire(second,sp)),{code:'CUSTODY_AUTHORITY'});
  const third=f.scope(),tp=await f.permit(third);
  const service=f.service(f.catalog1,{...f.wrappingBindings,RHINO_SYNTHETIC_WRAP_V1:{get:async()=>{
    f.grant(third,'fixture_approver','APPROVE',{revision:2,active:0});return f.key1.wrap.toString('base64');
  }}});
  await assert.rejects(service.execute(third,record,f.wire(third,tp)),{code:'CUSTODY_AUTHORITY'});
  assert.equal(f.state(tp.permitRef).state,'UNCERTAIN');
  assert.equal(f.state(tp.permitRef).result_digest,null);
  const expired=f.scope(),ep=await f.permit(expired);f.advance(300001);
  await assert.rejects(f.service().execute(expired,record,f.wire(expired,ep)),{code:'CUSTODY_PERMIT'});
});
test('key unavailability, incorrect attestors and tampered archives fail closed without exposing provider errors',async t=>{
  const f=await fixture(t);const s=f.scope(),p=await f.permit(s);
  const failed=f.service(f.catalog1,{RHINO_SYNTHETIC_WRAP_V1:{get:async()=>{throw Error('private simulated provider diagnostic');}}});
  await assert.rejects(failed.execute(s,record,f.wire(s,p)),{code:'CUSTODY_KEY_UNAVAILABLE'});
  assert.equal(f.state(p.permitRef).state,'UNCERTAIN');
  f.reopen();
  await assert.rejects(f.service().execute(s,record,f.wire(s,p)),{code:'CUSTODY_ALREADY_CLAIMED'});
  const wrong=f.scope(),wp=await f.permit(wrong);
  await assert.rejects(f.service(f.catalog1,f.wrappingBindings,{RHINO_SYNTHETIC_SIGN_V1:privateValue(f.key2)}).execute(wrong,record,f.wire(wrong,wp)),{code:'CUSTODY_ATTESTOR_MISMATCH'});
  const original=sealArchive(record,{keyRef:oldRef,wrappingKey:f.key1.wrap,signerRef:oldSigner,signingKey:f.key1.pair.privateKey});
  const envelope=JSON.parse(original);envelope.body.tag=randomBytes(16).toString('base64');
  const tampered=Buffer.from(canonical(envelope)),open=f.scope(tampered,{action:'OPEN_ARCHIVE'}),op=await f.permit(open);
  let lookedUp=false;
  await assert.rejects(f.service(f.catalog1,{RHINO_SYNTHETIC_WRAP_V1:{get:async()=>{lookedUp=true;return f.key1.wrap.toString('base64');}}}).execute(open,tampered,f.wire(open,op)),{code:'CUSTODY_ARCHIVE_SIGNATURE'});
  assert.equal(lookedUp,false);
  const disabled=structuredClone(f.catalog2);disabled.wrapping[0].state='DISABLED';
  const ds=f.scope(original,{action:'OPEN_ARCHIVE',catalog:disabled}),dp=await f.permit(ds);
  await assert.rejects(f.service(disabled).execute(ds,original,f.wire(ds,dp)),{code:'CUSTODY_KEY_UNAVAILABLE'});
  const unknown=f.scope(original,{action:'OPEN_ARCHIVE',keyRef:'unknown_key_version'}),up=await f.permit(unknown);
  await assert.rejects(f.service().execute(unknown,original,f.wire(unknown,up)),{code:'CUSTODY_KEY_UNAVAILABLE'});
});
test('prototype rejects production mode and unrelated databases',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  assert.throws(()=>createLocalCoordinator(db,{environment:'PRODUCTION',verifyPrincipal:async()=>null}),{code:'CUSTODY_INACTIVE'});
  db.exec('CREATE TABLE unrelated_record (id TEXT)');
  assert.throws(()=>createLocalCoordinator(db,{environment:ENVIRONMENT,verifyPrincipal:async()=>null}),{code:'CUSTODY_WORKSPACE'});
});
