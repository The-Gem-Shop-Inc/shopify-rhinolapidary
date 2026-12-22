// Neutral document, synthetic header shapes and a disposable HTTPS echo only.
// No Trade script, private module, contract-driven URL or service invocation.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {api,shop,authority,tradeHarness} from './lib/epic-l-policy2/b12a6-trade.mjs';

const bytes=execFileSync('git',['show','0b6b8f12e7de838b53f668d98c3c32a3291d9bea:data/epic-l-policy2-b12a-r4a-successor-proposed.json']);
assert.equal(createHash('sha256').update(bytes).digest('hex'),'b018dc2de7004939e92710a978dc8126813e1d307657e190da0a2625d8dd930e');
const {routes}=JSON.parse(bytes);
test('Chromium sends the twelve exact custom header sets and matched preflights to an unrelated echo',async t=>{
  const seen=[];
  const harness=await tradeHarness(t,async(req,res)=>{
    const h=req.headers;
    const index=Number(req.url.slice('/echo/'.length));
    const route=routes[index];
    if(!route || req.url!=='/echo/'+index)return res.writeHead(404).end();
    const names=req.rawHeaders.filter((_,i)=>i%2===0).map(n=>n.toLowerCase());
    const cors=h['access-control-request-headers']?.split(',').map(x=>x.trim()).sort();
    seen.push({index,method:req.method,host:h.host,sni:req.socket.servername,origin:h.origin,
      duplicates:names.length!==new Set(names).size,referer:'referer' in h,cookie:'cookie' in h,
      custom:names.filter(n=>n.startsWith('x-')||n==='content-type').sort(),cors,
      requested:h['access-control-request-method'],media:h['content-type']});
    req.resume();
    res.writeHead(204,{'Access-Control-Allow-Origin':shop,'Access-Control-Allow-Credentials':'true',
      'Access-Control-Allow-Methods':route.method,'Access-Control-Allow-Headers':route.requiredHeaders.join(', ')});
    res.end();
  });
  assert.notEqual(harness.port,4443);
  const p=await harness.tab();
  // Use an actual HTTPS navigation to a static CSS document. A Playwright-
  // fulfilled top-level document does not establish the loopback address space.
  await p.goto(shop+'/assets/rhino-customer-service.css');
  assert.equal(await p.locator('script').count(),0);
  await p.context().addCookies([{name:'__Host-rhino_guest',value:'a'.repeat(64),url:api+'/',secure:true,httpOnly:true,sameSite:'Strict'}]);
  for(const [index,{id,method}] of routes.entries()){
    const status=await p.evaluate(async({index,id,method,api})=>{
      const headers={'X-Rhino-Gateway':'1.2.0','X-Rhino-Time':String(Date.now()),
        'X-Rhino-Nonce':crypto.randomUUID().replaceAll('-','')};
      if(id!=='bootstrap')headers['X-Rhino-CSRF']='b'.repeat(64);
      if(method==='POST')headers['Content-Type']='application/json';
      if(method==='PUT'){
        headers['Content-Type']='application/octet-stream';
        headers['X-Rhino-Reservation-Version']='0';
      }
      return (await fetch(api+'/echo/'+index,{method,headers,mode:'cors',credentials:'include',cache:'no-store',
        referrerPolicy:'no-referrer',redirect:'error',body:method==='GET'?undefined:method==='PUT'?new Uint8Array([0]):'{}'})).status;
    },{index,id,method,api});
    assert.equal(status,204);
  }
  assert.equal(seen.length,24);
  for(const row of seen){
    const route=routes[row.index],pre=row.method==='OPTIONS';
    const required=route.requiredHeaders.slice().sort();
    assert.equal(row.host,authority);
    assert.equal(row.sni,'api.rhino.test');
    assert.equal(row.origin,shop);
    assert.equal(row.duplicates||row.referer,false);
    assert.equal(row.cookie,!pre);
    assert.deepEqual(row.custom,pre?[]:required);
    assert.deepEqual(row.cors,pre?required:undefined);
    assert.equal(pre?row.requested:row.method,route.method);
    assert.equal(row.media,pre?undefined:route.requestContentType??undefined);
  }
  assert.equal(new Set(seen.map(s=>s.index+' '+s.method)).size,24);
  console.log('Chromium',p.context().browser().version(),'12 preflight and 12 actual envelopes; no private calls');
});
