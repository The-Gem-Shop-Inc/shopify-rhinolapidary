// Explicitly opt-in local synthetic disposition. No production retention authority.
import {randomUUID} from 'node:crypto';
import {canonical,fail} from './archive-format.mjs';
import {sha256} from './evidence-image.mjs';
const policy='B11D5C-DISPOSABLE-GROUP-1',kind='SUCCESSOR_DISPOSITION_V1';
const equal=(a,b)=>canonical(a)===canonical(b);
const pattern=/^b11d2_[a-f0-9-]{36}$/;
const jobPattern=/^b11c_job_[a-f0-9-]{36}$/;
export function dispositionHistory(rows){
 const jobs=rows.b11c_jobs.filter(j=>j.purpose==='disposition'&&pattern.test(j.scope_ref));
 return jobs.map(job=>{
  const events=rows.b11c_job_events.filter(e=>e.job_ref===job.reference);
  const p=events.find(e=>e.action==='PREPARED');
  if(!p)fail('SUCCESSOR_DISPOSITION_SCOPE');
  const detail=JSON.parse(p.details_json);
  if(detail.kind!==kind||detail.policy!==policy||detail.group!==job.scope_ref||events.some(e=>e.details_json!==p.details_json))fail('SUCCESSOR_DISPOSITION_SCOPE');
  const has=action=>events.some(e=>e.action===action);
  if(has('DISPOSITION_COMPLETED')&&(!has('APPROVED')||!has('REMOVAL_AUTHORIZED')||!has('REMOVAL_ATTEMPTED')||!has('ABSENCE_VERIFIED')))fail('SUCCESSOR_DISPOSITION_SEQUENCE');
  return {job,events,detail,state:has('DISPOSITION_COMPLETED')?'COMPLETED':has('REMOVAL_AUTHORIZED')?'PENDING':'PROPOSED'};
 }).sort((a,b)=>a.job.reference.localeCompare(b.job.reference,'en'));
}
export function completedSuccessorKeys(history,expected){
 const keys=new Set();
 for(const h of history.filter(h=>h.state==='COMPLETED')){
  const members=expected.filter(m=>m.key.startsWith('b11d2/'+h.detail.group+'/'));
  if(!members.length)continue; // group was created after this archive
  const actual=members.map(({key,size,digest})=>({key,size,digest})).sort((a,b)=>a.key.localeCompare(b.key,'en'));
  if(!equal(actual,h.detail.members)||actual.some(m=>keys.has(m.key)))fail('SUCCESSOR_DISPOSITION_SCOPE');
  for(const m of actual)keys.add(m.key);
 }
 return keys;
}
export function createSuccessorDisposition(source,recovery,{now=()=>new Date().toISOString(),hook=async()=>{}}={}){
 if(process.env.NODE_ENV==='production'||!recovery?.change)fail('ARCHIVE_INACTIVE');
 const {db,bucket}=source,q=(s,...a)=>db.prepare(s).bind(...a),one=(s,...a)=>q(s,...a).first();
 const event=(id,action)=>one('SELECT * FROM b11c_job_events WHERE job_ref=? AND action=?',id,action);
 async function authority(actor,op,group){
  const a=await one(`SELECT b.version binding_version,g.version grant_version,g.scope_ref FROM b11c_grants g JOIN staff_bindings b USING(staff_ref)
 CROSS JOIN b11d2_workspace w CROSS JOIN b11c_workspace x CROSS JOIN staff_workspace_guard s
 WHERE g.staff_ref=? AND g.operation=? AND g.scope_ref=? AND g.active=1 AND g.expires_at>? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND w.purpose='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS' AND x.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND s.purpose='LOCAL_SYNTHETIC'`,actor,op,group,now());
  if(!a)fail('ARCHIVE_ACCESS_DENIED');return a;
 }
 async function eligible(group){
  if(!pattern.test(group)||!await one("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='b11d5c_disposition_guard'"))fail('ARCHIVE_INACTIVE');
  const r=await one(`SELECT r.*,c.customer_reference FROM b11d2_groups r JOIN private_support_cases c ON c.case_reference=r.case_ref
 WHERE r.reference=? AND r.purpose<>'SAFETY' AND r.expires_at<=? AND c.state='CLOSED' AND c.safety_disposition NOT IN ('SAFETY_HOLD','SAFETY_REVIEW_REQUIRED')
 AND NOT EXISTS(SELECT 1 FROM b11_holds h WHERE h.subject_ref=c.customer_reference AND (h.case_ref IS NULL OR h.case_ref=c.case_reference) AND NOT EXISTS(SELECT 1 FROM b11_hold_releases x WHERE x.hold_ref=h.reference))
 AND NOT EXISTS(SELECT 1 FROM b11_requests p WHERE p.subject_ref=c.customer_reference AND p.state NOT IN ('RECORDED','REJECTED'))`,group,now());
  if(!r)fail('SUCCESSOR_PRESERVATION_REQUIRED');
  const members=[];
  for(const [slot,file] of JSON.parse(r.manifest_json).entries()){
   const prefix='b11d2/'+group+'/'+slot+'/';
   if(!await one("SELECT 1 FROM b11d2_events WHERE group_ref=? AND slot=? AND kind='ORIGINAL_STORED'",group,slot))fail('SUCCESSOR_CUSTODY_UNRESOLVED');
   if(await one('SELECT 1 FROM b11d2_inspection_claims q LEFT JOIN b11d2_inspection_results s ON s.claim_ref=q.reference WHERE q.group_ref=? AND q.slot=? AND s.claim_ref IS NULL',group,slot))fail('SUCCESSOR_CUSTODY_UNRESOLVED');
   members.push({key:prefix+'original',size:file.size,digest:file.digest});
   const p=await one("SELECT preview_size,preview_digest FROM b11d2_events WHERE group_ref=? AND slot=? AND kind='PREVIEW_RESERVED'",group,slot);
   const c=await one("SELECT preview_size,preview_digest FROM b11d2_events WHERE group_ref=? AND slot=? AND kind='PREVIEW_STORED'",group,slot);
   const candidate=await one("SELECT s.preview_digest FROM b11d2_inspection_claims q JOIN b11d2_inspection_results s ON s.claim_ref=q.reference WHERE q.group_ref=? AND q.slot=? AND s.status='CANDIDATE'",group,slot);
   if(!equal(p,c)||!!candidate!==!!c)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
   if(c)members.push({key:prefix+'preview',size:c.preview_size,digest:c.preview_digest});
  }
  return {kind,policy,group,caseRef:r.case_ref,members:members.sort((a,b)=>a.key.localeCompare(b.key,'en'))};
 }
 async function verifyPresent(detail,{partial=false}={}){
  const listed=await bucket.list({prefix:'b11d2/'+detail.group+'/',limit:11});
  if(listed.truncated||listed.objects.some(o=>!detail.members.some(m=>m.key===o.key))||!partial&&listed.objects.length!==detail.members.length)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
  for(const m of detail.members){
   const o=await bucket.get(m.key);if(!o&&partial&&!listed.objects.some(x=>x.key===m.key))continue;
   if(!o||o.size!==m.size||await sha256(Buffer.from(await o.arrayBuffer()))!==m.digest)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
  }
 }
 const statement=(id,actor,op,action,a,detail)=>q('INSERT INTO b11c_job_events VALUES(?,?,?,?,?,?,?,?,?)',id,action,actor,op,a.scope_ref,a.binding_version,a.grant_version,now(),canonical(detail));
 async function job(id){
  if(!jobPattern.test(id))fail('ARCHIVE_REFERENCE');
  const j=await one("SELECT * FROM b11c_jobs WHERE reference=? AND purpose='disposition'",id),p=await event(id,'PREPARED');
  if(!j||!p||j.expires_at<=now())fail('ARCHIVE_ACCESS_DENIED');
  const detail=JSON.parse(p.details_json);
  if(!equal(detail,await eligible(j.scope_ref)))fail('SUCCESSOR_DISPOSITION_SCOPE');
  return {j,detail,p};
 }
 async function approval(id,j,action='APPROVED'){
  const a=await event(id,action);
  if(!a||a.actor===j.requester)fail('INDEPENDENT_APPROVAL_REQUIRED');
  const g=await authority(a.actor,'DISPOSITION_APPROVE',j.scope_ref);
  if(g.binding_version!==a.binding_version||g.grant_version!==a.grant_version)fail('ARCHIVE_APPROVAL_CHANGED');
 }
 return {
  prepare:({actor,group})=>recovery.change(async()=>{
   const a=await authority(actor,'DISPOSITION',group),detail=await eligible(group);await verifyPresent(detail);
   const id='b11c_job_'+randomUUID(),time=now();
   await db.batch([q("INSERT INTO b11c_jobs VALUES(?,'disposition',?,?,?,?)",id,group,actor,time,new Date(Date.parse(time)+600000).toISOString()),statement(id,actor,'DISPOSITION','PREPARED',a,detail)]);
   return id;
  }),
  approve:({actor,id})=>recovery.change(async()=>{
   const {j,detail}=await job(id);if(j.requester===actor)fail('INDEPENDENT_APPROVAL_REQUIRED');
   const a=await authority(actor,'DISPOSITION_APPROVE',j.scope_ref);await verifyPresent(detail);
   await statement(id,actor,'DISPOSITION_APPROVE','APPROVED',a,detail).run();
  }),
  authorizeReconciliation:({actor,id})=>recovery.change(async()=>{
   const {j,detail}=await job(id);if(j.requester===actor)fail('INDEPENDENT_APPROVAL_REQUIRED');
   if(!await event(id,'REMOVAL_ATTEMPTED')||await event(id,'DISPOSITION_COMPLETED'))fail('SUCCESSOR_DISPOSITION_SEQUENCE');
   await approval(id,j);
   const a=await authority(actor,'DISPOSITION_APPROVE',j.scope_ref);await verifyPresent(detail,{partial:true});
   await statement(id,actor,'DISPOSITION_APPROVE','RESTRICTION_RECORDED',a,detail).run();
  }),
  reconcile:({actor,id})=>recovery.change(async()=>{
   const {j,detail,p}=await job(id);if(j.requester!==actor)fail('ARCHIVE_ACCESS_DENIED');
   if(!await event(id,'REMOVAL_ATTEMPTED')||await event(id,'DISPOSITION_COMPLETED'))fail('SUCCESSOR_DISPOSITION_SEQUENCE');
   const a=await authority(actor,'RECONCILE',j.scope_ref);
   const recheck=async()=>{
    const request=await authority(actor,'DISPOSITION',j.scope_ref);
    if(request.binding_version!==p.binding_version||request.grant_version!==p.grant_version||!equal(a,await authority(actor,'RECONCILE',j.scope_ref))||!equal(detail,await eligible(j.scope_ref)))fail('ARCHIVE_APPROVAL_CHANGED');
    await approval(id,j);await approval(id,j,'RESTRICTION_RECORDED');
   };
   await recheck();await verifyPresent(detail,{partial:true});
   for(const m of detail.members){
    await recheck();const o=await bucket.get(m.key);
    if(o){if(o.size!==m.size||await sha256(Buffer.from(await o.arrayBuffer()))!==m.digest)fail('SUCCESSOR_CUSTODY_UNRESOLVED');await recheck();await bucket.delete(m.key);}
    if(await bucket.head(m.key))fail('SUCCESSOR_CUSTODY_UNRESOLVED');
   }
   await recheck();
   const listed=await bucket.list({prefix:'b11d2/'+detail.group+'/',limit:1});if(listed.objects.length||listed.truncated)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
   await db.batch([statement(id,actor,'RECONCILE','ABSENCE_VERIFIED',a,detail),statement(id,actor,'RECONCILE','DISPOSITION_COMPLETED',a,detail)]);
   return {state:'COMPLETED',removed:detail.members.length,production:false};
  }),
  execute:({actor,id})=>recovery.change(async()=>{
   const {j,detail,p}=await job(id);if(j.requester!==actor)fail('ARCHIVE_ACCESS_DENIED');
   const a=await authority(actor,'EXECUTE',j.scope_ref),request=await authority(actor,'DISPOSITION',j.scope_ref);
   if(request.binding_version!==p.binding_version||request.grant_version!==p.grant_version)fail('ARCHIVE_APPROVAL_CHANGED');
   await approval(id,j);await verifyPresent(detail);
   await db.batch([statement(id,actor,'EXECUTE','REMOVAL_AUTHORIZED',a,detail),statement(id,actor,'EXECUTE','REMOVAL_ATTEMPTED',a,detail)]);
   // Unsettled witness intent protects detached recovery throughout deletion.
   const recheck=async()=>{if(!equal(a,await authority(actor,'EXECUTE',j.scope_ref))||!equal(request,await authority(actor,'DISPOSITION',j.scope_ref))||!equal(detail,await eligible(j.scope_ref)))fail('ARCHIVE_APPROVAL_CHANGED');await approval(id,j);};
   try{
    for(const m of detail.members){
     await hook('before-delete',m);await recheck();
     const o=await bucket.get(m.key);if(!o||o.size!==m.size||await sha256(Buffer.from(await o.arrayBuffer()))!==m.digest)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
     await recheck();await bucket.delete(m.key);if(await bucket.head(m.key))fail('SUCCESSOR_CUSTODY_UNRESOLVED');
     await hook('after-delete',m);
    }
    await recheck();
    const listed=await bucket.list({prefix:'b11d2/'+detail.group+'/',limit:1});if(listed.objects.length||listed.truncated)fail('SUCCESSOR_CUSTODY_UNRESOLVED');
    await db.batch([statement(id,actor,'EXECUTE','ABSENCE_VERIFIED',a,detail),statement(id,actor,'EXECUTE','DISPOSITION_COMPLETED',a,detail)]);
    return {state:'COMPLETED',removed:detail.members.length,production:false};
   }catch(e){try{await statement(id,actor,'EXECUTE','REMOVAL_UNCERTAIN',a,detail).run();}catch{}fail('SUCCESSOR_CUSTODY_RECONCILIATION_REQUIRED');}
  })
 };
}

// An immutable link is not a disposition; both original groups remain preserved.
const replacementType='B11D5C_SYNTHETIC_ATTACHMENT_REPLACEMENT';
const replacementReasons=new Set(['CORRECTED_SUBMISSION','SUPERSEDING_EVIDENCE']);
export function replacementHistory(rows){
 const events=rows.private_events.filter(e=>e.event_type===replacementType);
 const previous=new Set(),next=new Set();
 for(const e of events){
  const d=JSON.parse(e.details_json),p=rows.b11d2_groups.find(g=>g.reference===d.previous),n=rows.b11d2_groups.find(g=>g.reference===d.replacement);
  const c=rows.private_support_cases.find(c=>c.case_reference===e.domain_reference);
  if(!p||!n||!c||p.case_ref!==c.case_reference||n.case_ref!==p.case_ref||p.purpose!==n.purpose||p.created_at>=n.created_at||e.receipt_id!==c.receipt_id||!replacementReasons.has(d.reason)||previous.has(p.reference)||next.has(n.reference)||!rows.staff_bindings.some(b=>b.staff_ref===e.staff_actor_reference)||!['bindingVersion','grantVersion','caseVersion'].every(k=>Number.isInteger(d[k])&&d[k]>0))fail('SUCCESSOR_REPLACEMENT_SCOPE');
  previous.add(p.reference);next.add(n.reference);
 }
 return events.sort((a,b)=>a.event_id.localeCompare(b.event_id,'en'));
}
export function linkSuccessorReplacement(source,recovery,{actor,previous,replacement,reason,now=()=>new Date().toISOString()}){
 if(process.env.NODE_ENV==='production'||!recovery?.change||!pattern.test(previous)||!pattern.test(replacement)||!replacementReasons.has(reason))fail('SUCCESSOR_REPLACEMENT_SCOPE');
 return recovery.change(async()=>{
  const {db}=source,q=(s,...a)=>db.prepare(s).bind(...a);
  if(!await q("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='b11d5c_replacement_guard'").first())fail('ARCHIVE_INACTIVE');
  const a=await q(`SELECT c.case_reference,c.receipt_id,json_extract(c.record_json,'$.version') case_version,b.version binding_version,g.version grant_version FROM b11d2_groups r JOIN private_support_cases c ON c.case_reference=r.case_ref JOIN staff_bindings b ON b.staff_ref=? JOIN b11_evidence_grants g ON g.staff_ref=b.staff_ref AND g.case_ref=c.case_reference AND g.operation='replace' WHERE r.reference=? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND g.active=1`,actor,previous).first();
  if(!a)fail('ARCHIVE_ACCESS_DENIED');
  const id='b11d5c_replacement_'+randomUUID();
  await q('INSERT INTO private_events(event_id,receipt_id,domain_reference,event_type,occurred_at,details_json,staff_actor_reference) VALUES(?,?,?,?,?,?,?)',id,a.receipt_id,a.case_reference,replacementType,now(),canonical({previous,replacement,reason,bindingVersion:a.binding_version,grantVersion:a.grant_version,caseVersion:a.case_version}),actor).run();
  return {reference:id,previous,replacement,disposition:false};
 });
}
