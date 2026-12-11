// Local customer custody qualification only. Never resolve a staff actor for a customer.
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {unstable_splitSqlQuery as splitSql} from 'wrangler';
import {validateBatch,limits} from './evidence-processor.mjs';
import {canonical} from './archive-format.mjs';
import customerPolicy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with {type:'json'};
import {sha256} from './evidence-image.mjs';
import intake from '../epic-l-policy2-intake/d1-store.js';
const mode='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=(status=403)=>{throw Object.assign(Error('Customer evidence request unavailable'),{status});};
const permittedPurpose=purpose=>customerPolicy.purposes[purpose]?.sources.includes('CUSTOMER')===true&&customerPolicy.purposes[purpose]?.syntheticUpload===true;
const renewalLimit=2;
const reservationMs=customerPolicy.syntheticLimits.reservationSeconds*1000;
const receiptPattern=/^rcpt_[a-f0-9]{32}$/;
const submissionPattern=/^browser-[a-f0-9-]{36}$/;
const groupPattern=/^b11f4_[a-f0-9-]{36}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
async function bounded(req,max){
 const size=Number(req.headers['content-length']);
 if(Number.isFinite(size)&&size>max)fail(413);
 const chunks=[];let total=0;
 for await(const b of req){total+=b.length;if(total>max)fail(413);chunks.push(b);}
 return Buffer.concat(chunks);
}
function samplePdf(){
 const stream='0.1 0.4 0.6 rg 20 20 180 120 re f\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
 let text='%PDF-1.7\n',offsets=[0];for(const [i,o] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}
 const start=Buffer.byteLength(text);return Buffer.from(text+'xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}
export async function createCustomerQuarantine(app,{now=Date.now,afterWrite=async()=>{}}={}){
 if(process.env.NODE_ENV==='production'||!app.bucket)fail();
 const {db,bucket}=app,q=(s,...a)=>db.prepare(s).bind(...a),one=(s,...a)=>q(s,...a).first();
 if((await one('SELECT purpose FROM staff_workspace_guard'))?.purpose!=='LOCAL_SYNTHETIC')fail();
 if(!await one("SELECT 1 FROM sqlite_schema WHERE name='b11f4_workspace'")){
  const sql=await readFile(new URL('../../migrations/epic-l-policy2-evidence-next/0019_synthetic_customer_quarantine.sql',import.meta.url),'utf8');
  await db.batch([...splitSql(sql).map(s=>q(s)),q('INSERT INTO b11f4_workspace VALUES(1,?)',mode)]);
 }
 if((await one('SELECT purpose FROM b11f4_workspace'))?.purpose!==mode)fail();
 if(!await one("SELECT 1 FROM sqlite_schema WHERE name='b11f4_renewals'")){
  const sql=await readFile(new URL('../../migrations/epic-l-policy2-evidence-next/0020_synthetic_customer_reservation_renewals.sql',import.meta.url),'utf8');
  await db.batch(splitSql(sql).map(s=>q(s)));
 }
 const samples=new Map();
 for(const [id,type,bytes] of [
  ['machine-photo','image/jpeg',await sharp({create:{width:640,height:480,channels:3,background:'#35657c'}}).jpeg().toBuffer()],
  ['detail-photo','image/png',await sharp({create:{width:480,height:640,channels:3,background:'#a86e36'}}).png().toBuffer()],
  ['purchase-document','application/pdf',samplePdf()]
 ])samples.set(id,{bytes,file:{reference:'fixture_'+id,digest:await sha256(bytes),size:bytes.length,mediaType:type}});
 const sessions=new Map();
 function session(req,res,{create=false}={}){
  const token=/(?:^|; )rhino_f4=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1],s=token&&sessions.get(hash(token));
  if(s&&s.expires>now())return s;
  if(!create)fail();
  for(const [k,v] of sessions)if(v.expires<=now())sessions.delete(k);
  if(sessions.size>=100)fail(429);
  const fresh=randomBytes(32).toString('hex'),digest=hash(fresh),created={digest,expires:now()+1800000};
  sessions.set(digest,created);
  res.setHeader('Set-Cookie','rhino_f4='+fresh+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800');return created;
 }
 async function claim(req,res,body){
  const s=session(req,res);
  if(!submissionPattern.test(body.idempotencyKey)||!['REGISTRATION','SUPPORT'].includes(body.kind))fail(422);
  const key=body.idempotencyKey;
  await q("INSERT OR IGNORE INTO b11f4_claims SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM intake_receipts WHERE idempotency_key=?)",key,s.digest,body.kind,s.expires,key).run();
  const c=await one('SELECT * FROM b11f4_claims WHERE submission_key=?',key);
  if(!c||c.session_digest!==s.digest||c.kind!==body.kind||c.expires_at<=now())fail();
 }
 async function authority(s,id){
  if(!receiptPattern.test(id)||s.expires<=now()||sessions.get(s.digest)!==s)fail();
  const r=await one(`SELECT r.* FROM intake_receipts r JOIN b11f4_claims c ON c.submission_key=r.idempotency_key AND c.kind=r.submission_kind JOIN b11f4_workspace w ON w.purpose=? WHERE r.receipt_id=? AND c.session_digest=? AND c.expires_at>? AND r.state='COMPLETED' AND r.receipt_token_revoked_at IS NULL AND r.receipt_token_expires_at>? AND r.production_authority=0 AND r.customer_activation_permitted=0`,mode,id,s.digest,now(),now());
  if(!r)fail();return r;
 }
 async function target(r,index){
  if(!Number.isInteger(index)||index<0||index>=r.target_count)fail(422);
  if(r.submission_kind==='REGISTRATION'){
   const row=await one('SELECT registration_id ref,record_json,customer_reference FROM private_registrations WHERE receipt_id=? AND command_id=?',r.receipt_id,r.command_id+':registration:'+(index+1));
   if(!row||row.customer_reference!==r.customer_reference)fail();
   return {ref:row.ref,version:JSON.parse(row.record_json).version,purposes:['PURCHASE','MACHINE_PHOTO']};
  }
  const row=await one("SELECT case_reference ref,record_json,state,safety_disposition,customer_reference FROM private_support_cases WHERE receipt_id=?",r.receipt_id);
  if(!row||row.customer_reference!==r.customer_reference||row.state==='CLOSED')fail();
  const payload=await one('SELECT payload_json FROM private_submission_payloads WHERE receipt_id=?',r.receipt_id);
  const category=JSON.parse(payload.payload_json).category;
  return {ref:row.ref,version:JSON.parse(row.record_json).version,purposes:row.safety_disposition!=='NO_HAZARD_REPORTED'?['SAFETY']:category==='WARRANTY_DECISION'?['WARRANTY','PURCHASE']:category==='SHIPPING_CLAIM'?['CARRIER']:['MACHINE_PHOTO']};
 }
 async function currentExpiry(g){
  const renewal=await one('SELECT MAX(expires_at) expiry FROM b11f4_renewals WHERE group_ref=?',g.reference);
  return Math.max(g.expires_at,renewal?.expiry??0);
 }
 async function context(s,group){
  if(!groupPattern.test(group))fail();
  const g=await one('SELECT * FROM b11f4_groups WHERE reference=?',group);
  if(!g||!permittedPurpose(g.purpose)||await currentExpiry(g)<=now())fail();
  const r=await authority(s,g.receipt_id);
  let t;for(let i=0;i<r.target_count;i++){const candidate=await target(r,i);if(candidate.ref===g.target_ref)t=candidate;}
  if(!t||t.version!==g.target_version||!t.purposes.includes(g.purpose))fail();
  return g;
 }
 async function verified(g,slot){
  const f=JSON.parse(g.manifest_json)[slot],key='b11f4/'+g.reference+'/'+slot+'/original';
  const o=await bucket.get(key);
  if(!o||o.size!==f.size)fail(409);
  const bytes=Buffer.from(await o.arrayBuffer());if(await sha256(bytes)!==f.digest)fail(409);
 }
 async function handle(req,res,url,origin){
  const path=url.pathname;
  if(!path.startsWith('/v1/customer-evidence/'))return false;
  const reply=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));return true;};
  try{
   const s=session(req,res);
   if(req.method==='GET'&&path==='/v1/customer-evidence/samples'){
    return reply(200,{samples:[...samples].map(([id,{file}])=>({id,size:file.size,mediaType:file.mediaType})),limits:{files:limits.files,bytesPerFile:limits.bytesPerFile,aggregateBytes:limits.aggregateBytes}});
   }
   if(req.method==='GET'&&path.startsWith('/v1/customer-evidence/sample/')){
    const sample=samples.get(path.split('/').at(-1));if(!sample)fail(404);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="generated-example"'});res.end(sample.bytes);return true;
   }
   if(req.headers.origin!==origin)fail();
   if(req.method==='POST'&&path==='/v1/customer-evidence/options'){
    if(req.headers['content-type']!=='application/json')fail(415);
    const b=JSON.parse(await bounded(req,4096));if(!exact(b,['receipt']))fail(422);
    const r=await authority(s,b.receipt),targets=[];
    for(let i=0;i<r.target_count;i++){const t=await target(r,i);targets.push({index:i,purposes:t.purposes.filter(permittedPurpose)});}
    return reply(200,{targets});
   }
   if(req.method==='POST'&&path==='/v1/customer-evidence/reserve'){
    if(req.headers['content-type']!=='application/json')fail(415);
    const b=JSON.parse(await bounded(req,4096));
    if(!exact(b,['receipt','targetIndex','purpose','samples'])||!Array.isArray(b.samples)||b.samples.some(x=>typeof x!=='string'||!samples.has(x)))fail(422);
    const r=await authority(s,b.receipt),t=await target(r,b.targetIndex);
    if(!t.purposes.includes(b.purpose)||!permittedPurpose(b.purpose))fail(422);
    const files=b.samples.map(id=>samples.get(id).file);validateBatch(files);
    if(b.purpose==='MACHINE_PHOTO'&&files.some(f=>!f.mediaType.startsWith('image/')))fail(422);
    const manifest=canonical(files),ref='b11f4_'+randomUUID();
    await q('INSERT OR IGNORE INTO b11f4_groups VALUES(?,?,?,?,?,?,?)',ref,r.receipt_id,t.ref,t.version,b.purpose,manifest,Math.min(now()+reservationMs,s.expires,r.receipt_token_expires_at)).run();
    const g=await one('SELECT * FROM b11f4_groups WHERE receipt_id=? AND target_ref=? AND purpose=?',r.receipt_id,t.ref,b.purpose);
    if(!g||g.manifest_json!==manifest||g.target_version!==t.version)fail(409);
    const time=now(),expiry=Math.min(time+reservationMs,s.expires,r.receipt_token_expires_at);
    if(await currentExpiry(g)<=time){
     if(expiry<=time)fail();
     // Append only: exact manifest and same initiating session, no new object keys or authority resurrection.
     await q(`INSERT INTO b11f4_renewals(group_ref,ordinal,renewed_at,expires_at)
      SELECT ?,count(*)+1,?,? FROM b11f4_renewals WHERE group_ref=?
      HAVING count(*)<? AND coalesce(max(expires_at),?)<=?`,g.reference,time,expiry,g.reference,renewalLimit,g.expires_at,time).run();
    }
    await context(s,g.reference);
    return reply(200,{group:g.reference,slots:files.length});
   }
   const m=/^\/v1\/customer-evidence\/upload\/(b11f4_[a-f0-9-]{36})\/([0-4])$/.exec(path);
   if(req.method==='PUT'&&m){
    if(req.headers['content-type']!=='application/octet-stream')fail(415);
    const g=await context(s,m[1]),slot=Number(m[2]),f=JSON.parse(g.manifest_json)[slot];
    if(!f)fail(422);
    const bytes=await bounded(req,f.size);
    if(bytes.length!==f.size||await sha256(bytes)!==f.digest)fail(422);
    const sample=[...samples.values()].find(x=>x.file.digest===f.digest);
    if(!sample||!sample.bytes.equals(bytes))fail(422);
    await context(s,g.reference);
    const key='b11f4/'+g.reference+'/'+slot+'/original';
    await bucket.put(key,bytes,{onlyIf:{etagDoesNotMatch:'*'},sha256:f.digest,httpMetadata:{contentType:'application/octet-stream'}});
    await verified(g,slot);await afterWrite({group:g.reference,slot});await context(s,g.reference);
    await q('INSERT OR IGNORE INTO b11f4_stored VALUES(?,?,?,?)',g.reference,slot,f.digest,new Date(now()).toISOString()).run();
    return reply(200,{state:'QUARANTINED',admission:false});
   }
   return reply(404,{code:'CUSTOMER_EVIDENCE_UNAVAILABLE'});
  }catch(e){return reply(e.status??422,{code:'CUSTOMER_EVIDENCE_UNAVAILABLE'});}
 }
 async function status(req,res,receipt){
  try{return intake.publicReceipt(await authority(session(req,res),receipt));}catch{return null;}
 }
 return {session,claim,handle,status};
}