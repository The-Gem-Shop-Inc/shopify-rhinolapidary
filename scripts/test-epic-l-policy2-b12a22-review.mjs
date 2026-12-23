// Only the digest-pinned, side-effect-free documentary reviewer runs here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const sha=x=>hash('sha256',x);
const git=(...args)=>execFileSync('git',args);
function pin(revision,path,expected,local=false){
  const bytes=git('show',revision+':'+path);
  assert.equal(sha(bytes),expected,path);
  if(local)assert.ok(bytes.equals(readFileSync(path)),path);
  return bytes;
}
const bytes=readFileSync('data/epic-l-policy2-b12a22-entry.json');
assert.equal(sha(bytes),'09d041a5a02f121eaca9657522ac8d06d5ecce02e633f300283c7bee4e7b091c');
const e=JSON.parse(bytes),{backend:b,prior,methodRegister:mr,qualification:q}=e;
const old=JSON.parse(pin(prior.revision,prior.path,prior.sha256,true));
const earlier=JSON.parse(pin(mr.revision,mr.path,mr.sha256,true));
const paths=Object.keys(b.sources);
const [manifest,doc,lib]=paths.map(p=>pin(b.revision,p,b.sources[p]));
const d=JSON.parse(manifest);
assert.equal(sha(lib),'6a9fbd9f54a454376db1cd7dfa88a409013fc54a6c24b9bcc02bf6e2da95f67d');
const {reviewPreparation,classifyLegacyDisposition}=await import('data:text/javascript;base64,'+lib.toString('base64'));

test('RECON-06 pins its RECON-05 baseline, four additions and independent qualification',()=>{
  assert.equal(git('rev-parse',b.revision+'^{tree}').toString().trim(),b.tree);
  assert.deepEqual(git('diff','--name-only',old.backend.revision,b.revision).toString().trim().split(/\r?\n/),paths);
  assert.equal(paths.length,4);
  for(const p of paths)if(!p.endsWith('.md'))assert.ok(doc.includes(b.sources[p]));
  for(const [path,digest] of Object.entries(e.sources))pin(e.storefront,path,digest,true);
  assert.equal(d.backendRevision,old.backend.revision);
  assert.equal(d.storefrontRevision,prior.revision);
  assert.equal(d.decisionPacketSha256,sha(readFileSync(old.decisionPacket.path)));
  assert.equal(d.contractSha256,earlier.contract.sha256);
  const {sha256,build,enclosedEnvironmentVerified,...runtime}=old.runtimeCandidates;
  assert.deepEqual(d.runtime,{...runtime,nodeSha256:sha256,chromiumBuild:build});
  assert.equal(enclosedEnvironmentVerified,false);
  assert.equal(q.node,d.runtime.node);
  assert.equal(q.sha256,sha256);
  assert.deepEqual(q.stages.map(s=>[s.total,s.passed,s.cases.length,s.exit]),[[12,12,12,0],[9,9,9,0]]);
  assert.ok(q.stages.every(s=>s.ms>0));
  assert.ok(q.stages[0].cases.some(name=>name.startsWith('actual detached rename')));
  assert.equal(q.cleanup,true);
  for(const k of ['failed','cancelled','skipped','todo'])assert.equal(q[k],0);
});

test('the 65 pending fields map one-to-one, excluding two permanently null authorizations',()=>{
  const r=reviewPreparation(d);
  const collect=(x,p='')=>x===null?[p]:typeof x==='object'?
    Object.entries(x).flatMap(([k,v])=>collect(v,p?p+'.'+k:k)):[];
  const all=collect(d);
  assert.equal(all.length,67);
  assert.deepEqual(all.slice(-2),['authorization','connectedAuthorization']);
  assert.deepEqual(r.pending,all.slice(0,-2));
  assert.equal(r.disposition,e.review.disposition);
  assert.deepEqual(e.pendingFields.map(x=>x.path),r.pending);
  assert.equal(new Set(r.pending).size,65);
  const gates=e.gates.map(g=>g.id);
  assert.deepEqual(gates,old.gates.map(g=>g.id));
  for(const {path,required,gates:ids} of e.pendingFields){
    assert.ok(required.trim()&&ids.length&&ids.every(id=>gates.includes(id)),path);
    assert.equal(new Set(ids).size,ids.length);
  }
  assert.deepEqual(['environment','session','network','trust','plans','roles'].map(section=>
    r.pending.filter(p=>p.startsWith(section+'.')).length),[11,2,5,4,7,36]);
  assert.equal(Object.keys(d.roles).length,12);
  for(const role of Object.values(d.roles))assert.deepEqual(role,{person:null,appointmentSha256:null,publicKeySha256:null});
});

test('synthetic structure alone never supplies independent assurance or execution permission',()=>{
  const sample=structuredClone(d);
  const locate=(x,path)=>path.split('.').slice(0,-1).reduce((o,k)=>o[k],x);
  for(const {path} of e.pendingFields){
    const key=path.split('.').at(-1);
    locate(sample,path)[key]=key.endsWith('Sha256')?sha(path):
      key==='tradePhysicalPort'?65535:key==='startUtc'?'2000-01-01T00:00:00Z':
      key==='endUtc'?'2000-01-01T00:30:00Z':'SYNTHETIC '+path;
  }
  const safe=result=>{
    for(const k of ['executionPermitted','connectedExecutionPermitted','independentAssuranceVerified'])assert.equal(result[k],false);
  };
  const full=reviewPreparation(sample);
  safe(full);
  assert.equal(full.disposition,'STRUCTURE_COMPLETE_UNVERIFIED');
  // Even an expired synthetic window with invented digests can be structurally complete.
  for(const {path} of e.pendingFields){
    const partial=structuredClone(sample);
    locate(partial,path)[path.split('.').at(-1)]=null;
    const result=reviewPreparation(partial);
    assert.deepEqual(result.pending,[path]);
    safe(result);
  }
  for(const k of ['authorization','connectedAuthorization'])assert.throws(()=>reviewPreparation({...d,[k]:true}),/PREPARATION_REFUSED/);
});

test('all resource bounds immutable and no host admission',()=>{
  assert.deepEqual(d.limits,{sessionMinutes:30,vCpu:4,memoryMiB:8192,testedProcesses:64,
    syntheticWriteBytes:1073741824,evidenceBytes:104857600,localFlows:8,browserProfiles:1,
    faultProbeSeconds:60,externalCutoffSeconds:2,proposedRedactedRetentionDays:7,automaticExtension:false,automaticRerun:false});
  for(const [key,val] of Object.entries(d.limits)){
    for(const change of typeof val==='boolean'?[!val]:[val+1,val-1]){
      const x=structuredClone(d);
      x.limits[key]=change;
      assert.throws(()=>reviewPreparation(x),/PREPARATION_REFUSED/);
    }
  }
  assert.equal(e.environment.guestMiBRequired,d.limits.memoryMiB);
  assert.ok(e.environment.availableGiBApprox*1024<d.limits.memoryMiB);
  assert.equal(e.environment.selectedDevice,null);
  for(const k of ['hostAccepted','managementVerified','containmentVerified'])assert.equal(e.environment[k],false);
});

test('path absence remains an incident, including permissive historical input shapes',()=>{
  const status={phase:'COMPLETE_VERIFIED_ABSENT',presence:'ABSENT',redeemed:true,attemptRecorded:true,completionVerified:true,
    attemptId:'df06df50-94f3-4693-b924-168ca2a37dd6',permitSha256:sha('permit'),startedAt:1,completionSha256:sha('absence'),
    automaticRetryAuthorized:false,connectedDisposalAuthorized:false};
  for(const sample of [status,{...status,phase:[status.phase]},{...status,attemptId:'non-uuid'}]){
    const projected=classifyLegacyDisposition(sample);
    assert.equal(projected.disposition,'PATH_ABSENCE_ATTESTED_INCIDENT');
    assert.equal(projected.incidentRequired,true);
    for(const k of ['destructionVerified','automaticRetryAuthorized','executionPermitted'])assert.equal(projected[k],false);
  }
  for(const k of ['automaticRetryAuthorized','connectedDisposalAuthorized','destructionVerified','executionPermitted']){
    assert.throws(()=>classifyLegacyDisposition({...status,[k]:true}),/PREPARATION_REFUSED/);
  }
  assert.equal(q.projection,classifyLegacyDisposition(status).disposition);
  assert.ok(q.renamedOriginalReadBack&&q.incidentRequired&&!q.destructionVerified&&!q.automaticRetryAuthorized);
});

test('preserve C05, all ordered variants, method boundaries, isolated candidates and eight holds',()=>{
  const matrix=JSON.parse(pin(b.revision,'data/epic-l-policy2-b12a-r4c-recon-05-variants.json',d.matrixSha256));
  assert.deepEqual(e.matrix,old.matrix);
  assert.equal(e.matrix.sha256,d.matrixSha256);
  assert.equal(e.matrix.concurrence,'STOREFRONT_CONCURS_PREDICATE_ONLY');
  assert.equal(matrix.variants.length,47);
  const label=v=>v.caseId+'/'+v.variant;
  assert.deepEqual(matrix.variants.map(label),earlier.trace.map(label));
  assert.ok(matrix.variants.every(v=>v.execution==='NOT_EXECUTED'&&v.caseSpecificWitnessImplementation==='PENDING_REVIEW'));
  assert.equal(mr.sha256,old.prior.sha256);
  assert.equal(mr.count,39);
  assert.equal(new Set(earlier[mr.field].map(x=>x.method)).size,mr.count);
  assert.deepEqual(e.client,old.client);
  for(const k of ['candidate','section','excludedKJ'])assert.equal(git('rev-parse',e.client[k]+'^{commit}').toString().trim(),e.client[k]);
  assert.equal(e.gates.length,8);
  assert.ok(e.gates.every(g=>g.state==='PENDING'&&g.acceptedEvidence===null&&g.review.trim()));
  assert.equal(e.operationalReadinessBlockersRemaining,8);
  assert.equal(e.connectedCasesExecuted,0);
  assert.equal(e.executionPermitted,false);
  assert.equal(e.executionTuple,null);
  assert.equal(e.connectedAuthorization,null);
  assert.equal(e.review.authorization,null);
  assert.equal(e.review.laboratoryActivated,false);
});
