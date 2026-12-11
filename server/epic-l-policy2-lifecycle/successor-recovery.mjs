// Synthetic successor recovery. No activation, application routes or live disposition.
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {canonical,hashDocument,fail,signedBytes,verifySigned,decodeCanonical,hexDigest} from './archive-format.mjs';
import {restrictionRegister,publish,readBounded} from './archive-custody.mjs';
import {readSuccessorSnapshotRows} from './archive-snapshot.mjs';
import {captureSuccessorBundle,readVerifiedSuccessorBundle,preservationRestrictions} from './successor-archive.mjs';
import {reconcileRecords} from './archive-restore.mjs';
import {sha256} from './evidence-image.mjs';
import {reconcileCustomerEvidence} from './customer-evidence-successor.mjs';
import {completedSuccessorKeys} from './successor-disposition.mjs';
const equal=(a,b)=>canonical(a)===canonical(b);
const idPattern=/^b11d5_order_[a-f0-9-]{36}$/;
const archivePattern=/^b11c_job_[a-f0-9-]{36}$/;
const guard=()=>{if(process.env.NODE_ENV==='production')fail('ARCHIVE_INACTIVE');};
const ident=n=>'"'+n+'"';
const sortRows=rows=>rows.map(canonical).sort();
function state(rows){
 return {...preservationRestrictions(rows),archiveAuthority:rows.b11c_grants,staffAuthority:rows.staff_bindings.map(({staff_ref,state,version,verification,principal_type})=>({staff_ref,state,version,verification,principal_type}))};
}
function grant(restrictions,actor,operation,scope,time){
 const binding=restrictions.staffAuthority.find(b=>b.staff_ref===actor&&b.state==='ACTIVE'&&b.verification==='VERIFIED'&&b.principal_type==='human');
 const g=restrictions.archiveAuthority.filter(g=>g.staff_ref===actor&&g.operation===operation&&[scope,'*'].includes(g.scope_ref)&&g.active===1&&g.expires_at>time).sort((a,b)=>Number(a.scope_ref==='*')-Number(b.scope_ref==='*'))[0];
 if(!binding||!g)fail('RECOVERY_ORDER_REVOKED');
 return {binding:binding.version,grant:g.version,scope:g.scope_ref};
}
function sign(record,keys){return {record,signature:signedBytes(record,keys.register.signingKey)};}
function verify(signed,keys){if(!signed?.record||!verifySigned(signed.record,signed.signature,keys.register.publicKey))fail('RECOVERY_ORDER_INVALID');return signed.record;}
async function save(dir,name,value){await publish(dir,name,Buffer.from(canonical(value)));}
async function load(dir,name){return decodeCanonical(await readBounded(join(dir,name),16384),16384);}
function context(source,register,orders,now){
 return {directory:join(source.dir,'successor-preservation'),keys:source.keys,sourceIdentity:source.sourceIdentity,customerEvidence:source.customerEvidence===true,validateResources:source.validateResources,restoreResources:source.restoreResources,verifyRestoredResources:source.verifyRestoredResources,openTarget:source.openTarget,reopenTarget:source.reopenTarget,register,orders,now};
}
export async function createSuccessorRecovery(source,{now=()=>new Date().toISOString()}={}){
 guard();
 const {dir,keys,db,sourceIdentity}=source;
 const rows=()=>readSuccessorSnapshotRows(db,{customerEvidence:source.customerEvidence===true});
 const orders=join(dir,'successor-recovery-orders');
 await mkdir(orders,{recursive:true,mode:0o700});await mkdir(join(dir,'successor-preservation'),{recursive:true,mode:0o700});
 const register=await restrictionRegister(join(dir,'successor-restrictions'),join(dir,'successor-witness'),sourceIdentity,keys.register);
 const checkpoint=async()=>register.checkpoint(state(await rows()));
 async function current(){
  const cp=await register.latest();
  if(!equal(cp.restrictions,state(await rows())))fail('RECOVERY_REGISTER_STALE');
  return cp;
 }
 let tail=Promise.resolve();
 const serial=work=>{const next=tail.then(work);tail=next.catch(()=>{});return next;};
 const detached=context(source,register,orders,now);
 return {
  detached,
  checkpoint:()=>serial(async()=>{const prior=await register.latest({fresh:true});return prior?current():checkpoint();}),
  // Required for fixture restrictions. Unsettled intent blocks independent recovery.
  change:work=>serial(async()=>{await current();const intent=await register.beginChange();try{return await work();}finally{const cp=await checkpoint();await register.settleChange(intent,cp.digest);}}),
  capture:({id,actor})=>serial(async()=>{
   const prior=await register.latest({fresh:true});const cp=prior?await current():await checkpoint();
   const result=await captureSuccessorBundle(source,{directory:detached.directory,id,actor,now});
   if((await current()).digest!==cp.digest)fail('ARCHIVE_SNAPSHOT_CHANGED');
   const record={format:'RHINO-SUCCESSOR-BASIS-1',archiveRef:id,digest:result.digest,source:sourceIdentity,sequence:cp.sequence,checkpoint:cp.digest};
   await save(orders,id+'.basis',sign(record,keys));
   return result;
  }),
  prepare:({actor,id})=>serial(async()=>{
   if(!archivePattern.test(id))fail('ARCHIVE_REFERENCE');
   const cp=await current(),authority=grant(cp.restrictions,actor,'RESTORE',id,now());
   const basis=verify(await load(orders,id+'.basis'),keys);
   if(basis.format!=='RHINO-SUCCESSOR-BASIS-1'||basis.archiveRef!==id||basis.source!==sourceIdentity)fail('RECOVERY_ORDER_INVALID');
   const prior=await register.latest({sequence:basis.sequence});
   if(prior.digest!==basis.checkpoint)fail('RECOVERY_REGISTER_STALE');
   const {document}=await readVerifiedSuccessorBundle({...detached,id,expectedDigest:basis.digest});
   if(Object.values(document.manifest.unresolved).some(n=>n!==0))fail('RECOVERY_INCOMPLETE_ARCHIVE');
   if((cp.restrictions.successorDispositions??[]).some(h=>h.state==='PENDING'))fail('RECOVERY_DISPOSITION_PENDING');
   const {archiveAuthority,staffAuthority,...captured}=prior.restrictions;
   if(!equal(captured,document.restrictions))fail('RECOVERY_REGISTER_STALE');
   if(!equal(captured.customerEvidence??null,cp.restrictions.customerEvidence??null))fail('RECOVERY_CUSTOMER_EVIDENCE_CHANGED');
   const reference='b11d5_order_'+randomUUID(),record={format:'RHINO-SUCCESSOR-RECOVERY-PROPOSAL-1',reference,basis,requester:actor,authority,checkpoint:cp.digest,expires:new Date(Date.parse(now())+600000).toISOString()};
   await save(orders,reference+'.proposal',sign(record,keys));return reference;
  }),
  approve:({actor,reference})=>serial(async()=>{
   if(!idPattern.test(reference))fail('RECOVERY_ORDER_INVALID');
   const proposal=verify(await load(orders,reference+'.proposal'),keys),cp=await current();
   if(proposal.reference!==reference||proposal.requester===actor||proposal.expires<=now()||proposal.checkpoint!==cp.digest)fail('INDEPENDENT_APPROVAL_REQUIRED');
   if(!equal(proposal.authority,grant(cp.restrictions,proposal.requester,'RESTORE',proposal.basis.archiveRef,now())))fail('RECOVERY_ORDER_REVOKED');
   const record={format:'RHINO-SUCCESSOR-RECOVERY-ORDER-1',proposal,approver:actor,authority:grant(cp.restrictions,actor,'RESTORE_APPROVE',proposal.basis.archiveRef,now())};
   const signed=sign(record,keys);await save(orders,reference+'.approved',signed);return signed;
  }),
  validate:({actor,reference,ddl})=>serial(async()=>{
   if(!idPattern.test(reference))fail('RECOVERY_ORDER_INVALID');
   const signed=await load(orders,reference+'.approved'),record=verify(signed,keys);
   if(actor===record.proposal.requester)fail('INDEPENDENT_APPROVAL_REQUIRED');
   const cp=await current();grant(cp.restrictions,actor,'VALIDATE',record.proposal.basis.archiveRef,now());
   const report=verify(await load(orders,reference+'.candidate'),keys);
   if(report.reference!==reference||report.checkpoint!==cp.digest||report.orderDigest!==hashDocument(signed))fail('RECOVERY_RESTRICTIONS_CHANGED');
   const material=await recoveryMaterial(signed,detached);
   const target=await detached.reopenTarget(report.target);
   try{await verifyTarget(target,material,detached,ddl);await current();if((await current()).digest!==cp.digest)fail('RECOVERY_RESTRICTIONS_CHANGED');
    const result={...report,validatedBy:actor,state:'VERIFIED_ISOLATED_CANDIDATE',activation:false};
    await save(orders,reference+'.validated',sign(result,keys));return result;
   }finally{await target.close();}
  })
 };
}
async function recoveryMaterial(signed,ctx){
 guard();
 const order=verify(signed,ctx.keys),p=order.proposal,b=p?.basis;
 if(order.format!=='RHINO-SUCCESSOR-RECOVERY-ORDER-1'||p?.format!=='RHINO-SUCCESSOR-RECOVERY-PROPOSAL-1'||!idPattern.test(p.reference)||!archivePattern.test(b?.archiveRef)||!hexDigest(b.digest)||p.requester===order.approver||p.expires<=ctx.now()||b.source!==ctx.sourceIdentity)fail('RECOVERY_ORDER_INVALID');
 if(!equal(await load(ctx.orders,p.reference+'.approved'),signed)||!equal(verify(await load(ctx.orders,b.archiveRef+'.basis'),ctx.keys),b))fail('RECOVERY_ORDER_INVALID');
 const cp=await ctx.register.latest();
 if(cp.digest!==p.checkpoint||cp.source!==b.source)fail('RECOVERY_RESTRICTIONS_CHANGED');
 if(!equal(grant(cp.restrictions,p.requester,'RESTORE',b.archiveRef,ctx.now()),p.authority)||!equal(grant(cp.restrictions,order.approver,'RESTORE_APPROVE',b.archiveRef,ctx.now()),order.authority))fail('RECOVERY_ORDER_REVOKED');
 const prior=await ctx.register.latest({sequence:b.sequence});
 if(prior.digest!==b.checkpoint||prior.sequence>cp.sequence)fail('RECOVERY_REGISTER_STALE');
 const {document}=await readVerifiedSuccessorBundle({...ctx,id:b.archiveRef,expectedDigest:b.digest});
 const {archiveAuthority,staffAuthority,...captured}=prior.restrictions;
 if(!equal(captured,document.restrictions)||Object.values(document.manifest.unresolved).some(n=>n!==0))fail('RECOVERY_INCOMPLETE_ARCHIVE');
 // Successor physical disposition not yet supported. Any new legacy disposition or
 // pseudonymization after capture must be reviewed before this successor drill.
 if(!equal(document.restrictions.completed,cp.restrictions.completed)||!equal(document.restrictions.requiredPseudonymizations,cp.restrictions.requiredPseudonymizations)||cp.restrictions.pending.length)fail('RECOVERY_DISPOSITION_PENDING');
 const reconciled=reconcileRecords(document,cp),data=reconciled.data;
 reconcileCustomerEvidence(data,document.restrictions.customerEvidence,cp.restrictions.customerEvidence);
 // Inert history, never restored authorization. All successor preview and archive
 // grants are inactive even if currently authorized at source.
 for(const g of data.b11d2_preview_grants){
  const later=cp.restrictions.previewGrants.find(x=>x.staff_ref===g.staff_ref&&x.case_ref===g.case_ref);
  g.version=Math.max(g.version,later?.version??0)+1;g.active=0;
 }
 for(const g of data.b11c_grants){g.active=0;g.version++;}
 // Bindings are historical projections. Do not reactivate revoked identities.
 for(const b of data.staff_bindings)if(cp.restrictions.staffAuthority.find(x=>x.staff_ref===b.staff_ref)?.state!=='ACTIVE')b.state='REVOKED';
 const history=cp.restrictions.successorDispositions??[];
 if(history.some(h=>h.state==='PENDING'))fail('RECOVERY_DISPOSITION_PENDING');
 const older=document.restrictions.successorDispositions??[];
 // Restriction history is monotonic. Every earlier job and event must survive unchanged.
 for(const h of older){
  const newer=history.find(x=>x.job.reference===h.job.reference);
  if(!newer||!equal(h.job,newer.job)||!equal(h.detail,newer.detail)||h.events.some(e=>!newer.events.some(x=>equal(x,e))))fail('RECOVERY_RESTRICTIONS_CHANGED');
 }
 const laterReplacements=cp.restrictions.successorReplacements??[];
 for(const e of document.restrictions.successorReplacements??[])if(!laterReplacements.some(n=>equal(e,n)))fail('RECOVERY_RESTRICTIONS_CHANGED');
 for(const e of laterReplacements){
  const d=JSON.parse(e.details_json);
  if(![d.previous,d.replacement].every(ref=>data.b11d2_groups.some(g=>g.reference===ref)))continue;
  const existing=data.private_events.find(x=>x.event_id===e.event_id);
  if(existing&&!equal(existing,e))fail('RECOVERY_RESTRICTIONS_CHANGED');
  if(!existing){if(!data.staff_bindings.some(b=>b.staff_ref===e.staff_actor_reference))fail('RECOVERY_DISPOSITION_AUTHORITY_MISSING');data.private_events.push(e);}
 }
 const removed=completedSuccessorKeys(history,document.members);
 // Preserve the later disposition ledger for groups actually present in this archive.
 for(const h of history.filter(h=>h.state==='COMPLETED'&&data.b11d2_groups.some(g=>g.reference===h.detail.group))){
  if(!data.staff_bindings.some(b=>b.staff_ref===h.job.requester)||h.events.some(e=>!data.staff_bindings.some(b=>b.staff_ref===e.actor)))fail('RECOVERY_DISPOSITION_AUTHORITY_MISSING');
  const job=data.b11c_jobs.find(j=>j.reference===h.job.reference);
  if(job&&!equal(job,h.job))fail('RECOVERY_RESTRICTIONS_CHANGED');
  if(!job)data.b11c_jobs.push(h.job);
  for(const e of h.events){
   const old=data.b11c_job_events.find(x=>x.job_ref===e.job_ref&&x.action===e.action);
   if(old&&!equal(old,e))fail('RECOVERY_RESTRICTIONS_CHANGED');
   if(!old)data.b11c_job_events.push(e);
  }
 }
 const members=document.members.filter(m=>m.state==='VERIFIED'&&!removed.has(m.key));
 return {document,data,members,removed,checkpoint:cp,order,applied:{...reconciled.applied,successorObjectsExcluded:document.members.filter(m=>m.state==='VERIFIED'&&removed.has(m.key)).length}};
}
async function unchanged(ctx,material){
 if((await ctx.register.latest()).digest!==material.checkpoint.digest||material.order.proposal.expires<=ctx.now())fail('RECOVERY_RESTRICTIONS_CHANGED');
}
async function verifyTarget(target,material,ctx,ddl){
 const {db,bucket}=target,{data,members,checkpoint,document}=material;
 const tables=Object.keys(data),q=(s,...a)=>db.prepare(s).bind(...a);
 if(!ddl||!Array.isArray(ddl.tables)||!Array.isArray(ddl.post))fail('RECOVERY_SCHEMA_REQUIRED');
 const schema=await q("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%' AND name<>'b11d5_recovery_state'").all();
 const normalized=sql=>sql.trim().replace(/;$/,'').replace(/\r\n/g,'\n');
 if(!equal(schema.results.map(x=>normalized(x.sql)).sort(),[...ddl.tables,...ddl.post].map(normalized).sort()))fail('RECOVERY_SCHEMA_CHANGED');
 const found=await q("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").all();
 if(!equal(found.results.map(x=>x.name).sort(),[...tables,'b11d5_recovery_state'].sort()))fail('RECOVERY_RECORD_INTEGRITY');
 const fk=await q('PRAGMA foreign_key_check').all(),marker=await q('SELECT * FROM b11d5_recovery_state').first();
 if(fk.results.length||marker?.target_ref!==target.identity||marker?.checkpoint!==checkpoint.digest||marker?.restrictions_json!==canonical(checkpoint.restrictions)||marker?.state!=='ISOLATED_REVIEW_REQUIRED')fail('RECOVERY_REFERENTIAL_INTEGRITY');
 const records=await db.batch(tables.map(n=>q('SELECT * FROM '+ident(n))));
 for(const [i,n] of tables.entries())if(!equal(sortRows(records[i].results),sortRows(data[n])))fail('RECOVERY_RECORD_INTEGRITY');
 const listed=await bucket.list({limit:101});
 if(listed.truncated||!equal(listed.objects.map(x=>x.key).sort(),members.map(x=>x.key).sort()))fail('RECOVERY_OBJECT_COMPLETENESS');
 for(const m of members){const o=await bucket.get(m.key);if(!o||o.size!==m.size||await sha256(Buffer.from(await o.arrayBuffer()))!==m.digest)fail('RECOVERY_OBJECT_INTEGRITY');}
 await ctx.verifyRestoredResources(document.resources,target.directory);await unchanged(ctx,material);
}
export async function executeSuccessorRecovery(signed,ctx,{ddl,check=async()=>{}}={}){
 const material=await recoveryMaterial(signed,ctx),p=material.order.proposal;
 // Persist consumption before any target creation. Failure never reopens this order.
 try{await save(ctx.orders,p.reference+'.used',{orderDigest:hashDocument(signed),checkpoint:material.checkpoint.digest});}catch(e){if(e.code==='EEXIST')fail('RECOVERY_ORDER_USED');throw e;}
 await unchanged(ctx,material);
 const target=await ctx.openTarget();
 try{
  const {db,bucket}=target,q=(s,...a)=>db.prepare(s).bind(...a);
  if((await q("SELECT count(*) n FROM sqlite_schema WHERE type='table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").first()).n)fail('RECOVERY_TARGET_NOT_EMPTY');
  await db.batch(ddl.tables.map(s=>q(s)));
  const statements=[q('PRAGMA defer_foreign_keys=on')];
  for(const [name,rows] of Object.entries(material.data))for(const row of rows){
   const fields=Object.keys(row);
   statements.push(q('INSERT INTO '+ident(name)+' ('+fields.map(ident).join(',')+') VALUES ('+fields.map(()=>'?').join(',')+')',...fields.map(f=>row[f])));
  }
  await db.batch([...statements,...ddl.post.map(s=>q(s)),q("CREATE TABLE b11d5_recovery_state(target_ref TEXT PRIMARY KEY,checkpoint TEXT NOT NULL,restrictions_json TEXT NOT NULL,state TEXT NOT NULL CHECK(state='ISOLATED_REVIEW_REQUIRED'))"),q("INSERT INTO b11d5_recovery_state VALUES(?,?,?,'ISOLATED_REVIEW_REQUIRED')",target.identity,material.checkpoint.digest,canonical(material.checkpoint.restrictions))]);
  await check('database-restored');await unchanged(ctx,material);
  await readVerifiedSuccessorBundle({...ctx,id:p.basis.archiveRef,expectedDigest:p.basis.digest,onMember:async(m,bytes)=>{
   if(m.state!=='VERIFIED')fail('RECOVERY_INCOMPLETE_ARCHIVE');
   await unchanged(ctx,material);
   if(material.removed.has(m.key))return;
   const stored=await bucket.put(m.key,bytes,{onlyIf:{etagDoesNotMatch:'*'},sha256:m.digest,httpMetadata:{contentType:'application/octet-stream'}});
   if(!stored)fail('RECOVERY_OBJECT_INTEGRITY');
  }});
  const resources=await ctx.restoreResources(material.document.resources,target.directory);
  await check('before-verification');await verifyTarget(target,material,ctx,ddl);
  const report={reference:p.reference,orderDigest:hashDocument(signed),checkpoint:material.checkpoint.digest,target:target.identity,tables:Object.keys(material.data).length,objects:material.members.length,bytes:material.members.reduce((n,m)=>n+m.size,0),resources,applied:material.applied,state:'ISOLATED_REVIEW_REQUIRED',activation:false,intake:false,transports:false,sessions:false};
  await save(ctx.orders,p.reference+'.candidate',sign(report,ctx.keys));return report;
 }finally{await target.close();}
}
