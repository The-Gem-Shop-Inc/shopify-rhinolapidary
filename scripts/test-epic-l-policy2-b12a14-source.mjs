// Offline inspection only. No runner import, evaluation, listener, browser or lab hooks.
import test from 'node:test';
import {createHash} from 'node:crypto';
import packet from '../data/epic-l-policy2-b12a14-entry-packet.json' with {type:'json'};
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {transformSync} from 'esbuild';
const rev='af3773fd842df76f91e81d5c200e4f624694fb25';
const pinned=file=>execFileSync('git',['show',rev+':'+file],{encoding:'utf8'});
const data=part=>JSON.parse(pinned('data/epic-l-policy2-b12a-r4c-'+part+'.json'));
const entry=data('entry-review'),observation=data('entry-observation');
const source=file=>readFileSync('scripts/lib/epic-l-policy2/r4c-review/'+file+'.mjs','utf8');
const runner=source('runner'),cases=source('cases');
const all=runner+'\n'+cases;
const requireText=(text,values)=>values.forEach(value=>assert.ok(text.includes(value),value));

test('preparation stays closed and has no environment, CLI or import-time trigger',()=>{
  for(const code of [runner,cases]){
    assert.equal(transformSync(code,{loader:'js',format:'esm'}).warnings.length,0);
    assert.doesNotMatch(code,/process\.(?:argv|env)|import\.meta|eval\(|new Function|node:child_process/);
  }
  assert.match(runner,/const executionPermitted=false;/);
  assert.match(runner,/export async function reviewOnly\(lab\)\{\s*if\(!executionPermitted\)throw/);
  assert.equal(runner.match(/\breviewOnly\b/g).length,1);
  assert.equal(entry.executionPermitted,false);
  assert.equal(observation.decision,'BLOCKED_PENDING_JOINT_EXECUTION_APPROVAL');
  assert.equal(entry.gates.length,8);
  assert.ok(entry.gates.every(g=>g.state==='PENDING'&&runner.includes("'"+g.id+"'")));
  assert.equal(entry.operationalReadinessBlockersRemaining,8);
});
test('both pinned backend runtime records have an invalid digest and cannot confer joint acceptance',()=>{
  const candidate=data('runtime-candidate');
  const recorded=candidate.installedCandidate.sha256;
  assert.equal(recorded.length,63);
  assert.ok(pinned('docs/project/implementation-records/epic-l-policy2-b12a-r4c-prep.md').includes(recorded));
  assert.equal(candidate.newExecutionPinApproved,false);
  assert.ok(!runner.includes(recorded));
  assert.ok(runner.includes('58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f'));
});
test('case registrations match all pinned groups in order with explicit variants and reconciliation checks',()=>{
  const matches=[...cases.matchAll(/scenario\('(R4-C\d\d)','([A-Z_]+)',\[([^\]]+)\],\s*\[([^\]]+)\],\s*async/g)];
  assert.equal(matches.length,12);
  assert.deepEqual(matches.map(m=>[m[1],m[2]]),entry.caseGroups.map(({id,name,state})=>{
    assert.equal(state,'UNEXECUTED');
    return [id,name];
  }));
  let count=0;
  for(const [,id,,variants,checks] of matches){
    for(const list of [variants,checks]){
      const names=list.split(',').map(s=>s.trim());
      assert.equal(names.length,new Set(names).size);
      assert.ok(names.length>=2&&names.every(n=>/^'[a-z0-9-]+'$/.test(n)),id);
    }
    const row=packet.caseGroups.find(c=>c.id===id);
    const split=list=>list.split(',').map(value=>value.trim().slice(1,-1));
    assert.deepEqual(row.variants,split(variants));
    assert.deepEqual(row.required,split(checks));
    count+=variants.split(',').length;
  }
  assert.equal(count,47);
  requireText(cases,['revoke-first','rotate-first','verify-after-cookie','verify-before-cookie','UNOBSERVED',
    'no-signals','Page.setWebLifecycleState','orphan','obsolete-version','malformed','[data-review-warning]',
    '1140','768','390','320','Builder','Retry same submission']);
});
test('separate loopback listeners, real Trade navigation and normal trust only',()=>{
  const {shopUrl,apiUrl,siblingNegativeUrl}=entry.topology;
  requireText(runner,[shopUrl,apiUrl,siblingNegativeUrl,'MAP shop.rhino.test 127.0.0.1:',
    'MAP sibling.rhino.test 127.0.0.1:','MAP api.rhino.test 127.0.0.1:4443, MAP * ~NOTFOUND',
    'port!==4443','req.socket.servername','req.headersDistinct.host','port:4443','renderStorefront(req.url',
    'p.goto(url','verifyBrowserTrustAndListeners','verifyEnclosureAndNegativeTrust','verifyRunnerAndTradeExport','noUnexpectedTrafficOrDisclosures','response.securityDetails()']);
  assert.doesNotMatch(all,/ignoreHTTPSErrors|ignore-certificate|rejectUnauthorized|MAP \*\.|disable-web-security|\.route\(|\.fulfill\(|setContent\(|b12a12-fixture|b12a6-trade|window\.fetch|--allow-insecure/);
});
test('private object identity, fresh state, explicit clocks, authority review, stop and disposal are mandatory',()=>{
  requireText(runner,[entry.revisions.backend.runtime,entry.revisions.backend.runtimeTree,entry.contract.sha256,
    'createPrivateGatewayService(db,{serviceBinding','service,serviceBinding,now','LOCAL_SYNTHETIC_R4B',
    'verifyEmptyD1R2AndGuards','clock.verifyEpochAndBarriers','clock.attach','beforeVerifyCommit',
    'beforeEvidenceWrite','afterEvidenceWrite','state.reconcile','review.authoritySettled','review.custodySettled',
    'review.observedChecks','review.allSatisfied','transport.counts().active','portsReleased','verifyFinalSettlement',
    'disposeAndVerify','verifyKeysTrustAndWorkspaceDestroyed','isolateAndPreserveIncident']);
  assert.doesNotMatch(all,/console\.|writeFile|tracing\.|recordHar|screenshot|recordVideo|storageState/);
  assert.ok(runner.indexOf('state.reconcile')<runner.indexOf('state.disposeAndVerify'));
  assert.ok(runner.indexOf('!completed||stopped')<runner.indexOf('state.disposeAndVerify'));
});

test('entry packet binds the actual source and upstream entry while withholding every execution gate',()=>{
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const git=(...args)=>execFileSync('git',args);
  assert.equal(packet.entry.prep,rev);
  assert.equal(packet.entry.sha256,sha(git('show',rev+':'+packet.entry.review)));
  assert.deepEqual(packet.entry.contract,entry.contract);
  assert.deepEqual(packet.entry.revisions,entry.revisions);
  assert.deepEqual(packet.topology,entry.topology);
  assert.deepEqual(packet.gates,entry.gates);
  assert.deepEqual(packet.caseGroups.map(({variants,required,...group})=>group),entry.caseGroups);
  assert.equal(packet.runner.tree,git('rev-parse',packet.runner.source+'^{tree}').toString().trim());
  assert.equal(packet.runner.files.length,2);
  for(const {path,sha256} of packet.runner.files){
    assert.equal(sha(git('show',packet.runner.source+':'+path)),sha256);
    assert.equal(sha(readFileSync(path)),sha256);
  }
  assert.ok(runner.includes(packet.proposedRuntime.nodeSha256)&&runner.includes(packet.proposedRuntime.sha256));
  assert.equal(packet.performance.proposal,entry.evidence.performanceProposalSha256);
  assert.ok(Object.values(packet.authorities).every(value=>value===null));
  for(const flag of [packet.executionPermitted,packet.runner.launchAllowed,packet.hosted,packet.connected,
    packet.production,packet.performance.ratified])assert.equal(flag,false);
});
