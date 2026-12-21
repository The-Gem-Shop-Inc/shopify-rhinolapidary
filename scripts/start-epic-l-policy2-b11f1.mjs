import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Liquid} from 'liquidjs';
import {createCustomerQuarantine} from '../server/epic-l-policy2-lifecycle/customer-quarantine.mjs';
import {createCustomerReceiptRecovery} from '../server/epic-l-policy2-lifecycle/customer-receipt-recovery.mjs';
import {startB09B} from './lib/epic-l-policy2/b09b-local.mjs';
import journey from '../data/epic-l-policy2-b11f1-journey.json' with {type:'json'};
const root=new URL('../',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
const copy=JSON.parse(readFileSync(new URL('locales/en.default.json',root),'utf8'));
const engine=new Liquid({jsTruthy:false,globals:{request:{host:journey.fixtureHost}},root:fileURLToPath(new URL('snippets/',root)),extname:'.liquid'});
engine.registerFilter('t',key=>String(key).split('.').reduce((o,k)=>o?.[k],copy)??key);
engine.registerFilter('asset_url',v=>'/assets/'+v);
engine.registerFilter('stylesheet_tag',v=>'<link rel="stylesheet" href="'+v+'">');
const section=(await read('sections/rhino-customer-service.liquid')).replace(/{% schema %}[\s\S]*?{% endschema %}/g,'');
const registrationMarkup=await read('snippets/rhino-customer-registration.liquid');
const supportMarkup=await read('snippets/rhino-customer-support.liquid');
const statusMarkup=await read('snippets/rhino-customer-status.liquid');
const previous=await read('server/epic-l-policy2-intake/public/index.html');
const formMarkup=previous.slice(previous.indexOf('<main class="policy2-intake"'),previous.indexOf('</main>')+7);
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export async function renderJourney(route,{host=journey.fixtureHost,receiptRecovery=false}={}){
 const markup=receiptRecovery&&host===journey.fixtureHost&&route.kind==='status'?section.replace(/\{% if page\.handle == 'request-status' %\}[\s\S]*?\{% endif %\}/,''):section;
 return engine.parseAndRender(markup,{request:{host},page:{handle:route.handle},section:{id:'customer-service'}});
}
async function forms(route,extendedRegistration,extendedSupport,customerEvidence,customerRecovery){
 if(customerRecovery&&route.kind==='status')return await engine.parseAndRender(statusMarkup,{request:{host:journey.fixtureHost}})+'<script src="/assets/rhino-customer-status.js" defer></script>';
 const addEvidence=html=>'<script src="/assets/rhino-customer-intake.js" defer></script>'+html+(customerEvidence?'<link rel="stylesheet" href="/assets/rhino-customer-evidence.css"><script src="/assets/rhino-customer-evidence.js" defer></script>':'');
 if(extendedSupport&&['support','warranty'].includes(route.kind))return addEvidence('<link rel="stylesheet" href="/assets/rhino-customer-registration.css"><link rel="stylesheet" href="/assets/rhino-customer-support.css">'+await engine.parseAndRender(supportMarkup,{request:{host:journey.fixtureHost},kind:route.kind,evidence:customerEvidence,recovery:customerRecovery})+'<script src="/assets/rhino-customer-support.js" defer></script>');
 if(extendedRegistration&&route.kind==='registration')return addEvidence('<link rel="stylesheet" href="/assets/rhino-customer-registration.css">'+await engine.parseAndRender(registrationMarkup,{request:{host:journey.fixtureHost},evidence:customerEvidence,recovery:customerRecovery})+'<script src="/assets/rhino-customer-registration.js" defer></script>');
 if(!['registration','support','warranty'].includes(route.kind))return '';
 // Existing accepted proof, restricted to generated fixture data. F2/F3 replace the form presentation.
 let html=formMarkup.replace('<main ','<div ').replace('</main>','</div>')
  .replace('__POLICY2_DEMO__','true').replace('__POLICY2_TURNSTILE_SITEKEY__','').replace('__POLICY2_MAX_MACHINES__','5')
  .replace(/<header class="intake-hero">[\s\S]*?<\/header>/,'')
  .replace('<div class="intake-tabs"','<div hidden class="intake-tabs"')
  .replaceAll('<form data-intake-form=','<form method="post" data-intake-form=')
  .replaceAll('type="email" autocomplete="off"','type="email" autocomplete="off" readonly')
  .replace('type="email" autocomplete="off" readonly required','type="email" autocomplete="off" readonly value="synthetic@example.invalid" required')
  .replace('required>SYNTHETIC: </textarea>','required readonly>SYNTHETIC: Example machine question</textarea>')
  .replace('name="physicalSerial" maxlength="120"','name="physicalSerial" maxlength="120" disabled');
 if(route.kind!=='registration'){
  html=html.replace('id="registration-panel" role="tabpanel"','id="registration-panel" hidden role="tabpanel"')
   .replace('aria-labelledby="support-tab" hidden','aria-labelledby="support-tab"')
   .replace('aria-selected="true">Register','aria-selected="false" tabindex="-1">Register')
   .replace('aria-selected="false" tabindex="-1">Ask','aria-selected="true">Ask');
  if(route.kind==='warranty')html=html.replace(/<select name="category" required>[\s\S]*?<\/select>/,'<select name="category" required><option value="WARRANTY_DECISION" selected>Warranty question</option></select>');
  else html=html.replace('<option value="WARRANTY_DECISION">Warranty question</option>','');
 }
 return html+'<script src="/assets/rhino-policy2-private-intake.js" defer></script>';
}
const styles={
 '/assets/rhino-custom.css':'assets/rhino-custom.css',
 '/assets/rhino-customer-service.css':'assets/rhino-customer-service.css',
 '/assets/rhino-policy2-private-intake.js':'assets/rhino-policy2-private-intake.js',
 '/assets/customer-fixture.css':'scripts/lib/epic-l-policy2/b11f1-fixture.css'
};
export async function startCustomerJourney({directory,port=0,extendedRegistration=false,extendedSupport=false,customerEvidence=false,customerRecovery=false,evidenceOptions,recoveryOptions,testResponse}={}){
 if(process.env.NODE_ENV==='production')throw Error('Synthetic customer fixture only');
 if(customerRecovery&&!customerEvidence)throw Error('Dedicated customer recovery fixture required');
 if(customerEvidence&&(!directory||!extendedRegistration||!extendedSupport))throw Error('Dedicated customer evidence fixture required');
 const app=await startB09B({directory, responsibilities:true, scopedProof:true,extendedRegistration,evidence:customerEvidence,customerEvidence,customerRecovery});
 let custody,recovery;try{if(customerEvidence)custody=await createCustomerQuarantine(app,evidenceOptions);if(customerRecovery)recovery=await createCustomerReceiptRecovery(app,{...recoveryOptions,environment:'LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE',initiator:custody.status});}catch(e){await app.close();throw e;}
 let origin;
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
  const send=(code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(body);};
  const error=(code,message)=>send(code,JSON.stringify({error:{code:'CUSTOMER_FIXTURE_RESTRICTED',message}}));
  try{
   if(!origin||req.headers.host!==new URL(origin).host||req.socket.remoteAddress!=='127.0.0.1')return error(403,'Local preview only');
   const url=new URL(req.url,origin);
   if(url.origin!==origin||url.search)return error(404,'Route unavailable');
   if(custody&&await custody.handle(req,res,url,origin))return;
   if(recovery&&await recovery.handle(req,res,url,origin))return;
   if(recovery&&req.method==='GET'&&url.pathname==='/assets/rhino-customer-status.js')return send(200,await read(url.pathname.slice(1)),'application/javascript');
   if(custody&&req.method==='GET'&&['/assets/rhino-customer-evidence.css','/assets/rhino-customer-evidence.js'].includes(url.pathname))return send(200,await read(url.pathname.slice(1)),url.pathname.endsWith('.js')?'application/javascript':'text/css');
   if((extendedSupport||extendedRegistration)&&req.method==='GET'&&url.pathname==='/assets/rhino-customer-intake.js')return send(200,await read(url.pathname.slice(1)),'application/javascript');
   if(extendedSupport&&req.method==='GET'&&['/assets/rhino-customer-support.css','/assets/rhino-customer-support.js','/assets/rhino-customer-registration.css'].includes(url.pathname))return send(200,await read(url.pathname.slice(1)),url.pathname.endsWith('.js')?'application/javascript':'text/css');
   if(extendedRegistration&&req.method==='GET'&&['/assets/rhino-customer-registration.css','/assets/rhino-customer-registration.js'].includes(url.pathname))return send(200,await read(url.pathname.slice(1)),url.pathname.endsWith('.js')?'application/javascript':'text/css');
   if(req.method==='GET'&&Object.hasOwn(styles,url.pathname))return send(200,await read(styles[url.pathname]),url.pathname.endsWith('.js')?'application/javascript':'text/css');
   if(req.method==='GET'&&url.pathname==='/v1/catalog'){
    const response=await fetch(app.url+url.pathname,{redirect:'error'});
    return send(response.status,await response.text());
   }
   if(req.method==='POST'&&['/v1/intake/registration','/v1/intake/support'].includes(url.pathname)){
    if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return error(403,'Local fixture origin required');
    const chunks=[];let size=0;for await(const b of req){size+=b.length;if(size>16384)return error(413,'Request too large');chunks.push(b);}
    const body=JSON.parse(Buffer.concat(chunks));
    if(body.contact?.email!=='synthetic@example.invalid'||body.contact?.phone||body.kind==='SUPPORT'&&body.summary!=='SYNTHETIC: Example machine question'||body.kind==='REGISTRATION'&&body.machines?.some(m=>m.physicalSerial))return error(422,'Use generated example information only');
    if(custody)await custody.claim(req,res,body);
    const response=await fetch(app.url+url.pathname,{method:'POST',redirect:'error',headers:{Origin:app.url,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();
    if((extendedRegistration||extendedSupport)&&testResponse&&await testResponse({path:url.pathname,response,result}))return error(503,'Synthetic response interruption');
    // Receipt bearer capabilities are deliberately not returned by this F1 proxy.
    return send(response.status,JSON.stringify(response.ok?{receipt:result.receipt}:result));
   }
   if(req.method!=='GET')return error(404,'Route unavailable');
   if(url.pathname==='/'){res.writeHead(302,{Location:'/pages/support'});return res.end();}
   const route=journey.routes.find(r=>url.pathname==='/pages/'+r.handle);
   if(!route&&url.pathname!=='/pages/contact')return error(404,'Route unavailable');
   if(recovery&&route?.kind==='status')recovery.session(req,res,{create:true});else if(custody&&route)custody.session(req,res,{create:true});
   const main=route?await renderJourney(route,{receiptRecovery:customerRecovery}):'<p>The existing Contact page remains the general inquiry destination. This local preview does not submit contact forms.</p><a href="/pages/support">Return to machine support</a>';
   return send(200,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(route?.title??'Contact')+' | Rhino Lapidary</title><link rel="stylesheet" href="/assets/rhino-custom.css"><link rel="stylesheet" href="/assets/customer-fixture.css"></head><body><header class="fixture-brand"><a href="/pages/support">Rhino Lapidary</a><span>Customer experience preview</span></header><main><h1 class="fixture-title">'+escape(route?.title??'Contact')+'</h1>'+main+(route?await forms(route,extendedRegistration,extendedSupport,customerEvidence,customerRecovery):'')+'</main><footer class="fixture-footer">Local synthetic demonstration. No live customer service.</footer></body></html>','text/html');
  }catch(e){if(!res.headersSent)error(custody&&[403,413,429].includes(e.status)?e.status:422,'The local request could not be completed.');else res.destroy();}
 });
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});origin='http://127.0.0.1:'+server.address().port;
  return {...app,staffOrigin:app.url,url:origin,async close(){await new Promise(resolve=>server.close(resolve));await app.close();}};
 }catch(e){await app.close();throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const app=await startCustomerJourney({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11F1'),port:4215});
 console.log('Rhino customer journey preview: '+app.url+'/pages/support');
 process.once('SIGINT',()=>void app.close());
}
