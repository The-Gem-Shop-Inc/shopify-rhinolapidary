// Offline paired replay. Never read mutable backend files or launch the connected runner.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {measure} from './measure-epic-l-policy2-b12a13.mjs';

const prep='af3773fd842df76f91e81d5c200e4f624694fb25';
const blob=(rev,path)=>execFileSync('git',['show',rev+':'+path]);
const entry=JSON.parse(blob(prep,'data/epic-l-policy2-b12a-r4c-entry-review.json'));
const digest=data=>createHash('sha256').update(data).digest('hex');
const fileHash=path=>digest(readFileSync(path));

test('explicit candidate, child PATH, headless shell and installed dependencies',()=>{
  const node=resolve(process.env.NVM_HOME,'v24.14.1','node.exe');
  assert.equal(process.execPath.toLowerCase(),node.toLowerCase());
  assert.equal(execFileSync('node',['-p','process.execPath']).toString().trim(),process.execPath);
  assert.equal(fileHash(node),'58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f');
  assert.equal(process.version,'v24.14.1');
  assert.equal(process.versions.zlib,'1.3.1-e00f703');
  const shell=join(process.env.LOCALAPPDATA,'ms-playwright','chromium_headless_shell-1228',
    'chrome-headless-shell-win64','chrome-headless-shell.exe');
  assert.equal(fileHash(shell),'28016df6864d302434c9231e1f9f1a8a7ecc512cb2fe3faabb2a36130b96bcf1');
  for(const [name,version] of Object.entries(entry.runtime.packages)){
    assert.equal(JSON.parse(readFileSync('node_modules/'+name+'/package.json')).version,version,name);
  }
});

test('R4C entry artifacts agree at their own pins and storefront files still match',()=>{
  assert.equal(entry.executionPermitted,false);
  assert.equal(entry.evidence.performanceProposalSha256,'572a013ad75357db3f69aacc46f837740f5f88120e3d93f11bf6e076eb9a9310');
  assert.equal(Object.values(entry.pins).flat().length,20);
  for(const [group,files] of Object.entries(entry.pins)){
    const rev=group==='backend'?entry.revisions.backend.runtime:entry.revisions.storefront.record;
    for(const {path,bytes,sha256} of files){
      const data=blob(rev,path);
      assert.equal(data.length,bytes,path);
      assert.equal(digest(data),sha256,path);
      if(group!=='backend')assert.equal(fileHash(path),sha256,path);
      if(path.endsWith('r4a-successor-proposed.json')){
        assert.equal(sha256,'b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e');
        assert.ok(blob(prep,path).equals(data));
      }
    }
  }
});

test('paired inventory matches in every field except the two independently asserted tool versions',()=>{
  const historical=JSON.parse(readFileSync('data/epic-l-policy2-b12a13-js-inventory.json'));
  assert.equal(historical.node,'v24.13.0');
  assert.equal(historical.zlib,'1.3.1-470d3a2');
  const replay=measure();
  assert.deepEqual(replay,{...historical,node:'v24.14.1',zlib:'1.3.1-e00f703'});
  console.table(Object.fromEntries(Object.entries(replay.scenarios).map(([name,s])=>
    [name,{aggregate:s.aggregate,customer:s.customerStream,other:s.otherStream}])));
});
