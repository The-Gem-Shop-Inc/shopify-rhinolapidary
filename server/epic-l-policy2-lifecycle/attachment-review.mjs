// Isolated synthetic review authority. No original download or production admission.
import {randomUUID} from 'node:crypto';
import {createAttachmentGroups,groupMode} from './attachment-groups.mjs';
import {sha256,inspectPng,evidenceError} from './evidence-image.mjs';
const fail=code=>{throw evidenceError(code);};
export function createAttachmentReview(db,bucket,{processProof,now=()=>new Date().toISOString(),beforeResult=async()=>{}}={}){
 if(process.env.NODE_ENV==='production'||typeof processProof!=='function')fail('EVIDENCE_INACTIVE');
 const q=(s,...a)=>db.prepare(s).bind(...a),one=(s,...a)=>q(s,...a).first(),many=async(s,...a)=>(await q(s,...a).all()).results;
 const grant=(actor,caseRef,op)=>one(`SELECT b.version binding_version,g.version grant_version FROM staff_bindings b JOIN b11_evidence_grants g USING(staff_ref) WHERE b.staff_ref=? AND g.case_ref=? AND g.operation=? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND g.active=1`,actor,caseRef,op);
 const repo=createAttachmentGroups(db,bucket,{environment:groupMode,processor:{process:()=>fail('EVIDENCE_INSPECTION_REQUIRED')},now});
 const row=async(actor,id,op)=>{const r=await one('SELECT * FROM b11d2_groups WHERE reference=?',id);if(!r||!await grant(actor,r.case_ref,op))fail('EVIDENCE_ACCESS_DENIED');return r;};
 const latest=(id,slot)=>one(`SELECT q.reference,q.actor_ref,s.* FROM b11d2_inspection_claims q LEFT JOIN b11d2_inspection_results s ON s.claim_ref=q.reference WHERE q.group_ref=? AND q.slot=? ORDER BY q.rowid DESC LIMIT 1`,id,slot);
 const decision=(id,slot)=>one('SELECT * FROM b11d2_review_decisions WHERE group_ref=? AND slot=?',id,slot);
 const checkSlot=(r,slot)=>{if(!Number.isInteger(slot)||slot<0||slot>=r.file_count)fail('EVIDENCE_REQUEST');return JSON.parse(r.manifest_json)[slot];};
 async function inspectAttachment(actor,id,slot){
   const r=await row(actor,id,'inspect'),file=checkSlot(r,slot),a=await grant(actor,r.case_ref,'inspect');
   if(actor===r.uploader||!a)fail('EVIDENCE_ACCESS_DENIED');
   const existing=await latest(id,slot);
   if(existing&&!existing.status)fail('EVIDENCE_INSPECTION_ALREADY_CLAIMED');
   if(existing?.status==='CANDIDATE'){
     // D2 may reconcile a completed derivative only. Never generate a replacement under an old proof.
     if(!await bucket.head('b11d2/'+id+'/'+slot+'/preview'))fail('EVIDENCE_STORAGE_UNCERTAIN');
     return repo.process(actor,id,slot);
   }
   const scoped=createAttachmentGroups(db,bucket,{environment:groupMode,now,processor:{async process(f,bytes){
     const claim='b11d4_'+randomUUID();
     await q('INSERT INTO b11d2_inspection_claims VALUES(?,?,?,?,?,?,?,?)',claim,id,slot,actor,a.binding_version,a.grant_version,file.digest,now()).run();
     let result;
     try{result=await processProof(f,bytes);}catch{result=null;}
     const e=result?.evidence,p=result?.preview;
     const valid=e?.source==='LOCAL_CLAMD_ENGINE_PROOF'&&e.digest===file.digest&&result?.digest===file.digest&&result.admission===false&&e.admission===false&&typeof e.attempt==='string';
     const time=now(),age=Date.parse(time)-Date.parse(e?.version?.databaseDate);
     const fresh=valid&&Number.isFinite(age)&&age>=-300000&&age<=86400000&&Number.isInteger(e.version?.databaseRevision)&&typeof e.version?.engine==='string';
     let candidate=fresh&&e.status==='clean'&&['QUARANTINE_PREVIEW_CANDIDATE','QUARANTINE_PDF_FIRST_PAGE_CANDIDATE'].includes(result.state)&&Buffer.isBuffer(p?.bytes)&&p.digest===await sha256(p.bytes)&&p.bytes.length<=2097152&&p.mediaType==='image/png';
     if(candidate){try{await inspectPng(p.bytes);}catch{candidate=false;}}
     const status=candidate?'CANDIDATE':fresh&&e.status==='infected'?'REJECTED':fresh&&e.status==='clean'?'UNSUPPORTED':valid&&e.status==='unavailable'?'UNAVAILABLE':'UNCERTAIN';
     await beforeResult({claim,status});
     await q('INSERT INTO b11d2_inspection_results VALUES(?,?,?,?,?,?,?,?,?,?)',claim,status,fresh?e.version.engine:null,fresh?e.version.databaseRevision:null,fresh?e.version.databaseDate:null,valid?e.attempt:null,candidate?p.digest:null,candidate?p.bytes.length:null,candidate?(p.page??null):null,time).run();
     return candidate?{state:'QUARANTINE_PREVIEW_CANDIDATE',digest:file.digest,preview:p,admission:false}:{state:status==='REJECTED'?'QUARANTINE_REJECTED':'QUARANTINE_INSPECTION_PENDING',digest:file.digest,admission:false};
   }}});
   return scoped.process(actor,id,slot);
 }
 async function candidate(actor,id,slot){
   const r=await row(actor,id,'inspect');checkSlot(r,slot);
   if(actor===r.uploader||(await latest(id,slot))?.status!=='CANDIDATE'||(await decision(id,slot))?.decision==='REJECTED')fail('EVIDENCE_REVIEW_DENIED');
   return repo.preview(actor,id,slot,{candidate:true});
 }
 async function decide(actor,id,slot,choice){
   const r=await row(actor,id,'inspect');checkSlot(r,slot);
   const a=await grant(actor,r.case_ref,'inspect'),p=await latest(id,slot);
   if(!a||actor===r.uploader||p?.status!=='CANDIDATE'||!['APPROVED_SYNTHETIC','REJECTED'].includes(choice))fail('EVIDENCE_REVIEW_DENIED');
   if(choice==='APPROVED_SYNTHETIC'){
     const age=Date.parse(now())-Date.parse(p.database_date);
     if(!Number.isFinite(age)||age>86400000||age< -300000)fail('EVIDENCE_INSPECTION_PENDING');
     await candidate(actor,id,slot);
   }
   await q('INSERT INTO b11d2_review_decisions VALUES(?,?,?,?,?,?,?,?,?)',id,slot,p.reference,actor,a.binding_version,a.grant_version,choice,p.preview_digest,now()).run();
   return {decision:choice,admission:false};
 }
 async function preview(actor,id,slot){
   const r=await row(actor,id,'download');checkSlot(r,slot);
   const d=await decision(id,slot);
   if(d?.decision!=='APPROVED_SYNTHETIC')fail('EVIDENCE_QUARANTINED');
   const response=await repo.preview(actor,id,slot);
   if((await decision(id,slot))?.decision!=='APPROVED_SYNTHETIC')fail('EVIDENCE_QUARANTINED');
   return response;
 }
 async function queue(actor){
   const cases=await many(`SELECT c.case_reference,c.state,json_extract(c.record_json,'$.version') version,json_extract(c.record_json,'$.data.assignedOwnerReference') owner FROM private_support_cases c JOIN b11_evidence_grants g ON g.case_ref=c.case_reference AND g.operation='metadata' AND g.active=1 JOIN staff_bindings b ON b.staff_ref=g.staff_ref WHERE b.staff_ref=? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' ORDER BY c.case_reference`,actor);
   const output=[];
   for(const c of cases){
     const [upload,inspect,download,pg]=await Promise.all([grant(actor,c.case_reference,'upload'),grant(actor,c.case_reference,'inspect'),grant(actor,c.case_reference,'download'),one('SELECT 1 FROM b11d2_preview_grants WHERE staff_ref=? AND case_ref=? AND active=1',actor,c.case_reference)]);
     const groups=[];
     for(const r of await many('SELECT * FROM b11d2_groups WHERE case_ref=? ORDER BY created_at DESC LIMIT 50',c.case_reference)){
       const files=[],u=await grant(r.uploader,c.case_reference,'upload');
       const current=!!u&&u.binding_version===r.binding_version&&u.grant_version===r.grant_version&&c.version===r.case_version&&c.owner===r.case_owner&&c.state!=='CLOSED';
       for(const [slot,f] of JSON.parse(r.manifest_json).entries()){
         const p=await latest(r.reference,slot),d=await decision(r.reference,slot),events=await many('SELECT kind FROM b11d2_events WHERE group_ref=? AND slot=?',r.reference,slot),has=k=>events.some(e=>e.kind===k);
         const attempts=await one('SELECT count(*) n FROM b11d2_inspection_claims WHERE group_ref=? AND slot=?',r.reference,slot);
         const active=r.expires_at>now()&&current,stored=has('PREVIEW_STORED'),original=has('ORIGINAL_STORED');
         const state=d?.decision??(stored?'AWAITING_REVIEW':p?.status??(p?'OUTCOME_UNCERTAIN':original?'QUARANTINED':'RESERVED'));
         files.push({slot,mediaType:f.mediaType,size:f.size,state,inspection:p?.status?{status:p.status,engine:p.engine,databaseRevision:p.database_revision,databaseDate:p.database_date,previewPage:p.preview_page}:null,
           actions:{inspect:!!inspect&&actor!==r.uploader&&active&&original&&!d&&!stored&&(!p||attempts.n<3&&['UNAVAILABLE','UNCERTAIN'].includes(p.status)||p.status==='CANDIDATE'),
           candidate:!!inspect&&!!download&&!!pg&&actor!==r.uploader&&stored&&!d,decide:!!inspect&&!!download&&!!pg&&actor!==r.uploader&&stored&&!d&&current&&Date.parse(now())-Date.parse(p?.database_date)<=86400000,preview:!!download&&!!pg&&d?.decision==='APPROVED_SYNTHETIC'}});
       }
       groups.push({reference:r.reference,purpose:r.purpose,created:r.created_at,expires:r.expires_at,files});
     }
     if(await grant(actor,c.case_reference,'metadata'))output.push({reference:c.case_reference,state:c.state,upload:!!upload&&c.state!=='CLOSED',groups});
   }
   return output;
 }
 return {reserve:repo.reserve,upload:repo.upload,process:inspectAttachment,decide,preview,candidate,queue};
}
