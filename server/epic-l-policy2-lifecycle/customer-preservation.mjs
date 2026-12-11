// F4 evidence-specific encrypted preservation and inert validation restore.
// Existing application recovery and disposition protocols stay closed to this schema.
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {unstable_splitSqlQuery as splitSql} from 'wrangler';
import {archiveLimit,canonical,decodeBase64,digest,fail,hashDocument,hexDigest,openArchive,sealArchive} from './archive-format.mjs';
import {publish,readBounded} from './archive-custody.mjs';
import {validateBatch,limits} from './evidence-processor.mjs';
import {inspectPng} from './evidence-image.mjs';
import inventory from '../../data/epic-l-policy2-b11f4-lifecycle.json' with {type:'json'};
const equal=(a,b)=>canonical(a)===canonical(b),sort=a=>[...a].sort(),ordered=a=>a.toSorted((x,y)=>canonical(x).localeCompare(canonical(y),'en'));
const ident=n=>'"'+n+'"',maxRows=200,maxMembers=100,maxBytes=8*1024*1024;
const idPattern=/^f4preserve_[a-f0-9-]{36}$/;
const names=Object.keys(inventory.tables).sort();
const included=names.filter(n=>inventory.tables[n].strategy!=='EXCLUDE_AUTHORITY_OR_CONFIGURATION');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&equal(sort(Object.keys(o)),sort(keys));
const policyDigest=hashDocument(inventory);
function boundedRows(rows){if(!Array.isArray(rows)||rows.length>maxRows||Buffer.byteLength(canonical(rows))>1048576)fail('ARCHIVE_RECORD_LIMIT');return ordered(rows);}
function validateRecords(records){
 if(!exact(records,[...included,'targets']))fail('ARCHIVE_RECORD_SETS');
 for(const n of included){
  const r=boundedRows(records[n]);if(!equal(r,records[n])||r.some(x=>!exact(x,inventory.tables[n].fields)))fail('ARCHIVE_RECORD_DISCLOSURE');
 }
 if(!equal(boundedRows(records.targets),records.targets)||records.targets.some(t=>!exact(t,['group_ref','receipt_id','submission_kind','receipt_state','revoked','target_ref','target_version','target_state','safety_disposition'])||t.receipt_state!=='COMPLETED'||!['REGISTRATION','SUPPORT'].includes(t.submission_kind)))fail('ARCHIVE_OBJECT_DEPENDENCIES');
 if(records.b11f4_review_grants.some(g=>g.active!==0))fail('ARCHIVE_AUTHORITY_RESTORATION');
}
function dependencies(records){
 validateRecords(records);const members=[],groups=records.b11f4_groups,claims=records.b11f4_inspections,results=records.b11f4_inspection_results;
 const stored=records.b11f4_stored,previews=records.b11f4_preview_stored,decisions=records.b11f4_review_decisions;
 const slots=new Set(),claimRefs=new Set();
 for(const g of groups){
  if(!/^b11f4_[a-f0-9-]{36}$/.test(g.reference)||records.targets.filter(t=>t.group_ref===g.reference&&t.receipt_id===g.receipt_id&&t.target_ref===g.target_ref).length!==1)fail('ARCHIVE_OBJECT_DEPENDENCIES');
  const files=JSON.parse(g.manifest_json);validateBatch(files);
  for(const [slot,f] of files.entries()){
   const base='b11f4/'+g.reference+'/'+slot+'/',k=g.reference+':'+slot;
   if(slots.has(k))fail('ARCHIVE_OBJECT_DEPENDENCIES');slots.add(k);
   const s=stored.find(x=>x.group_ref===g.reference&&x.slot===slot);
   if(s&&s.digest!==f.digest)fail('ARCHIVE_OBJECT_DEPENDENCIES');
   members.push({key:base+'original',digest:f.digest,size:f.size,confirmed:!!s,preview:false});
   const c=claims.find(x=>x.group_ref===g.reference&&x.slot===slot);
   if(!c)continue;
   if(!s||c.original_digest!==f.digest||claimRefs.has(c.reference))fail('ARCHIVE_OBJECT_DEPENDENCIES');claimRefs.add(c.reference);
   const r=results.find(x=>x.claim_ref===c.reference),p=previews.find(x=>x.claim_ref===c.reference),d=decisions.find(x=>x.claim_ref===c.reference);
   if(r?.status==='CANDIDATE'){
    if(!hexDigest(r.preview_digest)||!Number.isInteger(r.preview_size)||r.preview_size<1||r.preview_size>limits.previewBytes||(p&&p.digest!==r.preview_digest)||(d&&(!p||d.digest!==p.digest||d.actor_ref===c.actor_ref)))fail('ARCHIVE_OBJECT_DEPENDENCIES');
    members.push({key:base+'preview',digest:r.preview_digest,size:r.preview_size,confirmed:!!p,preview:true});
   }else if(p||d)fail('ARCHIVE_OBJECT_DEPENDENCIES');
  }
 }
 if(records.targets.length!==groups.length||stored.some(s=>!slots.has(s.group_ref+':'+s.slot))||claims.some(c=>!claimRefs.has(c.reference))||[results,previews,decisions].some(rows=>rows.some(r=>!claimRefs.has(r.claim_ref)))||[records.b11f4_renewals,records.b11f4_review_grants].some(rows=>rows.some(r=>!groups.some(g=>g.reference===r.group_ref))))fail('ARCHIVE_OBJECT_DEPENDENCIES');
 if(members.length>maxMembers)fail('ARCHIVE_OBJECT_LIMIT');
 return members.sort((a,b)=>a.key.localeCompare(b.key,'en'));
}
function unresolved(records,members){return {missing:members.filter(m=>m.state==='MISSING').length,unconfirmed:members.filter(m=>m.state==='UNCONFIRMED_PRESERVED').length,pendingInspections:records.b11f4_inspections.filter(c=>!records.b11f4_inspection_results.some(r=>r.claim_ref===c.reference)).length};}
async function verified(bucket,m){
 const o=await bucket.get(m.key);if(!o?.body||o.size!==m.size){await o?.body?.cancel();fail('ARCHIVE_OBJECT_INTEGRITY');}
 const reader=o.body.getReader(),b=Buffer.alloc(m.size);let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>b.length)fail('ARCHIVE_OBJECT_INTEGRITY');b.set(value,n);n+=value.length;}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 if(n!==m.size||digest(b)!==m.digest)fail('ARCHIVE_OBJECT_INTEGRITY');if(m.preview)await inspectPng(b);return b;
}
export async function createCustomerPreservation(app,{directory,keys,environment,now=Date.now}={}){
 if(environment!==inventory.environment||process.env.NODE_ENV==='production'||!app.bucket||!keys?.seal||!keys?.open||!directory)fail('ARCHIVE_INACTIVE');
 const {db,bucket}=app,q=(s,...a)=>db.prepare(s).bind(...a),one=(s,...a)=>q(s,...a).first(),stamp=()=>new Date(now()).toISOString();
 if((await one('SELECT purpose FROM b11f4_workspace'))?.purpose!==environment||(await one('SELECT purpose FROM staff_workspace_guard'))?.purpose!=='LOCAL_SYNTHETIC')fail('ARCHIVE_INACTIVE');
 if(!await one("SELECT 1 FROM sqlite_schema WHERE name='b11f4_preservation_workspace'")){
  const sql=await readFile(new URL('../../migrations/epic-l-policy2-evidence-next/0022_synthetic_customer_preservation.sql',import.meta.url),'utf8');
  await db.batch([...splitSql(sql).map(s=>q(s)),q("INSERT INTO b11f4_preservation_workspace VALUES(1,?,'LOCAL_SYNTHETIC_CUSTOMER_PRESERVATION')",'f4source_'+randomUUID())]);
 }
 const source=await one('SELECT source_ref,purpose FROM b11f4_preservation_workspace');
 if(source?.purpose!=='LOCAL_SYNTHETIC_CUSTOMER_PRESERVATION')fail('ARCHIVE_INACTIVE');
 await mkdir(directory,{recursive:true,mode:0o700});
 async function authority(actor,operation){
  const a=await one("SELECT b.version binding_version,g.version grant_version FROM b11f4_preservation_grants g JOIN staff_bindings b USING(staff_ref) CROSS JOIN b11f4_workspace w CROSS JOIN staff_workspace_guard s WHERE g.staff_ref=? AND g.operation=? AND g.active=1 AND g.expires_at>? AND b.state='ACTIVE' AND b.verification='VERIFIED' AND b.principal_type='human' AND w.purpose=? AND s.purpose='LOCAL_SYNTHETIC'",actor,operation,stamp(),environment);
  if(!a)fail('ARCHIVE_ACCESS_DENIED');return a;
 }
 async function snapshot(){
  const ddl=(await q("SELECT name,type,CASE WHEN type='table' THEN (SELECT json_group_array(name) FROM pragma_table_xinfo(s.name)) ELSE '[]' END fields FROM sqlite_schema s WHERE name GLOB 'b11f4_*' AND type IN('table','view')").all()).results;
  if(!equal(sort(ddl.filter(x=>x.type==='table').map(x=>x.name)),names)||!equal(sort(ddl.filter(x=>x.type==='view').map(x=>x.name)),sort(inventory.views))||ddl.some(x=>x.type==='table'&&!equal(sort(JSON.parse(x.fields)),sort(inventory.tables[x.name].fields))))fail('ARCHIVE_SCHEMA_CHANGED');
  const targetQuery="SELECT g.reference group_ref,g.receipt_id,r.submission_kind,r.state receipt_state,CASE WHEN r.receipt_token_revoked_at IS NULL THEN 0 ELSE 1 END revoked,g.target_ref,CASE WHEN r.submission_kind='REGISTRATION' THEN json_extract(reg.record_json,'$.version') ELSE json_extract(c.record_json,'$.version') END target_version,CASE WHEN r.submission_kind='REGISTRATION' THEN json_extract(reg.record_json,'$.state') ELSE c.state END target_state,c.safety_disposition FROM b11f4_groups g JOIN intake_receipts r ON r.receipt_id=g.receipt_id LEFT JOIN private_registrations reg ON reg.registration_id=g.target_ref AND reg.receipt_id=r.receipt_id AND reg.customer_reference=r.customer_reference LEFT JOIN private_support_cases c ON c.case_reference=g.target_ref AND c.receipt_id=r.receipt_id AND c.customer_reference=r.customer_reference WHERE r.production_authority=0 AND r.customer_activation_permitted=0 AND ((r.submission_kind='REGISTRATION' AND reg.registration_id IS NOT NULL) OR (r.submission_kind='SUPPORT' AND c.case_reference IS NOT NULL)) LIMIT 201";
  const batch=await db.batch([...included.map(n=>q('SELECT '+inventory.tables[n].fields.map(ident).join(',')+' FROM '+ident(n)+' LIMIT 201')),q(targetQuery)]);
  const records=Object.fromEntries(included.map((n,i)=>[n,boundedRows(batch[i].results.map(r=>n==='b11f4_review_grants'?{...r,active:0}:r))]));
  records.targets=boundedRows(batch.at(-1).results);
  const deps=dependencies(records),index=await bucket.list({limit:101});
  if(index.truncated||index.objects.length>maxMembers||index.objects.some(o=>!deps.some(d=>d.key===o.key&&d.size===o.size)))fail('ARCHIVE_UNKNOWN_OBJECT');
  const objects=ordered(index.objects.map(o=>({key:o.key,size:o.size,etag:o.etag,version:o.version})));
  if(objects.reduce((n,o)=>n+o.size,0)>maxBytes)fail('ARCHIVE_OBJECT_LIMIT');
  return {records,deps,objects};
 }
 async function job(id,actor){if(!idPattern.test(id))fail('ARCHIVE_REFERENCE');const j=await one('SELECT * FROM b11f4_preservation_jobs WHERE reference=?',id);if(!j||j.requester!==actor||j.expires_at<=stamp())fail('ARCHIVE_ACCESS_DENIED');const a=await authority(actor,'capture');if(a.binding_version!==j.binding_version||a.grant_version!==j.grant_version)fail('ARCHIVE_AUTHORITY_CHANGED');return j;}
 async function approval(j){const p=await one('SELECT * FROM b11f4_preservation_approvals WHERE job_ref=?',j.reference);if(!p||p.approver===j.requester)fail('INDEPENDENT_APPROVAL_REQUIRED');const a=await authority(p.approver,'approve');if(a.binding_version!==p.binding_version||a.grant_version!==p.grant_version)fail('ARCHIVE_AUTHORITY_CHANGED');return p;}
 async function prepare(actor){
  const a=await authority(actor,'capture'),id='f4preserve_'+randomUUID(),time=stamp();
  await q('INSERT INTO b11f4_preservation_jobs VALUES(?,?,?,?,?,?)',id,actor,a.binding_version,a.grant_version,time,new Date(now()+600000).toISOString()).run();return id;
 }
 async function approve(actor,id){
  const j=await one('SELECT * FROM b11f4_preservation_jobs WHERE reference=?',id);
  if(!j||j.requester===actor)fail('INDEPENDENT_APPROVAL_REQUIRED');await job(id,j.requester);
  const a=await authority(actor,'approve'),s=await snapshot();
  if(!equal(a,await authority(actor,'approve')))fail('ARCHIVE_AUTHORITY_CHANGED');
  await q('INSERT INTO b11f4_preservation_approvals VALUES(?,?,?,?,?,?)',id,actor,a.binding_version,a.grant_version,hashDocument(s),stamp()).run();
 }
 async function capture(actor,id){
  const j=await job(id,actor),p=await approval(j),s=await snapshot();
  if(hashDocument(s)!==p.snapshot_digest)fail('ARCHIVE_SNAPSHOT_CHANGED');
  const members=[];
  for(const m of s.deps){const present=s.objects.some(o=>o.key===m.key);
   if(!present){members.push({...m,state:'MISSING',bytes:null});continue;}
   const raw=await verified(bucket,m);try{members.push({...m,state:m.confirmed?'VERIFIED':'UNCONFIRMED_PRESERVED',bytes:raw.toString('base64')});}finally{raw.fill(0);}
  }
  if(!equal(s,await snapshot())||!equal(j,await job(id,actor))||!equal(p,await approval(j)))fail('ARCHIVE_SNAPSHOT_CHANGED');
  const document={manifest:{archiveRef:id,purpose:'backup',format:inventory.revision,policyDigest,source:source.source_ref,requester:actor,approvedBy:p.approver,createdAt:stamp(),snapshotDigest:p.snapshot_digest,recordsDigest:hashDocument(s.records),membersDigest:hashDocument(members),unresolved:unresolved(s.records,members),restoreEnabled:false},records:s.records,members};
  const cipher=sealArchive(document,keys.seal);await publish(directory,id+'.rha',cipher);
  return {id,digest:digest(cipher),members:members.length,unresolved:document.manifest.unresolved,applicationRestore:false};
 }
 async function load(actor,id,expected){
  if(!idPattern.test(id)||!hexDigest(expected))fail('ARCHIVE_REFERENCE');
  const a=await authority(actor,'verify'),cipher=await readBounded(join(directory,id+'.rha'),Math.ceil(archiveLimit*4/3)+8192);
  if(digest(cipher)!==expected)fail('ARCHIVE_CUSTODY_INTEGRITY');
  const {document:d}=openArchive(cipher,keys.open),m=d.manifest;
  const j=await one('SELECT * FROM b11f4_preservation_jobs WHERE reference=?',id),p=await one('SELECT * FROM b11f4_preservation_approvals WHERE job_ref=?',id);
  if(!j||!p||!exact(d,['manifest','records','members'])||!exact(m,['archiveRef','purpose','format','policyDigest','source','requester','approvedBy','createdAt','snapshotDigest','recordsDigest','membersDigest','unresolved','restoreEnabled'])||m.archiveRef!==id||m.purpose!=='backup'||m.format!==inventory.revision||m.policyDigest!==policyDigest||m.source!==source.source_ref||m.requester!==j.requester||m.approvedBy!==p.approver||m.requester===m.approvedBy||m.snapshotDigest!==p.snapshot_digest||m.restoreEnabled!==false||m.recordsDigest!==hashDocument(d.records)||m.membersDigest!==hashDocument(d.members))fail('ARCHIVE_MANIFEST');
  const deps=dependencies(d.records);if(!Array.isArray(d.members)||d.members.length!==deps.length||!equal(m.unresolved,unresolved(d.records,d.members)))fail('ARCHIVE_OBJECT_COMPLETENESS');
  let total=0;
  for(const [i,x] of d.members.entries()){
   const e=deps[i];if(!exact(x,[...Object.keys(e),'state','bytes'])||!equal(Object.fromEntries(Object.keys(e).map(k=>[k,x[k]])),e))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   if(x.state==='MISSING'){if(x.bytes!==null)fail('ARCHIVE_OBJECT_DEPENDENCIES');continue;}
   if(x.state!==(e.confirmed?'VERIFIED':'UNCONFIRMED_PRESERVED'))fail('ARCHIVE_OBJECT_DEPENDENCIES');
   total+=x.size;if(total>maxBytes)fail('ARCHIVE_OBJECT_LIMIT');
   const b=decodeBase64(x.bytes,x.size,x.size);try{if(digest(b)!==x.digest)fail('ARCHIVE_OBJECT_INTEGRITY');if(x.preview)await inspectPng(b);}finally{b.fill(0);}
  }
  if(!equal(a,await authority(actor,'verify')))fail('ARCHIVE_AUTHORITY_CHANGED');return d;
 }
 async function verify(actor,id,expected){const d=await load(actor,id,expected);return {members:d.members.length,unresolved:d.manifest.unresolved,applicationRestore:false};}
 // Readback drill into a newly created detached custody-only workerd. Never restores active application tables.
 async function restoreForValidation(actor,id,expected){
  const d=await load(actor,id,expected);if(Object.values(d.manifest.unresolved).some(n=>n!==0))fail('RECOVERY_INCOMPLETE_ARCHIVE');
  const a=await authority(actor,'verify'),targetDir=await mkdtemp(join(directory,'isolated-validation-'));
  const options=convertV4MiniflareOptions({host:'127.0.0.1',port:0,compatibilityDate:'2026-10-30',script:"export default {fetch:()=>new Response(null,{status:404})}",modules:true,d1Databases:{DB:randomUUID()},r2Buckets:{EVIDENCE:'f4-isolated-evidence'}});
  options.resourcePersistencePath=join(targetDir,'workerd');const runtime=new Miniflare(options);
  try{
   const [target,storage]=await Promise.all([runtime.getD1Database('DB'),runtime.getR2Bucket('EVIDENCE')]);
   await target.batch([target.prepare("CREATE TABLE custody_marker(state TEXT NOT NULL CHECK(state='ISOLATED_REVIEW_ONLY'))"),target.prepare("INSERT INTO custody_marker VALUES('ISOLATED_REVIEW_ONLY')"),target.prepare('CREATE TABLE custody_records(name TEXT PRIMARY KEY,records_json TEXT NOT NULL)'),target.prepare('CREATE TABLE custody_members(key TEXT PRIMARY KEY,digest TEXT NOT NULL,size INTEGER NOT NULL)')]);
   await target.batch(Object.entries(d.records).map(([n,r])=>target.prepare('INSERT INTO custody_records VALUES(?,?)').bind(n,canonical(r))));
   for(const m of d.members){const b=decodeBase64(m.bytes,m.size,m.size);try{await storage.put(m.key,b,{sha256:m.digest,onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/octet-stream'}});await target.prepare('INSERT INTO custody_members VALUES(?,?,?)').bind(m.key,m.digest,m.size).run();}finally{b.fill(0);}}
   const rows=(await target.prepare('SELECT name,records_json FROM custody_records').all()).results;
   if(!equal(Object.fromEntries(rows.map(r=>[r.name,JSON.parse(r.records_json)])),d.records))fail('RECOVERY_RECORD_INTEGRITY');
   const listed=await storage.list({limit:101});if(listed.truncated||!equal(sort(listed.objects.map(o=>o.key)),sort(d.members.map(m=>m.key))))fail('RECOVERY_OBJECT_COMPLETENESS');
   for(const m of d.members){const b=await verified(storage,m);b.fill(0);}
   const schema=(await target.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").all()).results;
   if(!equal(sort(schema.map(x=>x.name)),['custody_marker','custody_members','custody_records'])||!equal(a,await authority(actor,'verify')))fail('RECOVERY_AUTHORITY_CHANGED');
   return {members:d.members.length,recordSets:rows.length,restoredAuthority:0,applicationRestore:false};
  }finally{await runtime.dispose();}
 }
 return Object.freeze({prepare,approve,capture,verify,restoreForValidation});
}
