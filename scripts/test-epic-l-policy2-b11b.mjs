import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import metadataSchema from '../schemas/epic-l-policy2-b11b-evidence.schema.json' with {type:'json'};
import { actors,openB11Demo } from './lib/epic-l-policy2/b11a-local.mjs';
import { samplePng } from './lib/epic-l-policy2/b11b-fixture.mjs';
import { createEvidenceObjects } from '../server/epic-l-policy2-lifecycle/evidence-objects.mjs';
import { createEvidenceRepository,evidenceMode } from '../server/epic-l-policy2-lifecycle/evidence.mjs';
import { inspectPng,limits,sha256 } from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
import { validateManifest } from '../server/epic-l-policy2-lifecycle/exports.mjs';
import { checkCoverage } from './validate-epic-l-policy2-b11a-inventory.mjs';

const png=samplePng();
const stream=(bytes)=>new Blob([bytes]).stream();
const accepted=async ({digest})=>({status:'accepted',source:'SYNTHETIC_FIXTURE',digest});
const input=async (caseRef,bytes=png,rest={})=>({caseRef,command:randomUUID(),purpose:'MACHINE_PHOTO',
  digest:await sha256(bytes),size:bytes.length,mediaType:'image/png',...rest});
const q=(db,sql,...params)=>db.prepare(sql).bind(...params);

test('strict PNG parser rejects mismatches, corrupt structure, ancillary metadata, polyglots and decoded limit violations',async ()=>{
  assert.equal(await inspectPng(png),'image/png');
  for (const bytes of [png.subarray(0,-1),Buffer.concat([png,Buffer.from('trailing')]),
    samplePng({metadata:true}),samplePng({overflow:true}),samplePng({overflowBytes:8*1024*1024}),samplePng({compressedSuffix:true})]) {
    await assert.rejects(inspectPng(bytes),{code:'EVIDENCE_INVALID_PNG'});
  }
  await assert.rejects(inspectPng(Buffer.from('synthetic non-image')),{code:'EVIDENCE_MEDIA_MISMATCH'});
  await assert.rejects(inspectPng(samplePng({width:2048,height:2048})),{code:'EVIDENCE_DIMENSIONS'});
  const corrupt=Buffer.from(png); corrupt[30]^=1;
  await assert.rejects(inspectPng(corrupt),{code:'EVIDENCE_INVALID_PNG'});
});

test('local D1 and persistent R2 enforce admission, recovery, revisions, holds and scoped exports across restart',async ()=>{
  const temporary=await mkdtemp(join(tmpdir(),'rhino-b11b-test-'));
  const directory=join(temporary,'evidence');
  let app;
  try {
    app=await openB11Demo({directory,evidence:true});
    const {db}=app;
    const refs=(await q(db,'SELECT case_reference AS ref,state,customer_reference AS subject FROM private_support_cases').all()).results;
    const {ref:caseRef,subject}=refs.find(({state})=>state==='SUBMITTED');
    const {ref:safetyRef}=refs.find(({state})=>state==='SAFETY_HOLD');
    const captures=await q(db,"SELECT name,type FROM sqlite_schema WHERE type IN ('view','table') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
    const tables={};
    for (const row of captures.results.filter(({type})=>type==='table')) {
      tables[row.name]=(await q(db,'SELECT name FROM pragma_table_xinfo(?)',row.name).all()).results.map(({name})=>name);
    }
    checkCoverage({tables,views:captures.results.filter(({type})=>type==='view').map(({name})=>name)});
    const objects=createEvidenceObjects(app.bucket);
    const repo=createEvidenceRepository(db,objects,{environment:evidenceMode,inspect:accepted});
    assert.throws(()=>createEvidenceRepository(db,objects,{environment:'PRODUCTION'}),{code:'EVIDENCE_INACTIVE'});
    await assert.rejects(repo.reserve(actors.approver,await input(caseRef)),{code:'EVIDENCE_ACCESS_DENIED'});
    await assert.rejects(repo.list(actors.scoped,caseRef),{code:'EVIDENCE_ACCESS_DENIED'});
    await assert.rejects(repo.list(actors.visitor,caseRef),{code:'EVIDENCE_ACCESS_DENIED'});
    await assert.rejects(repo.reserve(actors.reviewer,await input(caseRef,png,{eventRef:'unrelated-event'})),{code:'EVIDENCE_RESERVATION_DENIED'});
    await assert.rejects(repo.reserve(actors.reviewer,await input(caseRef,png,{mediaType:'application/pdf'})),{code:'EVIDENCE_UNSUPPORTED_TYPE'});
    await assert.rejects(repo.reserve(actors.reviewer,await input(caseRef,png,{size:limits.bytesPerFile+1})),{code:'EVIDENCE_SIZE'});
    const args=await input(caseRef);
    const reservations=await Promise.all([repo.reserve(actors.reviewer,args),repo.reserve(actors.reviewer,args)]);
    assert.deepEqual(reservations[0],reservations[1]);
    const {reference}=reservations[0];
    await assert.rejects(repo.reserve(actors.reviewer,{...args,caseRef:safetyRef}),{code:'EVIDENCE_REPLAY_MISMATCH'});
    await assert.rejects(repo.retrieve(actors.reviewer,reference),{code:'EVIDENCE_QUARANTINED'});
    await assert.rejects(repo.upload(actors.reviewer,reference,stream(Buffer.concat([png,png])),'image/png'),{code:'EVIDENCE_SIZE'});
    await assert.rejects(repo.upload(actors.reviewer,reference,stream(Buffer.alloc(png.length,5)),'image/png'),{code:'EVIDENCE_INTEGRITY'});
    const metadata=await q(db,'SELECT * FROM b11_evidence_reservations WHERE reference=?',reference).first();
    const failing=createEvidenceRepository(db,{...objects,async create(...params){await objects.create(...params);throw new Error('synthetic lost response');}},
      {environment:evidenceMode});
    await assert.rejects(failing.upload(actors.reviewer,reference,stream(png),'image/png'),{code:'EVIDENCE_STORAGE_UNCERTAIN'});
    await assert.rejects(repo.admit(actors.approver,reference),{code:'EVIDENCE_QUARANTINED'});
    assert.deepEqual(await repo.reconcile(actors.approver,reference),{state:'RECONCILED'});
    const original=await objects.head(metadata.storage_ref);
    await objects.create(metadata.storage_ref,Buffer.from('different bytes'),await sha256(Buffer.from('different bytes')));
    assert.deepEqual(await objects.head(metadata.storage_ref),original);
    const orphan='b11obj_' + randomUUID();
    await objects.create(orphan,png,metadata.digest);
    await assert.rejects(repo.orphanReview(actors.approver),{code:'EVIDENCE_ACCESS_DENIED'});
    assert.equal((await repo.orphanReview(actors.reviewer)).recorded,1);
    assert.equal((await repo.orphanReview(actors.reviewer)).recorded,0);
    assert.ok(await objects.head(orphan));
    for (const inspect of [async()=>({status:'uncertain'}),async()=>({status:'accepted',digest:metadata.digest})]) {
      const blocked=createEvidenceRepository(db,objects,{environment:evidenceMode,inspect});
      await assert.rejects(blocked.admit(actors.approver,reference),{code:'EVIDENCE_INSPECTION_PENDING'});
    }
    await assert.rejects(repo.admit(actors.reviewer,reference),{code:'EVIDENCE_ACCESS_DENIED'});
    const admitted=await Promise.all([repo.admit(actors.approver,reference),repo.admit(actors.approver,reference)]);
    assert.deepEqual(admitted[0],admitted[1]);
    const validateMetadata=new Ajv().compile(metadataSchema);
    const inspected=await repo.inspectMetadata(actors.approver,reference);
    assert.ok(validateMetadata(inspected),JSON.stringify(validateMetadata.errors));
    assert.equal(inspected.inspection,'ACCEPTED_SYNTHETIC');
    assert.ok(!validateMetadata({...inspected,originalFilename:'customer-data.png'}));
    const response=await repo.retrieve(actors.reviewer,reference);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.match(response.headers.get('content-disposition'),/^attachment;/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
    await assert.rejects(repo.retrieve(actors.approver,reference),{code:'EVIDENCE_ACCESS_DENIED'});
    // Simulate an out-of-band object outage using an isolated test bucket.
    await app.bucket.delete('custody/' + metadata.storage_ref);
    await assert.rejects(repo.retrieve(actors.reviewer,reference),{code:'EVIDENCE_STORAGE_MISSING'});
    await repo.reconcile(actors.approver,reference);
    assert.equal((await repo.list(actors.reviewer,caseRef)).find((item)=>item.reference===reference).storageReview,true);
    await objects.create(metadata.storage_ref,png,metadata.digest);
    await repo.reconcile(actors.approver,reference);
    assert.equal((await repo.list(actors.reviewer,caseRef)).find((item)=>item.reference===reference).storageReview,false);
    const hold=await app.store.placeHold(actors.reviewer,{subject,caseRef,kind:'INVESTIGATION',evidence:'fixture_investigation'});
    const second=samplePng({color:77});
    const replacement=await repo.reserve(actors.reviewer,await input(caseRef,second,{replaces:reference}));
    await repo.upload(actors.reviewer,replacement.reference,stream(second),'image/png');
    await repo.admit(actors.approver,replacement.reference,'CORRECTED_CAPTURE');
    const review=await repo.reviewDisposition(actors.reviewer,reference);
    assert.equal(review.dispositionPermitted,false);
    assert.ok(review.blockers.includes('INVESTIGATION'));
    assert.ok((await repo.reviewDisposition(actors.reviewer,replacement.reference)).blockers.includes('INVESTIGATION'));
    await app.store.releaseHold(actors.reviewer,hold.reference,'fixture_release');
    assert.ok(!(await repo.reviewDisposition(actors.reviewer,reference)).blockers.includes('INVESTIGATION'));
    const replacements=await q(db,'SELECT reference,replaces,revision FROM b11_evidence_revisions ORDER BY revision').all();
    assert.deepEqual(replacements.results,[{reference,replaces:null,revision:1},{reference:replacement.reference,replaces:reference,revision:2}]);
    await assert.rejects(q(db,'DELETE FROM b11_evidence_revisions WHERE reference=?',reference).run(),/EVIDENCE_APPEND_ONLY/);
    await assert.rejects(q(db,'UPDATE b11_evidence_events SET detail_code=NULL WHERE evidence_ref=?',reference).run(),/EVIDENCE_APPEND_ONLY/);

    const rejected=Buffer.concat([png,Buffer.from('trailing')]);
    const bad=await repo.reserve(actors.reviewer,await input(safetyRef,rejected));
    await assert.rejects(repo.upload(actors.reviewer,bad.reference,stream(rejected),'image/png'),{code:'EVIDENCE_INVALID_PNG'});
    await assert.rejects(repo.retrieve(actors.reviewer,bad.reference),{code:'EVIDENCE_QUARANTINED'});
    const casePlan=await app.store.exportPlan(actors.reviewer,{purpose:'case',reference:caseRef});
    assert.ok(validateManifest(casePlan)); assert.equal(casePlan.objects.length,2);
    assert.equal(casePlan.objects[0].caseReference,caseRef);
    const backup=await app.store.exportPlan(actors.reviewer,{purpose:'backup'});
    assert.ok(validateManifest(backup)); assert.equal(backup.objects.length,3);
    assert.deepEqual(backup.custodyWarnings,{unlinkedObjects:1});
    assert.equal(backup.objects.find((row)=>row.reference===bad.reference).state,'QUARANTINED_OR_INCOMPLETE');
    assert.ok(backup.objects.find((row)=>row.reference===bad.reference).holds.includes('SERIOUS_SAFETY'));
    const request=await app.store.createRequest(actors.reviewer,subject,'export');
    const scopeEvidence=(await q(db,'SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?',subject).first()).evidence_ref;
    for (const [index,state] of ['VERIFIED','AUTHORIZED','DISCOVERED','ASSESSED','APPROVED','READY'].entries()) {
      await app.store.advanceRequest(index<4?actors.reviewer:actors.approver,{...request,state,version:index+1,evidence:scopeEvidence});
    }
    const portable=await app.store.exportPlan(actors.reviewer,{purpose:'portability',...request});
    assert.ok(validateManifest(portable)); assert.equal(portable.objects.length,2);
    assert.ok(portable.objects.every((object)=>!object.storageReference&&!object.caseReference&&!object.holds.length));
    assert.ok(!validateManifest({...portable,objects:backup.objects}));

    await app.close(); app=undefined;
    app=await openB11Demo({directory,evidence:true});
    const restarted=createEvidenceRepository(app.db,createEvidenceObjects(app.bucket),{environment:evidenceMode});
    assert.deepEqual(Buffer.from(await (await restarted.retrieve(actors.reviewer,replacement.reference)).arrayBuffer()),second);
    assert.deepEqual(Buffer.from(await (await restarted.retrieve(actors.reviewer,reference)).arrayBuffer()),png);
    assert.ok((await restarted.list(actors.reviewer,caseRef)).some(({history})=>history.some(({kind})=>kind==='RECONCILED')));
  } finally {
    if (app) await app.close();
    await rm(temporary,{recursive:true,force:true});
  }
});

test('expiry, staff revocation, missing object and concurrent admission cannot publish evidence',async ()=>{
  const app=await openB11Demo({evidence:true});
  try {
    const {db}=app;
    const {case_reference:caseRef}=await q(db,"SELECT case_reference FROM private_support_cases WHERE state='SUBMITTED'").first();
    const objects=createEvidenceObjects(app.bucket);
    let time='2030-01-01T00:00:00.000Z';
    const repo=createEvidenceRepository(db,objects,{environment:evidenceMode,now:()=>time,inspect:accepted});
    const first=await repo.reserve(actors.reviewer,await input(caseRef));
    assert.deepEqual(await repo.reconcile(actors.approver,first.reference),{state:'STORAGE_MISSING'});
    time='2030-01-01T00:10:00.000Z';
    await assert.rejects(repo.upload(actors.reviewer,first.reference,stream(png),'image/png'),{code:'EVIDENCE_EXPIRED'});
    const revokeUpload=await repo.reserve(actors.reviewer,await input(caseRef));
    const revoke=()=>q(db,"UPDATE b11_evidence_grants SET version=version+1,active=0 WHERE staff_ref=? AND case_ref=? AND operation='upload'",actors.reviewer,caseRef).run();
    const bytes=new ReadableStream({async pull(controller) {
      await revoke();
      controller.enqueue(png); controller.close();
    }},{highWaterMark:0});
    await assert.rejects(repo.upload(actors.reviewer,revokeUpload.reference,bytes,'image/png'),{code:'EVIDENCE_ACCESS_DENIED'});
    const storeRef=await q(db,'SELECT storage_ref FROM b11_evidence_reservations WHERE reference=?',revokeUpload.reference).first('storage_ref');
    assert.equal(await objects.head(storeRef),null);
    await q(db,"UPDATE b11_evidence_grants SET version=version+1,active=1 WHERE staff_ref=? AND case_ref=? AND operation='upload'",actors.reviewer,caseRef).run();
    const next=await repo.reserve(actors.reviewer,await input(caseRef));
    await repo.upload(actors.reviewer,next.reference,stream(png),'image/png');
    const raced=createEvidenceRepository(db,objects,{environment:evidenceMode,now:()=>time,inspect:accepted,beforeAdmission:async()=>{
      await revoke();
    }});
    await assert.rejects(raced.admit(actors.approver,next.reference),{code:'EVIDENCE_ADMISSION_CHANGED'});
    await assert.rejects(repo.retrieve(actors.reviewer,next.reference),{code:'EVIDENCE_QUARANTINED'});
    await assert.rejects(repo.upload(actors.reviewer,next.reference,stream(png),'image/png'),{code:'EVIDENCE_ACCESS_DENIED'});
    assert.equal(await q(db,"SELECT COUNT(*) AS n FROM b11_evidence_events WHERE kind='ADMITTED'").first('n'),0);
  } finally { await app.close(); }
});
