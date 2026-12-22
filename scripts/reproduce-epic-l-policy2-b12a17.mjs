// Detached Node-only qualification. No browser, runner, backend checkout or system trust edits.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {basename,dirname,join,resolve} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';

const rev='1139be6490d7c95e189e81549825301e349b0e27';
const git=(...args)=>execFileSync('git',args);
const blob=path=>git('show',rev+':'+path);
const sha=data=>createHash('sha256').update(data).digest('hex');
const record='data/epic-l-policy2-b12a-r4c-recon-02.json';
const bytes=blob(record);
assert.equal(sha(bytes),'edff1e8094d6811cb9a564791bff0d9a6b823b7efbd4934aaa10800396cb51b8');
const report=JSON.parse(bytes),{source,qualification}=report;
const runtime=()=>{
  assert.equal(process.version,'v24.14.1');
  assert.equal(sha(readFileSync(process.execPath)),report.runtime.sha256);
  assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
};
runtime();
assert.equal(git('rev-parse',rev+'^{tree}').toString().trim(),'aca1c85c8b4664688a40f0e6519ab896496f14b3');
const generator='scripts/build-epic-l-policy2-r4c-transport-review.mjs';
const original='server/epic-l-policy2-lifecycle/gateway-r4b-transport.mjs';
const candidate='server/epic-l-policy2-lifecycle/gateway-r4c-transport-review.mjs';
const suite=part=>'scripts/test-epic-l-policy2-b12a-r4c-'+part+'-review.mjs';
const contract='data/epic-l-policy2-b12a-r4a-successor-proposed.json';
const pins={
  [generator]:source.generatorSha256,[original]:source.originalTransportSha256,[candidate]:source.candidateSha256,
  [suite('transport')]:source.transportTestSha256,[suite('settlement')]:source.settlementTestSha256,
  [suite('custodian')]:'b85d9f274b4c14f47c0c8034c2d2d7b58013e7507919b4de837cae73104e4ead',
  'scripts/lib/epic-l-policy2/r4c-settlement-review.mjs':source.settlementSha256,
  'scripts/lib/epic-l-policy2/r4c-custodian-review.mjs':'cf85a084bb589c765bd954a63564150007a24eb625aa37562711fc5acae5dae2',
  [contract]:report.contractSha256
};
for(const path of [original,contract])assert.ok(blob(path).equals(git('show',report.priorTransport+':'+path)));
assert.equal(blob(contract).length,35548);
const free=()=>new Promise((ok,fail)=>{
  const probe=createServer();
  probe.once('error',fail).listen(4443,'127.0.0.1',()=>probe.close(ok));
});
await free();
const base=resolve('test-results');
mkdirSync(base,{recursive:true});
assert.equal(realpathSync(base),join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a17-'));
const scratch=join(dir,'disposable');
mkdirSync(scratch);
const env={...process.env,TMP:scratch,TEMP:scratch,TMPDIR:scratch,WRANGLER_SEND_METRICS:'false'};
const output={revision:rev,node:report.runtime.sha256,candidate:source.candidateSha256,contract:report.contractSha256};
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
    'scripts/lib/epic-l-policy2','package.json','package-lock.json',generator,suite('transport'),suite('custodian'),suite('settlement'));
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
  tests('offline',[suite('custodian'),suite('settlement')],qualification.offline.total);
  const tap=tests('detached',[suite('transport')],qualification.detached.tests);
  for(const [name,marker,expected] of [
    ['unarmed','R4B redacted counts ',qualification.detached.priorCounts],
    ['watchdog','R4C watchdog redacted ',qualification.watchdog]
  ]){
    const observed=JSON.parse(tap.split(marker)[1].split(/\r?\n/)[0]);
    assert.deepEqual(observed,expected);
    output[name]=expected;
  }
  await free();
  // Separate test entry using the pinned setup, raw TLS client and actual service. Never edit the replay.
  const sourceText=blob(suite('transport')).toString();
  const anchor=" let owner,receipt,reg,photo,g,renewed,recovered;";
  assert.equal(sourceText.split(anchor).length,2);
  const setup=sourceText.split(anchor)[0].replace('R4C detached HTTPS review, historical positive/denial replay and bounded faults','B12A17 control isolation');
  const probe='scripts/independent-control-check.mjs';
  writeFileSync(join(dir,probe),setup+'\n'+controlChecks.toString()+'\n await controlChecks();\n});\n',{flag:'wx'});
  tests('controlIsolation',[probe],1);
  await free();
  runtime();
  assert.ok(!readdirSync(scratch).some(name=>name.startsWith('rhino-r4c-review-')));
  assert.equal(sha(readFileSync(join(dir,candidate))),source.candidateSha256);
  assert.equal(realpathSync(dir),dir);
  assert.ok(dirname(dir)===base&&/^b12a17-[a-zA-Z0-9]+$/.test(basename(dir)));
  rmSync(dir,{recursive:true,maxRetries:3,retryDelay:300});
  assert.ok(!existsSync(dir));
  console.log(JSON.stringify({...output,cleanupVerified:true,connected:false},null,2));
}catch{
  console.error('Detached check stopped after stages',Object.keys(output).join(', '),basename(dir), 'Inspect privately before disposal.');
  process.exitCode=1;
}

// This function is copied into a distinct disposable test file with the original test's local bindings.
async function controlChecks(){
  const initial=transport.reviewFaults();
  assert.equal(initial.armed,0);
  assert.equal(initial.pending,false);
  const bootPath='customer-session/bootstrap',body={mode:'START_OR_RESUME'};
  const refused=async()=>{
    const before=transport.counts().privateCalls;
    deny(await wire(bootPath,{body,headers:{'X-Rhino-Fault':'AFTER_PREFIX'}}));
    deny(await wire(bootPath+'?phase=BEFORE_HEADERS',{body}));
    deny(await wire(bootPath,{body:{...body,phase:'AFTER_HEADERS'}}),422);
    deny(await wire(bootPath,{body,headers:{Cookie:'fault=AFTER_HEADERS'}}));
    assert.equal(transport.counts().privateCalls,before);
  };
  await refused();
  assert.deepEqual(transport.reviewFaults(),initial);
  // Ordinary accepted traffic, including an inert non-authority header, cannot arm the transport.
  const session=await boot(undefined,{headers:{'Accept-Language':'en'}});
  succeed(await catalog(session,{headers:{'User-Agent':'synthetic BEFORE_HEADERS'}}));
  assert.deepEqual(transport.reviewFaults(),initial);
  const pending=transport.armFault('bootstrap','BEFORE_HEADERS');
  const armed=transport.reviewFaults();
  await refused();
  succeed(await catalog(session));
  assert.equal(armed.pending,true);
  assert.deepEqual(transport.reviewFaults(),armed);
  transport.freezeAdmissions();
  assert.equal((await pending.reached).phase,'CANCELLED');
  const final=transport.reviewFaults();
  assert.equal(final.cancelled,1);
  assert.equal(final.reached,0);
  assert.equal(final.pending,false);
}
