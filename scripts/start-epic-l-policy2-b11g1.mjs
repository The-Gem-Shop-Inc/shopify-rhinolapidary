import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
import {prepareProofAdministrators} from './lib/epic-l-policy2/b09c1-local.mjs';

const marker='B11G1 isolated synthetic workspace\n';
const staticPaths=new Set(['/','/styles.css','/presentation.js','/workspace.js']);
const detail=/^\/api\/(?:cases|registrations|identities)\/[a-z]+_[a-zA-Z0-9_-]{8,80}$/;
const command=/^\/api\/(?:cases\/[a-z]+_[a-zA-Z0-9_-]{8,80}\/commands|identities\/[a-z]+_[a-zA-Z0-9_-]{8,80}\/actions)$/;
const lists=new Set(['/api/session','/api/cases','/api/registrations','/api/recovery','/api/identities']);
const permitted=(method,path)=>method==='GET'&&(staticPaths.has(path)||lists.has(path)||detail.test(path))||
 method==='POST'&&(['/api/session','/api/sign-out'].includes(path)||command.test(path));
const securityHeaders={
 'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
};
function fixtureCookie(raw=''){
 const matching=raw.split(/;\s*/).filter(c=>c.startsWith('b09b_staff_fixture='));
 if(matching.length!==1||!/^b09b_staff_fixture=[\w-]+\.[\w-]+\.[\w-]+$/.test(matching[0]))return undefined;
 return matching[0];
}
async function bounded(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>12288)throw Object.assign(Error('Body too large'),{status:413});chunks.push(chunk);}
 return Buffer.concat(chunks);
}
export async function startUnifiedStaffJourney({directory,customerPort=0,staffPort=0,recoveryOptions}={}){
 if(process.env.NODE_ENV==='production'||!directory)throw Error('Dedicated local synthetic workspace required');
 const markerPath=join(directory,'.b11g1-local');
 if(existsSync(directory)){
  if(!existsSync(markerPath)||await readFile(markerPath,'utf8')!==marker)throw Error('Use a new dedicated B11G1 directory');
 }else{await mkdir(directory,{recursive:true});await writeFile(markerPath,marker,{flag:'wx'});}
 const app=await startCustomerJourney({directory:join(directory,'customer-staff'),port:customerPort,extendedRegistration:true,
  extendedSupport:true,customerEvidence:true,customerRecovery:true,recoveryOptions});
 let staffOrigin,server;
 try{
  await prepareProofAdministrators(app);
  // The native worker remains a local internal service, not a customer route.
  const upstream=app.staffOrigin;
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream))throw Error('Invalid synthetic upstream');
  server=createServer(async(req,res)=>{
   const fail=(status)=>{res.writeHead(status,{...securityHeaders,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:{code:'STAFF_FIXTURE_RESTRICTED',message:'This request is not available in the isolated staff workspace.'}}));};
   try{
    if(!staffOrigin||req.headers.host!==new URL(staffOrigin).host||req.socket.remoteAddress!=='127.0.0.1')return fail(403);
    if(req.headers['cf-access-jwt-assertion']||req.headers.authorization)return fail(403);
    if((req.headers.origin&&req.headers.origin!==staffOrigin)||(req.method==='POST'&&req.headers.origin!==staffOrigin)||req.headers['sec-fetch-site']==='cross-site')return fail(403);
    if(!req.url.startsWith('/')||req.url.startsWith('//')||req.url.length>2048)return fail(404);
    const url=new URL(req.url,staffOrigin);
    if(url.origin!==staffOrigin||!permitted(req.method,url.pathname)||staticPaths.has(url.pathname)&&url.search)return fail(404);
    const headers={};const cookie=fixtureCookie(req.headers.cookie);if(cookie)headers.Cookie=cookie;
    let body;if(req.method==='POST'){
     if(req.headers['content-type']?.split(';')[0]!=='application/json')return fail(415);
     headers.Origin=upstream;headers['Content-Type']='application/json';body=await bounded(req);
    }
    const upstreamResponse=await fetch(upstream+url.pathname+url.search,{method:req.method,headers,body,redirect:'error'});
    const outgoing={...securityHeaders,'Content-Type':upstreamResponse.headers.get('Content-Type')||'application/octet-stream'};
    const set=upstreamResponse.headers.getSetCookie();
    if(set.length){
     if(req.method!=='POST'||!['/api/session','/api/sign-out'].includes(url.pathname)||set.length!==1||
       !/^b09b_staff_fixture=(?:[\w-]+\.[\w-]+\.[\w-]+)?; Path=\/; HttpOnly; SameSite=Strict; Max-Age=(?:3600|0)$/.test(set[0]))return fail(502);
     outgoing['Set-Cookie']=set[0];
    }
    const bytes=Buffer.from(await upstreamResponse.arrayBuffer());res.writeHead(upstreamResponse.status,outgoing);res.end(bytes);
   }catch(error){if(!res.headersSent)fail(error.status===413?413:502);else res.destroy();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(staffPort,'127.0.0.1',resolve);});
  staffOrigin='http://localhost:'+server.address().port;
  return {customerUrl:app.url,staffUrl:staffOrigin,db:app.db,bucket:app.bucket,
   async close(){await new Promise(resolve=>server.close(resolve));await app.close();}};
 }catch(error){if(server?.listening)await new Promise(resolve=>server.close(resolve));await app.close();throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const app=await startUnifiedStaffJourney({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11G1'),customerPort:4215,staffPort:4216});
 console.log('Synthetic customer demo: '+app.customerUrl+'/pages/support');
 console.log('Private synthetic staff demo: '+app.staffUrl+'/');
 console.log('No real data, external delivery or production authority. Registration and receipt reads remain denied pending explicit role approval.');
 process.once('SIGINT',()=>void app.close());process.once('SIGTERM',()=>void app.close());
}
