// Detached only. A private export, no runner imports or gateway listeners.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,existsSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';

const rev='5dfb4b64e3ebc369301c10c8095fcc48be2c4726';
const git=(...args)=>execFileSync('git',['-C','C:/rlcc',...args]);
const pins={
  "data/epic-l-policy2-b12a-r4c-recon-06-sterile-manifest.draft.json": "86b090c4b36ba79d42bf24bc338e062fcb30cccb060779e4689d7885e7286723",
  "docs/project/implementation-records/epic-l-policy2-b12a-r4c-recon-06.md": "c44c0155ac22268dc95dd3a878114c8a6642ed4e561b428c126b68dc0ecd5cd0",
  "scripts/lib/epic-l-policy2/r4c-sterile-preparation-review.mjs": "6a9fbd9f54a454376db1cd7dfa88a409013fc54a6c24b9bcc02bf6e2da95f67d",
  "scripts/test-epic-l-policy2-b12a-r4c-sterile-preparation-review.mjs": "bbdf924effaabb832146d30f39ee1ea46ebe0119c20dbe5ef67b49702187c06e"
};
const files=['sterile-preparation','disposition-journal'].map(name=>'scripts/test-epic-l-policy2-b12a-r4c-'+name+'-review.mjs');
const sha=b=>hash('sha256',b);
assert.equal(git('rev-parse',rev+'^{tree}').toString().trim(),'b789d786c6a2ab2ecb674c94dca855b2301e7555');
assert.equal(process.version,'v24.14.1');
assert.equal(sha(readFileSync(process.execPath)),'58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f');
assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
assert.equal(process.argv.length,2);
mkdirSync('test-results',{recursive:true});
const base=realpathSync('test-results');
assert.equal(base,join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a22-')),scratch=join(dir,'scratch');
mkdirSync(scratch);
try{
  const archive=join(dir,'fixture.tar');
  git('archive','--format=tar','--output='+archive,rev,'--','package.json','package-lock.json','server',
    'migrations/epic-l-policy2-intake','data','schemas','scripts/lib/epic-l-policy2',
    'docs/project/implementation-records/epic-l-policy2-b12a-r4c-recon-06.md',...files);
  execFileSync('tar',['-xf',archive,'-C',dir]);
  const read=path=>readFileSync(join(dir,path));
  for(const [path,digest] of Object.entries(pins)){
    assert.equal(sha(read(path)),digest,path);
    assert.ok(read(path).equals(readFileSync(join('C:/rlcc',path))),path);
  }
  assert.equal(sha(read(files[1])),'65eb987a841b4d3b438401c34848f68830868d2a3ea323cdebdde87af86050a9');
  assert.equal(sha(read('package-lock.json')),'98e27a44c6fbc9e9dcdf23732391b215c1d879ec29e762fb9ac4eb8dcf82ca54');
  const lock=JSON.parse(read('package-lock.json')).packages;
  for(const name of ['wrangler','miniflare','sharp','ajv']){
    const key='node_modules/'+name;
    assert.equal(JSON.parse(readFileSync(key+'/package.json')).version,lock[key].version);
  }
  // Count each suite separately so totals cannot mask a missing test file.
  const results=[];
  for(const [i,file] of files.entries()){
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
    assert.equal(total,[12,9][i]);
    assert.equal(passed,total);
    assert.ok(Number.isFinite(ms)&&ms>0);
    for(const k of ['fail','cancelled','skipped','todo'])assert.equal(get(k),0);
    const cases=[...tap.matchAll(/^ok \d+ - (.+)$/gm)].map(m=>m[1]);
    assert.equal(cases.length,total);
    if(i===0)assert.ok(cases.includes('actual detached rename preserves contents despite signed absence; review records incident'));
    results[i].cases=cases;
  }
  assert.equal(readdirSync(scratch).filter(n=>n.startsWith('rhino-')).length,0);
  assert.ok(realpathSync(dir)===dir&&dirname(dir)===base&&/^b12a22-[a-zA-Z0-9]+$/.test(basename(dir)));
  rmSync(dir,{recursive:true,maxRetries:3});
  assert.ok(!existsSync(dir));
  console.log(JSON.stringify({rev,results,cleanup:true,connected:false}));
}catch(e){
  console.error('Export retained for inspection',basename(dir));
  throw e;
}
