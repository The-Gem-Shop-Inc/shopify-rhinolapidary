import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {renderStorefront} from './storefront.mjs';
import proposal from '../../../data/epic-l-policy2-storefront-proposal.json' with {type:'json'};
import budget from '../../../data/brand-performance-budget.json' with {type:'json'};

const allowed = [
  /^GET \/v1\/catalog$/,
  /^POST \/v1\/intake\/(registration|support)$/,
  /^POST \/v1\/customer-status\/(read|begin|verify)$/,
  /^POST \/v1\/customer-evidence\/(options|reserve)$/,
  /^GET \/v1\/customer-evidence\/sample\/(machine-photo|detail-photo|purchase-document)$/,
  /^PUT \/v1\/customer-evidence\/upload\/b11f4_[\da-f-]{36}\/[0-2]$/
];

// Playwright-only substitution of theme HTML. Visit the gateway first to keep its
// real cookie/session handling. Never proxy outside the loopback test server.
export async function mountStorefront(page,origin,errors,host) {
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
    const request=route.request();
    const {pathname,origin:target,search}=new URL(request.url());
    const method=request.method();
    if(target===origin && !search){
      if(method==='GET' && (pathname===proposal.retain || proposal.routes.some(r=>r.path===pathname))){
        const response=await route.fetch({maxRedirects:0});
        assert.equal(response.status(),200);
        return route.fulfill({response,body:await renderStorefront(pathname,{host}),headers:{
          ...response.headers(),
          'content-security-policy':"default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; form-action 'none'; base-uri 'none'"
        }});
      }
      if(method==='GET' && /^\/assets\/[\w.-]+\.(css|js|svg)$/.test(pathname)){
        return route.fulfill({path:pathname.slice(1)});
      }
      if(!host && allowed.some(re=>re.test(method+' '+pathname)))return route.continue();
    }
    errors.push(method+' '+pathname);
    await route.abort();
  });
}

export async function checkAssets(page){
  const files=await page.locator('link[rel=stylesheet], script[src]').evaluateAll(nodes=>nodes
    .map(n=>new URL(n.src||n.href).pathname.slice(1)).filter(s=>s.startsWith('assets/rhino-customer-')));
  assert.equal(new Set(files).size,files.length);
  const bytes=extension=>files.filter(f=>f.endsWith(extension)).reduce((n,f)=>n+gzipSync(readFileSync(f)).length,0);
  const js=bytes('.js'),css=bytes('.css');
  assert.ok(js<=budget.rhinoJs.maximumRhinoPerRoute && css<=budget.static.rhinoCssGzipBytes);
  return {js,css,files:files.length};
}
