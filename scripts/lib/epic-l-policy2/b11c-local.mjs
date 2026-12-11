import { existsSync } from 'node:fs';
import { mkdir,mkdtemp,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { actors,openB11Demo } from './b11a-local.mjs';
import { submitB09B } from './b09b-local.mjs';
import { samplePng } from './b11b-fixture.mjs';
import { createEvidenceObjects } from '../../../server/epic-l-policy2-lifecycle/evidence-objects.mjs';
import { createEvidenceRepository,evidenceMode } from '../../../server/epic-l-policy2-lifecycle/evidence.mjs';
import { createArchiveService,archiveEnvironment } from '../../../server/epic-l-policy2-lifecycle/archive-service.mjs';
import { archiveCustody,restrictionRegister,syntheticAuthorities,publish,readBounded } from '../../../server/epic-l-policy2-lifecycle/archive-custody.mjs';
import { canonical,decodeCanonical,fail,hashDocument,reference } from '../../../server/epic-l-policy2-lifecycle/archive-format.mjs';
import { sha256 } from '../../../server/epic-l-policy2-lifecycle/evidence-image.mjs';
import { migratedSQLite } from '../../validate-epic-l-policy2-b11a-inventory.mjs';
import resourceAdmin from './resource-admin-fixture.js';
import localPaths from '../../../server/epic-l-policy2-resource-admin/local-persistence.js';
import disposition from '../../../data/epic-l-policy2-b11c-disposition-policy.json' with {type:'json'};

const root=fileURLToPath(new URL('../../../',import.meta.url));
const migration='0015_synthetic_archives_and_disposition.sql';
const farFuture='2035-01-01T00:00:00.000Z';
const fixedClock=()=> '2026-12-10T16:00:00.000Z';

export function trustedDdl({successorMigrations=[]}={}) {
  const db=migratedSQLite({includeArchives:true});
  try {
    for(const migration of successorMigrations) db.exec(migration);
    const rows=db.prepare("SELECT type,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid").all();
    return {tables:rows.filter(({type})=>type==='table').map(({sql})=>sql),
      post:rows.filter(({type})=>type!=='table').map(({sql})=>sql)};
  } finally { db.close(); }
}
async function targetRuntime(rootDirectory,identity) {
  if (!reference(identity) || !/^b11c_restore_[a-f0-9-]{36}$/.test(identity)) fail('RECOVERY_TARGET_IDENTITY');
  const directory=join(rootDirectory,identity);
  if (!existsSync(join(directory,'.b11c-isolated-target'))) fail('RECOVERY_TARGET_IDENTITY');
  const options=convertV4MiniflareOptions({host:'127.0.0.1',port:0,compatibilityDate:'2026-10-30',
    script:"export default {fetch:()=>new Response(null,{status:404})}",modules:true,
    d1Databases:{DB:identity.slice('b11c_restore_'.length)},r2Buckets:{EVIDENCE:identity}});
  options.resourcePersistencePath=join(directory,'workerd');
  const workerd=new Miniflare(options);
  try {
    const [db,bucket]=await Promise.all([workerd.getD1Database('DB'),workerd.getR2Bucket('EVIDENCE')]);
    return {identity,directory,db,bucket,close:()=>workerd.dispose()};
  } catch (error) {await workerd.dispose();throw error;}
}
async function install(db) {
  const present=await db.prepare("SELECT name FROM sqlite_schema WHERE name='b11c_workspace'").first();
  if (present) return;
  const file=await readFile(join(root,'migrations','epic-l-policy2-staff',migration),'utf8');
  await db.batch([...splitSql(file).map((sql)=>db.prepare(sql)),
    db.prepare("INSERT INTO b11c_workspace VALUES (1,?,'LOCAL_SYNTHETIC_ARCHIVE',0)").bind('b11c_source_'+randomUUID()),
    db.prepare('INSERT INTO b09b_local_migrations VALUES (?)').bind(migration)]);
}

async function seed(source,objects) {
  const {db,store,url}=source;
  const query=(sql,...params)=>db.prepare(sql).bind(...params);
  const already=await query("SELECT 1 FROM b11c_grants WHERE scope_ref='administrative_archive' LIMIT 1").first();
  if (already) return;
  const repo=createEvidenceRepository(db,objects,{environment:evidenceMode,inspect:async ({digest})=>({status:'accepted',source:'SYNTHETIC_FIXTURE',digest})});
  const disposable=await query("SELECT * FROM private_support_cases WHERE state='SUBMITTED' LIMIT 1").first();
  const safety=await query("SELECT * FROM private_support_cases WHERE state='SAFETY_HOLD' LIMIT 1").first();
  const pending=await submitB09B(url,{submissionKey:'b11c-additional-ordinary',summary:'B11C separate ordinary case'});
  const ordinary=await query('SELECT * FROM private_support_cases WHERE receipt_id=?',pending.receipt.receiptId).first();
  const registration=await query("SELECT customer_reference FROM intake_receipts WHERE submission_kind='REGISTRATION' LIMIT 1").first();
  const ordinaryScope=ordinary.customer_reference;
  await db.batch([
    query('INSERT OR IGNORE INTO b11_subject_verifications VALUES (?,?,?)',ordinaryScope,'b11c_synthetic_subject_ordinary',farFuture),
    query('INSERT OR IGNORE INTO b11_subject_verifications VALUES (?,?,?)',registration.customer_reference,'b11c_synthetic_subject_registration',farFuture),
  ]);
  for (const [row,color,admit] of [[disposable,30,true],[safety,55,false]]) {
    const bytes=samplePng({color});
    const file=await repo.reserve(actors.reviewer,{caseRef:row.case_reference,purpose:'MACHINE_PHOTO',command:'b11c_seed_sample_'+color,
      digest:await sha256(bytes),size:bytes.byteLength,mediaType:'image/png'});
    await repo.upload(actors.reviewer,file.reference,new Blob([bytes]).stream(),'image/png');
    if (admit) await repo.admit(actors.approver,file.reference);
    const record=await query('SELECT * FROM b11_evidence_reservations WHERE reference=?',file.reference).first();
    await db.batch([
      query('INSERT OR IGNORE INTO b11c_private_marks VALUES (?,?,?,?,?)',file.reference,row.case_reference,record.event_ref,row.customer_reference,disposition.revision),
      query('INSERT OR IGNORE INTO b11c_private_payloads VALUES (?,?)',file.reference,'Generated B11C private payload '+color),
    ]);
  }
  const record=JSON.parse(disposable.record_json);
  record.state='CLOSED'; record.version++;
  await db.batch([
    query("UPDATE private_support_cases SET state='CLOSED',record_json=? WHERE case_reference=?",JSON.stringify(record),disposable.case_reference),
    query('INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json) VALUES (?,?,?,?,?,?)',
      'b11c_synthetic_closed',disposable.receipt_id,disposable.case_reference,'B11C_SYNTHETIC_CASE_CLOSED',new Date().toISOString(),'{}'),
  ]);
  await store.placeHold(actors.reviewer,{subject:safety.customer_reference,caseRef:safety.case_reference,kind:'LEGAL',evidence:'b11c_synthetic_safety_hold'});
  for (const scope of [ordinaryScope,registration.customer_reference]) {
    const request=await store.createRequest(actors.reviewer,scope,'export');
    const {evidence_ref}=await query('SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?',scope).first();
    for (const [index,state] of ['VERIFIED','AUTHORIZED','DISCOVERED','ASSESSED','APPROVED','READY','RECORDED'].entries()) {
      await store.advanceRequest(index===4||index===5?actors.approver:actors.reviewer,
        {...request,state,version:index+1,evidence:evidence_ref});
    }
  }
  const marks=(await query('SELECT reference FROM b11c_private_marks').all()).results.map(({reference})=>reference);
  const allCases=(await query('SELECT case_reference FROM private_support_cases').all()).results.map(({case_reference})=>case_reference);
  const exportScopes=['administrative_archive','disaster_recovery_backup',ordinaryScope,registration.customer_reference,...allCases];
  const statements=[];
  const grants=(actor,ops,scopes)=>ops.forEach((operation)=>scopes.forEach((scope)=>
    statements.push(query('INSERT INTO b11c_grants VALUES (?,?,?,1,1,?)',actor,operation,scope,farFuture))));
  grants(actors.reviewer,['PREPARE','CREATE'],exportScopes);
  grants(actors.approver,['APPROVE','CUSTODY'],exportScopes);
  grants(actors.scoped,['PREPARE'],[ordinary.case_reference]);
  grants(actors.reviewer,['RESTORE'],['*']);
  grants(actors.approver,['RESTORE_APPROVE','VALIDATE'],['*']);
  grants(actors.reviewer,['DISPOSITION','EXECUTE','RECONCILE'],marks);
  grants(actors.approver,['DISPOSITION_APPROVE'],marks);
  grants(actors.reviewer,['RECONCILE_IDENTITY'],[actors.scoped]);
  grants(actors.approver,['APPROVE_IDENTITY_RESTRICTION'],[actors.scoped]);
  await db.batch(statements);
}

export async function openB11C({directory,hook,objectAdapter,extraDisposableFixture=false}={}) {
  if (process.env.NODE_ENV==='production') fail('ARCHIVE_INACTIVE');
  const dir=localPaths.assertOutsideRepository(root,directory || join(await mkdtemp(join(tmpdir(),'rlcc-b11c-')),'workspace'));
  const marker=join(dir,'.b11c-local');
  if (existsSync(dir)&&!existsSync(marker)) fail('ARCHIVE_LOCAL_DIRECTORY_REQUIRED');
  await mkdir(dir,{recursive:true,mode:0o700});
  if (!existsSync(marker)) await writeFile(marker,archiveEnvironment,{flag:'wx',mode:0o600});
  if (await readFile(marker,'utf8')!==archiveEnvironment) fail('ARCHIVE_LOCAL_DIRECTORY_REQUIRED');
  const app=await openB11Demo({directory:join(dir,'source'),evidence:true,extraDisposableFixture});
  try {
    await install(app.db);
    const bucketObjects=createEvidenceObjects(app.bucket);
    await seed(app,bucketObjects);
    const objects=objectAdapter?.(bucketObjects) || bucketObjects;
    const keys=await syntheticAuthorities(join(dir,'separate-synthetic-authority'),{
      allowCreate:!existsSync(join(dir,'encrypted-archives'))&&!existsSync(join(dir,'independent-checkpoints')),
    });
    const custody=await archiveCustody(join(dir,'encrypted-archives'));
    const {source_ref}=await app.db.prepare('SELECT source_ref FROM b11c_workspace').first();
    const register=await restrictionRegister(join(dir,'restriction-register'),join(dir,'independent-checkpoints'),source_ref,keys.register);
    const resources=resourceAdmin.createB07ResourceAdminSystem({clock:fixedClock});
    const validateResources=(value)=>resources.administration.validateArchive(value);
    const resourcePath=join(dir,'b07-source.json');
    if (!existsSync(resourcePath)) await publish(dir,'b07-source.json',Buffer.from(canonical(
      resources.administration.exportRegistry({actor:resources.actors.productOwner}))));
    const readResources=()=>readBounded(resourcePath,2*1024*1024).then((bytes)=>decodeCanonical(bytes,2*1024*1024));
    function verifyResourceRecords(archive,restored) {
      validateResources(restored);
      if (hashDocument(restored.resources)!==hashDocument(archive.resources)||
        hashDocument(restored.audit.slice(0,archive.audit.length))!==hashDocument(archive.audit)) fail('ARCHIVE_RESOURCE_REVISION');
    }
    const restoreRoot=join(dir,'recovery-targets');
    const orderDir=join(dir,'detached-recovery-orders');
    await mkdir(orderDir,{recursive:true,mode:0o700});
    const source={...app,dir,bucket:app.bucket,objects,keys,custody,register,ddl:trustedDdl(),validateResources,readResources,
      async saveRecoveryOrder(id,value){
        if (!/^b11c_job_[a-f0-9-]{36}$/.test(id)) fail('RECOVERY_ORDER_INVALID');
        const name=id+'.json';
        const bytes=Buffer.from(canonical(value));
        try {await publish(orderDir,name,bytes);}
        catch(error) {
          if(error.code!=='EEXIST') throw error;
          const prior=await readBounded(join(orderDir,name),4096);
          if (!prior.equals(bytes)) fail('RECOVERY_ORDER_CHANGED');
        }
        return value;
      },
      async reserveRecoveryOrder(order){
        if (!/^b11c_job_[a-f0-9-]{36}$/.test(order.reference)) fail('RECOVERY_ORDER_INVALID');
        try {await publish(orderDir,order.reference+'.used',Buffer.from(canonical({reference:order.reference,digest:hashDocument(order)})));}
        catch(error) {if(error.code==='EEXIST') fail('RECOVERY_ORDER_USED');throw error;}
      },
      async openTarget(id='b11c_restore_'+randomUUID()){
        if(!/^b11c_restore_[a-f0-9-]{36}$/.test(id)) fail('RECOVERY_TARGET_IDENTITY');
        const directory=join(restoreRoot,id);
        if(existsSync(directory)) fail('RECOVERY_TARGET_NOT_EMPTY');
        await mkdir(directory,{recursive:true,mode:0o700});
        await writeFile(join(directory,'.b11c-isolated-target'),archiveEnvironment,{flag:'wx',mode:0o600});
        return targetRuntime(restoreRoot,id);
      },
      reopenTarget:(id)=>targetRuntime(restoreRoot,id),
      async restoreResources(archive,target){
        const registry=resourceAdmin.createB07ResourceAdminSystem({clock:fixedClock,importB05:false});
        registry.administration.importRegistry({actor:registry.actors.productOwner,commandId:'b11c_synthetic_restore_'+randomUUID(),archive});
        const restored=registry.administration.exportRegistry({actor:registry.actors.productOwner});
        verifyResourceRecords(archive,restored);
        await publish(target,'b07-restored.json',Buffer.from(canonical(restored)));
        return restored.resources.length;
      },
      async verifyRestoredResources(archive,target){
        const value=decodeCanonical(await readBounded(join(target,'b07-restored.json'),2*1024*1024),2*1024*1024);
        verifyResourceRecords(archive,value);
      },
    };
    const service=createArchiveService(source,{environment:archiveEnvironment,hook});
    if (!existsSync(join(dir,'independent-checkpoints','00000001.json'))) await service.checkpoint();
    const choices={
      case:(await app.db.prepare('SELECT case_reference AS reference,state FROM private_support_cases ORDER BY state,case_reference').all()).results,
      portability:(await app.db.prepare(`SELECT DISTINCT q.subject_ref AS reference,r.submission_kind AS kind FROM b11_requests q
        JOIN intake_receipts r ON r.customer_reference=q.subject_ref WHERE q.state='RECORDED' AND q.kind='export'`).all()).results,
      disposition:(await app.db.prepare(`SELECT m.reference,c.state FROM b11c_private_marks m JOIN private_support_cases c ON c.case_reference=m.case_ref`).all()).results,
    };
    return {...source,service,choices,actors,sourceIdentity:source_ref};
  } catch (error) {await app.close();throw error;}
}
