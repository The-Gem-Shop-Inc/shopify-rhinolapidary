// Review immutable Git objects. Never overlay selected bytes onto a working tree.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {gzipSync} from 'node:zlib';
import {selection,checkInventory,checkRoute,evaluate} from './lib/rhino-js-2.mjs';

const sha=b=>hash('sha256',b);
const git=(...args)=>execFileSync('git',args);
const blob=(rev,path)=>git('show',rev+':'+path);
const json=path=>JSON.parse(readFileSync(path));
const bytes=readFileSync('data/epic-l-policy2-b12a22-eof-reconciliation.json');
assert.equal(sha(bytes),'ecae8362d5c1903f85a9546df3e1fd6a68295765a5208f0e031fc2123c69cf08');
const {prior,qualification:q,client:c,results,measurements:m,...entry}=JSON.parse(bytes);
const old=json(prior.path);
const proposal=json('data/epic-l-policy2-b12a19-entry.json').client.proposal;
const evidence=json('data/epic-l-policy2-b12a18-joint-review.json').measurements;
const policy=json('data/epic-l-policy2-b12a13-js-policy-proposed.json');
const routes=json('data/epic-l-policy2-b12a13-routes.json');
const approval=JSON.parse(blob(q.revision,q.artifacts[0].path));
const gateway='rhino-customer-gateway.js',deferred='rhino-customer-evidence.js';
const gzip=b=>gzipSync(b,{level:9}).length;
const changed=(a,b)=>git('diff','--name-only',a,b).toString().trim().split(/\r?\n/);

test('qualification branch is exactly two candidate blobs and three additive review artifacts',()=>{
  assert.equal(q.revision,'990c5b934fe680033298bf0ccef6678387eb643b');
  assert.equal(git('rev-parse',q.revision+'^{tree}').toString().trim(),q.tree);
  assert.equal(git('rev-parse',q.revision+'^').toString().trim(),q.parent);
  assert.equal(git('merge-base',q.revision,prior.revision).toString().trim(),q.parent);
  assert.equal(q.parent,approval.baseline);
  assert.equal(sha(readFileSync(prior.path)),prior.sha256);
  assert.ok(readFileSync(prior.path).equals(blob(prior.revision,prior.path)));
  const delta=[c.source.path,c.profile[0].path,...q.artifacts.map(f=>f.path)].sort();
  assert.deepEqual(changed(q.parent,q.revision),delta);
  assert.equal(git('ls-tree','--name-only',q.parent,'--',...q.artifacts.map(f=>f.path)).length,0);
  assert.ok(changed(q.parent,prior.revision).every(p=>p.includes('b12a22')&&!delta.includes(p)));
  for(const f of q.artifacts)assert.equal(sha(blob(q.revision,f.path)),f.sha256);
  for(const f of [c.source,...c.profile]){
    assert.equal(f.revision,c.candidate);
    const approved=blob(c.candidate,f.path);
    assert.equal(sha(approved),f.sha256);
    assert.ok(approved.equals(blob(c.selectedRevision,f.path)));
    assert.ok(readFileSync(f.path).equals(blob(prior.revision,f.path)));
  }
});

test('explicit exact approval advances the client decision only',()=>{
  assert.equal(approval.decision,'APPROVED_EXACT_DISCONNECTED_CLIENT_QUALIFICATION');
  assert.equal(c.approval,approval.decision);
  assert.equal(c.approvalSource,approval.approvalSource);
  assert.equal(c.selectedRevision,q.revision);
  assert.equal(c.candidate,proposal.candidate);
  assert.equal(c.candidate,approval.candidate);
  assert.equal(c.proposalSha256,sha(JSON.stringify(proposal)));
  assert.equal(c.proposalSha256,old.client.proposalSha256);
  assert.equal(c.proposalSha256,approval.proposalSha256);
  assert.deepEqual([c.source,...c.profile],[proposal.source,...proposal.profile]);
  assert.equal(c.measurementSha256,sha(JSON.stringify({inventories:evidence.inventories,browser:evidence.browser})));
  assert.equal(c.measurementSha256,proposal.measurementSha256);
  assert.equal(c.policySha256,proposal.policySha256);
  assert.equal(c.policySha256,approval.policySha256);
  assert.equal(c.policy,approval.policy);
  assert.equal(c.policy,'RHINO-JS 2.0.0');
  assert.equal(approval.growthBytes,23);
  assert.equal(c.growthBytes,proposal.growthBytes);
  assert.deepEqual(approval.runtime,q.runtime);
  for(const k of ['independentSignature','connectedAuthorization'])assert.equal(approval[k],null);
  for(const k of ['executionPermitted','sectionAdopted','kjAdopted'])assert.equal(approval[k],false);
  for(const k of ['section','sectionAdopted','excludedKJ'])assert.equal(c[k],old.client[k]);
  for(const k of ['baselineChanged','ceilingsChanged','activeAssetsChanged'])assert.equal(c[k],false);
});

test('exact file delta and group streams retain independent caps and the original growth refusal',()=>{
  const s=selection('successor'),baseline=checkInventory(s);
  const names=Object.keys(s.files);
  s.files[gateway]=blob(q.revision,c.profile[0].path);
  assert.throws(()=>checkInventory(s),/positive growth needs separate review rhino-customer-gateway\.js/);
  const sizes=Object.fromEntries(names.map(n=>[n,gzip(s.files[n])]));
  assert.deepEqual(sizes,m.sizes);
  assert.deepEqual(sizes,{...baseline.sizes,[gateway]:baseline.sizes[gateway]+approval.growthBytes});
  const cap=Math.ceil(baseline.sizes[gateway]/policy.fileRoundUp)*policy.fileRoundUp;
  assert.equal(cap,m.gatewayLimit);
  assert.ok(sizes[gateway]<=cap);
  const stream=files=>gzip(Buffer.concat(files.map(n=>s.files[n])));
  const customer=n=>n.startsWith('rhino-customer-');
  assert.deepEqual([stream(names.filter(customer)),stream(names.filter(n=>!customer(n))),stream(names)],
    [m.customer,m.other,m.aggregate]);
  assert.ok(m.customer<=policy.groups.successorCustomer&&m.other<=policy.groups.currentOther&&m.aggregate<=policy.aggregate);
  assert.equal(m.other,baseline.otherStream);
  assert.equal(policy.positiveDeltaRequiresReview,true);
  assert.equal(policy.baselineAutoUpdate,false);
  assert.deepEqual(m.routes,evidence.browser);
  const historical=evaluate('successor').models;
  for(const [route,{files}] of Object.entries(routes)){
    const initial=files.filter(n=>n!==deferred),afterReview=files.filter(n=>n===deferred);
    const rhino=checkRoute({sizes,next:true,kj:false},route,{initial,afterReview,reviewed:!!afterReview.length});
    const sum=list=>list.reduce((v,n)=>v+(sizes[n]??gzip(readFileSync('assets/'+n))),0);
    assert.deepEqual({rhino,customer:[initial,files].map(l=>sum(l.filter(customer))),allExternal:[initial,files].map(sum)},m.routes[route]);
    assert.deepEqual(rhino,historical[route].map(v=>v+(files.includes(gateway)?23:0)));
  }
  assert.equal(Object.keys(routes).length,6);
  assert.equal(policy.customerRouteCaps['request-status'].successor[1]-m.routes['request-status'].customer[1],8);
});

test('70 reconciled, 20 candidate-specific and 3 enforcement checks retain the historical adverse result',()=>{
  const [base,extra,selected]=results.logs;
  assert.deepEqual(results.logs.map(({scope,passed,...log})=>log),approval.logs);
  assert.deepEqual(results.logs.map(log=>log.passed.length),[51,20,19]);
  for(const log of results.logs)assert.equal(log.pass,log.tests);
  assert.equal(new Set(results.logs.flatMap(log=>log.passed)).size,90);
  assert.deepEqual(results.priorBroad,evidence.pinnedBroadSuite);
  assert.deepEqual([results.priorBroad.passed,results.priorBroad.tests,results.priorBroad.failures.length],[65,70,5]);
  for(const name of results.priorBroad.failures)assert.ok(selected.passed.includes(name)&&!base.passed.includes(name));
  assert.equal(extra.passed.filter(n=>n.startsWith('isolated revocation / ')).length,17);
  assert.deepEqual(results.reconciledBroad,{historical:base.pass,selected:selected.pass,pass:base.pass+selected.pass,tests:70});
  assert.equal(results.approvalEnforcement.pass,3);
  assert.equal(results.reconciledBroad.pass+extra.pass+results.approvalEnforcement.pass,93);
  assert.equal(results.passed,93);
  assert.equal(results.total,93);
});

test('G05 remains open and no other gate or permission changes',()=>{
  assert.deepEqual(entry.gates.map(g=>g.id),old.gates.map(g=>g.id));
  for(const [i,g] of entry.gates.entries()){
    if(g.id!=='G05')assert.deepEqual(g,old.gates[i]);
    else assert.equal(g.clientDecision,'SATISFIED_DISCONNECTED_ONLY');
    assert.equal(g.state,'PENDING');
    assert.equal(g.acceptedEvidence,null);
  }
  for(const k of ['operationalReadinessBlockersRemaining','connectedCasesExecuted','executionPermitted','executionTuple','connectedAuthorization'])
    assert.equal(entry[k],old[k]);
  assert.equal(entry.hostedQualified,false);
  assert.equal(entry.laboratoryAuthorization,null);
  assert.equal(old.methodRegister.count,39);
  assert.equal(old.matrix.ordered,47);
  assert.equal(old.matrix.concurrence,'STOREFRONT_CONCURS_PREDICATE_ONLY');
});

// The ignored raw logs are local evidence. The committed index is independently checkable without them.
if(process.env.B12A22_EOF_LOG_ROOT)test('all 90 logged results, five confirmations and browser measurements match the original receipts',()=>{
  for(const log of results.logs){
    const raw=readFileSync(join(process.env.B12A22_EOF_LOG_ROOT,log.path));
    assert.equal(sha(raw),log.sha256);
    const text=raw.toString('utf16le').replace(/^\uFEFF/,'');
    const titles=[...text.matchAll(/^\S+ (.+) \([\d.]+ms\)\r?$/gm)].map(m=>m[1]);
    assert.deepEqual(titles,log.passed);
    const stats=Object.fromEntries([...text.matchAll(/^\S+ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ([\d.]+)\r?$/gm)]
      .map(([,k,v])=>[k,Number(v)]));
    assert.deepEqual(stats,{tests:log.tests,suites:0,pass:log.pass,fail:0,cancelled:0,skipped:0,todo:0,duration_ms:log.durationMs});
    if(log.scope==='CANDIDATE_NEGATIVES_AND_INVENTORY'){
      assert.deepEqual(JSON.parse(text.match(/^B12A18 inventory (.+)$/m)[1]),evidence.inventories);
      assert.deepEqual(JSON.parse(text.match(/^B12A18 browser (.+)$/m)[1]),evidence.browser);
    }
  }
});
