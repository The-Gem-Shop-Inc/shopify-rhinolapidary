// F5 local synthetic status-only recovery. No evidence, staff or production authority.
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import intake from '../epic-l-policy2-intake/d1-store.js';
const {publicReceipt}=intake;
const hash=v=>createHash('sha256').update(v).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
const id=()=>randomBytes(16).toString('hex');
const receiptPattern=/^rcpt_[a-f0-9]{32}$/;
const challengePattern=/^f5c_[a-f0-9]{32}$/;
const codePattern=/^[a-f0-9]{64}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const deny=(status=404)=>{throw Object.assign(Error('Request status unavailable'),{status});};
const sessionMs=30*60000,challengeMs=5*60000,grantMs=10*60000;
const maximumSessions=100,maximumChallenges=200,maximumRequests=5,maximumAttempts=5;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
async function json(req){
 if(req.headers['content-type']!=='application/json')deny(415);
 const chunks=[];let count=0;
 for await(const chunk of req){count+=chunk.length;if(count>4096)deny(413);chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks));}catch{deny(422);}
}
export async function createCustomerReceiptRecovery(app,{environment,initiator,deliverFixture,now=Date.now}={}){
 if(environment!=='LOCAL_SYNTHETIC_CUSTOMER_QUARANTINE'||process.env.NODE_ENV==='production'||typeof initiator!=='function')deny(403);
 if(deliverFixture!==undefined&&typeof deliverFixture!=='function')deny(403);
 const db=app.db,q=(s,...a)=>db.prepare(s).bind(...a),one=(s,...a)=>q(s,...a).first();
 if((await one('SELECT purpose FROM staff_workspace_guard'))?.purpose!=='LOCAL_SYNTHETIC'||(await one('SELECT purpose FROM b11f4_workspace'))?.purpose!==environment)deny(403);
 const sessions=new Map(),challenges=new Map(),rate=new Map();
 function prune(time){
  for(const [k,s] of sessions)if(s.expires<=time)sessions.delete(k);
  for(const [k,c] of challenges)if(c.expires<=time||!sessions.has(c.session))challenges.delete(k);
  for(const [k,v] of rate)if(v.expires<=time)rate.delete(k);
 }
 function freshSession(res,time){
  if(sessions.size>=maximumSessions)deny(429);
  const token=secret(),digest=hash(token),s={digest,expires:time+sessionMs,requests:0,grant:null};
  sessions.set(digest,s);
  res.setHeader('Set-Cookie','rhino_f5='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800');
  return s;
 }
 function session(req,res,{create=false}={}){
  const time=now();prune(time);
  const token=/(?:^|; )rhino_f5=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1],s=token&&sessions.get(hash(token));
  if(s&&s.expires>time)return s;
  if(!create)deny();return freshSession(res,time);
 }
 async function lookup(receipt){
  if(!receiptPattern.test(receipt))return null;
  return one("SELECT r.* FROM intake_receipts r JOIN private_contact_values c ON c.contact_reference=r.contact_reference AND c.receipt_id=r.receipt_id CROSS JOIN staff_workspace_guard s CROSS JOIN b11f4_workspace w WHERE r.receipt_id=? AND c.email='synthetic@example.invalid' AND r.production_authority=0 AND r.customer_activation_permitted=0 AND r.receipt_token_revoked_at IS NULL AND r.receipt_token_hash<>'DISABLED' AND s.purpose='LOCAL_SYNTHETIC' AND w.purpose=?",receipt,environment);
 }
 const binding=r=>({receipt:r.receipt_id,subject:r.customer_reference,contact:r.contact_reference,version:r.receipt_token_version});
 const bound=(r,b)=>!!r&&b.receipt===r.receipt_id&&b.subject===r.customer_reference&&b.contact===r.contact_reference&&b.version===r.receipt_token_version;
 async function begin(s,b){
  if(!exact(b,['receipt'])||typeof b.receipt!=='string'||!receiptPattern.test(b.receipt))deny(422);
  if(++s.requests>maximumRequests||challenges.size>=maximumChallenges)deny(429);
  const time=now(),challenge='f5c_'+id(),code=secret(),expires=Math.min(s.expires,time+challengeMs);
  const c={session:s.digest,receipt:b.receipt,digest:hash(challenge+':'+code),expires,attempts:0,consumed:false,verifiedBinding:null};challenges.set(challenge,c);
  // Per-receipt budget; existence and delivery outcome never affect the public response.
  let r=rate.get(b.receipt);
  if(!r&&rate.size<maximumChallenges){r={count:0,expires:time+10*60000};rate.set(b.receipt,r);}
  if(r&&++r.count<=3&&deliverFixture){
   const row=await lookup(b.receipt);
   if(row){
    try{
     await deliverFixture({challenge,code,receipt:row.receipt_id,contactReference:row.contact_reference,expiresAt:expires,environment:'LOCAL_SYNTHETIC_VERIFIER_ONLY'});
     c.verifiedBinding=binding(row);
    }catch{/* Delivery failures are indistinguishable from unknown receipts. */}
   }
  }
  return {challenge,message:'If recovery is available, use the verification code supplied by the separate local fixture.'};
 }
 async function verify(s,b,res){
  if(!exact(b,['challenge','code'])||typeof b.challenge!=='string'||!challengePattern.test(b.challenge)||typeof b.code!=='string'||!codePattern.test(b.code))deny();
  const c=challenges.get(b.challenge);
  if(!c||c.session!==s.digest||c.expires<=now()||c.consumed||c.attempts>=maximumAttempts)deny();
  c.attempts++;
  if(!same(c.digest,hash(b.challenge+':'+b.code))||!c.verifiedBinding)deny();
  // Consume synchronously before awaiting D1; a concurrent redemption cannot succeed.
  c.consumed=true;
  const row=await lookup(c.receipt),time=now();
  if(!bound(row,c.verifiedBinding)||time>=c.expires||sessions.get(s.digest)!==s||s.expires<=time)deny();
  sessions.delete(s.digest);
  const next=freshSession(res,time);
  next.grant={...c.verifiedBinding,expires:Math.min(next.expires,time+grantMs)};
  return {receipt:publicReceipt(row)};
 }
 async function read(s,b,req,res){
  if(!exact(b,['receipt'])||typeof b.receipt!=='string'||!receiptPattern.test(b.receipt))deny();
  if(s.grant?.receipt===b.receipt&&s.grant.expires>now()){
   const row=await lookup(b.receipt);
   if(!bound(row,s.grant)||s.grant.expires<=now()||sessions.get(s.digest)!==s)deny();
   return {receipt:publicReceipt(row)};
  }
  // The existing initiating session can read its own completed receipt, not adopt another.
  const receipt=await initiator(req,res,b.receipt);
  if(!receipt||receipt.receiptId!==b.receipt||sessions.get(s.digest)!==s||s.expires<=now())deny();
  return {receipt};
 }
 async function handle(req,res,url,origin){
  if(!url.pathname.startsWith('/v1/customer-status/'))return false;
  const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));return true;};
  try{
   if(req.method!=='POST'||req.headers.origin!==origin)deny(403);
   const s=session(req,res),b=await json(req);
   if(sessions.get(s.digest)!==s||s.expires<=now())deny();
   if(url.pathname==='/v1/customer-status/begin')return reply(202,await begin(s,b));
   if(url.pathname==='/v1/customer-status/verify')return reply(200,await verify(s,b,res));
   if(url.pathname==='/v1/customer-status/read')return reply(200,await read(s,b,req,res));
   deny();
  }catch(e){return reply(e.status??404,{code:'CUSTOMER_STATUS_UNAVAILABLE'});}
 }
 return Object.freeze({session,handle});
}
