// Loopback only. Resolve the two fixed HTTPS origins to an ephemeral local port.
// Exercise the checked-in Trade client unchanged, without intercepting fetch.
import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:https';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from '@playwright/test';
import {renderStorefront} from './storefront.mjs';
import proposal from '../../../data/epic-l-policy2-storefront-proposal.json' with {type:'json'};

export const shop='https://shop.rhino.test:4443';
export const authority='api.rhino.test:4443';
export const api='https://'+authority;
const pages=new Set([...proposal.routes.map(r=>r.path),proposal.retain]);

export async function tradeHarness(t,handle){
  const dir=await mkdtemp(join(tmpdir(),'rhino-trade-'));
  const errors=[],hosts=new Set([api,shop,'https://sibling.rhino.test:4443']);
  let server,browser;
  t.after(async()=>{
    await browser?.close();
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    await rm(dir,{recursive:true,force:true});
    assert.deepEqual(errors,[]);
  });
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=api.rhino.test','-addext','subjectAltName=DNS:api.rhino.test,DNS:shop.rhino.test,DNS:sibling.rhino.test',
    '-keyout','key.pem','-out','cert.pem'],{cwd:dir,stdio:'ignore'});
  const cert=await readFile(join(dir,'cert.pem'));
  server=createServer({cert,key:await readFile(join(dir,'key.pem'))},async(req,res)=>{
    try{
      const host=req.headers.host;
      if(host===authority)return await handle(req,res);
      const origin='https://'+host;
      if(!hosts.has(origin) || req.method!=='GET')return res.writeHead(403).end();
      if(pages.has(req.url)){
        const html=await renderStorefront(req.url,{host});
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'; connect-src "+api});
        return res.end(html);
      }
      if(/^\/assets\/[\w.-]+\.(css|js|svg)$/.test(req.url)){
        const bytes=await readFile(req.url.slice(1));
        return res.writeHead(200,{'Content-Type':{js:'application/javascript',css:'text/css',svg:'image/svg+xml'}[req.url.split('.').pop()]}).end(bytes);
      }
      res.writeHead(404).end();
    }catch{
      errors.push('local request failed');
      res.destroy();
    }
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const port=server.address().port;
  browser=await chromium.launch({args:['--no-proxy-server','--host-resolver-rules=MAP *.rhino.test 127.0.0.1:'+port+', MAP * ~NOTFOUND']});
  async function tab(existing){
    const context=existing??await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1140,height:900}});
    const p=await context.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror',()=>errors.push('client exception'));
    p.on('request',req=>{
      const u=new URL(req.url());
      if(!hosts.has(u.origin) || u.search || u.hash)errors.push('unexpected request');
    });
    return p;
  }
  return {tab,port,cert};
}

export async function consent(page){
  const checkbox=page.locator('[data-guest-start] input');
  assert.equal(await checkbox.isChecked(),false);
  const open=page.locator('[data-guest-open]');
  assert.ok(await open.isDisabled());
  await checkbox.press('Space');
  await open.press('Enter');
  await page.locator('[data-service-content]').waitFor({state:'visible'});
}
export async function visit(page,handle){
  await page.goto(shop+'/pages/'+handle);
  await consent(page);
}
export async function confidential(page){
  assert.equal(await page.evaluate(()=>document.cookie==='' && localStorage.length===0 && sessionStorage.length===0),true);
  assert.equal(await page.locator('input[type=file]').count(),0);
  assert.equal(await page.evaluate(()=>/synthetic-staff-canary|rhino_f[45]=|__Host-rhino_guest=|receiptToken/.test(document.body.innerText)),false);
  assert.equal((await page.context().cookies(shop)).length,0);
  for(const c of await page.context().cookies(api)){
    assert.ok(c.name==='__Host-rhino_guest' && c.secure && c.httpOnly && c.sameSite==='Strict' && c.domain==='api.rhino.test');
  }
}
