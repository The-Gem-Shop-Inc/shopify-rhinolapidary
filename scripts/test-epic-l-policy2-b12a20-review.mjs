// Static comparisons only. Never import a runner, fixture or backend adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const sha=b=>hash('sha256',b);
const git=(...args)=>execFileSync('git',args);
const blob=(rev,path)=>git('show',rev+':'+path);
const file='data/epic-l-policy2-b12a20-entry.json';
const bytes=readFileSync(file),entry=JSON.parse(bytes);
const {prior,backend,cases,source,storefrontSources,methods,trace}=entry;
const check=({revision,path,sha256},local=false)=>{
  const b=blob(revision,path);
  assert.equal(sha(b),sha256,path);
  if(local)assert.ok(readFileSync(path).equals(b),path);
  return b;
};
const previous=JSON.parse(check(prior,true));
const historical=JSON.parse(check(previous.evidence,true));
const report=JSON.parse(check(source[1]));
const matrix=JSON.parse(check(source[0])).variants;
const definitions=check(cases,true).toString();
const scenarios=[...definitions.matchAll(/scenario\('(R4-C\d\d)','([^']+)',\[([^\]]+)\]/g)];
const label=x=>x.caseId+'/'+x.variant;
const path='scripts/lib/epic-l-policy2/r4c-review/';

test('exact RECON-04 artifacts, source tree, inherited contract and reproduction inputs',()=>{
  assert.equal(sha(bytes),'2157869be264499b98058c9b4f6f785740ec31b13db14defee780a1b1835214a');
  assert.equal(prior.revision,'db0bf1537b4482a4f911e8392f59d7d4f75a168f');
  assert.equal(backend,'01b84c546dc116818c94eb9d80b777b062bbdec8');
  assert.equal(git('rev-parse',backend+'^{tree}').toString().trim(),entry.backendTree);
  assert.equal(report.baseline,previous.backend);
  assert.equal(report.storefront,prior.revision);
  assert.deepEqual(git('diff','--name-only',report.baseline,backend).toString().trim().split(/\r?\n/),source.map(x=>x.path));
  for(const x of source){assert.equal(x.revision,backend);check(x);}
  for(const x of storefrontSources)check(x,true);
  assert.deepEqual(report.sources,{fixture:source[3].sha256,test:source[4].sha256,
    matrix:source[0].sha256,storefrontCaseTrace:cases.sha256});
  assert.deepEqual(previous.contract,entry.contract);
  assert.equal(report.contractSha256,entry.contract.sha256);
  assert.equal(cases.revision,prior.revision);
  for(const x of historical.lockedRunner.files)check({...x,revision:prior.revision},true);
  assert.equal(historical.lockedRunner.launchAllowed,false);
});

test('detached totals match the four original stages and two separate checks',()=>{
  const q=entry.qualification,r=report.qualification.final;
  assert.deepEqual(report.runtime,{node:q.node,sha256:q.runtimeSha256});
  assert.deepEqual(q.stages.map(s=>[s.suite,s.passed]),[['custodian',r.priorCustody],['settlement',r.priorSettlement],
    ['durable-settlement',r.priorLedger],['fixture-custody',r.newActualFixture],['independent',2]]);
  assert.equal(q.stages.slice(0,4).reduce((n,x)=>n+x.passed,0),37);
  assert.ok(q.stages.every(s=>s.exit===0&&s.durationMs>0));
  for(const k of ['failed','skipped','cancelled','todo'])assert.equal(q[k],0);
  assert.equal(q.cleanupVerified,true);
});

test('47 ordered variant identities, inherited controls and pending witnesses',()=>{
  const groups=scenarios.map(([,id,name,raw])=>({id,name,variants:[...raw.matchAll(/'([^']+)'/g)].map(m=>m[1]),state:'UNEXECUTED'}));
  assert.deepEqual(groups,historical.groups);
  const labels=groups.flatMap(g=>g.variants.map(v=>g.id+'/'+v));
  assert.equal(labels.length,47);
  assert.equal(new Set(labels).size,47);
  assert.deepEqual(matrix.map(label),labels);
  assert.deepEqual(trace.map(label),labels);
  for(const x of matrix){
    assert.equal(x.execution,'NOT_EXECUTED');
    assert.equal(x.caseSpecificWitnessImplementation,'PENDING_REVIEW');
    assert.ok(x.expected.trim());
  }
  for(const [i,g] of groups.entries()){
    const body=definitions.slice(scenarios[i].index,scenarios[i+1]?.index);
    const used=new Set([...body.matchAll(/(?:control|monitor)\.(\w+)\(/g)].map(m=>m[1]));
    if(body.includes('challenge(p,control)')){
      used.add('syntheticReference');
      used.add('consumeLocalCode');
    }
    const rows=trace.filter(t=>t.caseId===g.id);
    assert.deepEqual(new Set(rows.flatMap(t=>t.controls)),used,g.id);
    for(const t of rows){
      assert.equal(t.execution,'UNEXECUTED');
      assert.equal(t.review,label(t)==='R4-C05/truncated'?'CONFLICT':'PREDICATES_PENDING');
      assert.ok(t.finding.trim()&&t.controls.length);
      for(const c of t.controls)assert.ok(methods.some(m=>m.method===(c==='attempts'?'monitor.':'control.')+c));
    }
  }
});

test('all 39 methods classified with separate private, independent and settlement obligations',()=>{
  assert.deepEqual(methods.map(x=>x.method),JSON.parse(check(historical.prior,true)).methodReview.map(x=>x.method));
  assert.equal(new Set(methods.map(x=>x.method)).size,39);
  assert.ok(methods.every(m=>m.boundary.trim()));
  for(const [role,n] of Object.entries({PRIVATE_CORROBORATION:16,CUSTODIAN_ONLY:8,EXTERNAL_SETTLEMENT:2,INDEPENDENT:13})){
    assert.equal(methods.filter(m=>m.role===role).length,n);
  }
  assert.deepEqual(entry.sharedObservationMethods.map(name=>methods.find(m=>m.method===name).role),
    [...Array(3).fill('PRIVATE_CORROBORATION'),'EXTERNAL_SETTLEMENT','EXTERNAL_SETTLEMENT']);
  assert.ok(methods.filter(m=>m.method.includes('monitor.')).every(m=>m.role==='INDEPENDENT'));
});

test('C05 unresolved and C10 retained, inert completion requires more than redemption',()=>{
  const control=blob(prior.revision,path+'b12a18-controls.mjs');
  assert.ok(control.equals(readFileSync(path+'b12a18-controls.mjs')));
  assert.ok(control.includes("'R4-C05/truncated':['support','AFTER_PREFIX','ABORT']"));
  assert.match(matrix.find(t=>label(t)==='R4-C05/truncated').expected,/Truncated request before admission/);
  const draft=check(storefrontSources.find(s=>s.path===path+'b12a20-custody.mjs'),true).toString();
  assert.doesNotMatch(draft.replace(/^\s*\/\/.*$/gm,''),/\b(import|require|process|listen|fetch)\b/);
  assert.match(draft,/const LOCKED=true;/);
  assert.match(draft,/export async function finalReviewOnly\(scope,lab\)\{\s*if\(LOCKED\)throw Error\('SOURCE ONLY'\)/);
  assert.match(draft,/jointlyApprovedResponsePrefixCorrection/);
  assert.match(draft,/requireProof\(!\(scope.caseId==='R4-C10'&&scope.variant==='orphan'\)\)/);
  let index=-1;
  for(const word of ['cutOffNewAndExistingChannels','drainIncludingReleasedBarriers','externalExclusiveStorageFence',
    'independentDeliveryEvidence','independentOutcomeAndCookieEvidence','noLiveFamiliesOrUnresolvedCustody',
    'signAndVerifyCurrentSealedSnapshot','REDEMPTION_OUTCOME_UNKNOWN','redeemOnceUnderExternalFence',
    'verifyDurableRedemption','separatelyAuthenticatedPermit','recheckFenceDigestTimeKeyAndPermit',
    'DISPOSAL_OUTCOME_UNKNOWN','destroyOnlyPermittedStorage','independentlyWitnessAbsenceAndSign',
    'persistAuthenticatedCompletion','reopenAndVerifyCompletionAndFence','completionVerified:true','retainAndReconcileWithoutRetry']){
    const next=draft.indexOf(word);
    assert.ok(next>index,word);
    index=next;
  }
});

test('only G05 and G06 evidence revised, all eight pending and no candidate selection',()=>{
  for(const k of ['client','sectionReview'])assert.deepEqual(entry[k],previous[k]);
  assert.equal(entry.client.decision,'PENDING');
  assert.equal(entry.sectionReview.adopted,false);
  assert.equal(entry.gates.length,8);
  for(const [i,g] of entry.gates.entries()){
    const old=previous.gates[i];
    assert.equal(g.id,old.id);
    assert.equal(g.state,'PENDING');
    assert.equal(g.acceptedEvidence,null);
    if(['G05','G06'].includes(g.id)){
      for(const k of ['owner','name','decision'])assert.equal(g[k],old[k]);
      for(const k of ['engineering','independentVerification','prerequisite'])assert.notEqual(g[k],old[k]);
      assert.ok(g.independentVerification.startsWith(old.independentVerification));
    }else assert.deepEqual(g,old);
  }
  assert.equal(entry.connectedCasesExecuted,0);
  assert.equal(entry.operationalReadinessBlockersRemaining,8);
  for(const k of ['executionPermitted','externalFenceVerified','independentStopVerified','durableSignedCompletionVerified'])assert.equal(entry[k],false);
  for(const k of ['executionTuple','connectedAuthorization'])assert.equal(entry[k],null);
});
