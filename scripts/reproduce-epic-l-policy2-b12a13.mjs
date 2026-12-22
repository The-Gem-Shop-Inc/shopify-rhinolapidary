// Run the pinned Node suite only. No browser, Trade renderer or upstream.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,readdirSync,rmSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {createServer} from 'node:net';

const tested='0b6b8f12e7de838b53f668d98c3c32a3291d9bea';
const record='e17b21fad9091e872eb548f96e13bcc2d6a298f5';
const contract='data/epic-l-policy2-b12a-r4a-successor-proposed.json';
const suite='scripts/test-epic-l-policy2-b12a-r4b.mjs';
const transport='server/epic-l-policy2-lifecycle/gateway-r4b-transport.mjs';
const git=(...args)=>execFileSync('git',args);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(git('rev-parse',record+'^').toString().trim(),tested);
assert.equal(git('rev-parse',tested+':'+contract).toString().trim(),'0dfb6d05ebcf9a8fe015dce716d714a9f3e49f0a');
const bytes=git('show',tested+':'+contract);
assert.equal(bytes.length,35548);
assert.equal(sha(bytes),'b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e');
const free=()=>new Promise((done,fail)=>{
  const probe=createServer();
  probe.once('error',fail);
  probe.listen(4443,'127.0.0.1',()=>probe.close(done));
});
await free();
const base=resolve('test-results');
mkdirSync(base,{recursive:true});
assert.equal(realpathSync(base),join(realpathSync('.'),'test-results'));
const dir=mkdtempSync(join(base,'b12a13-node-'));
const scratch=join(dir,'disposable');
mkdirSync(scratch);
try {
  const archive=join(dir,'pinned.tar');
  git('archive','--format=tar','--output='+archive,tested,'--',suite,'server','scripts/lib/epic-l-policy2',
    'data','schemas','migrations/epic-l-policy2-intake','package.json','package-lock.json');
  execFileSync('tar',['-xf',archive,'-C',dir]);
  for (const file of [suite,transport,contract]){
    const source=readFileSync(join(dir,file));
    assert.ok(source.equals(git('show',tested+':'+file)) && source.equals(git('show',record+':'+file)));
    console.log(file,sha(source));
  }
  const lock=JSON.parse(readFileSync(join(dir,'package-lock.json')));
  for (const name of ['wrangler','miniflare','sharp','ajv']){
    const key='node_modules/'+name;
    const version=JSON.parse(readFileSync(key+'/package.json')).version;
    assert.equal(version,lock.packages[key].version);
    console.log(name,version);
  }
  execFileSync(process.execPath,['--test',suite],{cwd:dir,stdio:'inherit',
    env:{...process.env,TMP:scratch,TEMP:scratch,TMPDIR:scratch,WRANGLER_SEND_METRICS:'false'}});
  await free();
  assert.ok(!readdirSync(scratch).some(n=>n.startsWith('rhino-r4b-')));
  console.log('Pinned Node HTTPS suite finished. Fixture removed and loopback port available.');
  const target=realpathSync(dir);
  assert.ok(target===dir && dirname(target)===base && /^b12a13-node-[a-zA-Z0-9]+$/.test(basename(target)));
  rmSync(target,{recursive:true,maxRetries:3,retryDelay:250});
} catch {
  console.error('Reproduction failed. Inspect the isolated directory locally before disposal:',dir);
  process.exitCode=1;
}
