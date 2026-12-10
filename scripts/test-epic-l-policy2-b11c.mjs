import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID,randomBytes } from 'node:crypto';
import { mkdtemp,rm,unlink,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openB11C } from './lib/epic-l-policy2/b11c-local.mjs';
import { samplePng } from './lib/epic-l-policy2/b11b-fixture.mjs';
import { canonical,digest,openArchive,sealArchive } from '../server/epic-l-policy2-lifecycle/archive-format.mjs';
import { validateSnapshot } from '../server/epic-l-policy2-lifecycle/archive-snapshot.mjs';
import { executeRecoveryOrder,reconcileRecords } from '../server/epic-l-policy2-lifecycle/archive-restore.mjs';
import { createArchiveService } from '../server/epic-l-policy2-lifecycle/archive-service.mjs';

async function fixture(fn) {
  const directory=await mkdtemp(join(tmpdir(),'rhino-b11c-tests-'));
  const workspace=join(directory,'workspace');
  let app;
  try {
    await fn(async (options)=>{
      if (app) await app.close();
      app=await openB11C({directory:workspace,...options});
      return app;
    },async()=>{if(app){await app.close();app=undefined;}});
  } finally {
    if (app) await app.close();
    await rm(directory,{recursive:true,force:true});
  }
}
const stmt=(app,sql,...parameters)=>app.db.prepare(sql).bind(...parameters);
const prepare=async (app,purpose,scope,actor=app.actors.reviewer)=>(await app.service.prepare(actor,{purpose,scope,command:randomUUID()})).reference;
async function archive(app,purpose,scope) {
  const id=await prepare(app,purpose,scope);
  await app.service.approve(app.actors.approver,id);
  const result=await app.service.create(app.actors.reviewer,id);
  const bytes=await app.service.loadForCustody(app.actors.approver,id);
  return {id,result,bytes,document:openArchive(bytes,app.keys.open).document};
}
function table(document,name) { return document.sets.find((set)=>set.name===name)?.records; }

test('purpose-specific actual exports, envelope integrity, exact record coverage and snapshot fencing',async ()=>{
  await fixture(async (open)=>{
    let interfere=false;
    const app=await open({hook:async (stage)=>{
      if (interfere && stage==='snapshot') await stmt(app,"UPDATE b11c_workspace SET epoch=epoch+1").run();
    }});
    const {reviewer,approver,scoped,visitor}=app.actors;
    const registration=app.choices.portability.find(({kind})=>kind==='REGISTRATION').reference;
    const support=app.choices.portability.find(({kind})=>kind==='SUPPORT').reference;
    const closed=await stmt(app,'SELECT case_ref FROM b11c_private_marks ORDER BY source_event').all();
    const evidenceCase=await stmt(app,`SELECT r.case_ref FROM b11_evidence_revisions v JOIN b11_evidence_reservations r USING(reference)`).first('case_ref');
    assert.ok(closed.results.length>=2);
    await assert.rejects(prepare(app,'portability',registration,scoped),{code:'ARCHIVE_ACCESS_DENIED'});
    await assert.rejects(prepare(app,'case',evidenceCase,scoped),{code:'ARCHIVE_ACCESS_DENIED'});
    await assert.rejects(prepare(app,'backup','disaster_recovery_backup',visitor),{code:'ARCHIVE_ACCESS_DENIED'});
    assert.throws(()=>createArchiveService(app,{environment:'PRODUCTION'}),{code:'ARCHIVE_INACTIVE'});
    const pending=await prepare(app,'backup','disaster_recovery_backup');
    await assert.rejects(app.service.approve(reviewer,pending),{code:'INDEPENDENT_APPROVAL_REQUIRED'});
    await assert.rejects(app.service.create(reviewer,pending),{code:'INDEPENDENT_APPROVAL_REQUIRED'});
    await app.service.approve(approver,pending);
    interfere=true;
    await assert.rejects(app.service.create(reviewer,pending),{code:'ARCHIVE_SNAPSHOT_CHANGED'});
    interfere=false;
    const backup=await archive(app,'backup','disaster_recovery_backup');
    const admin=await archive(app,'archive','administrative_archive');
    assert.ok(backup.document.resources.resources.length);
    assert.ok(admin.document.resources.resources.length);
    assert.ok(admin.document.objects.every((object)=>object.status==='VERIFIED_METADATA'&&!Object.hasOwn(object,'bytes')));
    assert.ok(table(admin.document,'private_contact_values').every((row)=>!Object.hasOwn(row,'email')));
    assert.equal(backup.document.manifest.complete,true);
    assert.equal(backup.document.objects.length,2);
    assert.ok(backup.document.objects.some(({state,bytes})=>state==='QUARANTINED_OR_INCOMPLETE'&&bytes));
    assert.ok(table(backup.document,'notification_ledger').length);
    assert.ok(table(backup.document,'intake_receipts').every((r)=>r.receipt_token_hash==='DISABLED'&&r.receipt_token_expires_at===0));
    assert.equal(table(backup.document,'staff_workspace_guard').length,0);
    assert.ok(!backup.bytes.toString().includes('fixture@example.invalid'));
    const registrationExport=await archive(app,'portability',registration);
    assert.ok(table(registrationExport.document,'private_registrations').length);
    assert.equal(table(registrationExport.document,'private_contact_values')[0].email,'fixture@example.invalid');
    assert.equal(table(registrationExport.document,'private_support_cases').length,0);
    assert.equal(table(registrationExport.document,'staff_bindings'),undefined);
    const ordinary=await archive(app,'portability',support);
    assert.match(table(ordinary.document,'private_submission_payloads')[0].payload_json,/B11C separate ordinary case/);
    assert.equal(table(ordinary.document,'private_registrations').length,0);
    const review=await archive(app,'case',evidenceCase);
    assert.equal(review.document.objects.length,1);
    assert.ok(!Object.hasOwn(review.document.objects[0],'storageReference'));
    assert.ok(!review.document.objects.some((row)=>row.state!=='ADMITTED'));
    await assert.rejects(app.service.loadForCustody(reviewer,backup.id),{code:'ARCHIVE_ACCESS_DENIED'});
    assert.deepEqual((await app.service.verifyArchive(approver,backup.id)).objects,2);
    assert.throws(()=>openArchive(backup.bytes,{...app.keys.open,wrappingKey:()=>null}),{code:'ARCHIVE_KEY_UNAVAILABLE'});
    assert.throws(()=>openArchive(backup.bytes,{...app.keys.open,wrappingKey:()=>randomBytes(32)}),{code:'ARCHIVE_AUTHENTICATION'});
    const wire=JSON.parse(backup.bytes);
    wire.body.data=(wire.body.data[0]==='A'?'B':'A')+wire.body.data.slice(1);
    assert.throws(()=>openArchive(Buffer.from(canonical(wire)),app.keys.open),{code:'ARCHIVE_SIGNATURE'});
    assert.notEqual(digest(sealArchive(backup.document,app.keys.seal)),digest(backup.bytes));
    const validate=(doc)=>validateSnapshot(doc,{validateResources:app.validateResources});
    assert.throws(()=>validate({...backup.document,manifest:{...backup.document.manifest,schemaRevision:'unknown'}}),{code:'ARCHIVE_MANIFEST'});
    assert.throws(()=>validate({...backup.document,sets:backup.document.sets.slice(1)}),{code:'ARCHIVE_RECORD_SETS'});
    assert.throws(()=>validate({...backup.document,sets:[...backup.document.sets,backup.document.sets[0]]}),{code:'ARCHIVE_RECORD_SETS'});
    assert.throws(()=>validate({...backup.document,sets:[{...backup.document.sets[0],name:'../../hijack'},...backup.document.sets.slice(1)]}),{code:'ARCHIVE_RECORD_SETS'});
    assert.throws(()=>validate({...backup.document,objects:backup.document.objects.slice(1)}),{code:'ARCHIVE_OBJECT_COMPLETENESS'});
    assert.throws(()=>validate({...backup.document,objects:[{...backup.document.objects[0],bytes:samplePng({color:99}).toString('base64')},
      backup.document.objects[1]]}),/ARCHIVE_(OBJECT_INTEGRITY|FORMAT)/);
    assert.throws(()=>validate({...backup.document,resources:{...backup.document.resources,archiveDigest:'other'}}),{code:'ARCHIVE_RESOURCE_REVISION'});
    const missing=backup.document.objects[0];
    await app.bucket.delete('custody/'+missing.storageReference);
    const incomplete=await archive(app,'backup','disaster_recovery_backup');
    assert.equal(incomplete.result.complete,false);
    assert.equal(incomplete.document.objects.find(({reference})=>reference===missing.reference).status,'MISSING');
    await assert.rejects(prepare(app,'restore',incomplete.id),{code:'RECOVERY_INCOMPLETE_ARCHIVE'});
  });
});

test('a detached two-person order restores with the source closed and is usable once',async ()=>{
  await fixture(async (open,close)=>{
    const app=await open();
    const {reviewer,approver}=app.actors;
    const old=await archive(app,'backup','disaster_recovery_backup');
    const job=await prepare(app,'restore',old.id);
    await app.service.approve(approver,job);
    const signed=await app.service.recoveryOrder(reviewer,job);
    const trusted=await app.register.latest();
    const unfinished=await app.register.beginChange();
    const kit={keys:app.keys,custody:app.custody,register:app.register,now:()=>new Date().toISOString(),
      openTarget:app.openTarget,ddl:app.ddl,restoreResources:app.restoreResources,validateResources:app.validateResources,
      reserveOrder:app.reserveRecoveryOrder};
    await close();
    assert.equal(Object.hasOwn(kit,'db'),false);
    await assert.rejects(executeRecoveryOrder({...signed,order:{...signed.order,archiveRef:'forged_archive'}},kit),{code:'RECOVERY_ORDER_INVALID'});
    await assert.rejects(executeRecoveryOrder(signed,kit),{code:'RECOVERY_CHANGE_UNWITNESSED'});
    await app.register.settleChange(unfinished,trusted.digest);
    const recovered=await executeRecoveryOrder(signed,kit);
    assert.equal(recovered.restoredObjects,2);
    assert.equal(recovered.quarantined,1);
    await assert.rejects(executeRecoveryOrder(signed,kit),{code:'RECOVERY_ORDER_USED'});
    await unlink(join(app.dir,'separate-synthetic-authority','wrapping-v1.bin'));
    await assert.rejects(open(),{code:'ARCHIVE_KEY_UNAVAILABLE'});
  });
});

test('older encrypted backup restores fresh D1 and R2 with subsequent deletion, holds and staff revocation',async ()=>{
  await fixture(async (open)=>{
    let interruption=false;
    let app=await open({hook:async (stage)=>{
      if (interruption&&stage==='after-object-removal') throw new Error('Synthetic lost response');
    }});
    const {reviewer,approver,scoped}=app.actors;
    const {reference:evidence,case_ref:caseRef,subject_ref:subject}=await stmt(app,`SELECT m.* FROM b11c_private_marks m
      JOIN private_support_cases c ON c.case_reference=m.case_ref WHERE c.state='CLOSED'`).first();
    const safetyRef=await stmt(app,`SELECT m.reference FROM b11c_private_marks m JOIN private_support_cases c
      ON c.case_reference=m.case_ref WHERE c.state='SAFETY_HOLD'`).first('reference');
    await assert.rejects(prepare(app,'disposition',safetyRef),{code:'DISPOSITION_IDENTITY_OR_DEPENDENCY'});
    const hold=await app.store.placeHold(reviewer,{subject,caseRef,kind:'LEGAL',evidence:'b11c_test_overlap_legal'});
    const overlap=await app.store.createRequest(reviewer,subject,'access');
    await assert.rejects(prepare(app,'disposition',evidence),{code:'DISPOSITION_PRESERVATION_REQUIRED'});
    await app.store.releaseHold(approver,hold.reference,'b11c_test_release_legal');
    await assert.rejects(prepare(app,'disposition',evidence),{code:'DISPOSITION_PRESERVATION_REQUIRED'});
    // The synthetic privacy review is explicitly closed before eligibility.
    const proof=await stmt(app,'SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?',subject).first('evidence_ref');
    for (const [index,state] of ['VERIFIED','AUTHORIZED','DISCOVERED','ASSESSED','REJECTED'].entries()) {
      await app.store.advanceRequest(index===4?approver:reviewer,{...overlap,state,version:index+1,evidence:proof});
    }
    const backup=await archive(app,'backup','disaster_recovery_backup');
    const payload=await prepare(app,'payload_restriction',evidence);
    await app.service.approve(approver,payload);
    await app.service.recordRestriction(reviewer,payload);
    const restricted=reconcileRecords(backup.document,await app.register.latest());
    assert.equal(restricted.applied.pseudonymizations,1);
    assert.ok(!restricted.data.b11c_private_payloads.some(({reference})=>reference===evidence));
    assert.ok(await stmt(app,'SELECT 1 FROM b11c_private_payloads WHERE reference=?',evidence).first());
    const latest=await app.register.latest();
    assert.throws(()=>reconcileRecords(backup.document,{...latest,restrictions:{...latest.restrictions,holds:undefined}}),
      {code:'RECOVERY_RESTRICTIONS_INCOMPLETE'});
    const disposal=await prepare(app,'disposition',evidence);
    await app.service.approve(approver,disposal);
    const storage=await stmt(app,'SELECT storage_ref FROM b11_evidence_reservations WHERE reference=?',evidence).first('storage_ref');
    await assert.rejects(app.service.disposition(reviewer,disposal),{code:'DISPOSITION_CONFIRMATION_REQUIRED'});
    interruption=true;
    await assert.rejects(app.service.disposition(reviewer,disposal,{confirm:true}),{code:'DISPOSITION_RECONCILIATION_REQUIRED'});
    assert.equal(await app.objects.head(storage),null);
    await assert.rejects(app.store.placeHold(reviewer,{subject,caseRef,kind:'INVESTIGATION',evidence:'b11c_inflight_hold'}),/B11C_CUSTODY_RECONCILIATION_REQUIRED/);
    assert.ok(await stmt(app,'SELECT 1 FROM b11c_private_payloads WHERE reference=?',evidence).first());
    await app.service.disposition(reviewer,disposal,{confirm:true,reconcile:true});
    assert.equal(await stmt(app,'SELECT 1 FROM b11c_private_payloads WHERE reference=?',evidence).first(),null);
    assert.ok(await stmt(app,'SELECT 1 FROM b11c_private_marks WHERE reference=?',evidence).first());
    assert.ok(await stmt(app,'SELECT 1 FROM b11_evidence_revisions WHERE reference=?',evidence).first());
    const identity=(await app.service.prepare(reviewer,{purpose:'identity_restriction',scope:scoped,replacement:approver,command:randomUUID()})).reference;
    await app.service.approve(approver,identity);
    await app.service.recordRestriction(reviewer,identity);
    const later=await app.store.placeHold(reviewer,{subject,caseRef,kind:'INVESTIGATION',evidence:'b11c_later_case_hold'});
    await app.service.checkpoint();
    app=await open();
    const restore=await prepare(app,'restore',backup.id);
    await app.service.approve(approver,restore);
    const recovered=await app.service.restore(reviewer,restore);
    assert.equal(recovered.applied.disposed,1);
    assert.equal(recovered.applied.revocations,1);
    assert.equal(recovered.applied.identityReplacements,1);
    assert.equal(recovered.applied.laterHolds,1);
    assert.equal(recovered.restoredObjects,1);
    assert.equal(recovered.quarantined,1);
    await assert.rejects(app.service.validate(reviewer,restore),{code:'INDEPENDENT_APPROVAL_REQUIRED'});
    assert.deepEqual(await app.service.validate(approver,restore),{state:'VERIFIED_ISOLATED_CANDIDATE'});
    const target=await app.reopenTarget(recovered.target);
    try {
      assert.equal(await target.db.prepare("SELECT state FROM staff_bindings WHERE staff_ref=?").bind(scoped).first('state'),'REVOKED');
      assert.equal(await target.db.prepare('SELECT count(*) AS n FROM notification_ledger').first('n'),backup.document.sets.find((set)=>set.name==='notification_ledger').count);
      assert.equal(await target.db.prepare('SELECT count(*) AS n FROM b11_evidence_revisions WHERE reference=?').bind(evidence).first('n'),1);
      assert.equal((await target.bucket.list()).objects.length,1);
      assert.ok(await target.db.prepare('SELECT 1 FROM b11_holds WHERE reference=?').bind(later.reference).first());
      const fields=(await target.db.prepare("SELECT name FROM pragma_table_xinfo('b11c_recovery_state') ORDER BY name").all()).results;
      assert.deepEqual(fields.map(({name})=>name),['checkpoint','restrictions_json','review_state','source_ref','target_ref']);
    } finally {await target.close();}
    console.log(JSON.stringify({fixtureRecords:recovered.records,resources:recovered.resources,archive:backup.result,recovery:recovered}));
  });
});

test('restoration fails closed after interruption, authority revocation or loss of newer journal evidence',async ()=>{
  await fixture(async (open)=>{
    let action;
    const app=await open({hook:async (stage)=>{
      if (stage==='database-restored'&&action==='interrupt') throw new Error('Synthetic interruption');
    }});
    const {reviewer,approver}=app.actors;
    const backup=await archive(app,'backup','disaster_recovery_backup');
    const id=await prepare(app,'restore',backup.id);
    await app.service.approve(approver,id);
    action='interrupt';
    await assert.rejects(app.service.restore(reviewer,id),/Synthetic interruption/);
    assert.ok(!(await app.service.queue(approver)).find(({reference})=>reference===id).history.some(({action})=>action==='RESTORED'));
    action=null;
    await stmt(app,"UPDATE b11c_grants SET active=0,version=version+1 WHERE staff_ref=? AND operation='RESTORE_APPROVE'",approver).run();
    await assert.rejects(app.service.restore(reviewer,id),{code:'ARCHIVE_ACCESS_DENIED'});
    await stmt(app,"UPDATE b11c_grants SET active=1,version=version+1 WHERE staff_ref=? AND operation='RESTORE_APPROVE'",approver).run();
    const second=await prepare(app,'restore',backup.id);
    await app.service.approve(approver,second);
    await stmt(app,'UPDATE b11c_workspace SET epoch=epoch+1').run();
    await app.service.checkpoint();
    const folder=join(app.dir,'restriction-register');
    const newest=(await readdir(folder)).filter((name)=>/^\d{8}\.json$/.test(name)).sort().at(-1);
    await unlink(join(folder,newest));
    await assert.rejects(app.service.restore(reviewer,second),{code:'RECOVERY_REGISTER_UNAVAILABLE'});
    assert.ok(await stmt(app,'SELECT 1 FROM private_support_cases LIMIT 1').first());
    assert.equal((await app.bucket.list()).objects.length,2);
  });
});
