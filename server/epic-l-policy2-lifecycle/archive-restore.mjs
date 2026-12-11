import { performance } from 'node:perf_hooks';
import { createEvidenceObjects } from './evidence-objects.mjs';
import { canonical,decodeBase64,digest,fail,hashDocument,openArchive,reference,verifySigned } from './archive-format.mjs';
import { validateSnapshot } from './archive-snapshot.mjs';

const ident=(name)=>'"'+name+'"';
const copy=(values)=>values.map((record)=>({...record}));
const orderRows=(rows)=>rows.map((row)=>canonical(row)).sort();

export async function verifyRestoredCandidate(target,document,checkpoint,reconciled) {
  const {db,bucket}=target;
  const {data,disposed}=reconciled || reconcileRecords(document,checkpoint);
  const persisted=await db.prepare('SELECT * FROM b11c_recovery_state').first();
  const fk=await db.prepare('PRAGMA foreign_key_check').all();
  if (fk.results.length || !persisted || persisted.target_ref!==target.identity ||
    persisted.checkpoint!==checkpoint.digest || persisted.restrictions_json!==canonical(checkpoint.restrictions)) fail('RECOVERY_REFERENTIAL_INTEGRITY');
  const tables=Object.keys(data);
  const loaded=await db.batch(tables.map((table)=>db.prepare('SELECT * FROM '+ident(table))));
  for (const [index,table] of tables.entries()) if (hashDocument(orderRows(loaded[index].results))!==hashDocument(orderRows(data[table]))) {
    fail('RECOVERY_RECORD_INTEGRITY');
  }
  const objects=createEvidenceObjects(bucket);
  const expected=document.objects.filter(({reference,status})=>!disposed.has(reference)&&status==='VERIFIED');
  const listed=await bucket.list({limit:101});
  if (listed.objects.length!==expected.length || listed.truncated) fail('RECOVERY_OBJECT_COMPLETENESS');
  for (const item of expected) await objects.verified(item.storageReference,item.size,item.digest);
  for (const item of document.objects.filter(({reference,status})=>disposed.has(reference)||status==='DISPOSED')) {
    if (await objects.head(item.storageReference)) fail('RECOVERY_DISPOSITION_REINTRODUCED');
  }
  return {tables:tables.length,records:Object.values(data).reduce((count,rows)=>count+rows.length,0)};
}

export function reconcileRecords(document,checkpoint) {
  const data=Object.fromEntries(document.sets.map(({name,records})=>[name,copy(records)]));
  const restrictions=checkpoint.restrictions;
  if (!restrictions || !Array.isArray(restrictions.holds) || !Array.isArray(restrictions.releases) ||
    !Array.isArray(restrictions.pending) || !Array.isArray(restrictions.completed) || !Array.isArray(restrictions.revoked) ||
    !Array.isArray(restrictions.revokedGrants) || !Array.isArray(restrictions.deactivatedEvidenceGrants) ||
    !Array.isArray(restrictions.requests) || !Array.isArray(restrictions.cases) ||
    !Array.isArray(restrictions.identityReplacements) || !Array.isArray(restrictions.requiredPseudonymizations)) fail('RECOVERY_RESTRICTIONS_INCOMPLETE');
  if (restrictions.pending.length) fail('RECOVERY_DISPOSITION_PENDING');
  const disposed=new Set(restrictions.completed);
  const knownStaff=new Set(data.staff_bindings.map(({staff_ref})=>staff_ref));
  const knownCases=new Set(data.private_support_cases.map(({case_reference})=>case_reference));
  const knownHolds=new Set(data.b11_holds.map(({reference})=>reference));
  const releases=new Set(data.b11_hold_releases.map(({hold_ref})=>hold_ref));
  const applied={disposed:0,revocations:0,grantRevocations:0,laterHolds:0,laterReleases:0,pseudonymizations:0,identityReplacements:0};
  for (const binding of data.staff_bindings) {
    if (restrictions.revoked.includes(binding.staff_ref) || restrictions.identityReplacements.some(({previous})=>previous===binding.staff_ref)) {
      if (binding.state!=='REVOKED') { binding.state='REVOKED'; applied.revocations++; }
    }
  }
  for (const grant of data.staff_grants) {
    const current=restrictions.revokedGrants.find((row)=>row.staff_ref===grant.staff_ref&&row.operation===grant.operation&&row.record_scope===grant.record_scope);
    if (current && grant.state!=='REVOKED') { grant.state='REVOKED'; grant.version=current.version; applied.grantRevocations++; }
  }
  for (const grant of data.b11_evidence_grants) {
    const current=restrictions.deactivatedEvidenceGrants.find((row)=>row.staff_ref===grant.staff_ref&&row.operation===grant.operation&&row.case_ref===grant.case_ref);
    if (current && grant.active) { grant.active=0; grant.version=current.version; applied.grantRevocations++; }
  }
  for (const hold of restrictions.holds) {
    if (knownHolds.has(hold.reference)) continue;
    // Scope that did not yet exist in the archive stays in the independent register until its data is recovered.
    if (hold.case_ref && !knownCases.has(hold.case_ref)) continue;
    if (!knownStaff.has(hold.actor_ref)) fail('RECOVERY_HOLD_AUTHORITY_MISSING');
    data.b11_holds.push(hold); knownHolds.add(hold.reference); applied.laterHolds++;
  }
  for (const release of restrictions.releases) {
    if (releases.has(release.hold_ref) || !knownHolds.has(release.hold_ref)) continue;
    if (!knownStaff.has(release.actor_ref)) fail('RECOVERY_HOLD_AUTHORITY_MISSING');
    data.b11_hold_releases.push(release); applied.laterReleases++;
  }
  for (const identity of restrictions.identityReplacements) {
    if (knownStaff.has(identity.previous)) applied.identityReplacements++;
  }
  const pseudonyms=new Set(restrictions.requiredPseudonymizations.map(({reference})=>reference).filter((reference)=>{
    const mark=data.b11c_private_marks.find((entry)=>entry.reference===reference);
    if (!mark) return false;
    const state=restrictions.cases.find(({case_reference})=>case_reference===mark.case_ref);
    return state?.state==='CLOSED' && state.safety_disposition!=='SAFETY_HOLD' &&
      !restrictions.requests.some(({subject_ref})=>subject_ref===mark.subject_ref) &&
      !restrictions.holds.some((hold)=>hold.subject_ref===mark.subject_ref &&
        (!hold.case_ref || hold.case_ref===mark.case_ref) && !releases.has(hold.reference));
  }));
  data.b11c_private_payloads=data.b11c_private_payloads.filter((row)=>{
    if (disposed.has(row.reference)) { applied.disposed++; return false; }
    if (pseudonyms.has(row.reference)) { applied.pseudonymizations++; return false; }
    return true;
  });
  return {data,disposed,applied};
}

// Uses the detached order, encrypted custody and the independently witnessed register. No source D1 dependency.
export async function executeRecoveryOrder(signed,{keys,custody,register,now,openTarget,ddl,restoreResources,validateResources,reserveOrder,check,openDocument}) {
  const {order,signature}=signed;
  if (!order || order.format!=='RHINO-SYNTHETIC-RECOVERY-ORDER-1' || !reference(order.archiveRef) ||
    order.requestedBy===order.approvedBy || !reference(order.requestedBy) || !reference(order.approvedBy) ||
    !Number.isFinite(Date.parse(order.expires)) || order.expires<=now() ||
    !verifySigned(order,signature,keys.register.publicKey)) fail('RECOVERY_ORDER_INVALID');
  async function latest() {
    const checkpoint=await register.latest();
    if (checkpoint.digest!==order.checkpoint || checkpoint.source!==order.source) fail('RECOVERY_RESTRICTIONS_CHANGED');
    if ([order.requestedBy,order.approvedBy].some((id)=>checkpoint.restrictions.revoked.includes(id))) fail('RECOVERY_ORDER_REVOKED');
    const inactive=checkpoint.restrictions.inactiveArchiveGrants;
    if (inactive.some((row)=>(row.scope_ref==='*'||row.scope_ref===order.archiveRef)&&
      (row.staff_ref===order.requestedBy&&row.operation==='RESTORE'||row.staff_ref===order.approvedBy&&row.operation==='RESTORE_APPROVE'))) fail('RECOVERY_ORDER_REVOKED');
    return checkpoint;
  }
  const checkpoint=await latest();
  const start=performance.now();
  const ciphertext=await custody.load(order.archiveRef);
  if (digest(ciphertext)!==order.ciphertextDigest) fail('ARCHIVE_CUSTODY_INTEGRITY');
  const document=openDocument ? await openDocument(ciphertext,order) : openArchive(ciphertext,keys.open).document;
  validateSnapshot(document,{validateResources});
  if (document.manifest.archiveRef!==order.archiveRef) fail('RECOVERY_ORDER_INVALID');
  const decryptionAndVerificationMs=Math.round(performance.now()-start);
  const result=await restoreSnapshot({document,checkpoint,checkpointAtBackup:await register.latest({sequence:document.manifest.basis.sequence}),
    openTarget:async ()=>{
      await reserveOrder(order);
      return openTarget();
    },ddl,restoreResources,validateResources,check:async (stage)=>{
      if (order.expires<=now()) fail('RECOVERY_ORDER_INVALID');
      await latest();
      await check?.(stage);
    }});
  return {...result,decryptionAndVerificationMs};
}

export async function restoreSnapshot({document,checkpoint,checkpointAtBackup,openTarget,ddl,restoreResources,validateResources,check=async()=>{}}) {
  validateSnapshot(document,{validateResources});
  const {manifest}=document;
  if (manifest.purpose!=='backup' || !manifest.complete) fail('RECOVERY_INCOMPLETE_ARCHIVE');
  if (checkpoint?.source!==manifest.consistency.source || checkpoint.sequence<manifest.basis.sequence ||
    checkpointAtBackup?.digest!==manifest.basis.digest || checkpointAtBackup.sequence!==manifest.basis.sequence ||
    checkpoint.restrictions.epoch<manifest.consistency.epoch) fail('RECOVERY_REGISTER_STALE');
  const start=performance.now();
  const {data,disposed,applied}=reconcileRecords(document,checkpoint);
  await check('before-target');
  const target=await openTarget();
  try {
    const {db,bucket}=target;
    const migrationStart=performance.now();
    if (await db.prepare("SELECT name FROM sqlite_schema WHERE name='private_support_cases'").first()) fail('RECOVERY_TARGET_NOT_EMPTY');
    const prepare=(sql,...params)=>db.prepare(sql).bind(...params);
    await db.batch(ddl.tables.map((sql)=>prepare(sql)));
    const statements=[prepare('PRAGMA defer_foreign_keys=on')];
    for (const [table,records] of Object.entries(data)) {
      for (const row of records) {
        const fields=Object.keys(row);
        statements.push(prepare('INSERT INTO '+ident(table)+' ('+fields.map(ident).join(',')+') VALUES ('+
          fields.map(()=>'?').join(',')+')',...fields.map((key)=>row[key])));
      }
    }
    // Original triggers and indexes are installed before a target can be published. History import occurs at an inert target.
    await db.batch([...statements,...ddl.post.map((sql)=>prepare(sql)),
      prepare(`CREATE TABLE b11c_recovery_state (target_ref TEXT PRIMARY KEY,source_ref TEXT NOT NULL,
        checkpoint TEXT NOT NULL,review_state TEXT NOT NULL CHECK(review_state='ISOLATED_REVIEW_REQUIRED'),
        restrictions_json TEXT NOT NULL CHECK(json_valid(restrictions_json)))`),
      prepare('INSERT INTO b11c_recovery_state VALUES (?,?,?,?,?)',target.identity,manifest.consistency.source,checkpoint.digest,
        'ISOLATED_REVIEW_REQUIRED',canonical(checkpoint.restrictions))]);
    const databaseMs=Math.round(performance.now()-migrationStart);
    await check('database-restored');
    const objectsStart=performance.now();
    const objects=createEvidenceObjects(bucket);
    let restoredObjects=0;
    for (const item of document.objects) {
      if (disposed.has(item.reference) || item.status==='DISPOSED') continue;
      if (item.status!=='VERIFIED') fail('RECOVERY_OBJECT_MISSING');
      const bytes=decodeBase64(item.bytes,item.size,item.size);
      await objects.create(item.storageReference,bytes,item.digest);
      await objects.verified(item.storageReference,item.size,item.digest);
      restoredObjects++;
    }
    const objectMs=Math.round(performance.now()-objectsStart);
    const integrityStart=performance.now();
    const integrity=await verifyRestoredCandidate(target,document,checkpoint,{data,disposed});
    const restoredResources=await restoreResources(document.resources,target.directory);
    const integrityMs=Math.round(performance.now()-integrityStart);
    await check('recovery-verified');
    return {target:target.identity,checkpoint:checkpoint.digest,restoredObjects,...integrity,resources:restoredResources,
      applied,quarantined:document.objects.filter((item)=>item.state==='QUARANTINED_OR_INCOMPLETE'&&!disposed.has(item.reference)).length,
      externalTransports:false,intake:false,staffSessions:false,state:'ISOLATED_REVIEW_REQUIRED',databaseMs,objectMs,integrityMs,
      totalMs:Math.round(performance.now()-start)};
  } finally { await target.close(); }
}
