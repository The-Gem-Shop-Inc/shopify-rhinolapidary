// Detached Node-only qualification. No browser, runner, backend checkout or system trust edits.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {basename,dirname,join,resolve} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';

const rev='309a39287e22c71eddecebb91f1e13855efd7f3a';
const git=(...args)=>execFileSync('git',['-C','C:/rlcc',...args]);
const blob=path=>git('show',rev+':'+path);
const sha=data=>createHash('sha256').update(data).digest('hex');
const record='data/epic-l-policy2-b12a-r4c-recon-03.json';
const bytes=blob(record);
assert.equal(sha(bytes),'aafcca70855c3114c736ae3c090ff2083590c23078e1971361d362069db88adc');
const report=JSON.parse(bytes),{sources:source,finalQualification:qualification}=report;
const runtime=()=>{
  assert.equal(process.version,'v24.14.1');
  assert.equal(sha(readFileSync(process.execPath)),report.runtime.sha256);
  assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
};
runtime();
assert.equal(git('rev-parse',rev+'^{tree}').toString().trim(),'fe4214b8169c8a79ae8a904de9ce6ab5428c2c3d');
const generator='scripts/build-epic-l-policy2-r4c-transport-recon03.mjs';
const original='server/epic-l-policy2-lifecycle/gateway-r4c-transport-review.mjs';
const candidate='server/epic-l-policy2-lifecycle/gateway-r4c-transport-recon03.mjs';
const transportTest='scripts/test-epic-l-policy2-b12a-r4c-transport-recon03.mjs';
const suite=part=>'scripts/test-epic-l-policy2-b12a-r4c-'+part+'-review.mjs';
const contract='data/epic-l-policy2-b12a-r4a-successor-proposed.json';
const pins={
  [generator]:source.generatorSha256,[original]:source.historicalCandidateSha256,[candidate]:source.successorSha256,
  [transportTest]:source.transportTestSha256,[suite('settlement')]:'8b7bcbaaa40a711a74ebd6c3f3d6aa89395819258ae727533225a7ef0e0b636e',
  [suite('custodian')]:'b85d9f274b4c14f47c0c8034c2d2d7b58013e7507919b4de837cae73104e4ead',
  'scripts/lib/epic-l-policy2/r4c-settlement-review.mjs':'5a413371e0c0fbedfee93bfb3f0095ddb3b37d243d3cd32a832f2ffd65100e7a',
  'scripts/lib/epic-l-policy2/r4c-custodian-review.mjs':'cf85a084bb589c765bd954a63564150007a24eb625aa37562711fc5acae5dae2',
  [suite('durable-settlement')]:source.ledgerTestSha256,
  'scripts/lib/epic-l-policy2/r4c-durable-settlement-review.mjs':source.ledgerSha256,
  [contract]:report.contractSha256
};
for(const path of [original,contract])assert.ok(blob(path).equals(git('show',report.baseline+':'+path)));
assert.equal(blob(contract).length,35548);
assert.equal(source.successorSha256,'9e11dd90ee3613fdc68ddec29a412d7e283098dbfa19ecf7ea11a18a8120849b');
assert.equal(report.contractSha256,'b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e');
assert.deepEqual([report.adverseRun.passed,report.adverseRun.failed,report.adverseRun.exitCode],[20,2,1]);
const free=()=>new Promise((ok,fail)=>{
  const probe=createServer();
  probe.once('error',fail).listen(4443,'127.0.0.1',()=>probe.close(ok));
});
await free();
const base=resolve('test-results');
mkdirSync(base,{recursive:true});
assert.equal(realpathSync(base),join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a18-'));
const scratch=join(dir,'disposable');
mkdirSync(scratch);
const env={...process.env,TMP:scratch,TEMP:scratch,TMPDIR:scratch,WRANGLER_SEND_METRICS:'false'};
const output={revision:rev,node:report.runtime.sha256,candidate:source.successorSha256,contract:report.contractSha256};
function run(cwd,args){
  // One bounded process, including the test runner. Discard unredacted child output.
  const r=spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:135000});
  if(r.error||r.status!==0){
    const stats=(r.stdout??'').split(/\r?\n/).map(s=>s.trim().match(/^(?:# (?:tests|pass|fail|cancelled|duration_ms) [\d.]+|(?:not )?ok \d+ |failureType: '[a-zA-Z]+'|code: '[A-Z_]+')/i)?.[0]).filter(Boolean);
    console.error('Redacted stage result',r.status,r.error?.code,stats);
    throw Error('child refused or failed');
  }
  return r.stdout;
}
function tests(label,files,expected){
  const text=run(dir,['--test','--test-isolation=none','--test-reporter=tap',...files]);
  const stats={};
  for(const key of ['tests','pass','fail','cancelled','skipped','todo','duration_ms']){
    const match=text.match(new RegExp('^# '+key+' ([0-9.]+)','m'));
    assert.ok(match,key);
    stats[key]=Number(match[1]);
  }
  assert.equal(stats.tests,expected);
  assert.equal(stats.pass,expected);
  assert.equal(stats.fail+stats.cancelled+stats.skipped+stats.todo,0);
  output[label]=stats;
  return text;
}
try{
  const archive=join(dir,'source.tar');
  git('archive','--format=tar','--output='+archive,rev,'--','server','data','schemas','migrations/epic-l-policy2-intake',
    'scripts/lib/epic-l-policy2','package.json','package-lock.json',generator,transportTest,suite('durable-settlement'),suite('custodian'),suite('settlement'));
  execFileSync('tar',['-xf',archive,'-C',dir]);
  for(const [path,digest] of Object.entries(pins)){
    assert.equal(sha(blob(path)),digest,path);
    assert.equal(sha(readFileSync(join(dir,path))),digest,path);
  }
  const lock=JSON.parse(blob('package-lock.json'));
  for(const name of ['wrangler','miniflare','sharp','ajv']){
    const key='node_modules/'+name;
    assert.equal(JSON.parse(readFileSync(key+'/package.json')).version,lock.packages[key].version);
  }
  run(dir,[generator,'--check']);
  const regen=join(dir,'regen');
  for(const path of [generator,original]){
    mkdirSync(dirname(join(regen,path)),{recursive:true});
    writeFileSync(join(regen,path),blob(path),{flag:'wx'});
  }
  run(regen,[generator]);
  assert.ok(readFileSync(join(regen,candidate)).equals(blob(candidate)));
  output.regenerated=true;
  const ledger=tests('offline',[suite('custodian'),suite('settlement'),suite('durable-settlement')],30);
  assert.match(ledger,/ok \d+ - two independent processes race, exactly one durable redemption/);
  assert.match(ledger,/ok \d+ - new immutable snapshot invalidates signed stale digest/);
  const tap=tests('detached',[transportTest],22);
  assert.match(tap,/RECON03 overlap: active=7 wire=7 outstanding=8; ninth denied; one slot released then admitted/);
  for(const marker of ['exclusive correlation rejects','claimed denied private operation','incomplete request admitted','duplicate delivery over independent']){
    assert.ok(tap.split('\n').some(line=>/^\s*ok \d+ - /.test(line)&&line.includes(marker)));
  }
  for(const [name,marker,expected] of [
    ['unarmed','R4B redacted counts ',qualification.transport.historicalCounts],
    ['watchdog','R4C watchdog redacted ',qualification.transport.watchdog]
  ]){
    const observed=JSON.parse(tap.split(marker)[1].split(/\r?\n/)[0]);
    assert.deepEqual(observed,expected);
    output[name]=expected;
  }
  await free();
  runtime();
  assert.ok(!readdirSync(scratch).some(name=>/^rhino-(r4c-recon03|recon03-settlement)-/.test(name)));
  assert.equal(sha(readFileSync(join(dir,candidate))),source.successorSha256);
  assert.equal(realpathSync(dir),dir);
  assert.ok(dirname(dir)===base&&/^b12a18-[a-zA-Z0-9]+$/.test(basename(dir)));
  rmSync(dir,{recursive:true,maxRetries:3,retryDelay:300});
  assert.ok(!existsSync(dir));
  console.log(JSON.stringify({...output,cleanupVerified:true,connected:false},null,2));
}catch{
  console.error('Detached check stopped after stages',Object.keys(output).join(', '),basename(dir), 'Inspect privately before disposal.');
  process.exitCode=1;
}
