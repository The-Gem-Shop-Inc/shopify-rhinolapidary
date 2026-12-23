// Read only. No import or invocation of any connected runner, controller or custodian.
import assert from 'node:assert/strict';
import test from 'node:test';
import {hash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import packet from '../data/epic-l-policy2-b12a18-joint-review.json' with {type:'json'};

const sha=b=>hash('sha256',b);
const git=(...args)=>execFileSync('git',args);
function verify({revision,path,sha256},local=false){
  const bytes=git('show',revision+':'+path);
  assert.equal(sha(bytes),sha256,path);
  if(local)assert.equal(sha(readFileSync(path)),sha256,path);
  return bytes.toString();
}
function ordered(code,...tokens){
  let i=-1;
  for(const token of tokens){
    i=code.indexOf(token,i+1);
    assert.ok(i>=0,token);
  }
}
const previous=JSON.parse(verify(packet.prior,true));
const [backend,transport,ledger]=packet.backendSources.map(f=>verify(f));
const report=JSON.parse(backend);
for(const file of packet.backendSources.slice(3))verify(file);
const [controls,stop]=packet.sourceReview.map(f=>verify(f,true));
test('pins, adverse run and clean detached replays',()=>{
  assert.equal(packet.backend,'309a39287e22c71eddecebb91f1e13855efd7f3a');
  assert.equal(packet.prior.revision,report.storefront);
  assert.equal(packet.prior.sha256,'7104c2b76413aafa6bd0a877136ba7715b2d0cc33b4fce748b90b5d2dba81eea');
  assert.equal(report.baseline,previous.backend);
  assert.equal(sha(readFileSync(process.execPath)),report.runtime.sha256);
  assert.equal(sha(transport),report.sources.successorSha256);
  assert.equal(sha(ledger),report.sources.ledgerSha256);
  assert.equal(sha(git('show',packet.backend+':data/epic-l-policy2-b12a-r4a-successor-proposed.json')),report.contractSha256);
  assert.deepEqual(packet.adverseRun,report.adverseRun);
  assert.deepEqual([report.adverseRun.passed,report.adverseRun.failed,report.adverseRun.exitCode],[20,2,1]);
  const original=JSON.parse(git('show','7753092a025b3dea3e41e1ac8ea6f99ca67723f5:data/epic-l-policy2-b12a18-joint-review.json'));
  assert.deepEqual(packet.detachedReplays.slice(0,2),original.detachedReplays);
  assert.deepEqual(packet.measurements.isolated.initialProbe,original.measurements.isolated.initialProbe);
  assert.equal(packet.detachedReplays.length,3);
  for(const row of packet.detachedReplays){
    assert.equal(row.revision,packet.backend);
    assert.equal(row.connected,false);
    assert.equal(row.node,report.runtime.sha256);
    assert.equal(row.contract,report.contractSha256);
    assert.equal(row.candidate,sha(transport));
    assert.ok(row.regenerated&&row.cleanupVerified);
    for(const [result,total] of [[row.offline,30],[row.detached,22]]){
      assert.deepEqual([result.tests,result.pass,result.fail,result.skipped,result.cancelled,result.todo],[total,total,0,0,0,0]);
    }
    assert.deepEqual(row.unarmed,report.finalQualification.transport.historicalCounts);
    assert.deepEqual(row.watchdog,report.finalQualification.transport.watchdog);
  }
});
test('slot lifetime and privileged match correspond to the pinned successor',()=>{
  ordered(transport,'function admitSlot','slot.handlerDone&&slot.responseDone','slot.dispatchDone&&slot.wireDone',
    'slots.delete(slot)',"res.once('finish',terminal)","res.once('close',terminal)");
  ordered(transport,'function claimFault','a.slot||a.route!==route','t.nonce===nonce','t.path===req.url','t.stamp===Number(stamp)',
    't.credentialDigest===','t.bodySha256===digest(bytes)','a.slot=slot','slot.fault=a');
  ordered(transport,'async function dispatch','await collect','||stopping)failed()','claimFault(slot,r.id','counts.privateCalls++',
    'slots.size>=perimeterPolicy.maxConcurrentRequests','admitSlot(res)','finally(slot.endDispatch)','await sendReviewed','slot.endHandler()',
    'async stop(){freezeAdmissions()','slots.size!==0');
  assert.match(transport,/armed!==slot.fault\|\|armed.slot!==slot/);
  assert.equal((transport.match(/\barmFault\(/g)||[]).length,1);
});
test('source-only exact pre-dispatch pause and terminal evidence, no activation paths',()=>{
  for(const code of [controls,stop]){
    assert.deepEqual(transformSync(code,{loader:'js',format:'esm'}).warnings,[]);
    assert.match(code,/const LOCKED=true;/);
    const exports=[...code.matchAll(/export async function \w+\([^)]*\)\{([^}]*)/g)];
    assert.ok(exports.length>0);
    for(const entry of exports)assert.match(entry[1],/^\s*if\(LOCKED\)throw/);
    assert.doesNotMatch(code,/import\s|process\.|console\.|\.launch\(|\.route\(|\.fulfill\(|fetch\(|createServer/);
  }
  ordered(controls,'function armExact','withEphemeralEnvelope','typeof credentialDigest',
    'transport.armFault(route,phase,{nonce,credentialDigest,bodySha256,path,stamp})');
  ordered(controls,'reserveOnePreDispatchPause','initiateWithoutAwaitingResponse','reservation.paused',
    'verifyInitiatorOriginMethodFrameAndOperation','proveOnlyOneCopyAndUntouchedWireBytes','initial.outstanding===0',
    'armExact(transport,observer,pending,route,phase)',
    'resumeExactlyOnceWithoutEdits','beforeArmDeadline','held.outstanding>0','soleExpectedCompletionOnOriginalConnection',
    'exactRotatedCookieInstalled','noAmbiguousCopiesBeforeRelease','arm.release','terminalAndDispatchSettledForClaim');
  ordered(controls,'collectionInProgress','transport.freezeAdmissions()','frozen.outstanding===1','completeOnlyThatRequest',
    'slots(transport).outstanding===0','noAdmissionOrEffectsSinceBaseline');
  assert.equal(controls.match(/\.armFault\(/g).length,1);
});
test('C09 requires exact overlap, recovery and browser exit before irreversible last-byte freeze',()=>{
  ordered(controls,'async function concurrency','check(0,0,0,false)','timeout503AndServerTerminalWithDispatchPending',
    'check(1,0,1,false)','proveOnlyOneCopyAndUntouchedWireBytes',"armExact(transport,observer,pending,'catalog','BEFORE_HEADERS')",
    'sendPreparedOnceWithoutEdits','beforeArmDeadline','soleExpectedCompletionOnOriginalConnection',
    'check(1,1,2,true)','holdSixIndependentPrivateCatalogCalls','check(7,7,8,true)','base.privateCalls+8',
    'ninthCatalogRefused403WithoutCookie','denied.privateCalls===before.privateCalls','before.perimeterDenied+1',
    'check(7,7,8,true)','noAmbiguousCopiesBeforeRelease','withinHoldDeadline',"arm.release('SEND')",
    'terminalAndDispatchSettledForClaim','check(7,6,7,false)','freshCatalogSucceededAndSettled',
    'before.privateCalls+1','check(7,6,7,false)','releaseSevenPrivateCalls','untilSettled','check(0,0,0,false)',
    'exactAdmissionsIncludingLateSettlementAndNinthDenial','explicitlyRevokeCurrent',
    'exactLocalizedNoticeAfterEmpty204AndCookieRemoval','currentRevoked','independentValidProbeReady',
    'await incompleteAtFreeze(lab)','transport.freezeAdmissions()','genericRefusalWithoutCookie(ticket,503)',
    'furtherWorkRefusedIncludingKeepAlive','end.frozen&&!end.pending&&end.outstanding===0',
    'noAdmissionOrEffectsSinceBaseline',"if(id==='R4-C09/concurrency')return await concurrency(lab)");
});
test('external supervision and authenticated disposition remain distinct from detached ledger results',()=>{
  ordered(ledger,'BEGIN IMMEDIATE','redeem(receipt','readSnapshot(receipt.runId)','!settled(s)','v.consume',
    'INSERT INTO review_redemptions','redeemedForReview:true,disposalAuthorized:false,fixtureDestroyed:false');
  ordered(stop,'independentDefaultDeny','verifyFreshAuthenticatedPulse','renewWithinFixedDeadline',
    'denyImmediatelyIncludingExistingSockets','f.outstanding===0','untilSettled','writesAndSocketOutcomesAccounted',
    'await t.stop','portsReleasedAndWritersSealed','confirmExclusiveD1AndObjectWriteFence','snapshotUnderExclusiveFence',
    'frozen.outstanding===0','readIndependentlyAndAttest','verifier.consume','redeemUnderFinalFence','record.redeemedForReview===false',
    'verifyIndependentDurableRecord','independentAuthenticatedPermit','recomputeAndCompareUnderSameFence',
    'stillFreshClosedAndAuthorized','disposeWithAuthenticatedPermitAndVerify','confirmVerifiedDisposal','isolateAndPreserveIncludingPartialStartup');
});
test('case schedule retained, no authority or policy transition',()=>{
  assert.deepEqual(packet.groups,previous.groups);
  const labels=packet.groups.flatMap(g=>g.variants.map(v=>g.id+'/'+v));
  assert.equal(new Set(labels).size,47);
  assert.ok(packet.groups.every(g=>g.state==='UNEXECUTED'));
  const schedule=code=>code.split('const schedule=Object.freeze(')[1].split('});')[0];
  const priorControls=verify({...previous.sourceReview.files[0],revision:previous.sourceReview.draft},true);
  assert.equal(schedule(controls),schedule(priorControls));
  const scheduled=[...schedule(controls).matchAll(/'(R4-C\d{2}\/[-a-z]+)'/g)].map(m=>m[1]);
  assert.equal(new Set(scheduled).size,9);
  assert.ok(scheduled.every(label=>labels.includes(label)));
  assert.ok(labels.includes('R4-C09/concurrency'));
  assert.equal(new Set(previous.methodReview.map(x=>x.method)).size,39);
  assert.deepEqual(packet.gates.map(g=>g.id),previous.gates.map(g=>g.id));
  assert.ok(packet.gates.every(g=>g.state==='PENDING'));
  assert.equal(packet.operationalReadinessBlockersRemaining,8);
  assert.equal(packet.connectedCasesExecuted,0);
  assert.ok(Object.values(packet.pendingPins).every(x=>x===null));
  assert.ok(Object.values(packet.authorities).every(x=>x===null));
  for(const f of ['connected','executionPermitted','hosted','production'])assert.equal(packet[f],false);
  for(const f of previous.lockedRunner.files)verify({...f,revision:previous.lockedRunner.source},true);
  for(const f of packet.storefrontSources)verify(f,true);
  for(const f of packet.candidate.sources){
    assert.equal(f.revision,'e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1');
    verify(f);
    assert.ok(git('show',packet.prior.revision+':'+f.path).equals(readFileSync(f.path)));
  }
  assert.equal(packet.candidate.approval,'PENDING');
  assert.equal(packet.candidate.selected,false);
  assert.deepEqual(packet.policy,previous.policy);
  assert.deepEqual(packet.contract,previous.contract);
  assert.deepEqual(packet.lockedRunner,previous.lockedRunner);
  assert.deepEqual(packet.topology,previous.topology);
  const {browser,inventories,pinnedBroadSuite}=packet.measurements;
  assert.deepEqual([pinnedBroadSuite.tests,pinnedBroadSuite.passed,pinnedBroadSuite.failures.length],[70,65,5]);
  assert.equal(Object.keys(browser).length,6);
  for(const [name,route] of Object.entries(browser)){
    assert.deepEqual({customer:route.customer,rhino:route.rhino},inventories.review.service[name]);
    assert.deepEqual(inventories.review.service[name],inventories.combinedReview.service[name]);
  }
  for(const [a,b] of [['review','successor'],['combinedReview','combined']]){
    const key='rhino-customer-gateway.js';
    assert.equal(inventories[a].sizes[key]-inventories[b].sizes[key],packet.candidate.growth);
    assert.equal(inventories[a].review,'BLOCKED_POSITIVE_GROWTH');
  }
  assert.equal(sha(readFileSync('data/epic-l-policy2-b12a13-js-policy-proposed.json')),'572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310');
});
