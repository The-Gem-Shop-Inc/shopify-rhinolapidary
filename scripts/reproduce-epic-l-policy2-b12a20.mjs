// Detached only. A private export, no runner imports or gateway listeners.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,existsSync,copyFileSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';

const rev='01b84c546dc116818c94eb9d80b777b062bbdec8';
const git=(...args)=>execFileSync('git',['-C','C:/rlcc',...args]);
const ref='data/epic-l-policy2-b12a-r4c-recon-04';
const suite=name=>'scripts/test-epic-l-policy2-b12a-r4c-'+name+'-review.mjs';
const lib='scripts/lib/epic-l-policy2/r4c-fixture-custody-review.mjs';
const files=['custodian','settlement','durable-settlement','fixture-custody'].map(suite);
const pins={
  [lib]:'d2e95c8019cbdc293c820ec5933fd012560a7c2b9f659395cd347b68124ff807',
  [files[3]]:'5513560cfb96448c94b9057ff274e9bd009b8846ded067926b103b1c1a485b36',
  [ref+'.json']:'df7fef0337e66815732a14bbbbf1c5dbfa153d6889858887e1de706b1567d370',
  [ref+'-variants.json']:'05bfba71aae6d42b63240affaed207bcac2a3f687e70f4dd127f07c2d3e1b69b'
};
const sha=b=>hash('sha256',b);
assert.equal(git('rev-parse',rev+'^{tree}').toString().trim(),'f9ea11890906779a1a5f67f8b9b71813a8140cd8');
assert.equal(process.version,'v24.14.1');
assert.equal(sha(readFileSync(process.execPath)),'58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f');
assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
const extra=process.argv[2]==='--independent';
assert.equal(process.argv.length,extra?3:2);
mkdirSync('test-results',{recursive:true});
const base=realpathSync('test-results');
assert.equal(base,join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a20-')),scratch=join(dir,'scratch');
mkdirSync(scratch);
try{
  const archive=join(dir,'fixture.tar');
  git('archive','--format=tar','--output='+archive,rev,'--','package.json','package-lock.json','server',
    'migrations/epic-l-policy2-intake','data','schemas','scripts/lib/epic-l-policy2',...files);
  execFileSync('tar',['-xf',archive,'-C',dir]);
  const read=path=>readFileSync(join(dir,path));
  for(const [path,digest] of Object.entries(pins))assert.equal(sha(read(path)),digest,path);
  for(const path of files)assert.ok(read(path).equals(git('show',rev+':'+path)));
  const lock=JSON.parse(read('package-lock.json')).packages;
  for(const name of ['wrangler','miniflare','sharp','ajv']){
    const key='node_modules/'+name;
    assert.equal(JSON.parse(readFileSync(key+'/package.json')).version,lock[key].version);
  }
  const probe='scripts/fixtures/b12a20-independent.mjs';
  if(extra){
    mkdirSync(join(dir,'scripts/fixtures'),{recursive:true});
    copyFileSync(probe,join(dir,probe));
  }
  // Count each suite separately so totals cannot mask a missing test file.
  const results=[];
  for(const [i,file] of (extra?[probe]:files).entries()){
    const r=spawnSync(process.execPath,['--test','--test-isolation=none','--test-reporter=tap',file],{
      cwd:dir,windowsHide:true,timeout:180000,encoding:'utf8',
      env:{...process.env,TEMP:scratch,TMP:scratch,TMPDIR:scratch,WRANGLER_SEND_METRICS:'false'}});
    const tap=r.stdout??'';
    const get=k=>Number(tap.match(new RegExp('^# '+k+' ([0-9.]+)','m'))?.[1]);
    const passed=get('pass'),total=get('tests'),ms=get('duration_ms');
    results.push({file,total,passed,ms,exit:r.status});
    if(r.error||r.status!==0){
      console.error('Stage refused',results,r.error?.code,tap.match(/^not ok \d+ /gm));
      throw Error('Inspect retained fixture privately');
    }
    assert.equal(total,extra?2:[12,8,10,7][i]);
    assert.equal(passed,total);
    assert.ok(Number.isFinite(ms)&&ms>0);
    for(const k of ['fail','cancelled','skipped','todo'])assert.equal(get(k),0);
    if(file===files[3])for(const token of ['empty inventory','domain barrier','stale-version denial',
      'actual R2 orphan','retained ledger replay refused','a live family'])assert.ok(tap.includes(token));
  }
  assert.equal(readdirSync(scratch).filter(n=>n.startsWith('rhino-')).length,0);
  assert.ok(realpathSync(dir)===dir&&dirname(dir)===base&&/^b12a20-[a-zA-Z0-9]+$/.test(basename(dir)));
  rmSync(dir,{recursive:true,maxRetries:3});
  assert.ok(!existsSync(dir));
  console.log(JSON.stringify({rev,results,cleanup:true,connected:false}));
}catch(e){
  console.error('Export retained for inspection',basename(dir));
  throw e;
}
