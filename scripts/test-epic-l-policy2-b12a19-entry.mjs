// Static review of the B12A19 handoff only. No import of runner or backend code.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import entry from '../data/epic-l-policy2-b12a19-entry.json' with {type:'json'};

const sha=bytes=>hash('sha256',bytes);
const digest=value=>sha(JSON.stringify(value));
const git=(...args)=>execFileSync('git',args);
const blob=(revision,path)=>git('show',revision+':'+path);
function verify({revision,path,sha256},local=false){
  const bytes=blob(revision,path);
  assert.equal(sha(bytes),sha256,path);
  if(local)assert.ok(bytes.equals(readFileSync(path)),path);
  return bytes;
}
const prior=JSON.parse(verify(entry.evidence,true)),{client,sectionReview}=entry;
const {proposal:p}=client;
const paths=(a,b)=>git('diff','--name-only',a,b).toString().trim().split(/\r?\n/).sort();

test('immutable qualification reference, locked source and gateway identities',()=>{
  assert.equal(entry.evidence.revision,'ce46f6baaf7cd2c9b65341636c2940f021a04722');
  assert.equal(entry.evidence.sha256,'f98a33600fc203bee88da6b6a2db2b6ea1f257ba78316405a536308fb3fcc373');
  assert.equal(entry.backend,prior.backend);
  assert.deepEqual(entry.transport,prior.backendSources[1]);
  verify(entry.transport);
  assert.deepEqual(entry.contract,prior.contract);
  const contract=prior.backendSources.find(s=>s.sha256===entry.contract.sha256);
  assert.equal(JSON.parse(verify(contract)).version,'1.2.0');
  for(const source of prior.sourceReview)verify(source,true);
  for(const file of prior.lockedRunner.files)verify({...file,revision:prior.lockedRunner.source},true);
  for(const path of ['package.json','package-lock.json','scripts/lib/rhino-js-2.mjs',
    'data/epic-l-policy2-b12a13-js-inventory.json','data/epic-l-policy2-b12a13-routes.json']){
    assert.ok(blob(entry.evidence.revision,path).equals(readFileSync(path)),path);
  }
});

test('exact proposal, six client assets and frozen measurements remain unselected',()=>{
  assert.equal(client.proposalSha256,'ca97cc95ffba1cb01b02d45d3b569e7a9e8b75a02b2c56cb134a2c95d4384fb0');
  assert.equal(digest(p),client.proposalSha256);
  assert.equal(p.evidenceSha256,entry.evidence.sha256);
  assert.deepEqual([p.source,p.profile[0]],prior.candidate.sources);
  assert.equal(p.candidate,p.source.revision);
  assert.deepEqual(paths(prior.prior.revision,p.candidate),prior.candidate.sources.map(s=>s.path).sort());
  for(const source of [p.source,...p.profile]){
    assert.equal(source.revision,p.candidate);
    verify(source);
    assert.ok(blob(entry.evidence.revision,source.path).equals(readFileSync(source.path)));
  }
  assert.equal(new Set(p.profile.map(f=>f.path)).size,6);
  const {inventories,browser,pinnedBroadSuite}=prior.measurements;
  assert.equal(digest({inventories,browser}),p.measurementSha256);
  assert.deepEqual(client.priorFailures,pinnedBroadSuite.failures);
  assert.equal(client.priorFailures.length,5);
  const name='rhino-customer-gateway.js';
  assert.equal(inventories.review.sizes[name]-inventories.successor.sizes[name],p.growthBytes);
  for(const row of [inventories.review,inventories.combinedReview])assert.equal(row.review,'BLOCKED_POSITIVE_GROWTH');
  assert.equal(p.excludedKJ,prior.policy.excludedKJ);
  assert.equal(sha(readFileSync('data/epic-l-policy2-b12a13-js-policy-proposed.json')),p.policySha256);
  assert.equal(client.decision,'PENDING');
  for(const key of ['signedApproval','selectedRevision','growthRecord','selectedSuiteResult'])assert.equal(client[key],null);
});

test('all eight decisions pending, no connected run, no custody or disposal authority',()=>{
  assert.deepEqual(entry.gates.map(g=>[g.id,g.name]),prior.gates.map(g=>[g.id,g.name]));
  assert.equal(entry.gates.length,8);
  for(const g of entry.gates){
    assert.equal(g.state,'PENDING');
    assert.equal(g.acceptedEvidence,null);
    for(const key of ['owner','engineering','independentVerification','decision','prerequisite'])assert.ok(g[key].trim());
  }
  const groups=prior[entry.trace.field];
  assert.equal(groups.length,entry.trace.groups);
  assert.ok(groups.every(g=>g.state==='UNEXECUTED'));
  const labels=new Set(groups.flatMap(g=>g.variants.map(v=>g.id+'/'+v)));
  assert.equal(labels.size,47);
  assert.equal(labels.size,entry.trace.variants);
  assert.equal(JSON.parse(verify(prior.prior,true)).methodReview.length,entry.trace.methods);
  assert.equal(entry.trace.connectedCasesExecuted,0);
  assert.equal(entry.operationalReadinessBlockersRemaining,8);
  assert.equal(entry.executionPermitted,false);
  for(const key of ['recon04','executionTuple','connectedAuthorization'])assert.equal(entry[key],null);
});

test('only proposed section contracts differ on the isolated review branch',()=>{
  const {tested,themeCheckOnly,g4,b08}=sectionReview;
  assert.equal(sectionReview.adopted,false);
  for(const [a,b] of [[entry.evidence.revision,g4],[g4,b08],[b08,tested]])git('merge-base','--is-ancestor',a,b);
  const nav='sections/rhino-g-catalog-navigation.liquid';
  const preserved=JSON.parse(readFileSync('data/epic-l-policy2-b06-preserved-paths.json'));
  assert.equal(sha(blob(themeCheckOnly,nav)).toUpperCase(),preserved.paths.find(x=>x.path===nav).sha256);
  const registry='data/rhino-section-patterns.json';
  const before=JSON.parse(readFileSync(registry)).patterns,after=JSON.parse(blob(tested,registry)).patterns;
  assert.deepEqual(after.slice(0,before.length),before);
  assert.deepEqual(after.slice(before.length).map(x=>[x.id,x.status]),
    ['catalog-navigation','catalog-directory','private-intake'].map(id=>[id,'planned']));
  const changed=paths(entry.evidence.revision,tested);
  assert.deepEqual(changed,[registry,nav,'assets/rhino-custom.css','locales/en.default.json','locales/en.default.schema.json',
    'sections/rhino-g-catalog-directory.liquid','sections/rhino-policy2-private-intake.liquid',
    'snippets/rhino-directory-assets.liquid','snippets/rhino-intake-assets.liquid',
    ...['b12a10-intake','b12a13-routes','b12a19-sections'].map(n=>'scripts/test-epic-l-policy2-'+n+'.mjs')].sort());
  const existing=new Set(git('ls-tree','-r','--name-only',entry.evidence.revision,'--',...changed).toString().trim().split(/\r?\n/));
  for(const path of changed){
    if(existing.has(path))assert.ok(blob(entry.evidence.revision,path).equals(readFileSync(path)),path);
    else assert.equal(existsSync(path),false,path);
  }
});
