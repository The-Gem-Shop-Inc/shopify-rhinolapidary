import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {unstable_splitSqlQuery as splitSql} from 'wrangler';
import {openB11C,trustedDdl} from './lib/epic-l-policy2/b11c-local.mjs';
import {createCustomerQuarantine} from '../server/epic-l-policy2-lifecycle/customer-quarantine.mjs';
import {createCustomerInspection} from '../server/epic-l-policy2-lifecycle/customer-inspection.mjs';
import {createCustomerPreservation} from '../server/epic-l-policy2-lifecycle/customer-preservation.mjs';
import {createSuccessorRecovery,executeSuccessorRecovery} from '../server/epic-l-policy2-lifecycle/successor-recovery.mjs';
import {readSuccessorSnapshotRows} from '../server/epic-l-policy2-lifecycle/archive-snapshot.mjs';
import {createSuccessorDisposition} from '../server/epic-l-policy2-lifecycle/successor-disposition.mjs';
import {sha256} from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
import {verifySuccessorBundle} from '../server/epic-l-policy2-lifecycle/successor-archive.mjs';
const migrations=['0016_synthetic_attachment_groups.sql','0017_synthetic_attachment_review.sql','0018_synthetic_successor_disposition.sql','0019_synthetic_customer_quarantine.sql','0020_synthetic_customer_reservation_renewals.sql','0021_synthetic_customer_inspection.sql','0022_synthetic_customer_preservation.sql'];
test('F4 evidence in full detached B11D5 backup and recovery', {timeout:240000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'rhino-f4-successor-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 const open=async()=>({...await openB11C({directory:join(dir,'workspace')}),customerEvidence:true});
 app=await open();
 const q=(s,...a)=>app.db.prepare(s).bind(...a),{reviewer,approver,visitor}=app.actors;
 const sql=await Promise.all(migrations.map(n=>readFile(new URL('../migrations/epic-l-policy2-evidence-next/'+n,import.meta.url),'utf8')));
 await app.db.batch([...sql.slice(0,3).flatMap(s=>splitSql(s).map(x=>q(x))),q("INSERT INTO b11d2_workspace VALUES(1,'LOCAL_SYNTHETIC_ATTACHMENT_GROUPS')")]);
 const custody=await createCustomerQuarantine(app);
 const env='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE';
 const inspection=await createCustomerInspection(app,{environment:env});
 await createCustomerPreservation(app,{environment:env,directory:join(dir,'f4-preservation'),keys:app.keys});
 let cookie;custody.session({headers:{}},{setHeader:(k,v)=>{cookie=v.split(';')[0];}},{create:true});
 // Real loopback intake, followed by customer adapter requests using the initiating session.
 async function submit(kind){
  const catalog=await fetch(app.url+'/v1/catalog').then(r=>r.json()),k=kind.toLowerCase();
  const body={schemaVersion:'1.0.0',kind,contact:{email:'fixture@example.invalid'},idempotencyKey:'browser-'+randomUUID(),turnstileToken:'b08b2-test-pass:private_'+k+':127.0.0.1:'+randomUUID(),...(kind==='REGISTRATION'?{machines:[{machineKey:catalog.machines[0].machineKey,firstUseState:'UNKNOWN'}]}:{machineKey:catalog.machines[0].machineKey,summary:'SYNTHETIC: F4 successor safety',category:'TECHNICAL_GUIDANCE',safetyConcern:'YES'})};
  await custody.claim({headers:{cookie}},{},body);
  const r=await fetch(app.url+'/v1/intake/'+k,{method:'POST',headers:{Origin:app.url,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json();assert.equal(r.status,202,JSON.stringify(d));return d.receipt.receiptId;
 }
 async function request(method,path,value){
  const bytes=Buffer.isBuffer(value)?value:value===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(value));
  const req=Object.assign(Readable.from([bytes]),{method,headers:{cookie,origin:app.url,'content-type':Buffer.isBuffer(value)?'application/octet-stream':'application/json','content-length':String(bytes.length)}});
  let status,body;await custody.handle(req,{writeHead:c=>{status=c;},end:b=>{body=b;}},new URL(path,app.url),app.url);
  assert.equal(status,200,typeof body==='string'?body:undefined);return typeof body==='string'?JSON.parse(body):body;
 }
 const groups=[];
 for(const [kind,purpose,sample] of [['REGISTRATION','PURCHASE','purchase-document'],['SUPPORT','SAFETY','detail-photo']]){
  const receipt=await submit(kind);
  const {group}=await request('POST','/v1/customer-evidence/reserve',{receipt,targetIndex:0,purpose,samples:[sample]});
  const bytes=await request('GET','/v1/customer-evidence/sample/'+sample);
  await request('PUT','/v1/customer-evidence/upload/'+group+'/0',bytes);
  for(const [actor,op] of [[reviewer,'inspect'],[approver,'review'],[approver,'preview']])await q('INSERT INTO b11f4_review_grants VALUES(?,?,?,1,1)',group,actor,op).run();
  assert.equal((await inspection.process(reviewer,group,0)).state,'AWAITING_REVIEW');
  await inspection.decide(approver,group,0,'APPROVED_SYNTHETIC');
  groups.push({group,receipt,digest:await sha256(bytes),purpose});
 }
 const recovery=await createSuccessorRecovery(app);await recovery.checkpoint();
 await assert.rejects(readSuccessorSnapshotRows(app.db),{code:'ARCHIVE_SCHEMA_CHANGED'});
 const disposition=createSuccessorDisposition(app,recovery);
 await assert.rejects(disposition.prepare({actor:reviewer,group:groups[1].group}),{code:'ARCHIVE_ACCESS_DENIED'});
 await recovery.change(()=>q("INSERT INTO b11c_grants VALUES(?,?,?,1,1,?)",reviewer,'DISPOSITION',groups[1].group,'2035-01-01T00:00:00.000Z').run());
 await assert.rejects(disposition.prepare({actor:reviewer,group:groups[1].group}),{code:'ARCHIVE_INACTIVE'});
 assert.ok(await app.bucket.head('b11f4/'+groups[1].group+'/0/original'));
 const backup=async()=>{const id=(await app.service.prepare(reviewer,{purpose:'backup',scope:'disaster_recovery_backup',command:randomUUID()})).reference;await app.service.approve(approver,id);return recovery.capture({id,actor:reviewer});};
 await app.bucket.put('b11f4/unknown-synthetic-fixture',Buffer.from('unknown'));
 await assert.rejects(backup(),{code:'ARCHIVE_UNKNOWN_OBJECT'});
 await app.bucket.delete('b11f4/unknown-synthetic-fixture');
 const first=await backup();assert.equal(first.members,6);assert.ok(Object.values(first.unresolved).every(n=>n===0));
 const checked=await verifySuccessorBundle(app,{directory:join(app.dir,'successor-preservation'),id:first.id,actor:approver,expectedDigest:first.digest});assert.equal(checked.members,6);
 await assert.rejects(verifySuccessorBundle({...app,customerEvidence:false},{directory:join(app.dir,'successor-preservation'),id:first.id,actor:approver,expectedDigest:first.digest}),{code:'ARCHIVE_MANIFEST'});
 const oldRef=await recovery.prepare({actor:reviewer,id:first.id}),old=await recovery.approve({actor:approver,reference:oldRef});
 await recovery.change(()=>q("UPDATE b11f4_review_grants SET active=0,version=version+1 WHERE staff_ref=? AND operation='preview'",approver).run());
 const ddl=trustedDdl({successorMigrations:sql});
 await assert.rejects(executeSuccessorRecovery(old,recovery.detached,{ddl}),{code:'RECOVERY_RESTRICTIONS_CHANGED'});
 await assert.rejects(recovery.prepare({actor:reviewer,id:first.id}),{code:'RECOVERY_CUSTOMER_EVIDENCE_CHANGED'});
 const next=await backup();const ref=await recovery.prepare({actor:reviewer,id:next.id}),signed=await recovery.approve({actor:approver,reference:ref}),detached=recovery.detached;
 await app.close();app=null;
 const report=await executeSuccessorRecovery(signed,detached,{ddl});
 assert.equal(report.objects,6);assert.equal(report.activation,false);assert.equal(report.sessions,false);
 await assert.rejects(executeSuccessorRecovery(signed,detached,{ddl}),{code:'RECOVERY_ORDER_USED'});
 const target=await detached.reopenTarget(report.target);
 try{
  const tq=(s,...a)=>target.db.prepare(s).bind(...a);
  for(const n of ['b11f4_workspace','b11f4_claims','b11f4_preservation_workspace','b11f4_preservation_grants','b11f4_preservation_jobs','b11f4_preservation_approvals'])assert.equal(await tq('SELECT count(*) n FROM '+n).first('n'),0);
  assert.equal(await tq('SELECT count(*) n FROM b11f4_review_grants WHERE active=1').first('n'),0);
  assert.equal(await tq('SELECT count(*) n FROM b11f4_current_review_grants').first('n'),0);
  assert.equal(await tq('SELECT count(*) n FROM b11f4_review_decisions').first('n'),2);
  for(const g of groups){
   assert.equal(await tq('SELECT receipt_token_hash FROM intake_receipts WHERE receipt_id=?',g.receipt).first('receipt_token_hash'),'DISABLED');
   assert.equal(await sha256(Buffer.from(await (await target.bucket.get('b11f4/'+g.group+'/0/original')).arrayBuffer())),g.digest);
   assert.ok(await target.bucket.head('b11f4/'+g.group+'/0/preview'));
  }
 }finally{await target.close();}
 app=await open();const verifier=await createSuccessorRecovery(app);
 const checkedReport=await verifier.validate({actor:approver,reference:ref,ddl});assert.equal(checkedReport.state,'VERIFIED_ISOLATED_CANDIDATE');
 console.log(JSON.stringify({tables:report.tables,objects:report.objects,customerObjects:4,reviewDecisions:2,actualScans:2,restoredCustomerAuthority:0,oldArchiveDenied:true,detached:true,validated:true,activation:false}));
});
