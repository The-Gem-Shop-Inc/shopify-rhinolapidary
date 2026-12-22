// Offline Git-object comparison. No checkout, branch integration, asset writes or threshold changes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';

const git=(...args)=>execFileSync('git',args);
const blob=(rev,file)=>git('show',rev+':'+file);
const sha=b=>createHash('sha256').update(b).digest('hex');
const gzip=b=>gzipSync(b,{level:9}).length;
const base='127765cac4e266ba020635c2a384fc448fc02971';
const kj='fb2d0d562a7e139912a9fc49ce157240c9ae062e';
const tested='e2c2f0af8a60f1b36efea35dc518dd593ba1b519';
const B='c9351f66dc0e7fa8ae95c196d0d1b30b1687c3ad';
const C='22d15533ace87eb17a7cd0c64c63ebbb6912bb4f';
const script=name=>/^rhino-.*\.js$/i.test(name);
const names=rev=>git('ls-tree','--name-only',rev+':assets').toString().trim().split(/\r?\n/).filter(script);
const customer=name=>name.startsWith('rhino-customer-');
const pair=['rhino-quote-draft-client.js','rhino-quote-mode.js'];
const changes=['rhino-customer-gateway.js','rhino-customer-evidence.js'];
const budget='data/brand-performance-budget.json';
const inventory='data/epic-l-policy2-b12a13-js-inventory.json';

export function measure(){
  const limits=JSON.parse(blob(base,budget));
  assert.equal(limits.static.rhinoJsGzipBytes,10240);
  assert.equal(limits.globalChrome.static.rhinoJsGzipBytes,10240);
  assert.ok(readFileSync('data/brand-performance-budget-v1.json').equals(blob(base,budget)));
  const history=[B,C].map(revision=>{
    const files=names(revision);
    assert.deepEqual(files,['rhino-storefront.js']);
    assert.equal(JSON.parse(blob(revision,budget)).static.rhinoJsGzipBytes,10240);
    return {revision,files,gzip:gzip(blob(revision,'assets/'+files[0]))};
  });
  const order=readdirSync('assets').filter(script);
  assert.equal(order.length,12);
  for (const rev of [base,kj])assert.deepEqual(names(rev).sort(),order.slice().sort());
  assert.ok(blob(kj,budget).equals(blob(base,budget)));
  const current={},consolidated={},successor={},combined={};
  for(const name of order){
    const file='assets/'+name;
    const a=blob(base,file), b=blob(kj,file);
    assert.ok(readFileSync(file).equals(a),file+' differs from accepted tree');
    assert.equal(!a.equals(b),pair.includes(name),file+' unexpected K/J delta');
    let replacement;
    if(changes.includes(name)){
      const path='scripts/fixtures/epic-l-policy2-b12a12/'+name;
      replacement=blob(tested,path);
      assert.ok(replacement.equals(blob(base,path)) && replacement.equals(readFileSync(path)));
    }
    current[name]=a;
    consolidated[name]=b;
    successor[name]=replacement??a;
    combined[name]=replacement??b;
  }
  const sources={};
  const scenarios={};
  for(const [label,files] of Object.entries({current,consolidated,successor,combined})){
    const stream=list=>Buffer.concat(list.map(f=>files[f]));
    const split=order.filter(customer),other=order.filter(n=>!customer(n));
    const all=stream(order);
    const aggregate=gzip(all);
    const separate=keys=>keys.reduce((n,k)=>n+gzip(files[k]),0);
    const routes={};
    for(const [route,list] of Object.entries({
      support:[],contact:[],'request-status':['gateway','status'],
      'machine-registration':['gateway','intake','registration'],
      'support-request':['gateway','intake','support'],'warranty-inquiry':['gateway','intake','support']
    })){
      const initial=separate(list.map(s=>'rhino-customer-'+s+'.js'));
      const complete=initial+(list.includes('intake')?gzip(files['rhino-customer-evidence.js']):0);
      const shared=gzip(files['rhino-storefront.js']);
      routes[route]={initial,complete,rhinoInitial:shared+initial,rhinoComplete:shared+complete};
    }
    for(const name of order){
      const hash=sha(files[name]);
      sources[name]??={};
      sources[name][hash]={raw:files[name].length,gzip:gzip(files[name])};
    }
    scenarios[label]={aggregate,streamSha256:sha(all),excess:aggregate-10240,space20KiB:20480-aggregate,
      space24KiB:24576-aggregate,customerStream:gzip(stream(split)),otherStream:gzip(stream(other)),
      customerSeparate:separate(split),otherSeparate:separate(other),routes,
      otherRhinoRoutes:Object.fromEntries(Object.entries({shared:[],cart:pair,directory:['rhino-g-catalog.js'],
        productFit:['rhino-g-fit.js'],configuredB08:['rhino-policy2-private-intake.js']})
        .map(([key,list])=>[key,separate(['rhino-storefront.js',...list])]))};
  }
  return {pins:{base,kj,tested},node:process.version,zlib:process.versions.zlib,level:9,
    activeLimit:10240,history,order,sources,scenarios};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const result=measure();
  if(process.argv.includes('--check')){
    assert.deepEqual(result,JSON.parse(readFileSync(inventory)));
    console.table(Object.fromEntries(Object.entries(result.scenarios).map(([k,{routes,otherRhinoRoutes,streamSha256,...metrics}])=>[k,metrics])));
  } else console.log(JSON.stringify(result,null,2));
}
