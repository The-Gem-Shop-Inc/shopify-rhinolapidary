// Read Git sources and redacted measurements only. Never evaluate any runner or control draft.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import packet from '../data/epic-l-policy2-b12a17-joint-review.json' with {type:'json'};

const git=(...args)=>execFileSync('git',args);
const sha=b=>createHash('sha256').update(b).digest('hex');
const source=(rev,{path,sha256},local=false)=>{
  const bytes=git('show',rev+':'+path);
  assert.equal(sha(bytes),sha256,path);
  if(local)assert.equal(sha(readFileSync(path)),sha256,path);
  return bytes.toString();
};
const {storefront,backend,sourceReview,committedReplay}=packet;
const prior=JSON.parse(source(storefront,packet.prior,true));
const backendFiles=packet.backendInputs.map(f=>source(backend,f));
const [record,implementation,generator,transport,original,contract]=backendFiles;
const report=JSON.parse(record);
const [controls,stop]=sourceReview.files.map(f=>source(sourceReview.draft,f,true));
function ordered(code,...terms){
  let at=-1;
  for(const term of terms){
    at=code.indexOf(term,at+1);
    assert.ok(at>=0,term);
  }
}

test('independent source pin and additive correction, including the adverse attempt',()=>{
  assert.equal(storefront,'835882335155224048b9bb4e8b41044f0a72d011');
  assert.equal(backend,'1139be6490d7c95e189e81549825301e349b0e27');
  assert.equal(git('rev-parse',backend+'^{tree}').toString().trim(),packet.backendTree);
  assert.equal(git('rev-parse',backend+'^').toString().trim(),prior.backend);
  assert.equal(report.storefront,storefront);
  assert.equal(sha(transport),'366c3ce9f1f21976c03b38bd0ee531fce35c44b19ead91f364689d591c43577e');
  assert.equal(sha(original),report.source.originalTransportSha256);
  assert.equal(sha(generator),report.source.generatorSha256);
  assert.equal(sha(contract),prior.sourcePins.contract.sha256);
  assert.equal(sha(readFileSync(process.execPath)),packet.runtime.nodeSha256);
  assert.deepEqual(packet.adverseRun,report.adverseRun);
  assert.deepEqual([packet.adverseRun.passed,packet.adverseRun.failed,packet.adverseRun.cancelled],[14,2,2]);
  assert.equal(packet.adverseRun.reporting,'NOT_A_PASS');
  assert.match(implementation,/new authorized synthetic family/);
  source(packet.reproduction.revision,packet.reproduction,true);
});

test('detached counters and cleanup are bound separately from browser proof',()=>{
  for(const row of [packet.firstPass,committedReplay]){
    for(const [name,n] of [['detached',18],['offline',20],['controlIsolation',1]]){
      const s=row[name];
      assert.deepEqual([s.tests,s.pass,s.fail,s.cancelled,s.skipped,s.todo],[n,n,0,0,0,0]);
    }
    assert.equal(row.cleanupVerified,true);
  }
  assert.equal(committedReplay.regenerated,true);
  assert.equal(committedReplay.revision,backend);
  assert.equal(committedReplay.candidate,sha(transport));
  assert.equal(committedReplay.node,report.runtime.sha256);
  assert.equal(committedReplay.contract,sha(contract));
  assert.deepEqual(committedReplay.unarmed,report.qualification.detached.priorCounts);
  assert.deepEqual(committedReplay.watchdog,report.qualification.watchdog);
  assert.equal(committedReplay.connected,false);
  assert.equal(report.controls.browserCookieInstallationVerified,false);
});

test('candidate exposes arm only to the owner and selects a matching result after dispatch',()=>{
  assert.equal(transport.match(/\barmFault\s*\(/g).length,1);
  assert.match(transport,/function armFault\(route,phase\)/);
  assert.match(transport,/mode!=='LOCAL_SYNTHETIC_R4C_DETACHED_REVIEW'/);
  assert.match(transport,/req.method==='OPTIONS'\|\|!armed\|\|armed.route!==route/);
  assert.match(transport,/freezeAdmissions,armFault,reviewFaults/);
  ordered(transport,'function dispatch','await collect','||stopping)failed()','counts.privateCalls++','await service[');
  ordered(transport,'await Promise.race([work,deadline])','await sendReviewed','wireActive--');
  assert.deepEqual(JSON.parse(contract).routes.map(r=>r.id).sort(),
    ['begin','bootstrap','catalog','options','read','registration','reserve','revoke','sample','support','upload','verify']);
  assert.equal(packet.customerControlProbes.denied,8);
  assert.equal(packet.customerControlProbes.privateCallsFromDenials,0);
});

test('accounting objection is reproducible by set arithmetic alone, no transport case executed',()=>{
  assert.match(transport,/Math\.max\(active,wireActive\)>=perimeterPolicy.maxConcurrentRequests/);
  assert.match(transport,/maxConcurrentRequests:8/);
  // Six common, one timed-out private job and one held response. Each counter sees seven.
  const common=6,privateOnly=1,wireOnly=1;
  assert.equal(Math.max(common+privateOnly,common+wireOnly),7);
  assert.equal(common+privateOnly+wireOnly,8);
  ordered(transport,'async stop(){freezeAdmissions()','starting||active!==0||wireActive!==0||armed||held','server.close(');
  assert.match(transport,/faults.expired\+\+;freezeAdmissions\(\);}},10000/);
  assert.match(transport,/faults.expired\+\+;freezeAdmissions\(\);}},5000/);
});

test('only locked source and approved variant labels, private wire controls never in a page',()=>{
  assert.equal(git('rev-parse',sourceReview.draft+'^{tree}').toString().trim(),sourceReview.tree);
  for(const text of [controls,stop]){
    assert.equal(transformSync(text,{loader:'js',format:'esm'}).warnings.length,0);
    assert.match(text,/const LOCKED=true;/);
    assert.doesNotMatch(text,/import\s|process\.|console\.|\.launch\(|\.route\(|\.fulfill\(|fetch\(|createServer/);
    for(const entry of text.matchAll(/export async function \w+\([^)]*\)\{([^}]*)/g)){
      assert.match(entry[1],/^\s*if\(LOCKED\)throw/);
    }
  }
  const declared=new Set(prior.groups.flatMap(g=>g.variants.map(v=>g.id+'/'+v)));
  const schedule=[...controls.matchAll(/'(R4-C\d\d\/[-a-z0-9]+)':\['(\w+)','(\w+)','(\w+)'\]/g)];
  assert.equal(schedule.length,9);
  for(const [,id,route,phase,action] of schedule){
    assert.ok(declared.has(id)&&report.controls.phases.includes(phase));
    assert.ok(JSON.parse(contract).routes.some(r=>r.id===route));
    assert.ok(['SEND','ABORT'].includes(action));
    if(route==='revoke')assert.equal(phase,'BEFORE_HEADERS');
  }
  ordered(controls,'exclusiveCompletion','transport.armFault','soleExpectedCompletion','headersReceived',
    'exactRotatedCookieInstalled','decodedPrefixObservation','withinHoldDeadline','arm.release');
  ordered(controls,'beginApprovedRequestWithLastByteWithheld','collectionInProgress','transport.freezeAdmissions()',
    'completeOnlyThatRequest','privateCalls===baseline.privateCalls','noAdmissionOrEffectsSinceBaseline');
  assert.match(controls,/CONTROLLED_ONLY/);
  assert.match(controls,/UNOBSERVED/);
});

test('external lease, sealed final snapshot and durable ledger remain prerequisite source only',()=>{
  ordered(stop,'independentDefaultDeny','verifyFreshAuthenticatedPulse','renewWithinFixedDeadline','denyImmediatelyIncludingExistingSockets');
  ordered(stop,'closeAdmissionsSynchronously','t.freezeAdmissions','untilSettled','writesAndSocketOutcomesAccounted','await t.stop','portsReleasedAndWritersSealed');
  ordered(stop,'snapshotUnderExclusiveFence','verifyAllCasePredicatesAndPriorDelta','readIndependentlyAndAttest',
    'verifier.consume','atomicFirstRedemption','recomputeAndCompareUnderSameFence','stillFreshClosedAndAuthorized',
    'disposeWithAuthenticatedPermitAndVerify','confirmVerifiedDisposal');
  assert.match(stop,/isolateAndPreserveIncludingPartialStartup/);
  const settlement=backendFiles.at(-1);
  for(const name of ['inspectFamily','inspectAdmission','inspectIntake','inspectRecovery','createSettlementVerifier']){
    assert.ok(settlement.includes('function '+name+'('));
  }
  assert.match(settlement,/let consumed=false/);
  assert.match(settlement,/expiresAt-r.issuedAt>60000/);
});

test('all inherited responsibilities retained without transitioning any gate or authority',()=>{
  assert.deepEqual(packet.lockedRunner,prior.lockedRunner);
  for(const f of packet.lockedRunner.files)source(packet.lockedRunner.source,f,true);
  const methods=prior.assignments.flatMap(row=>row.methods.map(method=>({method,owner:row.owner})));
  assert.equal(new Set(methods.map(x=>x.method)).size,39);
  assert.deepEqual(packet.methodReview.map(({review,...row})=>row),methods);
  assert.ok(packet.methodReview.every(r=>r.review.length>20));
  assert.deepEqual(packet.groups,prior.groups.map(({privateReview,...row})=>row));
  assert.equal(packet.groups.flatMap(row=>row.variants).length,47);
  assert.ok(packet.groups.every(g=>g.state==='UNEXECUTED'));
  assert.equal(packet.connectedCasesExecuted,0);
  for(const key of ['policy','contract','runtime','topology','authorities'])assert.deepEqual(packet[key],key==='contract'?prior.sourcePins.contract:prior[key]);
  assert.ok(Object.values(packet.pendingPins).every(v=>v===null));
  assert.equal(packet.gates.length,8);
  assert.ok(packet.gates.every(g=>g.state==='PENDING'));
  assert.equal(packet.operationalReadinessBlockersRemaining,8);
  for(const flag of ['connected','executionPermitted','hosted','production'])assert.equal(packet[flag],false);
});

test('exact revocation notice is required in the disconnected suite and outstanding for the locked successor',()=>{
  const {revision,helper,lockedCasesRequiringSuccessor}=packet.noticeCorrection;
  const client='scripts/test-epic-l-policy2-b12a12.mjs';
  for(const path of [client,helper])assert.ok(git('show',revision+':'+path).equals(readFileSync(path)));
  const guest=JSON.parse(readFileSync('locales/en.default.json')).rhino.customer_service.guest;
  assert.ok([guest.ended,guest.uncertain].every(s=>s.toLowerCase().includes('session ended.')));
  assert.notEqual(guest.ended,guest.uncertain);
  assert.ok(readFileSync(helper,'utf8').includes('getByText(ended,{exact:true})'));
  assert.ok(readFileSync(client,'utf8').includes('confirmedEndNotice(p).count(),0'));
  const cases=source(packet.lockedRunner.source,packet.lockedRunner.files[1]);
  assert.deepEqual(cases.split("scenario('").slice(1).filter(s=>s.includes("'Session ended.'"))
    .map(s=>s.split("'")[0]),lockedCasesRequiringSuccessor);
});
