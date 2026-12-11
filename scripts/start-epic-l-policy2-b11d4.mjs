import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
import {unstable_splitSqlQuery as splitSql} from 'wrangler';
import {openB11C} from './lib/epic-l-policy2/b11c-local.mjs';
import {createAttachmentReview} from '../server/epic-l-policy2-lifecycle/attachment-review.mjs';
import {createEngineProof,createImageInspectionProof,createPdfProof,proofMode} from '../server/epic-l-policy2-lifecycle/inspection-proof.mjs';
import {sha256} from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
function samplePdf(){
 const stream='0.1 0.4 0.6 rg 20 20 180 120 re f\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
 let text='%PDF-1.7\n',offsets=[0];
 for(const [i,o] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}
 const start=Buffer.byteLength(text);
 return Buffer.from(text+'xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}
export async function startAttachmentReview({directory,port=0,processProof,beforeResult,extraDisposableFixture=false}={}){
 if(process.env.NODE_ENV==='production')throw Error('Local synthetic only');
 const app=await openB11C({directory,extraDisposableFixture});
 try{
  const q=(s,...a)=>app.db.prepare(s).bind(...a);
  if(!await q("SELECT 1 FROM sqlite_schema WHERE name='b11d2_workspace'").first()){
   const migrations=await Promise.all(['0016_synthetic_attachment_groups.sql','0017_synthetic_attachment_review.sql'].map(n=>readFile(new URL('../migrations/epic-l-policy2-evidence-next/'+n,import.meta.url),'utf8')));
   const cases=(await q("SELECT case_reference FROM private_support_cases WHERE state<>'CLOSED'").all()).results;
   await app.db.batch([...migrations.flatMap(s=>splitSql(s).map(sql=>q(sql))),q("INSERT INTO b11d2_workspace VALUES(1,'LOCAL_SYNTHETIC_ATTACHMENT_GROUPS')"),
    ...cases.flatMap(c=>[q("INSERT OR IGNORE INTO b11_evidence_grants VALUES(?,?, 'download',1,1)",app.actors.approver,c.case_reference),
     ...[app.actors.reviewer,app.actors.approver].map(a=>q('INSERT INTO b11d2_preview_grants VALUES(?,?,1,1)',a,c.case_reference))])]);
  }
  if(!await q("SELECT 1 FROM sqlite_schema WHERE name='b11d2_review_decisions'").first())throw Error('Unexpected predecessor workspace; use separate B11D4 directory');
  const scan=createEngineProof({environment:proofMode});
  const image=createImageInspectionProof({environment:proofMode,scan}),pdf=createPdfProof({environment:proofMode,scan});
  const repo=createAttachmentReview(app.db,app.bucket,{processProof:processProof??((f,b)=>f.mediaType==='application/pdf'?pdf(f,b):image(f,b)),beforeResult});
  const samples=await Promise.all([sharp({create:{width:640,height:480,channels:3,background:'#35657c'}}).jpeg().toBuffer(),sharp({create:{width:480,height:640,channels:3,background:'#a86e36'}}).png().toBuffer(),samplePdf()]);
  const types=['image/jpeg','image/png','application/pdf'];
  const sessions=new Map(),assets={'/':['attachment-review.html','text/html'],'/attachment-review.js':['attachment-review.js','application/javascript'],'/attachment-review.css':['attachment-review.css','text/css']};
  let origin,busy=false;
  const server=createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
   const reply=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
   try{
    if(!origin||req.headers.host!==new URL(origin).host||req.socket.remoteAddress!=='127.0.0.1')return reply({code:'LOCAL_ONLY'},403);
    const url=new URL(req.url,origin);if(url.origin!==origin)return reply({code:'LOCAL_ONLY'},403);
    if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)){const [name,type]=assets[url.pathname];res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});return res.end(await readFile(new URL('../server/epic-l-policy2-lifecycle/'+name,import.meta.url)));}
    const sid=/(?:^|; )b11d4=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie??'')?.[1];
    let body;
    if(req.method==='POST'){
     if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply({code:'LOCAL_ONLY'},403);
     const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return reply({code:'REQUEST_TOO_LARGE'},413);chunks.push(chunk);}
     body=JSON.parse(Buffer.concat(chunks));
     if(url.pathname==='/api/session'&&Object.hasOwn(app.actors,body.role)){
      if(busy)return reply({code:'WORKSPACE_BUSY'},409);
      const id=randomUUID();sessions.delete(sid);if(sessions.size>=80)sessions.delete(sessions.keys().next().value);
      sessions.set(id,{actor:app.actors[body.role],role:body.role,expires:Date.now()+1800000});
      res.setHeader('Set-Cookie','b11d4='+id+'; HttpOnly; SameSite=Strict; Path=/');return reply({active:true});
     }
    }
    const session=sessions.get(sid),actor=session?.expires>Date.now()&&session.actor;
    if(!actor)return reply({code:'EVIDENCE_ACCESS_DENIED'},403);
    if(req.method==='GET'&&url.pathname==='/api/session')return reply({role:session.role});
    if(req.method==='GET'&&url.pathname==='/api/queue')return reply(await repo.queue(actor));
    if(req.method==='GET'&&['/api/preview','/api/candidate'].includes(url.pathname)){
     const result=await repo[url.pathname.endsWith('candidate')?'candidate':'preview'](actor,url.searchParams.get('group'),Number(url.searchParams.get('slot')));
     if(sessions.get(sid)!==session||session.expires<=Date.now())return reply({code:'EVIDENCE_ACCESS_DENIED'},403);
     res.writeHead(result.status,Object.fromEntries(result.headers));return res.end(Buffer.from(await result.arrayBuffer()));
    }
    if(req.method!=='POST')return reply({code:'NOT_AVAILABLE'},404);
    if(busy)return reply({code:'WORKSPACE_BUSY'},409);
    busy=true;
    try{
     if(url.pathname==='/api/sample'){
      const c=await q("SELECT e.event_id FROM private_events e JOIN private_support_cases c ON c.case_reference=e.domain_reference AND c.receipt_id=e.receipt_id WHERE c.case_reference=? ORDER BY e.occurred_at LIMIT 1",body.caseRef).first();
      if(!c)return reply({code:'EVIDENCE_ACCESS_DENIED'},403);
      const files=await Promise.all(samples.map(async(b,i)=>({reference:'fixture_'+randomUUID(),digest:await sha256(b),size:b.length,mediaType:types[i]})));
      const r=await repo.reserve(actor,{caseRef:body.caseRef,eventRef:c.event_id,purpose:'TECHNICAL',command:randomUUID(),files});
      for(const [i,b] of samples.entries())await repo.upload(actor,r.reference,i,b);
      return reply({reference:r.reference});
     }
     if(url.pathname==='/api/inspect')return reply(await repo.process(actor,body.group,body.slot));
     if(url.pathname==='/api/decide')return reply(await repo.decide(actor,body.group,body.slot,body.decision));
     return reply({code:'NOT_AVAILABLE'},404);
    }finally{busy=false;}
   }catch(e){if(res.headersSent){res.destroy();return;}const code=typeof e.code==='string'&&/^EVIDENCE_[A-Z_]+$/.test(e.code)?e.code:'REVIEW_UNAVAILABLE';reply({code},code==='EVIDENCE_ACCESS_DENIED'?403:422);}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});origin='http://127.0.0.1:'+server.address().port;
  return {...app,repo,url:origin,async close(){await new Promise(resolve=>server.close(resolve));await app.close();}};
 }catch(e){await app.close();throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const app=await startAttachmentReview({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11D4'),port:4214});
 console.log('Rhino synthetic attachment review '+app.url);
 process.once('SIGINT',()=>void app.close());
}
