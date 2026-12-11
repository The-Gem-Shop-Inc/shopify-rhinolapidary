// B11D2 isolated synthetic successor. No customer routes, admission or disposition.
import {randomUUID} from 'node:crypto';
import {canonical} from './archive-format.mjs';
import {evidenceError,sha256,inspectPng} from './evidence-image.mjs';
import {validateBatch,limits} from './evidence-processor.mjs';
export const groupMode='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS';
const fail=code=>{throw evidenceError(code);};
const ref=/^b11d2_[a-f0-9-]{36}$/;
const purposes=new Set(['MACHINE_PHOTO','SERIAL','PURCHASE','TECHNICAL','SAFETY','WARRANTY','CARRIER','CORRESPONDENCE']);
const key=(group,slot,variant)=>{if(!ref.test(group)||!Number.isInteger(slot)||slot<0||slot>4)fail('EVIDENCE_REQUEST');return 'b11d2/'+group+'/'+slot+'/'+variant;};
async function verified(bucket,k,size,digest,max){
  if(!Number.isInteger(size)||size<1||size>max)fail('EVIDENCE_SIZE');
  const o=await bucket.get(k);
  if(!o?.body)fail('EVIDENCE_STORAGE_MISSING');
  if(o.size!==size){await o.body.cancel();fail('EVIDENCE_INTEGRITY');}
  const reader=o.body.getReader(),bytes=Buffer.alloc(size);let n=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>size)fail('EVIDENCE_SIZE');bytes.set(value,n);n+=value.length;}}
  catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  if(n!==size||await sha256(bytes)!==digest)fail('EVIDENCE_INTEGRITY');
  return bytes;
}
async function put(bucket,k,bytes,digest){
  await bucket.put(k,bytes,{onlyIf:{etagDoesNotMatch:'*'},sha256:digest,httpMetadata:{contentType:'application/octet-stream'}});
  await verified(bucket,k,bytes.length,digest,limits.bytesPerFile);
}
export function createAttachmentGroups(db,bucket,{environment,processor,now=()=>new Date().toISOString(),beforeEvent=async()=>{}}={}){
  if(environment!==groupMode||process.env.NODE_ENV==='production'||typeof processor?.process!=='function')fail('EVIDENCE_INACTIVE');
  const q=(sql,...a)=>db.prepare(sql).bind(...a),one=(sql,...a)=>q(sql,...a).first(),many=async(sql,...a)=>(await q(sql,...a).all()).results;
  async function auth(actor,caseRef,operation){
    const row=await one(`SELECT b.version binding_version,g.version grant_version FROM staff_bindings b JOIN b11_evidence_grants g USING(staff_ref)
    CROSS JOIN b11d2_workspace w CROSS JOIN staff_workspace_guard s WHERE b.staff_ref=? AND g.case_ref=? AND g.operation=?
    AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND g.active=1
    AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND s.purpose='LOCAL_SYNTHETIC'`,actor,caseRef,operation);
    if(!row)fail('EVIDENCE_ACCESS_DENIED');return row;
  }
  async function reserve(actor,{caseRef,eventRef,purpose,command,files}){
    const a=await auth(actor,caseRef,'upload');
    if(!purposes.has(purpose)||typeof command!=='string'||!(/^[a-zA-Z0-9_-]{8,100}$/).test(command)||typeof eventRef!=='string')fail('EVIDENCE_REQUEST');
    if(!Array.isArray(files))fail('EVIDENCE_REQUEST');
    files=files.map(f=>({reference:f?.reference,digest:f?.digest,size:f?.size,mediaType:f?.mediaType}));
    const totals=validateBatch(files),manifest=canonical(files),time=now();
    const prior=()=>one('SELECT * FROM b11d2_groups WHERE uploader=? AND command_ref=?',actor,command);
    const replay=r=>{if(r.case_ref!==caseRef||r.event_ref!==eventRef||r.purpose!==purpose||r.manifest_json!==manifest)fail('EVIDENCE_REPLAY_MISMATCH');return {reference:r.reference,expires:r.expires_at};};
    const old=await prior();if(old)return replay(old);
    await q(`INSERT OR IGNORE INTO b11d2_groups SELECT ?,c.case_reference,?,?,?,?,
    json_extract(c.record_json,'$.version'),json_extract(c.record_json,'$.data.assignedOwnerReference'),?,?,?,?,?, ?,?
    FROM private_support_cases c WHERE c.case_reference=?`,
      'b11d2_'+randomUUID(),eventRef,actor,command,purpose,a.binding_version,a.grant_version,manifest,totals.files,totals.bytes,time,new Date(Date.parse(time)+600000).toISOString(),caseRef).run();
    const saved=await prior();if(!saved)fail('EVIDENCE_RESERVATION_DENIED');return replay(saved);
  }
  async function checkDisposition(group){
    if(await one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='b11c_jobs'")&&await one("SELECT 1 FROM b11c_jobs j JOIN b11c_job_events e ON e.job_ref=j.reference AND e.action='REMOVAL_AUTHORIZED' WHERE j.purpose='disposition' AND j.scope_ref=?",group))fail('SUCCESSOR_DISPOSITION_EXISTS');
  }
  async function find(actor,group,slot,operation){
    key(group,slot,'original');
    const r=await one('SELECT * FROM b11d2_groups WHERE reference=?',group);
    if(!r||slot>=r.file_count)fail('EVIDENCE_ACCESS_DENIED');
    const a=await auth(actor,r.case_ref,operation);await checkDisposition(group);
    return {r,a,file:JSON.parse(r.manifest_json)[slot],group,slot,actor,operation};
  }
  async function current(c){
    const {r,actor,operation}=c;await checkDisposition(c.group);
    const a=await auth(actor,r.case_ref,operation),u=await auth(r.uploader,r.case_ref,'upload');
    const row=await one("SELECT state,json_extract(record_json,'$.version') version,json_extract(record_json,'$.data.assignedOwnerReference') owner FROM private_support_cases WHERE case_reference=?",r.case_ref);
    if(a.binding_version!==c.a.binding_version||a.grant_version!==c.a.grant_version||u.binding_version!==r.binding_version||u.grant_version!==r.grant_version||r.expires_at<=now()||!row||row.state==='CLOSED'||row.version!==r.case_version||row.owner!==r.case_owner)fail('EVIDENCE_AUTHORITY_CHANGED');
    if(operation==='upload'?actor!==r.uploader:actor===r.uploader)fail('EVIDENCE_ACCESS_DENIED');
  }
  const getEvent=(c,kind)=>one('SELECT * FROM b11d2_events WHERE group_ref=? AND slot=? AND kind=?',c.group,c.slot,kind);
  async function event(c,kind,preview=null){
    await beforeEvent({kind,group:c.group,slot:c.slot});
    await current(c);
    await q('INSERT OR IGNORE INTO b11d2_events(group_ref,slot,kind,actor_ref,binding_version,grant_version,original_digest,preview_digest,preview_size,occurred_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      c.group,c.slot,kind,c.actor,c.a.binding_version,c.a.grant_version,c.file.digest,preview?.digest??null,preview?.size??null,now()).run();
    const row=await getEvent(c,kind);
    if(!row||row.preview_digest!==(preview?.digest??null)||row.preview_size!==(preview?.size??null))fail('EVIDENCE_PREVIEW_MISMATCH');
    return row;
  }
  async function upload(actor,group,slot,input){
    const c=await find(actor,group,slot,'upload');await current(c);
    if(!Buffer.isBuffer(input)||input.length!==c.file.size)fail('EVIDENCE_SIZE');
    const bytes=Buffer.from(input);if(await sha256(bytes)!==c.file.digest)fail('EVIDENCE_INTEGRITY');
    await current(c);await put(bucket,key(group,slot,'original'),bytes,c.file.digest);
    await event(c,'ORIGINAL_STORED');return {state:'QUARANTINED',digest:c.file.digest};
  }
  async function processAttachment(actor,group,slot){
    const c=await find(actor,group,slot,'inspect');await current(c);
    if(!await getEvent(c,'ORIGINAL_STORED'))fail('EVIDENCE_QUARANTINED');
    if(await getEvent(c,'INSPECTION_REJECTED'))fail('EVIDENCE_QUARANTINED');
    const bytes=await verified(bucket,key(group,slot,'original'),c.file.size,c.file.digest,limits.bytesPerFile);
    const reserved=await getEvent(c,'PREVIEW_RESERVED');
    // Recover a completed conditional write without rerunning decoding.
    if(reserved&&await bucket.head(key(group,slot,'preview'))){
      const preview=await verified(bucket,key(group,slot,'preview'),reserved.preview_size,reserved.preview_digest,limits.previewBytes);
      await inspectPng(preview);await event(c,'PREVIEW_STORED',{digest:reserved.preview_digest,size:reserved.preview_size});
      return {state:'SYNTHETIC_PREVIEW_READY',admission:false};
    }
    const result=await processor.process(c.file,bytes);
    if(result.digest!==c.file.digest||result.admission!==false)fail('EVIDENCE_INSPECTION_PENDING');
    if(result.state!=='QUARANTINE_PREVIEW_CANDIDATE'){
      const kind={QUARANTINE_PDF_PENDING:'PDF_PENDING',QUARANTINE_INSPECTION_PENDING:'INSPECTION_PENDING',QUARANTINE_REJECTED:'INSPECTION_REJECTED'}[result.state];
      if(!kind)fail('EVIDENCE_INSPECTION_PENDING');await event(c,kind);return {state:result.state,admission:false};
    }
    const p=result.preview;
    if(!Buffer.isBuffer(p?.bytes)||p.bytes.length>limits.previewBytes||p.digest!==await sha256(p.bytes)||p.mediaType!=='image/png')fail('EVIDENCE_PREVIEW_MISMATCH');
    await inspectPng(p.bytes);const meta={digest:p.digest,size:p.bytes.length};
    await event(c,'PREVIEW_RESERVED',meta);await current(c);
    await put(bucket,key(group,slot,'preview'),p.bytes,p.digest);await event(c,'PREVIEW_STORED',meta);
    return {state:'SYNTHETIC_PREVIEW_READY',admission:false};
  }
  async function preview(actor,group,slot,{candidate=false}={}){
    const c=await find(actor,group,slot,'download');
    const grant=()=>one(`SELECT p.version,b.version binding_version,g.version grant_version FROM b11d2_preview_grants p
      JOIN staff_bindings b USING(staff_ref) JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=p.case_ref AND g.operation='download'
      CROSS JOIN b11d2_workspace w CROSS JOIN staff_workspace_guard s
      WHERE p.staff_ref=? AND p.case_ref=? AND p.active=1 AND b.state='ACTIVE' AND b.verification='VERIFIED'
      AND b.principal_type='human' AND g.active=1 AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND s.purpose='LOCAL_SYNTHETIC'`,actor,c.r.case_ref);
    const initial=await grant();if(!initial||initial.binding_version!==c.a.binding_version||initial.grant_version!==c.a.grant_version)fail('EVIDENCE_ACCESS_DENIED');
    const successor=await one("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='b11d2_review_decisions'");
    async function checkReview(){
      if(!successor){if(candidate)fail('EVIDENCE_REVIEW_DENIED');return;}
      const d=await one('SELECT decision FROM b11d2_review_decisions WHERE group_ref=? AND slot=?',group,slot);
      if(candidate){
        if(actor===c.r.uploader||d?.decision==='REJECTED')fail('EVIDENCE_REVIEW_DENIED');
        await auth(actor,c.r.case_ref,'inspect');
      }else if(d?.decision!=='APPROVED_SYNTHETIC')fail('EVIDENCE_QUARANTINED');
    }
    await checkReview();
    const p=await getEvent(c,'PREVIEW_STORED');
    if(!p||!await getEvent(c,'ORIGINAL_STORED')||await getEvent(c,'INSPECTION_REJECTED'))fail('EVIDENCE_QUARANTINED');
    await verified(bucket,key(group,slot,'original'),c.file.size,c.file.digest,limits.bytesPerFile);
    const bytes=await verified(bucket,key(group,slot,'preview'),p.preview_size,p.preview_digest,limits.previewBytes);
    await inspectPng(bytes);
    await checkReview();await checkDisposition(group);
    const currentGrant=await grant();
    if(!currentGrant||canonical(currentGrant)!==canonical(initial)||await getEvent(c,'INSPECTION_REJECTED'))fail('EVIDENCE_ACCESS_DENIED');
    return new Response(bytes,{headers:{'Content-Type':'image/png','Content-Disposition':'attachment; filename="synthetic-preview.png"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
  }
  // Internal recovery planning only. No export artifact or destructive action.
  async function dependencies(actor,group){
    const r=await one('SELECT * FROM b11d2_groups WHERE reference=?',group);if(!r)fail('EVIDENCE_ACCESS_DENIED');
    await auth(actor,r.case_ref,'metadata');
    const result=[];
    for(const [slot,file] of JSON.parse(r.manifest_json).entries()){
      const history=await many('SELECT kind,preview_digest,preview_size FROM b11d2_events WHERE group_ref=? AND slot=? ORDER BY id',group,slot);
      result.push({slot,original:{digest:file.digest,size:file.size,recorded:history.some(e=>e.kind==='ORIGINAL_STORED')},preview:history.find(e=>e.kind==='PREVIEW_RESERVED')?{digest:history.find(e=>e.kind==='PREVIEW_RESERVED').preview_digest,size:history.find(e=>e.kind==='PREVIEW_RESERVED').preview_size,recorded:history.some(e=>e.kind==='PREVIEW_STORED')}:null});
    }
    await auth(actor,r.case_ref,'metadata');return {group,retention:'PRESERVE_ALL_PENDING_SUCCESSOR_POLICY',exportable:false,dependencies:result};
  }
  return {reserve,upload,process:processAttachment,preview,dependencies};
}
