import { performance } from 'node:perf_hooks';
import Ajv from 'ajv/dist/2020.js';
import { planEvidenceDependencies } from './exports.mjs';
import policy from '../../data/epic-l-policy2-b11c-disclosure.json' with {type:'json'};
import inventory from '../../data/epic-l-policy2-b11a-inventory.json' with {type:'json'};
import disposition from '../../data/epic-l-policy2-b11c-disposition-policy.json' with {type:'json'};
import archiveSchema from '../../schemas/epic-l-policy2-b11c-archive.schema.json' with {type:'json'};
import d2 from '../../data/epic-l-policy2-b11d2-progress.json' with {type:'json'};
import d4 from '../../data/epic-l-policy2-b11d4-progress.json' with {type:'json'};
import {customerTables,customerViews,customerProfileDigest} from './customer-evidence-successor.mjs';
import { canonical,decodeBase64,digest,fail,hashDocument,hexDigest,maxObjectBytes,reference } from './archive-format.mjs';

export const schemaRevision='EPIC-L-D1-0001-0015';
const sorted=(values)=>[...values].sort();
const equalKeys=(object,keys)=>object && typeof object==='object' && !Array.isArray(object) &&
  canonical(sorted(Object.keys(object)))===canonical(sorted(keys));
const identifier=(id)=>'"'+id+'"';
const take=(source,fields)=>Object.fromEntries(fields.filter((key)=>Object.hasOwn(source||{},key)).map((key)=>[key,source[key]]));
const chronology=['reference','revision','size','mediaType','retentionClass','classification','representation','state','digest'];
const optionalResource=(purpose)=>['archive','backup'].includes(purpose);
const memberRecordLimit=200;
const formatValid=new Ajv({strict:false}).compile(archiveSchema);
const fixedRecordSets=Object.keys(policy.tables).sort();
const purposeColumn={portability:0,case:1,archive:2,backup:3};
const scopedTables=fixedRecordSets.filter((name)=>Object.values(policy.tables[name].fields).some((strategy)=>!strategy.startsWith('EXCLUDE/')));
const caseTables=fixedRecordSets.filter((name)=>Object.values(policy.tables[name].fields).some((strategy)=>strategy.split('/')[1]!=='EXCLUDE'));

function projectNested(name,value,purpose) {
  const object=JSON.parse(value);
  if (name==='private_submission_payloads') {
    if (purpose==='backup') return JSON.stringify(object);
    const selected=take(object,['schemaVersion','kind','category','summary','safetyConcern','machineKey','machines']);
    if (Array.isArray(selected.machines)) selected.machines=selected.machines.map((machine)=>take(machine,
      ['machineKey','firstUseState','firstUseDate','serialNumber','serial','acquisitionState','purchaseDate']));
    return JSON.stringify(selected);
  }
  const scoped=take(object,['kind','type','state','createdAt','version']);
  if (object.data) scoped.data=take(object.data,['category','machineKey','productGid','variantGid','machineVersion','serialNumber',
    'firstUseDate','firstUseState','purchaseDate','hazardDisclosure','reportedCondition','intakeSource']);
  return JSON.stringify(purpose==='backup'?object:scoped);
}
function scrubHistorical(value) {
  if (typeof value!=='string' || !/^[\s]*[\[{]/.test(value)) return value;
  let parsed;
  try { parsed=JSON.parse(value); } catch { return value; }
  return JSON.stringify(parsed,(key,input)=>/^(?:raw.*token|turnstileToken|receiptToken|receiptTokenHash|clientSecret|apiKey|signingKey|authorization|cookie|webhookSecret|webhookUrl|idempotencyKey)$/i.test(key)?undefined:input);
}
function replacement(name,field,row) {
  if (name==='staff_bindings') return field==='issuer'?'recovery.invalid':'restored_'+row.staff_ref;
  if (name==='notification_ledger') return 'dst_archived_'+row.notification_id;
  const values={receipt_token_hash:'DISABLED',idempotency_key:'archived_'+row.receipt_id,
    receipt_token_version:1,receipt_token_expires_at:0,receipt_token_revoked_at:'1970-01-01T00:00:00.000Z',
    lease_expires_at:0,dispatch_until_epoch:0,dispatched_at_epoch:null};
  if (!Object.hasOwn(values,field)) fail('ARCHIVE_DISCLOSURE');
  return values[field];
}
function projectRow(name,row,purpose) {
  const column=purposeColumn[purpose];
  const result={};
  for (const [field,strategy] of Object.entries(policy.tables[name].fields)) {
    const action=strategy.split('/')[column];
    if (action==='EXCLUDE') continue;
    if (action==='REPLACE') result[field]=replacement(name,field,row);
    else if (action==='PROJECT') result[field]=scrubHistorical(projectNested(name,row[field],purpose));
    else result[field]=field.endsWith('_json') || field==='payload_json'?scrubHistorical(row[field]):row[field];
  }
  return result;
}

async function readClassifiedRows(db,tablePolicy,views=Object.keys(policy.views)) {
  const fixedRecordSets=Object.keys(tablePolicy).sort();
  const ddl=await db.prepare(`SELECT s.name,s.type,CASE WHEN s.type='table' THEN
    (SELECT json_group_array(name) FROM pragma_table_xinfo(s.name)) ELSE '[]' END AS fields
    FROM sqlite_schema s WHERE s.type IN ('table','view') AND s.name NOT LIKE '_cf_%' AND s.name NOT LIKE 'sqlite_%'`).all();
  if (canonical(sorted(ddl.results.filter(({type})=>type==='table').map(({name})=>name)))!==canonical(fixedRecordSets) ||
    canonical(sorted(ddl.results.filter(({type})=>type==='view').map(({name})=>name)))!==canonical(sorted(views))) fail('ARCHIVE_SCHEMA_CHANGED');
  if (ddl.results.some(({name,type,fields})=>type==='table'&&canonical(sorted(JSON.parse(fields)))!==canonical(sorted(Object.keys(tablePolicy[name].fields))))) {
    fail('ARCHIVE_SCHEMA_CHANGED');
  }
  // One D1 read batch supplies the exact classified rows, including the monotonic source epoch.
  const checks=fixedRecordSets.map((table)=>{
    const length=Object.keys(tablePolicy[table].fields).map((field)=>'coalesce(length(CAST('+identifier(field)+' AS BLOB)),0)').join('+');
    return 'SELECT count(*) AS rows,coalesce(sum('+length+'),0) AS bytes FROM '+identifier(table);
  });
  const snapshot=await db.batch([
    ...checks.map((sql)=>db.prepare(sql)),
    ...fixedRecordSets.map((table,index)=>db.prepare('SELECT * FROM '+identifier(table)+' WHERE (SELECT bytes FROM ('+
      checks[index]+'))<=1048576 LIMIT '+(memberRecordLimit+1))),
  ]);
  const bounds=snapshot.slice(0,fixedRecordSets.length).map(({results})=>results[0]);
  if (bounds.some(({rows,bytes})=>rows>memberRecordLimit||bytes>1048576) ||
    bounds.reduce((sum,{bytes})=>sum+bytes,0)>8*1024*1024) fail('ARCHIVE_RECORD_LIMIT');
  const rows=Object.fromEntries(snapshot.slice(fixedRecordSets.length).map(({results},index)=>{
    const table=fixedRecordSets[index];
    if (results.length>memberRecordLimit) fail('ARCHIVE_RECORD_LIMIT');
    if (results.some((row)=>!equalKeys(row,Object.keys(tablePolicy[table].fields)))) fail('ARCHIVE_SCHEMA_CHANGED');
    return [table,results.toSorted((a,b)=>canonical(a)<canonical(b)?-1:canonical(a)>canonical(b)?1:0)];
  }));
  if (rows.b11c_workspace.length!==1 || rows.b11c_workspace[0].purpose!=='LOCAL_SYNTHETIC_ARCHIVE') fail('ARCHIVE_INACTIVE');
  return rows;
}
const successorPolicy=Object.fromEntries(Object.entries({...d2.fixtureInventory.tables,...d4.inventory}).map(([name,fields])=>[name,{recovery:name==='b11d2_workspace'?'EXCLUDE_WORKSPACE_AUTHORITY':'RESTRICTED_RECORDS',fields:Object.fromEntries(Object.keys(fields).map(f=>[f,'EXCLUDE/EXCLUDE/EXCLUDE/INCLUDE']))}]));
const successorTables={...policy.tables,...successorPolicy};
export const successorBackupPolicyDigest=hashDocument({schema:'EPIC-L-D1-0001-0017',legacy:policy,successor:successorPolicy,inventory:{...d2.fixtureInventory.tables,...d4.inventory}});
const combinedTables={...successorTables,...customerTables};
export const customerSuccessorBackupPolicyDigest=hashDocument({base:successorBackupPolicyDigest,customer:customerProfileDigest,schema:'EPIC-L-D1-0001-0022'});
export const readSnapshotRows=db=>readClassifiedRows(db,policy.tables);
export async function readSuccessorSnapshotRows(db,{customerEvidence=false}={}){
  const rows=await readClassifiedRows(db,customerEvidence?combinedTables:successorTables,customerEvidence?[...Object.keys(policy.views),...customerViews]:Object.keys(policy.views));
  if(customerEvidence&&(rows.b11f4_workspace.length!==1||rows.b11f4_workspace[0].purpose!=='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE'||rows.b11f4_preservation_workspace.length!==1||rows.b11f4_preservation_workspace[0].purpose!=='LOCAL_SYNTHETIC_CUSTOMER_PRESERVATION'))fail('ARCHIVE_INACTIVE');
  if(rows.b11d2_workspace.length!==1||rows.b11d2_workspace[0].purpose!=='LOCAL_SYNTHETIC_ATTACHMENT_GROUPS')fail('ARCHIVE_INACTIVE');
  return rows;
}
export function projectSuccessorBackup(rows,{customerEvidence=false}={}){
  const tables=customerEvidence?combinedTables:successorTables;
  if(!equalKeys(rows,Object.keys(tables)))fail('ARCHIVE_RECORD_SETS');
  return Object.entries(tables).map(([name,rule])=>{
    if(!Array.isArray(rows[name])||rows[name].length>memberRecordLimit)fail('ARCHIVE_RECORD_SETS');
    const records=rule.recovery!=='RESTRICTED_RECORDS'?[]:rows[name].map(row=>{
      if(Object.hasOwn(successorPolicy,name)||Object.hasOwn(customerTables,name)){
        if(!equalKeys(row,Object.keys(rule.fields)))fail('ARCHIVE_RECORD_DISCLOSURE');
        return row;
      }
      const projected=projectRow(name,row,'backup');
      const expected=Object.entries(rule.fields).filter(([,v])=>v.split('/')[3]!=='EXCLUDE').map(([f])=>f);
      if(!equalKeys(projected,expected))fail('ARCHIVE_RECORD_DISCLOSURE');
      return projected;
    });
    return {name,count:records.length,digest:hashDocument(records),records};
  }).sort((a,b)=>a.name.localeCompare(b.name,'en'));
}

function scopedRows(rows,purpose,scope) {
  const bySubject=purpose==='portability';
  const receipts=rows.intake_receipts.filter((item)=>bySubject?item.customer_reference===scope:rows.private_support_cases.some(
      (record)=>record.case_reference===scope&&record.receipt_id===item.receipt_id));
  const receiptIds=new Set(receipts.map(({receipt_id})=>receipt_id));
  const cases=new Set(rows.private_support_cases.filter((item)=>receiptIds.has(item.receipt_id)).map(({case_reference})=>case_reference));
  if (receiptIds.size===0) fail('ARCHIVE_SCOPE');
  return Object.fromEntries((bySubject?scopedTables:caseTables).map((name)=>[name,rows[name].filter((item)=>
    item.receipt_id ? receiptIds.has(item.receipt_id) : cases.has(item.case_reference))]));
}
function completedSet(rows) {
  const jobs=new Set(rows.b11c_job_events.filter(({action})=>action==='DISPOSITION_COMPLETED').map(({job_ref})=>job_ref));
  return new Set(rows.b11c_removal_claims.filter(({job_ref})=>jobs.has(job_ref)).map(({evidence_ref})=>evidence_ref));
}
export function restrictionState(rows) {
  const completed=completedSet(rows);
  const cancelled=new Set(rows.b11c_job_events.filter(({action})=>action==='REMOVAL_CANCELLED').map(({job_ref})=>job_ref));
  const recorded=rows.b11c_job_events.filter(({action})=>action==='RESTRICTION_RECORDED').map(({details_json})=>JSON.parse(details_json));
  return {
    epoch:rows.b11c_workspace[0].epoch,
    holds:rows.b11_holds, releases:rows.b11_hold_releases,
    requests:rows.b11_requests.filter(({state})=>state!=='REJECTED'&&state!=='RECORDED').map((row)=>take(row,['reference','subject_ref','state'])),
    cases:rows.private_support_cases.map((row)=>take(row,['case_reference','customer_reference','state','safety_disposition'])),
    revoked:rows.staff_bindings.filter(({state})=>state==='REVOKED').map(({staff_ref})=>staff_ref),
    revokedGrants:rows.staff_grants.filter(({state})=>state==='REVOKED').map((row)=>take(row,['staff_ref','operation','record_scope','version'])),
    deactivatedEvidenceGrants:rows.b11_evidence_grants.filter(({active})=>active!==1).map((row)=>take(row,['staff_ref','case_ref','operation','version'])),
    inactiveArchiveGrants:rows.b11c_grants.filter(({active})=>active!==1).map((row)=>take(row,['staff_ref','scope_ref','operation','version'])),
    completed:[...completed].sort(),
    pending:rows.b11c_removal_claims.filter(({job_ref,evidence_ref})=>!cancelled.has(job_ref)&&!completed.has(evidence_ref)).map(({evidence_ref})=>evidence_ref).sort(),
    identityReplacements:recorded.filter(({kind})=>kind==='SUPERSEDED_IDENTITY'),
    requiredPseudonymizations:recorded.filter(({kind})=>kind==='PSEUDONYMIZE_SEPARATED_PAYLOAD'),
  };
}
async function objectIndex(bucket) {
  const result=await bucket.list({limit:101});
  if (result.truncated || result.objects.length>100) fail('ARCHIVE_OBJECT_LIMIT');
  return Object.fromEntries(result.objects.map(({key,etag,size,version})=>[key,{etag,size,version}]));
}
function consistency(rows) {
  const {epoch,source_ref}=rows.b11c_workspace[0];
  return {protocol:'D1_BATCH_R2_VERSION_AND_RESOURCE_DIGEST_RECHECK',epoch,source:source_ref,
    databaseDigest:hashDocument(rows),restoreIntake:false,restoreTransports:false,restoreStaffSessions:false};
}
function preservedAsset(plan,status,bytes) {
  return {...plan,status,...(bytes ? {bytes:Buffer.from(bytes).toString('base64')} : {})};
}

export async function captureSnapshot({db,bucket,objects,readResources,validateResources,job,approval,journal,now,check=async()=>{}}) {
  const start=performance.now();
  const rows=await readSnapshotRows(db);
  const purpose=job.purpose;
  const workspace=optionalResource(purpose);
  const data=workspace?rows:scopedRows(rows,purpose,job.scope_ref);
  const kind=purpose==='portability'?'subject':purpose==='case'?'case':'synthetic_workspace';
  const scope={kind,reference:job.scope_ref};
  const plan=await planEvidenceDependencies(db,purpose,scope,job.requester);
  const index=await objectIndex(bucket);
  const dependencies=[];
  const complete=completedSet(rows);
  let stored=0;
  for (const item of plan.objects) {
    const row=rows.b11_evidence_reservations.find(({reference})=>reference===item.reference);
    const base=workspace?item:{...take(item,chronology),...(purpose==='case'?{caseReference:item.caseReference}: {})};
    const key='custody/'+row.storage_ref;
    if (complete.has(item.reference)) {
      if (index[key]) fail('ARCHIVE_DISPOSITION_CONFLICT');
      if (workspace) dependencies.push(preservedAsset(base,'DISPOSED'));
      continue;
    }
    if (!index[key]) {
      if (!workspace) fail('ARCHIVE_OBJECT_MISSING');
      dependencies.push(preservedAsset(base,'MISSING'));
      continue;
    }
    const bytes=await objects.verified(row.storage_ref,row.size_bytes,row.digest);
    stored+=bytes.byteLength;
    if (stored>maxObjectBytes) fail('ARCHIVE_OBJECT_LIMIT');
    dependencies.push(purpose==='archive'?preservedAsset(base,'VERIFIED_METADATA'):preservedAsset(base,'VERIFIED',bytes));
  }
  const unlinked=workspace?Object.keys(index).filter((key)=>!rows.b11_evidence_reservations.some(({storage_ref})=>key==='custody/'+storage_ref)).length:0;
  const resources=workspace?await readResources():null;
  if (resources) validateResources(resources);
  await check('snapshot');
  const after=await readSnapshotRows(db);
  if (hashDocument(rows)!==hashDocument(after) || hashDocument(await objectIndex(bucket))!==hashDocument(index) ||
    (workspace && hashDocument(await readResources())!==hashDocument(resources))) fail('ARCHIVE_SNAPSHOT_CHANGED');
  if (hashDocument(restrictionState(after))!==hashDocument(journal.restrictions)) fail('ARCHIVE_REGISTER_STALE');
  const sets=Object.entries(data).map(([name,results])=>{
    const strategy=policy.tables[name].recovery;
    const records=workspace&&strategy!=='RESTRICTED_RECORDS'?[]:results.map((row)=>projectRow(name,row,purpose));
    return {name,count:records.length,digest:hashDocument(records),records};
  }).sort((a,b)=>a.name.localeCompare(b.name,'en'));
  const inFlight=workspace?(rows.intake_receipts.filter(({state})=>['RECEIVED','PROCESSING','RETRY_REQUIRED'].includes(state)).length+
    rows.notification_ledger.filter(({state})=>state==='DELIVERY_ATTEMPTED').length):0;
  const manifest={
    version:'RHINO-SYNTHETIC-SNAPSHOT-1',archiveRef:job.reference,purpose,scope,createdAt:now(),
    schemaRevision,inventoryRevision:inventory.revision,inventoryDigest:hashDocument(inventory),policyRevision:policy.revision,
    dispositionPolicy:disposition.revision,consistency:consistency(rows),basis:{sequence:journal.sequence,digest:journal.digest},
    authorized:{proposedBy:job.requester,approvedBy:approval.actor,approvedAt:approval.occurred_at,approvalVersion:approval.binding_version},
    exclusions:workspace?fixedRecordSets.filter((name)=>policy.tables[name].recovery!=='RESTRICTED_RECORDS'):['INTERNAL_EVIDENCE','TRANSPORT_AND_RECEIPT_VERIFIERS','THIRD_PARTY_AND_INTERNAL_REVIEW'],
    unresolved:{unlinked,inFlight,pendingDispositions:workspace?journal.restrictions.pending.length:0},
    resources:resources?{digest:hashDocument(resources),revision:resources.archiveDigest,count:resources.resources.length}:null,
    complete:unlinked===0&&inFlight===0&&(!workspace||journal.restrictions.pending.length===0)&&dependencies.every(({status})=>status!=='MISSING'),
    timings:{captureMs:Math.round(performance.now()-start)},
  };
  return {manifest,sets,objects:dependencies,resources};
}

export function validateSnapshot(document,{validateResources}={}) {
  if (!equalKeys(document,['manifest','sets','objects','resources'])) fail('ARCHIVE_MANIFEST');
  const {manifest,sets,objects,resources}=document;
  if (!manifest || !reference(manifest.archiveRef) || manifest.version!=='RHINO-SYNTHETIC-SNAPSHOT-1' ||
    manifest.policyRevision!==policy.revision || manifest.dispositionPolicy!==disposition.revision ||
    manifest.inventoryDigest!==hashDocument(inventory) || manifest.schemaRevision!==schemaRevision ||
    !['portability','case','archive','backup'].includes(manifest.purpose) || !reference(manifest.scope?.reference) ||
    !hexDigest(manifest.basis?.digest) || !Number.isInteger(manifest.basis.sequence) ||
    !hexDigest(manifest.consistency?.databaseDigest) || !reference(manifest.consistency.source) ||
    !Array.isArray(sets) || !Array.isArray(objects) || objects.length>100 ||
    !manifest.authorized || manifest.authorized.proposedBy===manifest.authorized.approvedBy) fail('ARCHIVE_MANIFEST');
  const workspace=optionalResource(manifest.purpose);
  const expected=workspace?fixedRecordSets:manifest.purpose==='case'?caseTables:scopedTables;
  if (manifest.scope.kind!==(workspace?'synthetic_workspace':manifest.purpose==='case'?'case':'subject') ||
    canonical(sorted(sets.map(({name})=>name)))!==canonical(expected)) fail('ARCHIVE_RECORD_SETS');
  for (const set of sets) {
    if (!equalKeys(set,['name','digest','count','records']) || !Array.isArray(set.records) || set.records.length>memberRecordLimit ||
      set.count!==set.records.length || hashDocument(set.records)!==set.digest) fail('ARCHIVE_RECORD_SETS');
    const col=purposeColumn[manifest.purpose];
    const fields=Object.entries(policy.tables[set.name].fields).filter(([,strategy])=>strategy.split('/')[col]!=='EXCLUDE').map(([name])=>name);
    if (workspace&&policy.tables[set.name].recovery!=='RESTRICTED_RECORDS'&&set.count ||
      set.records.some((row)=>!equalKeys(row,fields))) fail('ARCHIVE_RECORD_DISCLOSURE');
  }
  if (!formatValid(document)) fail('ARCHIVE_MANIFEST');
  if (workspace) {
    if (!resources || manifest.resources?.digest!==hashDocument(resources) || manifest.resources?.revision!==resources.archiveDigest ||
      manifest.resources.count!==resources.resources.length) fail('ARCHIVE_RESOURCE_REVISION');
    validateResources(resources);
  } else if (resources!==null || manifest.resources!==null) fail('ARCHIVE_SCOPE');
  const unique=new Set();
  let size=0;
  for (const object of objects) {
    if (!object || !reference(object.reference) || !hexDigest(object.digest) || !Number.isInteger(object.size) ||
      object.size<1 || object.size>2*1024*1024 || unique.has(object.reference) ||
      !(manifest.purpose==='archive'?['VERIFIED_METADATA','DISPOSED','MISSING']:['VERIFIED','DISPOSED','MISSING']).includes(object.status) ||
      (!workspace&&(object.status!=='VERIFIED'||object.state!=='ADMITTED'||
        Object.hasOwn(object,'storageReference')||Object.hasOwn(object,'holdReferences')))) fail('ARCHIVE_OBJECTS');
    unique.add(object.reference);
    if (object.status==='VERIFIED') {
      const bytes=decodeBase64(object.bytes,object.size,object.size); size+=bytes.length;
      if (size>maxObjectBytes || digest(bytes)!==object.digest) fail('ARCHIVE_OBJECT_INTEGRITY');
    } else if (Object.hasOwn(object,'bytes')) fail('ARCHIVE_OBJECTS');
  }
  if (workspace) {
    const byName=Object.fromEntries(sets.map(({name,records})=>[name,records]));
    if (byName.b11_evidence_reservations.length!==objects.length) fail('ARCHIVE_OBJECT_COMPLETENESS');
    for (const object of objects) {
      const row=byName.b11_evidence_reservations.find(({reference})=>reference===object.reference);
      const event=row&&byName.private_events.find(({event_id})=>event_id===row.event_ref);
      const revision=byName.b11_evidence_revisions.find(({reference})=>reference===object.reference);
      if (!row || !event || event.domain_reference!==row.case_ref || object.storageReference!==row.storage_ref ||
        object.caseReference!==row.case_ref || object.eventReference!==row.event_ref || object.digest!==row.digest || object.size!==row.size_bytes ||
        object.revision!==(revision?.revision??null) || object.state!==(revision?'ADMITTED':'QUARANTINED_OR_INCOMPLETE')) fail('ARCHIVE_OBJECT_DEPENDENCIES');
      if (revision?.replaces && !byName.b11_evidence_revisions.some((earlier)=>
        earlier.reference===revision.replaces && earlier.root_ref===revision.root_ref && earlier.revision===revision.revision-1)) fail('ARCHIVE_REVISION_CHAIN');
    }
  }
  if (!manifest.unresolved || Object.values(manifest.unresolved).some((n)=>!Number.isInteger(n)||n<0) ||
    manifest.complete!==(objects.every(({status})=>status!=='MISSING')&&Object.values(manifest.unresolved).every((n)=>n===0))) fail('ARCHIVE_COMPLETENESS');
  return document;
}
