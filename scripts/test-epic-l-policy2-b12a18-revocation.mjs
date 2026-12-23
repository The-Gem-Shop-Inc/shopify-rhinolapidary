// Only B12A12 response doubles. Read the isolated gateway directly from its Git blob.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {hash} from 'node:crypto';
import {transformSync} from 'esbuild';
import {fixture} from './lib/epic-l-policy2/b12a12-fixture.mjs';
import {shop,api,visit,confidential} from './lib/epic-l-policy2/b12a6-trade.mjs';
import {confirmedEndNotice} from './lib/epic-l-policy2/revocation-notice.mjs';
import locale from '../locales/en.default.json' with {type:'json'};

const rev='e5b95aa4a98d2e4093bf257a925710b2b2c7e3f1';
const blob=file=>execFileSync('git',['show',rev+':'+file]);
const gateway=blob('scripts/fixtures/epic-l-policy2-b12a12/rhino-customer-gateway.js');
const copy=locale.rhino.customer_service.guest;
const selector='[data-guest-notice]';
const paint=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function tab(f,context,options){
  const p=await f.tab(context,options);
  await p.route(shop+'/assets/rhino-customer-gateway.js',r=>r.fulfill({body:gateway,contentType:'application/javascript'}));
  return p;
}
test('only the candidate gateway changes and regenerates from editable source',()=>{
  assert.deepEqual(execFileSync('git',['diff','--name-only','a7eac69ceddc859cadabfc72ba0250beb59c439c',rev])
    .toString().trim().split(/\r?\n/),['scripts/fixtures/epic-l-policy2-b12a12/rhino-customer-gateway.js','scripts/lib/epic-l-policy2/trade-client/gateway-v12.js']);
  const source=blob('scripts/lib/epic-l-policy2/trade-client/gateway-v12.js');
  assert.equal(hash('sha256',source),'f52ba11ed7f41cedb512dcf66fbabe9c23d5491141c578223b0365ea8bec009b');
  assert.equal(hash('sha256',gateway),'d09fb9420c4dafdfa9ffdccd2f68eb223d42900e6d09dc3bb1a60a5c3615eea3');
  assert.ok(gateway.equals(Buffer.from(transformSync(source,{target:'es2022',minify:true}).code)));
});

async function notice(p,key){
  await p.locator(selector).and(p.getByText(copy[key],{exact:true})).waitFor();
  assert.equal(await confirmedEndNotice(p).count(),Number(key==='ended'));
  assert.ok(await p.locator('[data-service-content]').isHidden());
  assert.ok(await p.locator(selector).evaluate(el=>el===document.activeElement));
}

// Only Fetch-visible stream negatives are injected. The genuine 204, dropped socket,
// timeout, wrong status and truncated JSON exercise the loopback fixture directly.
async function observe(p,mode){
  await p.addInitScript(mode=>{
    const original=window.fetch;
    window.fetch=async function(...args){
      if(!String(args[0]).endsWith('/revoke'))return original.apply(this,args);
      try{
        const r=await original.apply(this,args);
        window.testStatus=r.status;
        if(mode==='native'){
          window.nativeBytes=(await r.clone().arrayBuffer()).byteLength;
          return r;
        }
        if(mode==='partial'){
          r.clone().arrayBuffer().then(()=>window.partial='complete',()=>window.partial='interrupted');
        }
        if(mode==='wrong-status'||mode==='partial'||mode==='drop'||mode==='timeout')return r;
        if(r.status!==204)throw Error('unexpected fixture response');
        const headers=new Headers(r.headers);
        if(mode==='media')headers.set('Content-Type','application/json');
        const body=mode==='null'?null:new ReadableStream({start(controller){
          if(mode==='chunk')controller.enqueue(Uint8Array.of(49));
          if(mode==='empty-chunk')controller.enqueue(new Uint8Array(0));
          if(mode==='wait-error'){
            window.finishStream=()=>controller.error(new Error('late interruption'));
            return;
          }
          if(mode==='read-error')controller.error(new Error('stream interrupted'));
          else if(mode.startsWith('wait-'))window.finishStream=()=>controller.close();
          else controller.close();
        }});
        if(body&&mode==='locked')body.getReader();
        return {status:r.status,headers,body};
      }catch(e){window.failedFetch=e.name;throw e;}
      finally{window.observed=true;}
    };
  },mode);
}
for(const mode of ['native','null','media','wrong-status','partial','drop','timeout','chunk','read-error',
  'locked','empty-chunk','wait-error','wait-eof','wait-freeze','wait-peer','wait-storage','wait-replacement']){
  test('isolated revocation / '+mode,{timeout:60000},async t=>{
    const f=await fixture(t),p=await tab(f,undefined,{noChannel:mode==='wait-storage'});
    await observe(p,mode);
    await visit(p,'request-status');
    const late=Promise.withResolvers();
    try{
      f.after=async(op,r)=>{
        if(op!=='revoke')return;
        if(mode==='timeout')await late.promise;
        if(mode==='drop')r.drop='before';
        if(['wrong-status','partial'].includes(mode)){
          r.status=200;
          r.data={code:'UNAVAILABLE'};
          if(mode==='partial')r.drop='after';
        }
      };
      // Preserve even a transient confirmation replaced by a later clear.
      await p.locator(selector).evaluate((el,ended)=>{
        window.confirmations=0;
        new MutationObserver(records=>{
          for(const r of records)for(const n of r.addedNodes){
            if(n.textContent===ended)window.confirmations++;
          }
        }).observe(el,{childList:true});
      },copy.ended);
      await p.locator('[data-guest-end]').press('Enter');
      await p.waitForFunction(()=>window.observed===true,null,{timeout:30000});
      if(mode==='timeout')assert.equal(await p.evaluate(()=>window.failedFetch),'TimeoutError');
      else if(mode==='drop'){
        const outcome=await p.evaluate(()=>window.failedFetch||window.testStatus);
        assert.ok((outcome==='TypeError'&&f.wireReplays===0)||(outcome===403&&f.wireReplays===1));
        console.log('Dropped reply, wire replays',f.wireReplays,'terminal outcome',outcome);
      }
      else assert.equal(await p.evaluate(()=>window.testStatus),['wrong-status','partial'].includes(mode)?200:204);
      if(mode==='partial'){
        await p.waitForFunction(()=>!!window.partial);
        assert.equal(await p.evaluate(()=>window.partial),'interrupted');
      }
      if(mode==='native')assert.equal(await p.evaluate(()=>window.nativeBytes),0);
      let expected=['native','null','wait-eof'].includes(mode)?'ended':'uncertain';
      let peer;
      if(mode.startsWith('wait-')){
        await notice(p,'uncertain');
        assert.equal(await p.evaluate(()=>window.confirmations),0);
        if(mode==='wait-freeze'){
          await p.evaluate(()=>document.dispatchEvent(new Event('freeze')));
          expected='expired';
        }
        if(['wait-peer','wait-storage','wait-replacement'].includes(mode)){
          peer=await tab(f,p.context(),{noChannel:mode==='wait-storage'});
          await visit(peer,'request-status');
          assert.equal(f.starts,2);
          if(mode==='wait-replacement'){
            // New navigation replaces the old document. Its pending continuation must be inert.
            await visit(p,'request-status');
            assert.equal(await p.evaluate(()=>typeof window.finishStream),'undefined');
            assert.equal(await confirmedEndNotice(p).count(),0);
            assert.ok(await p.locator('[data-service-content]').isVisible());
            assert.equal((await p.context().cookies(api)).length,1);
            await confidential(p);
            return;
          }
          await peer.locator('[data-guest-end]').press('Enter');
          await notice(peer,'ended');
          expected='expired';
        }
        if(expected==='expired')await notice(p,'expired');
        await p.evaluate(()=>window.finishStream());
      }
      late.resolve();
      await paint(p);
      await notice(p,expected);
      assert.equal(await p.evaluate(()=>window.confirmations),Number(expected==='ended'));
      assert.deepEqual(f.commits,peer?['revoke','revoke']:['revoke']);
      if(expected==='ended')assert.equal((await p.context().cookies(api)).length,0);
      await confidential(p);
    }finally{late.resolve();}
  });
}
