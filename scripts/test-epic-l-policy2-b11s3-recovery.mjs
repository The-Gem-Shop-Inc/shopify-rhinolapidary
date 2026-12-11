import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openB11C} from './lib/epic-l-policy2/b11c-local.mjs';
import {openApplicationRecovery} from './lib/epic-l-policy2/b11s3-local.mjs';
import {createArchiveService,archiveEnvironment} from '../server/epic-l-policy2-lifecycle/archive-service.mjs';
import {createApplicationRecoveryAuthority} from '../server/epic-l-policy2-security/application-recovery-authority.mjs';
import identity from '../server/epic-l-policy2-staff/synthetic-identity.js';

import progress from '../data/epic-l-policy2-b11s3-progress.json' with {type:'json'};
const inventory=Object.fromEntries(Object.entries(progress.fixtureInventory.tables).map(([name,fields])=>[name,Object.keys(fields)]));
test('B09 verified application identities and B11C approval govern actual isolated recovery after rotation', {timeout:180000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'rhino-b11s3-'));
  let app,runtime;
  t.after(async()=>{await runtime?.close();await app?.close();await rm(dir,{recursive:true,force:true});});
  app=await openB11C({directory:join(dir,'workspace')});
  const {reviewer,approver,scoped}=app.actors;
  const stmt=(sql,...args)=>app.db.prepare(sql).bind(...args);
  const prepare=async(purpose,scope,extra={})=>(await app.service.prepare(reviewer,{purpose,scope,command:randomUUID(),...extra})).reference;
  const approved=async(purpose,scope,extra={})=>{const job=await prepare(purpose,scope,extra);await app.service.approve(approver,job);return job;};
  const token=actor=>identity.signFixture(app.privateJwk,actor);
  const requesterToken=await token(reviewer),approverToken=await token(approver);
  const tokens={requesterToken,approverToken};
  const invalid=createApplicationRecoveryAuthority(app,{requesterToken:'forged',approverToken});
  await assert.rejects(invalid.actors(),{code:'CUSTODY_IDENTITY'});
  await assert.rejects(createApplicationRecoveryAuthority(app,{requesterToken,approverToken:requesterToken}).actors(),{code:'CUSTODY_INDEPENDENT_APPROVAL'});
  const sourceAuth=createApplicationRecoveryAuthority(app,tokens);
  assert.equal((await sourceAuth.actors()).requester.ref,reviewer);
  const wrongAudience=await identity.signFixture(app.privateJwk,reviewer,{aud:['foreign-application']});
  await assert.rejects(createApplicationRecoveryAuthority(app,{requesterToken:wrongAudience,approverToken}).actors(),{code:'CUSTODY_IDENTITY'});
  const expired=await identity.signFixture(app.privateJwk,reviewer,{iat:1,exp:2});
  await assert.rejects(createApplicationRecoveryAuthority(app,{requesterToken:expired,approverToken}).actors(),{code:'CUSTODY_IDENTITY'});
  const serviceToken=await identity.signFixture(app.privateJwk,identity.SERVICE);
  await assert.rejects(createApplicationRecoveryAuthority(app,{requesterToken:serviceToken,approverToken}).actors(),{code:'CUSTODY_IDENTITY'});

  // The actual B11C legacy archive, not a reduced crypto fixture.
  const backup=await approved('backup','disaster_recovery_backup');
  const original=await app.service.create(reviewer,backup);
  assert.equal(original.complete,true);assert.equal(original.objects,2);
  const oldVersion=original.keyRef;
  const {reference:evidence,case_ref:caseRef,subject_ref:subject}=await stmt(`SELECT m.* FROM b11c_private_marks m
    JOIN private_support_cases c ON c.case_reference=m.case_ref WHERE c.state='CLOSED'`).first();
  const disposal=await approved('disposition',evidence);
  await app.service.disposition(reviewer,disposal,{confirm:true});
  const restriction=await approved('identity_restriction',scoped,{replacement:approver});
  await app.service.recordRestriction(reviewer,restriction);
  const hold=await app.store.placeHold(reviewer,{subject,caseRef,kind:'INVESTIGATION',evidence:'b11s3_later_case_hold'});
  await app.service.checkpoint();
  const job=await approved('restore',backup);
  runtime=await openApplicationRecovery(app,{directory:join(dir,'coordinator'),...tokens});
  for(const path of ['/','/recover','/status'])assert.equal(await runtime.directProbe(path),404);
  const service=createArchiveService({...app,restoreThroughCustody:runtime.restoreThroughCustody},{environment:archiveEnvironment});
  const actor=(await runtime.authority.actors()).requester.ref;
  const result=await service.restore(actor,job);
  assert.equal(result.target,runtime.targetIdentity);assert.equal(result.applied.disposed,1);
  assert.equal(result.applied.revocations,1);assert.equal(result.applied.identityReplacements,1);
  assert.equal(result.applied.laterHolds,1);assert.equal(result.restoredObjects,1);
  assert.equal(result.quarantined,1);assert.equal(result.externalTransports,false);
  assert.equal(result.intake,false);assert.equal(result.staffSessions,false);
  const status=await runtime.status(job);
  assert.equal(status.state,'CONFIRMED');assert.equal(status.claims,1);
  assert.match(status.resultDigest,/^[a-f0-9]{64}$/);
  assert.deepEqual(status.inventory,inventory);
  assert.ok(await stmt("SELECT 1 FROM b11c_job_events WHERE job_ref=? AND action='RESTORED'",job).first());
  // Existing independent validator remains a separate B11C authority.
  assert.deepEqual(await service.validate(approver,job),{state:'VERIFIED_ISOLATED_CANDIDATE'});
  const target=await app.reopenTarget(result.target);
  try{
    assert.equal(await target.db.prepare('SELECT state FROM staff_bindings WHERE staff_ref=?').bind(scoped).first('state'),'REVOKED');
    assert.ok(await target.db.prepare('SELECT 1 FROM b11_holds WHERE reference=?').bind(hold.reference).first());
    assert.equal((await target.bucket.list()).objects.length,1);
    assert.equal(await target.db.prepare("SELECT count(*) AS n FROM b11c_private_payloads WHERE reference=?").bind(evidence).first('n'),0);
  }finally{await target.close();}
  await runtime.restart();
  assert.equal((await runtime.status(job)).state,'CONFIRMED');
  assert.deepEqual(await service.restore(actor,job),result); // B11C event replay, no second decrypt.
  assert.equal((await runtime.status(job)).claims,1);
  await runtime.close();runtime=null;
  const missingJob=await approved('restore',backup);
  runtime=await openApplicationRecovery(app,{directory:join(dir,'coordinator'),...tokens,omitHistoricalKey:true});
  const missingService=createArchiveService({...app,restoreThroughCustody:runtime.restoreThroughCustody},{environment:archiveEnvironment});
  await assert.rejects(missingService.restore(actor,missingJob),{code:'CUSTODY_KEY_UNAVAILABLE'});
  assert.equal((await runtime.status(missingJob)).state,'UNCERTAIN');
  assert.equal((await runtime.status(missingJob)).resultDigest,null);
  await runtime.close();runtime=null;
  // No fallback to the legacy path after the same signed recovery order was consumed.
  await assert.rejects(app.service.restore(actor,missingJob),{code:'RECOVERY_ORDER_USED'});
  assert.equal(await stmt("SELECT 1 FROM b11c_job_events WHERE job_ref=? AND action='RESTORED'",missingJob).first(),null);

  const raceJob=await approved('restore',backup);
  let revoked=false;
  runtime=await openApplicationRecovery(app,{directory:join(dir,'coordinator'),...tokens,beforeAuthority:async count=>{
    if(count!==2)return;
    // This callback runs after the durable claim, before crypto execution. Mutate the real grant,
    // not a duplicated coordinator-side permission table.
    await stmt("UPDATE b11c_grants SET active=0,version=version+1 WHERE staff_ref=? AND operation='RESTORE_APPROVE' AND scope_ref='*'",approver).run();
    revoked=true;
  }});
  const raceService=createArchiveService({...app,restoreThroughCustody:runtime.restoreThroughCustody},{environment:archiveEnvironment});
  await assert.rejects(raceService.restore(actor,raceJob),{code:'CUSTODY_AUTHORITY_CHANGED'});
  assert.equal(revoked,true);
  const raceStatus=await runtime.status(raceJob);
  assert.equal(raceStatus.state,'UNCERTAIN');assert.equal(raceStatus.resultDigest,null);
  assert.equal(raceStatus.claims,3);
  assert.equal(await stmt("SELECT 1 FROM b11c_job_events WHERE job_ref=? AND action='RESTORED'",raceJob).first(),null);
  await runtime.restart();
  assert.equal((await runtime.status(raceJob)).state,'UNCERTAIN');
  const targets=await readdir(join(app.dir,'recovery-targets'));
  assert.deepEqual(targets,[result.target]);
  console.log(JSON.stringify({archiveKeyVersion:oldVersion,records:result.records,resources:result.resources,
    restoredObjects:result.restoredObjects,applied:result.applied,quarantined:result.quarantined,
    recoveryMs:result.totalMs,claims:raceStatus.claims,confirmed:1,uncertain:2,targets:targets.length}));
});
