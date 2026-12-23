// Read committed sources as data. No fixture, browser or runner imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const sha=b=>hash('sha256',b);
const git=(...args)=>execFileSync('git',args,{maxBuffer:8*1024*1024});
const blob=(revision,path)=>git('show',revision+':'+path);
const pinned=(revision,path,digest)=>{
  const b=blob(revision,path);
  assert.equal(sha(b),digest,path);
  return b;
};
const bytes=readFileSync('data/epic-l-policy2-b12a21-entry.json');
const e=JSON.parse(bytes),{prior,backend:b,qualification:q,matrix:m,runtimeCandidates:r}=e;
const old=JSON.parse(pinned(prior.revision,prior.path,prior.sha256));
const report=JSON.parse(pinned(b.revision,b.path,b.sha256));
const base='scripts/lib/epic-l-policy2/';
const get=path=>pinned(b.revision,path,report.sources[path]).toString();
const matrixPath='data/epic-l-policy2-b12a-r4c-recon-05-variants.json';

test('all eleven backend additions and independent inputs match immutable pins',()=>{
  assert.equal(sha(bytes),'09c67fc5b16d358a50be14489f25470df25df9b84602fca017985c0f91f501e2');
  assert.equal(git('rev-parse',b.revision+'^{tree}').toString().trim(),b.tree);
  assert.equal(report.baseline,old.backend);
  assert.equal(report.storefront,prior.revision);
  assert.equal(report.contractSha256,old.contract.sha256);
  const doc='docs/project/implementation-records/epic-l-policy2-b12a-r4c-recon-05.md';
  pinned(b.revision,doc,b.implementationSha256);
  const paths=Object.keys(report.sources);
  assert.equal(paths.length,9);
  assert.deepEqual(git('diff','--name-only',old.backend,b.revision).toString().trim().split(/\r?\n/),
    [...paths,doc,b.path].sort());
  for(const path of paths)get(path);
  for(const [path,sha256] of Object.entries(e.sources))assert.ok(pinned(e.storefront,path,sha256).equals(readFileSync(path)));
  assert.equal(report.runtime.node,r.node);
  assert.equal(report.runtime.sha256,r.sha256);
  for(const [rev,digest] of [[prior.revision,r.storefrontLockSha256],[b.revision,r.backendLockSha256]]){
    const {packages}=JSON.parse(pinned(rev,'package-lock.json',digest));
    for(const name of ['playwright','miniflare','wrangler','ajv','sharp'])assert.equal(packages['node_modules/'+name].version,r[name]);
  }
});

test('47 unexecuted identities in exact case order and only the C05 response predicate changed',()=>{
  const current=JSON.parse(get(matrixPath)),prev=old.source[0];
  const before=JSON.parse(pinned(prev.revision,prev.path,prev.sha256));
  assert.equal(current.predecessorSha256,prev.sha256);
  assert.equal(report.sources[matrixPath],m.sha256);
  assert.equal(current.storefront,prior.revision);
  assert.equal(current.source,old.cases.path);
  assert.deepEqual(current.common,before.common);
  const source=pinned(prior.revision,current.source,old.cases.sha256).toString();
  const groups=[...source.matchAll(/scenario\('(R4-C\d\d)','[^']+',\[([^\]]+)\]/g)];
  const labels=groups.flatMap(([,id,raw])=>[...raw.matchAll(/'([^']+)'/g)].map(x=>id+'/'+x[1]));
  const key=v=>v.caseId+'/'+v.variant;
  assert.equal(groups.length,12);
  assert.equal(labels.length,47);
  assert.equal(new Set(labels).size,47);
  for(const rows of [before.variants,current.variants,old.trace])assert.deepEqual(rows.map(key),labels);
  const changed=[];
  for(const [i,v] of current.variants.entries()){
    const past=before.variants[i];
    assert.equal(v.execution,'NOT_EXECUTED');
    assert.equal(v.caseSpecificWitnessImplementation,'PENDING_REVIEW');
    if(v.expected===past.expected)assert.deepEqual(v,past);
    else{
      changed.push(key(v));
      assert.equal(old.trace[i].review,'CONFLICT');
      assert.match(past.expected,/Truncated request before admission/);
      assert.deepEqual(v,{...past,expected:v.expected,correction:'PROPOSED_JOINT_RESPONSE_PREFIX_CORRECTION_NOT_ACCEPTED_OR_EXECUTED'});
      for(const phrase of ['AFTER_PREFIX','original nonce admitted once','one completed receipt and one support domain effect before loss',
        'independently witnessed response prefix and uncertain browser outcome','exactly one explicit manual retry',
        'same normalized payload and idempotency key','fresh distinct proof and nonce',
        'two linked commits, one receipt, one domain effect','no third send or inferred success'])assert.ok(v.expected.includes(phrase));
    }
  }
  assert.deepEqual(changed,['R4-C05/truncated']);
  assert.deepEqual(m.changedPredicates,changed);
  assert.equal(m.concurrence,'STOREFRONT_CONCURS_PREDICATE_ONLY');
  assert.equal(m.connectedWitnessesAccepted,0);
  assert.ok(source.includes("if(variant==='truncated')await p.getByRole('button',{name:'Retry same submission'}).press('Enter')"));
  const controls=blob(prior.revision,base+'r4c-review/b12a18-controls.mjs');
  assert.ok(controls.includes("'R4-C05/truncated':['support','AFTER_PREFIX','ABORT']"));
  assert.deepEqual(m.manualRetry.unchanged,['normalizedPayload','idempotencyKey','submissionIdentity']);
});

test('separate durable attempt, one-use claim, absence and completion boundaries remain explicit',()=>{
  const journal=get(base+'r4c-disposition-journal-review.mjs');
  const fixture=get(base+'r4c-fixture-custody-recon05.mjs');
  const ordered=(src,parts)=>{
    let cursor=0;
    for(const part of parts){
      const at=src.indexOf(part,cursor);
      assert.ok(at>=0,part);
      cursor=at+part.length;
    }
  };
  ordered(journal,['new Set(pins).size!==3','beginAttempt(permit,signature)','INSERT INTO disposition_attempts',
    'ownedAttempt=Object.freeze','recheckAttempt(runId,attemptId)','!ownedAttempt','actionClaimed=true',
    'recordCompletion(completion,signature)',"presence(c.b)!=='ABSENT'",'decodeKey(c.b.witness_key)',
    'INSERT INTO disposition_completions','checkCompletion(c,a,v)','ATTEMPT_UNKNOWN_ABSENT','ATTEMPT_UNKNOWN_PRESENT',
    'automaticRetryAuthorized:false,connectedDisposalAuthorized:false']);
  ordered(fixture,['ledger.redeem(','journal.redemptionIdentity','journal.beginAttempt','await mf.dispose()',
    'journal.recheckAttempt','await rm(storage','AWAITING_COMPLETION','completionVerified:false']);
  assert.equal(q.physicalDestructionAttributionVerified,false);
  assert.equal(q.externalFenceVerified,false);
  assert.equal(q.organizationalEnrollmentVerified,false);
});

test('fixed worker limits and terminal evidence stay detached',()=>{
  const parent=get(base+'r4c-watchdog-probe-review.mjs');
  assert.ok(parent.includes("new URL('./r4c-watchdog-probe-worker.mjs',import.meta.url)"));
  assert.ok(parent.includes('absolute=start+2200,heartbeat=350'));
  assert.ok(parent.includes("if(t>=absolute)stop('ABSOLUTE_LEASE');else if(pulses&&t-last>=heartbeat)stop('HEARTBEAT_LOST')"));
  assert.ok(parent.includes('m.seq!==seq+1'));
  assert.ok(parent.includes("child.once('close'"));
  assert.ok(parent.includes('!reason&&complete&&code===0'));
  assert.ok(parent.includes('connectedAuthorized:false'));
  assert.doesNotMatch(get(base+'r4c-watchdog-probe-worker.mjs'),/\b(import|require|fetch|fork|spawn)\b/);
  assert.equal(q.independentStopVerified,false);
});

test('detached totals, unassigned roles, candidate isolation and all eight entry gates',()=>{
  assert.deepEqual(q.stages.map(x=>[x.total,x.passed,x.cases.length,x.exit]),[[9,9,9,0],[7,7,7,0],[2,2,2,0]]);
  assert.ok(q.stages.every(s=>s.ms>0));
  for(const k of ['failed','cancelled','skipped','todo'])assert.equal(q[k],0);
  assert.equal(q.cleanup,true);
  const packet=readFileSync(e.decisionPacket.path);
  assert.equal(sha(packet),e.decisionPacket.sha256);
  for(const k of ['roster','manifest','authorization'])assert.equal(e.decisionPacket[k],null);
  assert.equal(r.enclosedEnvironmentVerified,false);
  assert.deepEqual(e.gates.map(g=>g.id),old.gates.map(g=>g.id));
  assert.ok(e.gates.every(g=>g.state==='PENDING'&&g.acceptedEvidence===null));
  for(const g of e.gates.slice(0,6))assert.ok(g.proposal&&packet.includes(g.id));
  assert.equal(e.client.candidate,old.client.proposal.candidate);
  assert.equal(e.client.proposalSha256,old.client.proposalSha256);
  assert.equal(e.client.section,old.sectionReview.tested);
  assert.equal(e.client.excludedKJ,old.client.proposal.excludedKJ);
  assert.equal(e.client.sectionAdopted,false);
  for(const k of ['approval','selectedRevision'])assert.equal(e.client[k],null);
  assert.equal(e.operationalReadinessBlockersRemaining,8);
  assert.equal(e.connectedCasesExecuted,0);
  assert.equal(e.executionPermitted,false);
  assert.equal(e.executionTuple,null);
  assert.equal(e.connectedAuthorization,null);
});
