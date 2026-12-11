import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { canonical,digest,fail,hashDocument,openArchive,purposes,reference,sealArchive,signedBytes } from './archive-format.mjs';
import { captureSnapshot,readSnapshotRows,restrictionState,validateSnapshot } from './archive-snapshot.mjs';
import { executeRecoveryOrder,verifyRestoredCandidate } from './archive-restore.mjs';
import { planEvidenceDependencies } from './exports.mjs';
import dispositionPolicy from '../../data/epic-l-policy2-b11c-disposition-policy.json' with {type:'json'};

export const archiveEnvironment='LOCAL_SYNTHETIC_ARCHIVE';
const workspaceScope={archive:'administrative_archive',backup:'disaster_recovery_backup'};
const requestKey=(token)=>typeof token==='string'&&/^[a-f0-9-]{36}$/.test(token);
const opFor=(purpose,stage)=>({
  restore:{prepare:'RESTORE',approve:'RESTORE_APPROVE'},
  disposition:{prepare:'DISPOSITION',approve:'DISPOSITION_APPROVE'},
  payload_restriction:{prepare:'DISPOSITION',approve:'DISPOSITION_APPROVE'},
  identity_restriction:{prepare:'RECONCILE_IDENTITY',approve:'APPROVE_IDENTITY_RESTRICTION'},
}[purpose]?.[stage] || (stage==='prepare'?'PREPARE':'APPROVE'));
const parse=(row)=>row&&JSON.parse(row.details_json);

export function createArchiveService(source,{environment,now=()=>new Date().toISOString(),hook=async()=>{}}={}) {
  if (environment!==archiveEnvironment || process.env.NODE_ENV==='production') fail('ARCHIVE_INACTIVE');
  const {db,store,register,custody,keys,objects,bucket}=source;
  const stmt=(query,...parameters)=>db.prepare(query).bind(...parameters);
  const one=(sql,...parameters)=>stmt(sql,...parameters).first();
  const many=async (sql,...parameters)=>(await stmt(sql,...parameters).all()).results;
  const event=(job,action)=>one('SELECT * FROM b11c_job_events WHERE job_ref=? AND action=?',job.reference,action);
  const sourceRead=()=>readSnapshotRows(db);
  let tail=Promise.resolve();
  function serial(work) {
    const next=tail.then(work);
    tail=next.catch(()=>{});
    return next;
  }

  async function grant(actor,operation,scope) {
    const allowed=await one(`SELECT b.version AS binding_version,g.version AS grant_version,g.scope_ref,g.expires_at
      FROM b11c_grants g JOIN staff_bindings b USING(staff_ref) CROSS JOIN b11c_workspace w CROSS JOIN staff_workspace_guard s
      WHERE g.staff_ref=? AND g.operation=? AND g.scope_ref IN (?, '*') AND g.expires_at>? AND g.active=1
      AND b.state='ACTIVE' AND b.principal_type='human' AND b.verification='VERIFIED'
      AND w.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND s.purpose='LOCAL_SYNTHETIC'
      ORDER BY (g.scope_ref='*') LIMIT 1`,actor,operation,scope,now());
    if (!allowed) fail('ARCHIVE_ACCESS_DENIED');
    return allowed;
  }
  async function can(actor,operation,scope) {
    try { await grant(actor,operation,scope); return true; }
    catch (error) { if (error.code==='ARCHIVE_ACCESS_DENIED') return false; throw error; }
  }
  async function requireApproval(job) {
    const approval=await event(job,'APPROVED');
    if (!approval || approval.actor===job.requester) fail('INDEPENDENT_APPROVAL_REQUIRED');
    const authority=await grant(approval.actor,opFor(job.purpose,'approve'),job.scope_ref);
    if (authority.binding_version!==approval.binding_version || authority.grant_version!==approval.grant_version ||
      authority.scope_ref!==approval.grant_scope) fail('ARCHIVE_APPROVAL_CHANGED');
    return approval;
  }
  async function eventStatement(actor,job,operation,action,details={},authority) {
    const binding=authority||await grant(actor,operation,job.scope_ref);
    return stmt('INSERT INTO b11c_job_events VALUES (?,?,?,?,?,?,?,?,?)',job.reference,action,actor,operation,binding.scope_ref,
      binding.binding_version,binding.grant_version,now(),canonical(details));
  }
  async function jobFor(id) {
    if (!reference(id)) fail('ARCHIVE_ACCESS_DENIED');
    const job=await one('SELECT * FROM b11c_jobs WHERE reference=?',id);
    if (!job) fail('ARCHIVE_ACCESS_DENIED');
    return job;
  }
  async function checkpoint() {
    return register.checkpoint(restrictionState(await sourceRead()));
  }
  async function witnessedChange(work) {
    const intent=await register.beginChange();
    try { return await work(); }
    finally {
      const record=await checkpoint();
      await register.settleChange(intent,record.digest);
    }
  }
  async function currentRegister() {
    const latest=await register.latest();
    if (hashDocument(latest.restrictions)!==hashDocument(restrictionState(await sourceRead()))) fail('RECOVERY_REGISTER_STALE');
    return latest;
  }
  async function portabilityScope(subject) {
    const verified=await one(`SELECT 1 FROM b11_subject_verifications v JOIN b11_requests q USING(subject_ref) WHERE v.subject_ref=?
      AND v.verified_until>? AND q.kind IN ('export','access') AND q.state IN ('READY','RECORDED')`,subject,now());
    if (!verified) fail('ARCHIVE_SUBJECT_UNVERIFIED');
  }
  async function eligibility(actor,id) {
    const row=await one(`SELECT r.*,m.subject_ref,m.fixture_policy,c.state,c.safety_disposition,
      (SELECT max(e.occurred_at) FROM private_events e WHERE e.domain_reference=c.case_reference
        AND e.event_type IN ('B11_SYNTHETIC_CASE_CLOSED','B11C_SYNTHETIC_CASE_CLOSED')) AS closure,
      (SELECT count(*) FROM b11_evidence_reservations x WHERE x.replacement_of=r.reference) AS successors
      FROM b11c_private_marks m JOIN b11_evidence_reservations r USING(reference) JOIN private_support_cases c ON c.case_reference=r.case_ref
      JOIN b11_evidence_revisions v ON v.reference=r.reference WHERE r.reference=?`,id);
    if (!row || row.fixture_policy!==dispositionPolicy.revision || row.successors ||
      !await one('SELECT 1 FROM b11_subject_verifications WHERE subject_ref=? AND verified_until>?',row.subject_ref,now())) fail('DISPOSITION_IDENTITY_OR_DEPENDENCY');
    const assessment=await store.inspectCase(actor,row.case_ref,dispositionPolicy.syntheticEvaluationDate);
    if (row.state!=='CLOSED' || row.safety_disposition==='SAFETY_HOLD' || assessment.status==='preserved' ||
      !row.closure || !Number.isFinite(Date.parse(row.closure)) ||
      Date.parse(row.closure)+dispositionPolicy.days*86400000>Date.parse(dispositionPolicy.syntheticEvaluationDate)) fail('DISPOSITION_PRESERVATION_REQUIRED');
    return row;
  }
  async function createJob(actor,{purpose,scope,command,replacement}) {
    if (![...purposes,'restore','disposition','identity_restriction','payload_restriction'].includes(purpose) || !requestKey(command) ||
      !reference(scope) || workspaceScope[purpose]&&workspaceScope[purpose]!==scope) fail('ARCHIVE_SCOPE');
    const operation=opFor(purpose,'prepare');
    const authority=await grant(actor,operation,scope);
    if (purpose==='portability') await portabilityScope(scope);
    if (purpose==='case') await store.inspectCase(actor,scope,'2040-01-01T00:00:00.000Z');
    if (purpose==='disposition'||purpose==='payload_restriction') await eligibility(actor,scope);
    if (purpose==='identity_restriction' && (scope===actor || scope===replacement || !reference(replacement) ||
      !await one(`SELECT 1 FROM staff_bindings WHERE staff_ref=? AND state='ACTIVE' AND verification='VERIFIED' AND principal_type='human'`,replacement))) {
      fail('ARCHIVE_IDENTITY_SCOPE');
    }
    if (purpose==='restore') {
      const prior=await jobFor(scope);
      const archive=parse(await event(prior,'CREATED'));
      if (prior.purpose!=='backup'||!archive?.complete) fail('RECOVERY_INCOMPLETE_ARCHIVE');
    }
    const id='b11c_job_'+command;
    const previous=await one('SELECT * FROM b11c_jobs WHERE reference=?',id);
    if (previous) {
      if (previous.requester!==actor||previous.purpose!==purpose||previous.scope_ref!==scope||
        (parse(await event(previous,'PREPARED'))?.replacement??null)!==(replacement??null)) fail('ARCHIVE_COMMAND_CONFLICT');
      return {reference:id};
    }
    const time=now(),expires=new Date(Date.parse(time)+3600000).toISOString();
    const job={reference:id,purpose,scope_ref:scope,requester:actor};
    await db.batch([
      stmt('INSERT INTO b11c_jobs VALUES (?,?,?,?,?,?)',id,purpose,scope,actor,time,expires),
      await eventStatement(actor,job,operation,'PREPARED',replacement?{replacement}:{},authority),
    ]);
    return {reference:id};
  }
  async function plan(actor,{purpose,scope}) {
    if (!purposes.includes(purpose) || !reference(scope) ||
      (workspaceScope[purpose] && workspaceScope[purpose]!==scope)) fail('ARCHIVE_SCOPE');
    if (!await can(actor,'PREPARE',scope)) await grant(actor,'APPROVE',scope);
    if (purpose==='portability') await portabilityScope(scope);
    const kind=purpose==='case'?'case':purpose==='portability'?'subject':'synthetic_workspace';
    const reviewer=await can(actor,'PREPARE',scope) ? actor : (await one(`SELECT requester FROM b11c_jobs
      WHERE purpose=? AND scope_ref=? ORDER BY created_at DESC LIMIT 1`,purpose,scope))?.requester;
    const projection=await planEvidenceDependencies(db,purpose,{kind,reference:scope},reviewer || actor);
    if (kind!=='synthetic_workspace') {
      const completed=await many(`SELECT c.evidence_ref FROM b11c_removal_claims c
        JOIN b11c_job_events e ON e.job_ref=c.job_ref WHERE e.action='DISPOSITION_COMPLETED'`);
      projection.objects=projection.objects.filter((object)=>!completed.some((row)=>row.evidence_ref===object.reference));
      const attachment=projection.classes.find(({id})=>id==='attachment');
      if (attachment) attachment.count=projection.objects.length;
    }
    return {purpose,scope:kind,classes:projection.classes.filter(({count})=>count>0).map(({id,count})=>({id,count})),
      objectDependencies:projection.objects.length,quarantined:projection.objects.filter(({state})=>state!=='ADMITTED').length};
  }

  async function approve(actor,id) {
    const job=await jobFor(id);
    if (job.requester===actor) fail('INDEPENDENT_APPROVAL_REQUIRED');
    const operation=opFor(job.purpose,'approve');
    const authority=await grant(actor,operation,job.scope_ref);
    if (await event(job,'APPROVED')) return {state:'APPROVED'};
    if (job.purpose==='portability') await portabilityScope(job.scope_ref);
    if (job.purpose==='disposition'||job.purpose==='payload_restriction') await eligibility(actor,job.scope_ref);
    await (await eventStatement(actor,job,operation,'APPROVED',{},authority)).run();
    return {state:'APPROVED'};
  }

  async function writeArchive(actor,id) {
    const job=await jobFor(id);
    if (!purposes.includes(job.purpose)) fail('ARCHIVE_SCOPE');
    const authority=await grant(actor,'CREATE',job.scope_ref);
    const approval=await requireApproval(job);
    if (job.requester!==actor) fail('ARCHIVE_ACCESS_DENIED');
    const created=parse(await event(job,'CREATED'));
    if (created) return created;
    if (job.purpose==='portability') await portabilityScope(job.scope_ref);
    const journal=await checkpoint();
    const document=await captureSnapshot({db,bucket,objects,readResources:source.readResources,validateResources:source.validateResources,
      job,approval,journal,now,check:hook});
    validateSnapshot(document,{validateResources:source.validateResources});
    const start=performance.now();
    const bytes=sealArchive(document,keys.seal);
    const encryptionMs=Math.round(performance.now()-start);
    await requireApproval(job);
    let archiveDigest;
    try { archiveDigest=await custody.save(id,bytes); }
    catch (error) {
      if (error.code!=='EEXIST') throw error;
      const existing=await custody.load(id);
      const candidate=openArchive(existing,keys.open).document;
      validateSnapshot(candidate,{validateResources:source.validateResources});
      if (candidate.manifest.scope.reference!==job.scope_ref || candidate.manifest.purpose!==job.purpose ||
        candidate.manifest.authorized.approvedBy!==approval.actor ||
        candidate.manifest.consistency.databaseDigest!==document.manifest.consistency.databaseDigest) fail('ARCHIVE_ORPHAN_REVIEW');
      archiveDigest=digest(existing);
    }
    const details={digest:archiveDigest,keyRef:keys.seal.keyRef,location:id+'.rha',snapshot:document.manifest.consistency.databaseDigest,
      complete:document.manifest.complete,records:document.sets.reduce((total,{count})=>total+count,0),objects:document.objects.length,
      unresolved:document.manifest.unresolved,bytes:(await custody.load(id)).byteLength,captureMs:document.manifest.timings.captureMs,encryptionMs};
    await (await eventStatement(actor,job,'CREATE','CREATED',details,authority)).run();
    return details;
  }
  async function protectedArchive(job) {
    const created=parse(await event(job,'CREATED'));
    if (!created) fail('ARCHIVE_NOT_READY');
    const bytes=await custody.load(job.reference);
    if (digest(bytes)!==created.digest) fail('ARCHIVE_CUSTODY_INTEGRITY');
    const opened=openArchive(bytes,keys.open);
    validateSnapshot(opened.document,{validateResources:source.validateResources});
    if (opened.header.archiveRef!==job.reference||opened.header.purpose!==job.purpose||opened.document.manifest.scope.reference!==job.scope_ref) fail('ARCHIVE_SCOPE');
    return opened.document;
  }
  async function verifyArchive(actor,id) {
    const job=await jobFor(id);
    await grant(actor,'CUSTODY',job.scope_ref);
    const document=await protectedArchive(job);
    return {purpose:document.manifest.purpose,records:document.sets.reduce((sum,{count})=>sum+count,0),objects:document.objects.length,
      complete:document.manifest.complete,scope:document.manifest.scope.kind};
  }
  async function loadForCustody(actor,id) {
    const job=await jobFor(id);
    await grant(actor,'CUSTODY',job.scope_ref);
    const created=parse(await event(job,'CREATED'));
    if (!created) fail('ARCHIVE_NOT_READY');
    const bytes=await custody.load(id);
    if (digest(bytes)!==created.digest) fail('ARCHIVE_CUSTODY_INTEGRITY');
    await grant(actor,'CUSTODY',job.scope_ref);
    return bytes;
  }
  async function issueRecoveryOrder(actor,job) {
    if (job.purpose!=='restore' || job.requester!==actor) fail('ARCHIVE_SCOPE');
    const authority=await grant(actor,'RESTORE',job.scope_ref);
    const approval=await requireApproval(job);
    const approver=await grant(approval.actor,'RESTORE_APPROVE',job.scope_ref);
    const checkpoint=await currentRegister();
    const archived=parse(await event(await jobFor(job.scope_ref),'CREATED'));
    if (!archived?.complete) fail('RECOVERY_INCOMPLETE_ARCHIVE');
    const order={format:'RHINO-SYNTHETIC-RECOVERY-ORDER-1',reference:job.reference,archiveRef:job.scope_ref,source:checkpoint.source,
      checkpoint:checkpoint.digest,ciphertextDigest:archived.digest,requestedBy:actor,approvedBy:approval.actor,
      expires:[job.expires_at,authority.expires_at,approver.expires_at].sort()[0]};
    return source.saveRecoveryOrder(job.reference,{order,signature:signedBytes(order,keys.register.signingKey)});
  }
  async function restore(actor,id) {
    const job=await jobFor(id);
    const authority=await grant(actor,'RESTORE',job.scope_ref);
    if (job.purpose!=='restore'||job.requester!==actor) fail('ARCHIVE_SCOPE');
    const prior=parse(await event(job,'RESTORED'));
    if (prior) return prior;
    const signed=await issueRecoveryOrder(actor,job);
    const recover=source.restoreThroughCustody || executeRecoveryOrder;
    const details=await recover(signed,{keys,custody,register,now,
      ddl:source.ddl,openTarget:source.openTarget,restoreResources:source.restoreResources,validateResources:source.validateResources,
      reserveOrder:source.reserveRecoveryOrder,
      check:async (stage)=>{
        await hook(stage);
        await grant(actor,'RESTORE',job.scope_ref);
        await requireApproval(job);
        if ((await currentRegister()).digest!==signed.order.checkpoint) fail('RECOVERY_RESTRICTIONS_CHANGED');
      }});
    await (await eventStatement(actor,job,'RESTORE','RESTORED',details,authority)).run();
    return details;
  }
  async function validateRecovery(actor,id) {
    const job=await jobFor(id);
    if (job.purpose!=='restore'||job.requester===actor) fail('INDEPENDENT_APPROVAL_REQUIRED');
    const authority=await grant(actor,'VALIDATE',job.scope_ref);
    await requireApproval(job);
    const recovered=parse(await event(job,'RESTORED'));
    const checkpoint=await currentRegister();
    if (!recovered || recovered.checkpoint!==checkpoint.digest) fail('RECOVERY_RESTRICTIONS_CHANGED');
    const document=await protectedArchive(await jobFor(job.scope_ref));
    const target=await source.reopenTarget(recovered.target);
    try {
      await verifyRestoredCandidate(target,document,checkpoint);
      await source.verifyRestoredResources(document.resources,target.directory);
    } finally { await target.close(); }
    if ((await currentRegister()).digest!==checkpoint.digest) fail('RECOVERY_RESTRICTIONS_CHANGED');
    if (!await event(job,'VALIDATED')) await (await eventStatement(actor,job,'VALIDATE','VALIDATED',
      {target:recovered.target,checkpoint:recovered.checkpoint,state:'VERIFIED_ISOLATED_CANDIDATE'},authority)).run();
    return {state:'VERIFIED_ISOLATED_CANDIDATE'};
  }

  async function finishRemoval(actor,job,operation,row) {
    if (await objects.head(row.storage_ref)) fail('DISPOSITION_OBJECT_PRESENT');
    await db.batch([
      await eventStatement(actor,job,operation,'ABSENCE_VERIFIED',{reference:row.reference}),
      stmt('DELETE FROM b11c_private_payloads WHERE reference=?',row.reference),
      await eventStatement(actor,job,operation,'DISPOSITION_COMPLETED',{reference:row.reference,policy:dispositionPolicy.revision}),
    ]);
    await checkpoint();
    return {state:'DISPOSITION_COMPLETED'};
  }
  async function executeDisposition(actor,id,{confirm,reconcile=false}={}) {
    const job=await jobFor(id);
    if (job.purpose!=='disposition'||confirm!==true) fail('DISPOSITION_CONFIRMATION_REQUIRED');
    const operation=reconcile?'RECONCILE':'EXECUTE';
    await grant(actor,operation,job.scope_ref);
    if (await event(job,'DISPOSITION_COMPLETED')) return {state:'DISPOSITION_COMPLETED'};
    if (await event(job,'REMOVAL_CANCELLED')) return {state:'REMOVAL_CANCELLED'};
    if (reconcile) {
      const approval=await event(job,'APPROVED');
      if (!approval || approval.actor===job.requester) fail('INDEPENDENT_APPROVAL_REQUIRED');
    } else await requireApproval(job);
    const row=await eligibility(actor,job.scope_ref);
    if (reconcile) {
      if (!await event(job,'REMOVAL_ATTEMPTED')) fail('DISPOSITION_NO_ATTEMPT');
      if (await objects.head(row.storage_ref)) {
        await objects.verified(row.storage_ref,row.size_bytes,row.digest);
        await (await eventStatement(actor,job,operation,'REMOVAL_CANCELLED',{reference:row.reference,reason:'ORIGINAL_STILL_PRESENT'})).run();
        await checkpoint();
        return {state:'REMOVAL_CANCELLED'};
      }
      return finishRemoval(actor,job,operation,row);
    }
    if (await event(job,'REMOVAL_ATTEMPTED')) fail('DISPOSITION_RECONCILIATION_REQUIRED');
    await objects.verified(row.storage_ref,row.size_bytes,row.digest);
    await db.batch([
      await eventStatement(actor,job,operation,'REMOVAL_AUTHORIZED',{reference:row.reference,policy:dispositionPolicy.revision}),
      stmt('INSERT INTO b11c_removal_claims VALUES (?,?,?,?,?)',id,row.reference,row.case_ref,row.subject_ref,now()),
      await eventStatement(actor,job,operation,'REMOVAL_ATTEMPTED',{reference:row.reference}),
    ]);
    await checkpoint();
    try {
      await objects.removeVerified(row.storage_ref,row.size_bytes,row.digest,async ()=>{
        await hook('before-object-removal');
        await grant(actor,operation,job.scope_ref);
        await requireApproval(job);
        await eligibility(actor,job.scope_ref);
      });
      await hook('after-object-removal');
    } catch {
      await (await eventStatement(actor,job,operation,'REMOVAL_UNCERTAIN',{reference:row.reference})).run();
      fail('DISPOSITION_RECONCILIATION_REQUIRED');
    }
    return finishRemoval(actor,job,operation,row);
  }

  async function recordRestriction(actor,id) {
    const job=await jobFor(id);
    if (job.requester!==actor || !['identity_restriction','payload_restriction'].includes(job.purpose)) fail('ARCHIVE_ACCESS_DENIED');
    const identity=job.purpose==='identity_restriction';
    const operation=identity?'RECONCILE_IDENTITY':'RECONCILE';
    const authority=await grant(actor,operation,job.scope_ref);
    await requireApproval(job);
    const existing=parse(await event(job,'RESTRICTION_RECORDED'));
    if (existing) return existing;
    const replacement=parse(await event(job,'PREPARED'))?.replacement;
    const result=identity?{previous:job.scope_ref,replacement,kind:'SUPERSEDED_IDENTITY'}:
      {reference:job.scope_ref,kind:'PSEUDONYMIZE_SEPARATED_PAYLOAD'};
    const writes=[];
    if (identity) {
      const active=await one("SELECT 1 FROM staff_bindings WHERE staff_ref=? AND state='ACTIVE' AND verification='VERIFIED' AND principal_type='human'",replacement);
      if (!active) fail('ARCHIVE_IDENTITY_SCOPE');
      writes.push(stmt("UPDATE staff_bindings SET state='REVOKED',version=version+1 WHERE staff_ref=? AND state<>'REVOKED'",job.scope_ref));
    } else await eligibility(actor,job.scope_ref);
    await db.batch([await eventStatement(actor,job,operation,'RESTRICTION_RECORDED',result,authority),...writes]);
    await checkpoint();
    return result;
  }

  async function queue(actor) {
    const jobs=await many('SELECT * FROM b11c_jobs ORDER BY created_at DESC,reference LIMIT 60');
    const result=[];
    for (const job of jobs) {
      const p=job.purpose;
      const isExport=purposes.includes(p);
      const ops=[opFor(p,'prepare'),opFor(p,'approve'),...(isExport?['CUSTODY','CREATE']:p==='restore'?['VALIDATE']:['EXECUTE','RECONCILE'])];
      const allowed=[];
      for (const operation of ops) if (await can(actor,operation,job.scope_ref)) allowed.push(operation);
      if (p==='backup' && await can(actor,'RESTORE',job.reference)) allowed.push('REQUEST_RESTORE');
      if (!allowed.length) continue;
      const history=await many('SELECT action,occurred_at,details_json FROM b11c_job_events WHERE job_ref=? ORDER BY occurred_at,rowid',job.reference);
      result.push({reference:job.reference,purpose:p,scope:job.scope_ref,own:job.requester===actor,actions:allowed,
        history:history.map((entry)=>({action:entry.action,at:entry.occurred_at,details:['CREATED','RESTORED','VALIDATED'].includes(entry.action)?parse(entry):null}))});
    }
    return result;
  }
  return {
    can,queue,plan,verifyArchive,loadForCustody,
    checkpoint:()=>serial(checkpoint),
    prepare:(actor,options)=>serial(()=>createJob(actor,options)),
    approve:(actor,id)=>serial(()=>approve(actor,id)),
    create:(actor,id)=>serial(()=>writeArchive(actor,id)),
    recoveryOrder:(actor,id)=>serial(async()=>issueRecoveryOrder(actor,await jobFor(id))),
    restore:(actor,id)=>serial(()=>restore(actor,id)),
    validate:(actor,id)=>serial(()=>validateRecovery(actor,id)),
    disposition:(actor,id,options)=>serial(()=>witnessedChange(()=>executeDisposition(actor,id,options))),
    recordRestriction:(actor,id)=>serial(()=>witnessedChange(()=>recordRestriction(actor,id))),
    policyMutation:(work)=>serial(()=>witnessedChange(work)),
  };
}
