// B11D5A: bounded synthetic preservation bundle. Not an activation or restore authority.
import {randomUUID} from 'node:crypto';
import {mkdir,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {canonical,digest,fail,hashDocument,sealArchive,openArchive,decodeBase64,archiveLimit,hexDigest} from './archive-format.mjs';
import {readBounded,publish} from './archive-custody.mjs';
import {readSuccessorSnapshotRows,projectSuccessorBackup,restrictionState,successorBackupPolicyDigest,customerSuccessorBackupPolicyDigest} from './archive-snapshot.mjs';
import {customerDependencies,customerRestrictionState,customerPendingClaims} from './customer-evidence-successor.mjs';
import {validateBatch,limits} from './evidence-processor.mjs';
import {inspectPng} from './evidence-image.mjs';
import {dispositionHistory,completedSuccessorKeys,replacementHistory} from './successor-disposition.mjs';
const mode='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS';
const format='RHINO-SUCCESSOR-PRESERVATION-1';
const schemaRevision='EPIC-L-D1-0001-0017';
const profile=customerEvidence=>customerEvidence?{format:'RHINO-SUCCESSOR-PRESERVATION-2',schemaRevision:'EPIC-L-D1-0001-0022',policyDigest:customerSuccessorBackupPolicyDigest}:{format,schemaRevision,policyDigest:successorBackupPolicyDigest};
const manifestFields=['archiveRef','purpose','format','schemaRevision','policyDigest','source','createdAt','requester','approvedBy','sourceDigest','recordsDigest','restrictionsDigest','resourcesDigest','membersDigest','unresolved','restoreEnabled'];
const totalLimit=80*1024*1024,wireLimit=Math.ceil(archiveLimit*4/3)+8192;
const equal=(a,b)=>canonical(a)===canonical(b);
const idPattern=/^b11c_job_[a-f0-9-]{36}$/;
const filePattern=/^part_[a-f0-9-]{36}$/;
const exact=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&equal(Object.keys(obj).sort(),[...fields].sort());
const guard=()=>{if(process.env.NODE_ENV==='production')fail('ARCHIVE_INACTIVE');};
async function index(bucket){
 const page=await bucket.list({limit:101});
 if(page.truncated||page.objects.length>100)fail('ARCHIVE_OBJECT_LIMIT');
 return Object.fromEntries(page.objects.map(o=>[o.key,{size:o.size,etag:o.etag,version:o.version}]));
}
export function preservationRestrictions(rows){const history=dispositionHistory(rows),replacements=replacementHistory(rows);return {...restrictionState(rows),previewGrants:rows.b11d2_preview_grants,reviewDecisions:rows.b11d2_review_decisions,...(rows.b11f4_groups?{customerEvidence:customerRestrictionState(rows)}:{}),...(history.length?{successorDispositions:history}:{}),...(replacements.length?{successorReplacements:replacements}:{})};}
function unresolvedState(rows,members,restrictions){return {missing:members.filter(m=>m.state==='MISSING').length,unconfirmed:members.filter(m=>m.state==='UNCONFIRMED_PRESERVED').length,pendingClaims:rows.b11d2_inspection_claims.filter(q=>!rows.b11d2_inspection_results.some(s=>s.claim_ref===q.reference)).length+customerPendingClaims(rows),pendingDispositions:restrictions.pending.length+(restrictions.successorDispositions??[]).filter(h=>h.state==='PENDING').length,inFlight:rows.intake_receipts.filter(r=>['RECEIVED','PROCESSING','RETRY_REQUIRED'].includes(r.state)).length+rows.notification_ledger.filter(r=>r.state==='DELIVERY_ATTEMPTED').length};}
function dependencies(rows){
 const result=[];
 const completed=new Set(rows.b11c_job_events.filter(e=>e.action==='DISPOSITION_COMPLETED').map(e=>e.job_ref));
 const disposed=new Set(rows.b11c_removal_claims.filter(e=>completed.has(e.job_ref)).map(e=>e.evidence_ref));
 function add(key,size,digest,confirmed,removed=false,preview=false){
  if(result.some(o=>o.key===key)||!Number.isSafeInteger(size)||size<1||size>(preview?limits.previewBytes:limits.bytesPerFile)||!hexDigest(digest))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  result.push({key,size,digest,confirmed,removed,preview});
 }
 for(const r of rows.b11_evidence_reservations){
  if(!/^b11obj_[a-f0-9-]{36}$/.test(r.storage_ref))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  const event=rows.private_events.find(e=>e.event_id===r.event_ref);
  const revision=rows.b11_evidence_revisions.find(v=>v.reference===r.reference);
  if(!event||event.domain_reference!==r.case_ref||revision?.replaces&&!rows.b11_evidence_revisions.some(v=>v.reference===revision.replaces&&v.root_ref===revision.root_ref&&v.revision===revision.revision-1))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  add('custody/'+r.storage_ref,r.size_bytes,r.digest,rows.b11_evidence_events.some(v=>v.evidence_ref===r.reference&&['STORED','RECONCILED','ADMITTED'].includes(v.kind)),disposed.has(r.reference));
 }
 for(const g of rows.b11d2_groups){
  if(!/^b11d2_[a-f0-9-]{36}$/.test(g.reference))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  const files=JSON.parse(g.manifest_json),totals=validateBatch(files);
  if(totals.files!==g.file_count||totals.bytes!==g.total_bytes||!rows.private_events.some(e=>e.event_id===g.event_ref&&e.domain_reference===g.case_ref))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  for(const [slot,f] of files.entries()){
   const events=rows.b11d2_events.filter(e=>e.group_ref===g.reference&&e.slot===slot);
   if(events.some(e=>e.original_digest!==f.digest))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   const claims=rows.b11d2_inspection_claims.filter(q=>q.group_ref===g.reference&&q.slot===slot);
   if(claims.some(q=>q.original_digest!==f.digest))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   const candidates=rows.b11d2_inspection_results.filter(s=>s.status==='CANDIDATE'&&claims.some(q=>q.reference===s.claim_ref));
   if(candidates.length>1)fail('ARCHIVE_OBJECT_DEPENDENCIES');
   const p=candidates[0],reserved=events.find(e=>e.kind==='PREVIEW_RESERVED'),stored=events.find(e=>e.kind==='PREVIEW_STORED');
   if((reserved||stored)&&(!p||[reserved,stored].filter(Boolean).some(e=>e.preview_digest!==p.preview_digest||e.preview_size!==p.preview_size)))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   const d=rows.b11d2_review_decisions.find(d=>d.group_ref===g.reference&&d.slot===slot);
   if(d&&(!p||!stored||d.claim_ref!==p.claim_ref||d.preview_digest!==p.preview_digest))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   const base='b11d2/'+g.reference+'/'+slot+'/';
   add(base+'original',f.size,f.digest,events.some(e=>e.kind==='ORIGINAL_STORED'));
   if(p)add(base+'preview',p.preview_size,p.preview_digest,!!stored,false,true);
  }
 }
 for(const m of customerDependencies(rows))add(m.key,m.size,m.digest,m.confirmed,false,m.preview);
 const removed=completedSuccessorKeys(dispositionHistory(rows),result);
 for(const item of result)if(removed.has(item.key))item.removed=true;
 return result.sort((a,b)=>a.key.localeCompare(b.key,'en'));
}
async function verified(bucket,item){
 const o=await bucket.get(item.key);
 if(!o?.body||o.size!==item.size){await o?.body?.cancel();fail('ARCHIVE_OBJECT_INTEGRITY');}
 const reader=o.body.getReader(),bytes=Buffer.alloc(item.size);let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>bytes.length)fail('ARCHIVE_OBJECT_INTEGRITY');bytes.set(value,n);n+=value.length;}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 if(n!==item.size||digest(bytes)!==item.digest)fail('ARCHIVE_OBJECT_INTEGRITY');
 if(item.preview)await inspectPng(bytes);
 return bytes;
}
async function authority(db,id,actor,now){
 const job=await db.prepare("SELECT * FROM b11c_jobs WHERE reference=? AND purpose='backup' AND scope_ref='disaster_recovery_backup' AND requester=? AND expires_at>?").bind(id,actor,now).first();
 const approval=await db.prepare("SELECT * FROM b11c_job_events WHERE job_ref=? AND action='APPROVED'").bind(id).first();
 if(!job||!approval||approval.actor===actor)fail('INDEPENDENT_APPROVAL_REQUIRED');
 const grant=async(a,op)=>db.prepare(`SELECT b.version binding_version,g.version grant_version,g.scope_ref FROM b11c_grants g JOIN staff_bindings b USING(staff_ref)
 CROSS JOIN staff_workspace_guard s CROSS JOIN b11c_workspace w CROSS JOIN b11d2_workspace x
 WHERE g.staff_ref=? AND g.operation=? AND g.scope_ref='disaster_recovery_backup' AND g.expires_at>? AND g.active=1
 AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human'
 AND s.purpose='LOCAL_SYNTHETIC' AND w.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND x.purpose=?`).bind(a,op,now,mode).first();
 const creator=await grant(actor,'CREATE'),approver=await grant(approval.actor,'APPROVE');
 if(!creator||!approver||approver.binding_version!==approval.binding_version||approver.grant_version!==approval.grant_version||approver.scope_ref!==approval.grant_scope)fail('ARCHIVE_ACCESS_DENIED');
 return {creator,approver,approvedBy:approval.actor,approvedAt:approval.occurred_at};
}
export async function captureSuccessorBundle(source,{directory,id,actor,now=()=>new Date().toISOString(),check=async()=>{}}){
 guard();if(directory!==join(source.dir,'successor-preservation'))fail('ARCHIVE_INACTIVE');if(!idPattern.test(id))fail('ARCHIVE_REFERENCE');
 const {db,bucket,keys}=source,customerEvidence=source.customerEvidence===true;
 const allowed=await authority(db,id,actor,now());
 const rows=await readSuccessorSnapshotRows(db,{customerEvidence}),objects=await index(bucket),resources=await source.readResources();
 source.validateResources(resources);
 const deps=dependencies(rows),known=new Set(deps.map(d=>d.key));
 if(deps.length>100)fail('ARCHIVE_OBJECT_LIMIT');
 if(Object.keys(objects).some(k=>!known.has(k)))fail('ARCHIVE_UNKNOWN_OBJECT');
 if(deps.reduce((n,d)=>n+(objects[d.key]?.size??0),0)>totalLimit)fail('ARCHIVE_OBJECT_LIMIT');
 // A fresh private directory; publish manifest last. Incomplete writes have no manifest.
 const target=join(directory,id);
 await mkdir(target,{recursive:false,mode:0o700});
 const members=[];
 for(const d of deps){
  if(d.removed&&objects[d.key])fail('ARCHIVE_DISPOSITION_CONFLICT');
  const state=d.removed?'DISPOSED':!objects[d.key]?'MISSING':d.confirmed?'VERIFIED':'UNCONFIRMED_PRESERVED';
  if(!objects[d.key]){members.push({...d,state,part:null,cipherDigest:null});continue;}
  const bytes=await verified(bucket,d),part='part_'+randomUUID();
  try{
   const ciphertext=sealArchive({manifest:{archiveRef:part,purpose:'backup'},bundle:id,key:d.key,digest:d.digest,size:d.size,bytes:bytes.toString('base64')},keys.seal);
   await publish(target,part+'.rha',ciphertext);
   members.push({...d,state,part,cipherDigest:digest(ciphertext)});
  }finally{bytes.fill(0);}
 }
 await check('before-manifest');
 if(!equal(await readSuccessorSnapshotRows(db,{customerEvidence}),rows)||!equal(await index(bucket),objects)||!equal(await source.readResources(),resources)||!equal(await authority(db,id,actor,now()),allowed))fail('ARCHIVE_SNAPSHOT_CHANGED');
 const sets=projectSuccessorBackup(rows,{customerEvidence});
 const restrictions=preservationRestrictions(rows);
 const unresolved=unresolvedState(rows,members,restrictions);
 const document={manifest:{archiveRef:id,purpose:'backup',...profile(customerEvidence),source:rows.b11c_workspace[0].source_ref,createdAt:now(),requester:actor,approvedBy:allowed.approvedBy,sourceDigest:hashDocument(rows),recordsDigest:hashDocument(sets),restrictionsDigest:hashDocument(restrictions),resourcesDigest:hashDocument(resources),membersDigest:hashDocument(members),unresolved,restoreEnabled:false},sets,resources,restrictions,members};
 const ciphertext=sealArchive(document,keys.seal);
 await publish(target,'manifest.rha',ciphertext);
 return {id,digest:digest(ciphertext),members:members.length,bytes:members.reduce((n,m)=>n+(m.part?m.size:0),0),unresolved,restoreEnabled:false};
}
// Custody-side integrity validation. No plaintext export or recovery API.
export async function verifySuccessorBundle(source,{directory,id,actor,expectedDigest,now=()=>new Date().toISOString()}){
 guard();if(directory!==join(source.dir,'successor-preservation'))fail('ARCHIVE_INACTIVE');if(!idPattern.test(id)||!hexDigest(expectedDigest))fail('ARCHIVE_REFERENCE');
 const q=()=>source.db.prepare(`SELECT b.version binding_version,g.version grant_version,w.source_ref FROM b11c_grants g JOIN staff_bindings b USING(staff_ref) CROSS JOIN b11c_workspace w CROSS JOIN b11d2_workspace x CROSS JOIN staff_workspace_guard s WHERE g.staff_ref=? AND g.operation='CUSTODY' AND g.scope_ref='disaster_recovery_backup' AND g.active=1 AND g.expires_at>? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND w.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND x.purpose=? AND s.purpose='LOCAL_SYNTHETIC'`).bind(actor,now(),mode).first();
 const initial=await q();if(!initial)fail('ARCHIVE_ACCESS_DENIED');
 const {document:d,bytes}=await readVerifiedSuccessorBundle({directory,id,expectedDigest,keys:source.keys,sourceIdentity:initial.source_ref,validateResources:source.validateResources,customerEvidence:source.customerEvidence===true});
 if(!equal(initial,await q()))fail('ARCHIVE_ACCESS_DENIED');
 return {id,members:d.members.length,bytes,unresolved:d.manifest.unresolved,restoreEnabled:false};
}

// Private recovery process only. The caller must verify a signed recovery order first.
export async function readVerifiedSuccessorBundle({directory,id,expectedDigest,keys,sourceIdentity,validateResources,onMember,customerEvidence=false}){
 guard();if(!idPattern.test(id)||!hexDigest(expectedDigest))fail('ARCHIVE_REFERENCE');
 const target=join(directory,id),cipher=await readBounded(join(target,'manifest.rha'),wireLimit);
 if(digest(cipher)!==expectedDigest)fail('ARCHIVE_CUSTODY_INTEGRITY');
 const {document:d}=openArchive(cipher,keys.open),m=d.manifest;
 if(!exact(d,['manifest','sets','resources','restrictions','members'])||!exact(m,manifestFields)||m.schemaRevision!==profile(customerEvidence).schemaRevision||m.policyDigest!==profile(customerEvidence).policyDigest||!hexDigest(m.sourceDigest)||!Number.isFinite(Date.parse(m.createdAt))||m.format!==profile(customerEvidence).format||m.archiveRef!==id||m.purpose!=='backup'||m.source!==sourceIdentity||m.restoreEnabled!==false||m.requester===m.approvedBy||m.recordsDigest!==hashDocument(d.sets)||m.restrictionsDigest!==hashDocument(d.restrictions)||m.resourcesDigest!==hashDocument(d.resources)||m.membersDigest!==hashDocument(d.members))fail('ARCHIVE_MANIFEST');
 validateResources(d.resources);
 if(!Array.isArray(d.sets)||!Array.isArray(d.members)||d.members.length>100)fail('ARCHIVE_MANIFEST');
 const rows=Object.fromEntries(d.sets.map(s=>[s.name,s.records]));
 if(!equal(projectSuccessorBackup(rows,{customerEvidence}),d.sets))fail('ARCHIVE_RECORD_SETS');
 if(!Number.isSafeInteger(d.restrictions?.epoch)||d.restrictions.epoch<0||!equal(preservationRestrictions({...rows,b11c_workspace:[{epoch:d.restrictions.epoch}]}),d.restrictions)||!equal(unresolvedState(rows,d.members,d.restrictions),m.unresolved))fail('ARCHIVE_RESTRICTIONS_INCOMPLETE');
 const expected=dependencies(rows);
 if(expected.length>100)fail('ARCHIVE_OBJECT_LIMIT');
 if(!Array.isArray(d.members)||d.members.length!==expected.length)fail('ARCHIVE_OBJECT_COMPLETENESS');
 const files=new Set(['manifest.rha']);let bytes=0;
 for(const [i,member] of d.members.entries()){
  const e=expected[i];
  if(!exact(member,[...Object.keys(e),'state','part','cipherDigest'])||!equal(Object.fromEntries(Object.keys(e).map(k=>[k,member[k]])),e))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  if(member.state==='DISPOSED'||member.state==='MISSING'){
   if(member.part!==null||member.cipherDigest!==null||(member.state==='DISPOSED')!==e.removed)fail('ARCHIVE_OBJECT_DEPENDENCIES');
   continue;
  }
  if(e.removed||member.state!==(e.confirmed?'VERIFIED':'UNCONFIRMED_PRESERVED')||!filePattern.test(member.part)||files.has(member.part+'.rha')||!hexDigest(member.cipherDigest))fail('ARCHIVE_OBJECT_DEPENDENCIES');
  files.add(member.part+'.rha');
  bytes+=member.size;if(bytes>totalLimit)fail('ARCHIVE_OBJECT_LIMIT');
  const encrypted=await readBounded(join(target,member.part+'.rha'),wireLimit);
  if(digest(encrypted)!==member.cipherDigest)fail('ARCHIVE_CUSTODY_INTEGRITY');
  const item=openArchive(encrypted,keys.open).document;
  if(!exact(item,['manifest','bundle','key','digest','size','bytes'])||item.manifest.archiveRef!==member.part||item.bundle!==id||item.key!==member.key||item.digest!==member.digest||item.size!==member.size)fail('ARCHIVE_OBJECT_DEPENDENCIES');
  const raw=decodeBase64(item.bytes,member.size,member.size);
  try{if(digest(raw)!==member.digest)fail('ARCHIVE_OBJECT_INTEGRITY');if(member.preview)await inspectPng(raw);await onMember?.(member,raw);}finally{raw.fill(0);}
 }
 if(!equal((await readdir(target)).sort(),[...files].sort()))fail('ARCHIVE_OBJECT_COMPLETENESS');

 return {document:d,bytes};
}
