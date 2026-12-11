import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,cp,readFile,readdir,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
import {openB11C} from './lib/epic-l-policy2/b11c-local.mjs';
import {recoverIndependently} from './lib/epic-l-policy2/b11s4-recovery.mjs';
import {createRecoveryCapsule,verifyCatalog,verifyRecoveryApproval,openWithRecoveryCapsule,revision} from '../server/epic-l-policy2-security/independent-recovery.mjs';
import {canonical,hashDocument,signedBytes,decodeCanonical,digest,sealArchive} from '../server/epic-l-policy2-lifecycle/archive-format.mjs';
import {publish,archiveCustody,restrictionRegister} from '../server/epic-l-policy2-lifecycle/archive-custody.mjs';
import {APPLICATION,ENVIRONMENT} from '../server/epic-l-policy2-security/protocol.mjs';

const ed=()=>generateKeyPairSync('ed25519');
const rsa=()=>generateKeyPairSync('rsa',{modulusLength:3072});
const pub=k=>k.export({type:'spki',format:'der'}).toString('base64');
const row=(entry,key)=>({entry,signature:signedBytes(entry,key)});
const headOf=r=>({sequence:r.entry.sequence,digest:hashDocument(r),checkpoint:r.entry.checkpoint});
const signApproval=(claim,keys)=>({claim,signatures:keys.map(k=>signedBytes(claim,k))});

test('witnessed catalog rejects rollback, key substitution, resurrection and foreign trust',()=>{
  const witness=ed(),attestor=ed(),other=ed(),source='b11s4_fixture_source',checkpoint='a'.repeat(64);
  const base={revision,applicationId:APPLICATION,environment:ENVIRONMENT,source,sequence:1,previous:null,checkpoint,
    wrapping:[{ref:'fixture_wrap_v1',state:'ACTIVE',capsuleDigest:'b'.repeat(64)}],
    attestors:[{ref:'fixture_sign_v1',state:'ACTIVE',publicKey:pub(attestor.publicKey)}]};
  const first=row(base,witness.privateKey);
  const next={...base,sequence:2,previous:hashDocument(first),
    wrapping:[{...base.wrapping[0],state:'DISABLED'}],attestors:[{...base.attestors[0],state:'VERIFY_ONLY'}]};
  const second=row(next,witness.privateKey),head=headOf(second);
  const trust={source,witnessKey:witness.publicKey,head};
  assert.equal(verifyCatalog([first,second],trust).wrapping[0].state,'DISABLED');
  assert.throws(()=>verifyCatalog([first],trust),{code:'RECOVERY_CATALOG_ROLLBACK'});
  assert.throws(()=>verifyCatalog([first,second],{...trust,witnessKey:other.publicKey}),{code:'RECOVERY_CATALOG_SIGNATURE'});
  assert.throws(()=>verifyCatalog([first,second],{...trust,source:'foreign_source'}),{code:'RECOVERY_CATALOG'});
  for(const changes of [
    {wrapping:[{...next.wrapping[0],state:'ACTIVE'}]},
    {wrapping:[{...next.wrapping[0],capsuleDigest:'c'.repeat(64)}]},
    {attestors:[{...next.attestors[0],publicKey:pub(other.publicKey)}]},
    {attestors:[{...next.attestors[0],state:'ACTIVE'}]}
  ]){
    const third=row({...next,...changes,sequence:3,previous:hashDocument(second)},witness.privateKey);
    assert.throws(()=>verifyCatalog([first,second,third],{...trust,head:headOf(third)}),{code:'RECOVERY_CATALOG_TRANSITION'});
  }
});

test('detached independently witnessed recovery without primary application or key files', {timeout:180000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'rhino-b11s4-'));
  let app;
  t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
  const primary=join(dir,'primary'),vault=join(dir,'independent-vault'),witnessDir=join(dir,'independent-witness');
  await mkdir(vault);await mkdir(witnessDir);
  app=await openB11C({directory:primary});
  const {reviewer,approver,scoped}=app.actors;
  const stmt=(sql,...args)=>app.db.prepare(sql).bind(...args);
  const approved=async(purpose,scope,extra={})=>{
    const {reference}=await app.service.prepare(reviewer,{purpose,scope,command:randomUUID(),...extra});
    await app.service.approve(approver,reference);return reference;
  };
  const backup=await approved('backup','disaster_recovery_backup');
  const result=await app.service.create(reviewer,backup);
  assert.equal(result.complete,true);
  const bytes=await app.custody.load(backup);
  const source=app.sourceIdentity;
  const recipients=[rsa(),rsa()],approvals=[ed(),ed()],witness=ed(),nextSigner=ed();
  const oldKey=app.keys.seal.keyRef,oldSigner=app.keys.seal.signerRef;
  const oldPublic=app.keys.open.archiveTrust(oldSigner);
  const capsule=createRecoveryCapsule({source,keyRef:oldKey,wrappingKey:app.keys.seal.wrappingKey,recipients:recipients.map(k=>k.publicKey)});
  const backupCheckpoint=await app.register.latest();
  const first=row({revision,applicationId:APPLICATION,environment:ENVIRONMENT,source,sequence:1,previous:null,
    checkpoint:backupCheckpoint.digest,wrapping:[{ref:oldKey,state:'ACTIVE',capsuleDigest:hashDocument(capsule)}],
    attestors:[{ref:oldSigner,state:'ACTIVE',publicKey:pub(oldPublic)}]},witness.privateKey);

  // Apply later restrictions before the primary environment becomes unavailable.
  const {reference:evidence,case_ref:caseRef,subject_ref:subject}=await stmt(`SELECT m.* FROM b11c_private_marks m
    JOIN private_support_cases c ON c.case_reference=m.case_ref WHERE c.state='CLOSED'`).first();
  await app.service.disposition(reviewer,await approved('disposition',evidence),{confirm:true});
  await app.service.recordRestriction(reviewer,await approved('identity_restriction',scoped,{replacement:approver}));
  const hold=await app.store.placeHold(reviewer,{subject,caseRef,kind:'INVESTIGATION',evidence:'b11s4_later_hold'});
  await app.service.checkpoint();
  const signed=await app.service.recoveryOrder(reviewer,await approved('restore',backup));
  const current=await app.register.latest();
  const nextKey=randomBytes(32);
  const nextCapsule=createRecoveryCapsule({source,keyRef:'b11s4_wrap_v2',wrappingKey:nextKey,recipients:recipients.map(k=>k.publicKey)});
  nextKey.fill(0);
  const second=row({...first.entry,sequence:2,previous:hashDocument(first),checkpoint:current.digest,
    wrapping:[{...first.entry.wrapping[0],state:'READ_ONLY'},{ref:'b11s4_wrap_v2',state:'ACTIVE',capsuleDigest:hashDocument(nextCapsule)}],
    attestors:[{...first.entry.attestors[0],state:'VERIFY_ONLY'},{ref:'b11s4_sign_v2',state:'ACTIVE',publicKey:pub(nextSigner.publicKey)}]},witness.privateKey);
  const head=headOf(second),history=[first,second],target='b11c_restore_'+randomUUID();
  const trust={source,witnessKey:witness.publicKey,restrictionKey:app.keys.register.publicKey,approvalKeys:approvals.map(k=>k.publicKey)};
  const claim={revision,applicationId:APPLICATION,environment:ENVIRONMENT,source,orderDigest:hashDocument(signed),
    catalogDigest:head.digest,checkpoint:head.checkpoint,archiveDigest:digest(bytes),target,expiresAt:Date.now()+240000};
  const approval=signApproval(claim,approvals.map(k=>k.privateKey));
  const approvalContext={signed,head,target,approvalKeys:trust.approvalKeys,now:Date.now()};
  verifyRecoveryApproval(approval,approvalContext);
  assert.throws(()=>verifyRecoveryApproval(approval,{...approvalContext,target:'b11c_restore_'+randomUUID()}),{code:'RECOVERY_INDEPENDENT_APPROVAL'});
  assert.throws(()=>verifyRecoveryApproval(approval,{...approvalContext,now:claim.expiresAt}),{code:'RECOVERY_INDEPENDENT_APPROVAL'});
  assert.throws(()=>verifyRecoveryApproval({...approval,signatures:[approval.signatures[0],approval.signatures[0]]},approvalContext),{code:'RECOVERY_INDEPENDENT_APPROVAL'});
  assert.throws(()=>verifyRecoveryApproval(approval,{...approvalContext,approvalKeys:[trust.approvalKeys[0],trust.approvalKeys[0]]}),{code:'RECOVERY_CUSTODIANS'});
  const catalog=verifyCatalog(history,{source,witnessKey:trust.witnessKey,head});
  const openInput={bytes,capsule,catalog,source,recipients:recipients.map(k=>k.privateKey)};
  assert.throws(()=>openWithRecoveryCapsule({...openInput,recipients:[recipients[0].privateKey]}),{code:'RECOVERY_CUSTODIANS'});
  assert.throws(()=>openWithRecoveryCapsule({...openInput,recipients:[recipients[0].privateKey,recipients[0].privateKey]}),{code:'RECOVERY_CUSTODIANS'});
  assert.throws(()=>openWithRecoveryCapsule({...openInput,capsule:nextCapsule}),{code:'RECOVERY_CAPSULE'});
  assert.throws(()=>openWithRecoveryCapsule({...openInput,catalog:{...catalog,wrapping:catalog.wrapping.map(r=>r.ref===oldKey?{...r,state:'DISABLED'}:r)}}),{code:'RECOVERY_KEY_DISABLED'});

  // Only ciphertext, encrypted shares, public trust and signed restrictions are copied.
  await publish(vault,'capsule.json',Buffer.from(canonical(capsule)));
  await publish(vault,'catalog.json',Buffer.from(canonical(history)));
  await publish(witnessDir,'head.json',Buffer.from(canonical(head)));
  await cp(join(primary,'encrypted-archives'),join(vault,'archives'),{recursive:true});
  await cp(join(primary,'restriction-register'),join(vault,'restrictions'),{recursive:true});
  await cp(join(primary,'independent-checkpoints'),join(witnessDir,'restrictions'),{recursive:true});
  await cp(join(primary,'detached-recovery-orders'),join(vault,'claims'),{recursive:true});
  const kit={ddl:app.ddl,openTarget:app.openTarget,restoreResources:app.restoreResources,validateResources:app.validateResources};
  const reopenTarget=app.reopenTarget;
  const registerSigner=app.keys.register.signer;
  await app.close();
  app.keys.seal.wrappingKey.fill(0);
  app=undefined;
  // Remove ONLY this test-created primary workspace. No existing demo or customer data is touched.
  await rm(primary,{recursive:true,force:true});
  await assert.rejects(access(join(primary,'separate-synthetic-authority')));
  const readJson=async path=>decodeCanonical(await readFile(path),2*1024*1024);
  const independentRegister=await restrictionRegister(join(vault,'restrictions'),join(witnessDir,'restrictions'),source,
    {signer:registerSigner,publicKey:trust.restrictionKey});
  const options={...kit,history:await readJson(join(vault,'catalog.json')),capsule:await readJson(join(vault,'capsule.json')),
    recipients:recipients.map(k=>k.privateKey),trust,readHead:()=>readJson(join(witnessDir,'head.json')),
    claimsDirectory:join(vault,'claims'),custody:await archiveCustody(join(vault,'archives')),register:independentRegister,target};
  await assert.rejects(recoverIndependently(signed,approval,{...options,trust:{...trust,witnessKey:trust.approvalKeys[0]}}),{code:'RECOVERY_CUSTODIANS'});
  await assert.rejects(recoverIndependently(signed,approval,{...options,history:[first]}),{code:'RECOVERY_CATALOG_ROLLBACK'});
  await assert.rejects(recoverIndependently(signed,approval,{...options,register:{latest:async()=>backupCheckpoint}}),{code:'RECOVERY_RESTRICTIONS_CHANGED'});
  assert.equal((await readdir(options.claimsDirectory)).filter(n=>n.endsWith('.used')).length,0);
  const restored=await recoverIndependently(signed,approval,options);
  assert.equal(restored.target,target);
  assert.equal(restored.restoredObjects,1);assert.equal(restored.quarantined,1);
  assert.equal(restored.applied.disposed,1);assert.equal(restored.applied.revocations,1);
  assert.equal(restored.applied.identityReplacements,1);assert.equal(restored.applied.laterHolds,1);
  assert.equal(restored.intake,false);assert.equal(restored.staffSessions,false);assert.equal(restored.externalTransports,false);
  const candidate=await reopenTarget(target);
  try{
    assert.equal(await candidate.db.prepare('SELECT state FROM staff_bindings WHERE staff_ref=?').bind(scoped).first('state'),'REVOKED');
    assert.ok(await candidate.db.prepare('SELECT 1 FROM b11_holds WHERE reference=?').bind(hold.reference).first());
    assert.equal((await candidate.bucket.list()).objects.length,1);
  }finally{await candidate.close();}
  await assert.rejects(recoverIndependently(signed,approval,options),{code:'RECOVERY_ORDER_USED'});
  assert.equal((await readdir(options.claimsDirectory)).filter(n=>n.endsWith('.used')).length,1);
  const receipt=await readJson(join(options.claimsDirectory,signed.order.reference+'.confirmed'));
  assert.equal(receipt.resultDigest,hashDocument(restored));
  assert.equal(receipt.target,target);
  console.log(JSON.stringify({records:restored.records,resources:restored.resources,objects:restored.restoredObjects,
    quarantined:restored.quarantined,applied:restored.applied,recoveryMs:restored.totalMs,catalogSequence:head.sequence,primaryUnavailable:true}));
});
