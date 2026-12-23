// Detached only. A private export, no runner imports or gateway listeners.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,existsSync,copyFileSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';

const rev='1fc059622f2878c6a99e4f70fbfe42a2a6605a07';
const git=(...args)=>execFileSync('git',['-C','C:/rlcc',...args]);
const reportPath='data/epic-l-policy2-b12a-r4c-recon-05.json';
const generator='scripts/build-epic-l-policy2-r4c-recon05-fixture.mjs';
const files=['disposition-journal','watchdog-probe'].map(name=>'scripts/test-epic-l-policy2-b12a-r4c-'+name+'-review.mjs');
const sha=b=>hash('sha256',b);
assert.equal(git('rev-parse',rev+'^{tree}').toString().trim(),'a01fe2e7f6160491cb0a6c863d26e178008b15d8');
assert.equal(process.version,'v24.14.1');
assert.equal(sha(readFileSync(process.execPath)),'58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f');
assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
const extra=process.argv[2]==='--independent';
assert.equal(process.argv.length,extra?3:2);
mkdirSync('test-results',{recursive:true});
const base=realpathSync('test-results');
assert.equal(base,join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a21-')),scratch=join(dir,'scratch');
mkdirSync(scratch);
try{
  const archive=join(dir,'fixture.tar');
  git('archive','--format=tar','--output='+archive,rev,'--','package.json','package-lock.json','server',
    'migrations/epic-l-policy2-intake','data','schemas','scripts/lib/epic-l-policy2','docs/project/epic-l-policy2-r4c-recon-05-external-assurance.md',generator,...files);
  execFileSync('tar',['-xf',archive,'-C',dir]);
  const read=path=>readFileSync(join(dir,path));
  assert.equal(sha(read(reportPath)),'67cd755c9e587420a6b07ebc2fc1017f2c22cb0b5068536372b3ed720466f38e');
  const pins=JSON.parse(read(reportPath)).sources;
  assert.equal(Object.keys(pins).length,9);
  const verify=()=>{for(const [path,digest] of Object.entries(pins))assert.equal(sha(read(path)),digest,path);};
  verify();
  const gen=(...args)=>execFileSync(process.execPath,[generator,...args],{cwd:dir,windowsHide:true,timeout:10000});
  gen('--check');
  // Rebuild both missing outputs in this disposable export. Never edit either worktree.
  for(const path of ['scripts/lib/epic-l-policy2/r4c-fixture-custody-recon05.mjs',
    'data/epic-l-policy2-b12a-r4c-recon-05-variants.json']){
    const target=join(dir,path);
    assert.equal(realpathSync(target),target);
    rmSync(target);
  }
  gen();
  verify();
  gen('--check');
  const lock=JSON.parse(read('package-lock.json')).packages;
  for(const name of ['wrangler','miniflare','sharp','ajv']){
    const key='node_modules/'+name;
    assert.equal(JSON.parse(readFileSync(key+'/package.json')).version,lock[key].version);
  }
  const probe='scripts/fixtures/b12a21-independent.mjs';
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
    assert.equal(total,extra?2:[9,7][i]);
    assert.equal(passed,total);
    assert.ok(Number.isFinite(ms)&&ms>0);
    for(const k of ['fail','cancelled','skipped','todo'])assert.equal(get(k),0);
    const cases=[...tap.matchAll(/^ok \d+ - (.+)$/gm)].map(m=>m[1]);
    assert.equal(cases.length,total);
    results[i].cases=cases;
  }
  assert.equal(readdirSync(scratch).filter(n=>n.startsWith('rhino-')).length,0);
  assert.ok(realpathSync(dir)===dir&&dirname(dir)===base&&/^b12a21-[a-zA-Z0-9]+$/.test(basename(dir)));
  rmSync(dir,{recursive:true,maxRetries:3});
  assert.ok(!existsSync(dir));
  console.log(JSON.stringify({rev,regenerated:true,results,cleanup:true,connected:false}));
}catch(e){
  console.error('Export retained for inspection',basename(dir));
  throw e;
}
