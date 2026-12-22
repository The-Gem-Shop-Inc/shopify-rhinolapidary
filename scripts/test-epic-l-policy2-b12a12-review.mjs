// Offline only. Check generator provenance before running the two pure --check passes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {prepareSuccessor} from './lib/epic-l-policy2/b12a7-successor.mjs';

const root = process.env.RHINO_B12A12_REVIEW_ROOT || 'C:/rlcc';
const head = '82a1ee2d2ba9880cc572a04b62c03a3690f10c24';
const backendRevision = '868c489830754e73aec9cc9f28926b99571d50ea';
const storefrontRevision = '2d28b7eaf83247034005a9c35f49f1979a3c9807';
const sha256 = 'b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e';
const path = 'data/epic-l-policy2-b12a-r4a-successor-proposed.json';
const blob = '0dfb6d05ebcf9a8fe015dce716d714a9f3e49f0a';
const git = (...args) => execFileSync('git',args);
const fromHead = name => git('show',head+':'+name);
const bytes = readFileSync(join(root,path));
assert.equal(bytes.length,35548);
assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256);
assert.equal(git('hash-object','--no-filters',join(root,path)).toString().trim(),blob);
assert.equal(git('rev-parse',head+':'+path).toString().trim(),blob);
assert.ok(bytes.equals(fromHead(path)));
const spec = JSON.parse(bytes);
const prior = JSON.parse(fromHead(path.replace('r4a','r4')));

test('pinned generator and parent, canonical UTF-8 and deterministic artifact plus sidecar',()=>{
  assert.equal(git('rev-parse',head+'^').toString().trim(),backendRevision);
  assert.equal(spec.provenance.backendRuntimeRevision,backendRevision);
  assert.equal(spec.provenance.storefrontReviewRevision,storefrontRevision);
  assert.equal(spec.version,'1.2.0');
  assert.ok(bytes.equals(Buffer.from(JSON.stringify(spec,null,2)+'\n')));
  const builder = 'scripts/build-epic-l-policy2-b12a-r4a-successor.mjs';
  for (const name of [builder,builder.replace('r4a','r4'),path+'.sha256']) {
    assert.ok(readFileSync(join(root,name)).equals(fromHead(name)));
  }
  assert.equal(fromHead(path+'.sha256').toString(),sha256+'  '+path.slice(5)+'\n');
  for(let pass=0;pass<2;pass++){
    const result=JSON.parse(execFileSync(process.execPath,[join(root,builder),'--check']));
    assert.equal(result.sha256,sha256);
    assert.equal(result.bytes,bytes.length);
    assert.equal(result.connected,false);
  }
});
test('independent impact and closed schema deltas',()=>{
  const comparison = prepareSuccessor({storefrontRevision,backendRevision,sha256,bytes});
  const {scope,...record}=JSON.parse(fromHead('data/epic-l-policy2-b12a-r4a-offline-impact.json'));
  assert.deepEqual(comparison,record);
  assert.equal(comparison.impact.affected.length,12);
  assert.equal(comparison.extraRoutes,0);
  assert.ok(!comparison.connected && !comparison.hosted && !spec.review.executionPins);
  const d=structuredClone(prior.schemas.definitions);
  const start=d.bootstrapRequest;
  start.properties.mode={const:'START_OR_RESUME'};
  const confirm=structuredClone(start);
  confirm.required.push('challenge','verificationNonce');
  confirm.properties={mode:{const:'ROTATION_CONFIRM'},challenge:d.verification.properties.challenge,
    verificationNonce:{type:'string',pattern:'^[a-f0-9]{32}$'}};
  d.bootstrapRequest={oneOf:[start,confirm]};
  d.options.properties.targets.items.properties.purposes.uniqueItems=true;
  d.group.required.push('version');
  d.group.properties.version={type:'integer',minimum:0,maximum:2};
  assert.deepEqual(spec.schemas,{...prior.schemas,definitions:d});
  assert.deepEqual(spec.generatedSha256,prior.generatedSha256);
  assert.deepEqual(spec.limits,prior.limits);
  assert.deepEqual(spec.transport.cookie,prior.transport.cookie);
  assert.equal(spec.transport.csrf.privateCredentialInJson,false);
});
for(const original of prior.routes) test(original.id+' exact v1.2 header and route matrix',()=>{
  const {requiredHeaders,forbiddenHeaders,credentialCookie,...route}=spec.routes.find(r=>r.id===original.id);
  const bootstrap=route.id==='bootstrap';
  assert.deepEqual(route,bootstrap?{...original,privateOperation:'establish'}:original);
  assert.equal(credentialCookie,bootstrap?'START_OR_RESUME_OPTIONAL_ROTATION_CONFIRM_REQUIRED':'REQUIRED');
  const required=['x-rhino-gateway','x-rhino-time','x-rhino-nonce'];
  if(!bootstrap)required.push('x-rhino-csrf');
  if(route.method!=='GET')required.push('content-type');
  if(route.id==='upload')required.push('x-rhino-reservation-version');
  assert.deepEqual(requiredHeaders,required);
  assert.deepEqual(forbiddenHeaders.sort(),spec.transport.allowedHeaders.filter(h=>!required.includes(h)).sort());
});
