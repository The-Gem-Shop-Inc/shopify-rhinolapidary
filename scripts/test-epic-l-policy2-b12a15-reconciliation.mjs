// Only inspect pinned Git bytes. Never import the locked runner, custodian or backend.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import review from '../data/epic-l-policy2-b12a15-joint-review.json' with {type:'json'};

const git=(...args)=>execFileSync('git',args);
const revision=ref=>git('rev-parse',ref).toString().trim();
const sha=data=>createHash('sha256').update(data).digest('hex');
const blob=(rev,path)=>git('show',rev+':'+path);
const backend='67a56d4acb949e8b1104f91e0031003b5696feb2';
const {sourcePins,storefront,lockedRunner}=review;
const pin=(rev,{path,sha256})=>{
  const bytes=blob(rev,path);
  assert.equal(sha(bytes),sha256,path);
  return bytes;
};
const prior=JSON.parse(pin(storefront,review.historical));
const [record,report,custodian]=review.backendInputs.map(file=>pin(backend,file).toString());
const attestation=JSON.parse(record);
const [runner,cases]=lockedRunner.files.map(file=>pin(lockedRunner.source,file).toString());
const service=name=>blob(backend,'server/epic-l-policy2-lifecycle/gateway-'+name+'.mjs').toString();

test('PREP correction is additive and the qualified processing sources remain unchanged',()=>{
  assert.equal(review.backend,backend);
  assert.equal(revision(backend+'^'),sourcePins.prep);
  assert.equal(revision(backend+'^{tree}'),review.backendTree);
  assert.equal(revision(storefront+'^{tree}'),review.storefrontTree);
  assert.deepEqual(review.backendInputs.map(f=>f.path).sort(),
    git('diff','--name-only',sourcePins.prep,backend).toString().trim().split(/\r?\n/).sort());
  assert.deepEqual(sourcePins,prior.entry);
  const entry=JSON.parse(pin(sourcePins.prep,{path:sourcePins.review,sha256:sourcePins.sha256}));
  for(const [group,files] of Object.entries(entry.pins)){
    for(const file of files)pin(group==='backend'?backend:storefront,file);
  }
  for(const path of ['server/epic-l-policy2-lifecycle','migrations/epic-l-policy2-intake','package-lock.json','package.json']){
    assert.equal(revision(backend+':'+path),revision(attestation.transport+':'+path),path);
  }
  assert.equal(attestation.contract,sourcePins.contract.sha256);
  assert.equal(attestation.transport,sourcePins.revisions.backend.runtime);
});

test('new 64-digit receipt matches the actual candidate, earlier invalid bytes stay historical',()=>{
  const old=JSON.parse(blob(sourcePins.prep,'data/epic-l-policy2-b12a-r4c-runtime-candidate.json'));
  assert.equal(attestation.originalDigest,old.installedCandidate.sha256);
  assert.equal(attestation.originalDigest.length,63);
  assert.equal(attestation.supersedesRuntimeDigestRecord,sourcePins.prep);
  assert.equal(attestation.testedBackend,sourcePins.prep);
  const {runtime,retest}=attestation;
  assert.match(runtime.sha256,/^[0-9a-f]{64}$/);
  assert.equal(runtime.sha256,sha(readFileSync(process.execPath)));
  assert.equal(runtime.sha256,prior.proposedRuntime.nodeSha256);
  assert.equal(runtime.sha256,review.runtime.nodeSha256);
  assert.equal(process.version,'v'+runtime.node);
  assert.ok(report.includes(runtime.sha256)&&runtime.verifiedBeforeAndAfter&&runtime.processLocalPathVerified);
  assert.equal(runtime.authenticode,'Valid');
  assert.equal(runtime.globalRuntimeChanged,false);
  assert.deepEqual([retest.testFiles.length,retest.total,retest.passed,retest.failed,retest.exitCode,retest.listeners4443After],
    [10,134,134,0,0,0]);
  assert.deepEqual(retest.transportCounts,old.transportCounts);
  assert.equal(attestation.custodianReview.fixtureConstructionInvoked,false);
  assert.equal(attestation.executionPermitted,false);
});

test('separate ratification is exact and grants no connected or hosted permission',()=>{
  const budget=JSON.parse(readFileSync('data/brand-performance-budget.json'));
  const policy=sha(readFileSync('data/'+budget.rhinoJs.policy));
  assert.equal(policy,attestation.performance.sha256);
  assert.equal(policy,review.policy.sha256);
  assert.equal(attestation.performance.releaseAuthorized,false);
  assert.equal(review.policy.ratified,true);
  assert.equal(budget.static.rhinoJsGzipBytes,review.policy.activeAggregate);
  assert.equal(budget.globalChrome.static.rhinoJsGzipBytes,review.policy.activeAggregate);
  assert.equal(budget.rhinoJs.maximumRhinoPerRoute,review.policy.maximumRhinoPerRoute);
  assert.equal(review.policy.hostedQualified,false);
  assert.equal(review.policy.releaseAuthorized,false);
});

test('only five private hook positions exist, with no real wire control or admission freeze supplied',()=>{
  assert.match(custodian,/const LOCKED=true;/);
  assert.match(custodian,/if\(LOCKED\)fail\(\)/);
  assert.match(runner,/const executionPermitted=false;/);
  const hooks=custodian.match(/export const hooks=Object\.freeze\(\[(.*?)\]\)/)[1].replaceAll("'","").split(',');
  assert.deepEqual(hooks,Object.keys(review.privateHooks));
  assert.equal(hooks.length,5);
  for(const hook of hooks)assert.ok(runner.includes(hook));
  const ordered=(name,parts)=>{
    const text=service(name);
    let index=-1;
    for(const part of parts){
      index=text.indexOf(part,index+1);
      assert.ok(index>=0,name+' '+part);
    }
  };
  ordered('verified-intake',['await beforeCommit()','const receiptId=randomId']);
  ordered('private-service',['await intake.submit','await store.getReceiptRow','await beforeDomain()','await processCommitted']);
  ordered('recovery',['await beforeVerifyCommit()','auth.tick()','await db.batch']);
  ordered('evidence',['INSERT OR IGNORE INTO b12ar3b_intent','await beforeEvidenceWrite','await afterEvidenceWrite',
    'await verifyObject','await live','INSERT OR IGNORE INTO b12ar3b_stored']);
  assert.doesNotMatch(service('r4b-transport'),/freezeAdmissions|holdRotatedHeaders|truncateBody/);
  assert.match(custodian,/consumeFixtureCode=challenge/);
  assert.match(custodian,/disposeAfterIndependentReview/);
  assert.doesNotMatch(custodian,/verifyFinalSettlement|verifyEpochAndBarriers|verifySignedGate/);
});

test('review assigns each runner method exactly once and preserves the locked case trace',()=>{
  assert.deepEqual(lockedRunner,prior.runner);
  for(const file of lockedRunner.files){
    for(const rev of [attestation.storefront.reviewedRunner,attestation.storefront.head,storefront])pin(rev,file);
    assert.equal(sha(readFileSync(file.path)),file.sha256);
  }
  const calls=[...new Set((runner+'\n'+cases).match(/(?:lab|control|state|monitor)\.[\w.]+(?=\()/g))];
  const assigned=review.assignments.flatMap(row=>row.methods);
  // Array.map on the entry list is local iteration, outside the adapter interface.
  assert.deepEqual(assigned.sort(),calls.filter(name=>name!=='lab.entry.caseGroups.map').sort());
  assert.deepEqual(review.groups.map(({privateReview,...r})=>r),prior.caseGroups.map(({id,name,state,variants})=>({id,name,state,variants})));
  assert.equal(review.groups.flatMap(g=>g.variants).length,47);
  assert.ok(review.groups.every(g=>g.state==='UNEXECUTED'&&g.privateReview));
});

test('no execution transition, named approvals, trust receipts or successor pins supplied',()=>{
  assert.equal(review.status,'OFFLINE_REVIEW_ONLY');
  assert.equal(review.executionPermitted,false);
  assert.equal(review.connectedCasesExecuted,0);
  assert.deepEqual(review.topology,prior.topology);
  assert.equal(review.runtime.ownerAcceptance,false);
  assert.equal(review.runtime.enclosureVerified,false);
  assert.equal(review.operationalReadinessBlockersRemaining,8);
  assert.deepEqual(review.gates.map(g=>g.id),prior.gates.map(g=>g.id));
  assert.ok(review.gates.every(g=>g.state==='PENDING'));
  assert.ok(Object.values({...review.authorities,...review.pendingPins}).every(v=>v===null));
});
