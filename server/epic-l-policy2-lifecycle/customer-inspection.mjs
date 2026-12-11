// Local synthetic customer-origin evidence review. No HTTP routes or production admission.
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {unstable_splitSqlQuery as splitSql} from 'wrangler';
import {createEngineProof,createImageInspectionProof,createPdfProof,proofMode} from './inspection-proof.mjs';
import {validateBatch,limits} from './evidence-processor.mjs';
import {sha256,inspectPng,evidenceError} from './evidence-image.mjs';
import policy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with {type:'json'};
const fail=code=>{throw evidenceError(code);};
const fresh=(stamp,now)=>{const age=now-Date.parse(stamp);return Number.isFinite(age)&&age>=-300000&&age<=86400000;};
export async function createCustomerInspection(app,{environment,now=Date.now}={}){
 if(environment!=='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE'||process.env.NODE_ENV==='production'||!app.bucket)fail('EVIDENCE_INACTIVE');
 const {db,bucket}=app,q=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>q(sql,...args).first();
 if((await one('SELECT purpose FROM staff_workspace_guard'))?.purpose!=='LOCAL_SYNTHETIC'||(await one('SELECT purpose FROM b11f4_workspace'))?.purpose!==environment)fail('EVIDENCE_INACTIVE');
 if(!await one("SELECT 1 FROM sqlite_schema WHERE name='b11f4_review_grants'")){
  const sql=await readFile(new URL('../../migrations/epic-l-policy2-evidence-next/0021_synthetic_customer_inspection.sql',import.meta.url),'utf8');
  await db.batch(splitSql(sql).map(s=>q(s)));
 }
 const scan=createEngineProof({environment:proofMode,now}),image=createImageInspectionProof({environment:proofMode,scan}),pdf=createPdfProof({environment:proofMode,scan});
 const proof=(f,b)=>f.mediaType==='application/pdf'?pdf(f,b):image(f,b);
 const time=()=>new Date(now()).toISOString();
 async function scope(actor,group,slot,operation){
  if(typeof actor!=='string'||!/^b11f4_[a-f0-9-]{36}$/.test(group)||!Number.isInteger(slot)||slot<0||slot>4)fail('EVIDENCE_ACCESS_DENIED');
  const a=await one('SELECT * FROM b11f4_current_review_grants WHERE group_ref=? AND staff_ref=? AND operation=?',group,actor,operation);
  const g=await one('SELECT * FROM b11f4_groups WHERE reference=?',group);
  if(!a||!g||policy.purposes[g.purpose]?.sources.includes('CUSTOMER')!==true)fail('EVIDENCE_ACCESS_DENIED');
  const files=JSON.parse(g.manifest_json);validateBatch(files);const f=files[slot];
  const stored=await one('SELECT digest FROM b11f4_stored WHERE group_ref=? AND slot=?',group,slot);
  if(!f||stored?.digest!==f.digest)fail('EVIDENCE_QUARANTINED');
  return {actor,group,slot,operation,a,g,f};
 }
 async function current(c){const next=await scope(c.actor,c.group,c.slot,c.operation);if(next.a.binding_version!==c.a.binding_version||next.a.grant_version!==c.a.grant_version)fail('EVIDENCE_AUTHORITY_CHANGED');}
 const key=(c,kind)=>'b11f4/'+c.group+'/'+c.slot+'/'+kind;
 async function verified(c,kind,size,digest,max){
  if(!Number.isInteger(size)||size<1||size>max)fail('EVIDENCE_SIZE');
  const obj=await bucket.get(key(c,kind));
  if(!obj?.body)fail('EVIDENCE_STORAGE_MISSING');
  if(obj.size!==size){await obj.body.cancel();fail('EVIDENCE_INTEGRITY');}
  const reader=obj.body.getReader(),bytes=Buffer.alloc(size);let offset=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size)fail('EVIDENCE_SIZE');bytes.set(value,offset);offset+=value.length;}}
  catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  if(offset!==size||await sha256(bytes)!==digest)fail('EVIDENCE_INTEGRITY');return bytes;
 }
 const original=c=>verified(c,'original',c.f.size,c.f.digest,limits.bytesPerFile);
 const inspection=c=>one('SELECT i.*,r.status,r.database_date,r.preview_digest,r.preview_size,r.preview_page FROM b11f4_inspections i LEFT JOIN b11f4_inspection_results r ON r.claim_ref=i.reference WHERE i.group_ref=? AND i.slot=?',c.group,c.slot);
 async function inspectAttachment(actor,group,slot){
  const c=await scope(actor,group,slot,'inspect');
  if(await inspection(c))fail('EVIDENCE_INSPECTION_ALREADY_CLAIMED');
  const bytes=await original(c),claim='f4inspection_'+randomUUID();await current(c);
  await q('INSERT INTO b11f4_inspections VALUES(?,?,?,?,?,?,?,?)',claim,group,slot,actor,c.a.binding_version,c.a.grant_version,c.f.digest,time()).run();
  let result;try{result=await proof(c.f,bytes);}catch{result=null;}
  const e=result?.evidence,p=result?.preview;
  const valid=e?.source==='LOCAL_CLAMD_ENGINE_PROOF'&&e.digest===c.f.digest&&result?.digest===c.f.digest&&result.admission===false&&e.admission===false&&typeof e.attempt==='string';
  const recent=valid&&fresh(e.version?.databaseDate,now())&&Number.isInteger(e.version?.databaseRevision)&&e.version.databaseRevision>0&&typeof e.version?.engine==='string';
  let candidate=recent&&e.status==='clean'&&['QUARANTINE_PREVIEW_CANDIDATE','QUARANTINE_PDF_FIRST_PAGE_CANDIDATE'].includes(result.state)&&Buffer.isBuffer(p?.bytes)&&p.mediaType==='image/png'&&p.bytes.length<=limits.previewBytes&&p.digest===await sha256(p.bytes)&&(c.f.mediaType==='application/pdf'?p.page===1:p.page==null);
  if(candidate){try{await inspectPng(p.bytes);}catch{candidate=false;}}
  const status=candidate?'CANDIDATE':recent&&e.status==='infected'?'REJECTED':recent&&e.status==='clean'?'UNSUPPORTED':valid&&e.status==='unavailable'?'UNAVAILABLE':'UNCERTAIN';
  await current(c);await original(c);
  await q('INSERT INTO b11f4_inspection_results VALUES(?,?,?,?,?,?,?,?,?,?)',claim,status,recent?e.version.engine:null,recent?e.version.databaseRevision:null,recent?e.version.databaseDate:null,valid?e.attempt:null,candidate?p.digest:null,candidate?p.bytes.length:null,candidate?p.page??null:null,time()).run();
  if(!candidate)return {state:status,admission:false};
  await current(c);
  await bucket.put(key(c,'preview'),p.bytes,{onlyIf:{etagDoesNotMatch:'*'},sha256:p.digest,httpMetadata:{contentType:'application/octet-stream'}});
  await verified(c,'preview',p.bytes.length,p.digest,limits.previewBytes);await current(c);
  await q('INSERT INTO b11f4_preview_stored VALUES(?,?,?)',claim,p.digest,time()).run();
  return {state:'AWAITING_REVIEW',admission:false};
 }
 async function derivative(c,{review=false}={}){
  const i=await inspection(c);
  if(i?.status!=='CANDIDATE'||(review&&i.actor_ref===c.actor))fail('EVIDENCE_REVIEW_DENIED');
  const stored=await one('SELECT digest FROM b11f4_preview_stored WHERE claim_ref=?',i.reference);
  if(stored?.digest!==i.preview_digest)fail('EVIDENCE_STORAGE_UNCERTAIN');
  const d=await one('SELECT * FROM b11f4_review_decisions WHERE claim_ref=?',i.reference);
  if(review?!!d:d?.decision!=='APPROVED_SYNTHETIC')fail('EVIDENCE_QUARANTINED');
  await original(c);
  const bytes=await verified(c,'preview',i.preview_size,i.preview_digest,limits.previewBytes);await inspectPng(bytes);await current(c);
  return {i,bytes};
 }
 async function candidate(actor,group,slot){const c=await scope(actor,group,slot,'review');return (await derivative(c,{review:true})).bytes;}
 async function decide(actor,group,slot,choice){
  if(!['APPROVED_SYNTHETIC','REJECTED'].includes(choice))fail('EVIDENCE_REVIEW_DENIED');
  const c=await scope(actor,group,slot,'review'),{i}=await derivative(c,{review:true});
  if(choice==='APPROVED_SYNTHETIC'&&!fresh(i.database_date,now()))fail('EVIDENCE_INSPECTION_PENDING');
  await current(c);
  await q('INSERT INTO b11f4_review_decisions VALUES(?,?,?,?,?,?,?)',i.reference,actor,c.a.binding_version,c.a.grant_version,choice,i.preview_digest,time()).run();
  return {decision:choice,admission:false};
 }
 async function preview(actor,group,slot){const c=await scope(actor,group,slot,'preview');return (await derivative(c)).bytes;}
 return Object.freeze({process:inspectAttachment,candidate,decide,preview});
}
