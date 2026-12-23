// Only copied into a verified disposable RECON-04 export. No network clients.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,hash,randomBytes,randomUUID,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstat,realpath,rm,readdir,readFile} from 'node:fs/promises';
import {dirname,basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDetachedCustodyFixture} from '../lib/epic-l-policy2/r4c-fixture-custody-review.mjs';
import {canonicalSettlementReceipt} from '../lib/epic-l-policy2/r4c-settlement-review.mjs';

const sha=b=>hash('sha256',b);
const nonce=()=>randomBytes(16).toString('hex');
const mode='LOCAL_SYNTHETIC_R4C_RECON04_FIXTURE';
const photo='c1e8002f27b8364341ba8f4a842a36fc82b420695dd1c3a25d7ca01a5dceeff1';
const absent=p=>assert.rejects(lstat(p),{code:'ENOENT'});
const replay=String.raw`
import {openDetachedSettlementLedger} from './scripts/lib/epic-l-policy2/r4c-durable-settlement-review.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {path,receipt,signature,key}=JSON.parse(readFileSync(0,'utf8'));
const ledger=openDetachedSettlementLedger({mode:'LOCAL_SYNTHETIC_R4C_SETTLEMENT_REVIEW',path});
try{
  assert.deepEqual(ledger.status(receipt.runId),{registered:true,redeemed:true});
  assert.throws(()=>ledger.redeem(receipt,signature,key),{message:'RECON03 LEDGER REFUSED'});
}finally{ledger.close();}
`;

// Distinct synthetic labels, never scheduled case variants.
for(const orphan of [true,false])test(orphan?'unconfirmed object alone prevents review after revoke':
  'nonempty signed disposal, independent absence and fresh process refusal',{timeout:120000},async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const scope={caseId:'R4-C10',variant:orphan?'offline-retain':'offline-clean',tupleSha256:sha(randomBytes(32))};
  const f=await createDetachedCustodyFixture({...scope,mode,reviewerKeySha256:sha(publicKey.export({type:'spki',format:'der'}))});
  assert.equal(dirname(f.root),await realpath(tmpdir()));
  assert.match(basename(f.root),/^rhino-recon03-settlement-[a-zA-Z0-9]+$/);
  assert.equal(f.storage,join(f.root,'disposable-d1-r2'));
  assert.ok(!['db','bucket','serviceBinding'].some(k=>k in f));
  const empty=await f.observe();
  assert.equal(empty.objectCount,0);
  const s=await f.invoke('establish',{source:'fixture-'+randomUUID(),mode:'START_OR_RESUME',stamp:f.now(),nonce:nonce()});
  const invoke=(op,x={})=>f.invoke(op,{credential:s.credential,nonce:nonce(),stamp:f.now(),...x});
  const body={kind:'SUPPORT',schemaVersion:'1.0.0',contact:{email:'synthetic@example.invalid'},category:'TECHNICAL_GUIDANCE',
    summary:'SYNTHETIC: Example machine question',safetyConcern:'NO',idempotencyKey:'browser-'+randomUUID(),
    turnstileToken:'b08b2-test-pass:private_support:127.0.0.1:'+randomUUID()};
  const {receipt:r}=await invoke('submit',{kind:body.kind,body});
  assert.equal(r.state,'COMPLETED');
  const g=await invoke('reserve',{receipt:r.receiptId,targetIndex:0,purpose:'MACHINE_PHOTO',samples:['machine-photo']});
  const bytes=await invoke('sample',{sample:'machine-photo'});
  assert.equal(sha(bytes),photo);
  if(orphan)f.arm('afterEvidenceWrite','FAIL');
  const put=invoke('upload',{group:g.group,slot:0,reservationVersion:g.version,bytes});
  if(orphan)await assert.rejects(put,/UNAVAILABLE|REFUSED/);
  else assert.deepEqual(await put,{state:'QUARANTINED',admission:false});
  const exitNonce=nonce();
  assert.deepEqual(await invoke('revoke',{nonce:exitNonce}),{revoked:true});
  f.freeze();
  const final=await f.sealed();
  assert.ok(Object.values(final.authority).every(n=>n===0));
  assert.equal(final.counts.b12ar3b_intent,1);
  assert.equal(final.counts.b12ar3b_stored,Number(!orphan));
  assert.equal(final.custody.counts.unconfirmedObject,Number(orphan));
  assert.equal(final.custody.counts.confirmed,Number(!orphan));
  assert.equal(final.custody.unresolved,Number(orphan));
  assert.equal(final.objectCount,1);
  const objects=[{digest:photo,key:'b12ar3b/'+g.group+'/0/original',size:2068}];
  assert.equal(final.objectsSha256,sha(JSON.stringify(objects)));
  const {evidenceSha256,...rest}=final;
  assert.equal(sha(JSON.stringify(rest)),evidenceSha256);
  const opts={expectedEvidenceSha256:evidenceSha256,expectedCounts:final.counts,
    expectedCustody:final.custody.counts,expectedLiveFamilies:0};
  const ledgerPath=join(f.root,'settlement-review.sqlite');
  if(orphan){
    await assert.rejects(f.prepareReview(opts),{message:'RECON04 FIXTURE REFUSED'});
    await absent(ledgerPath);
    await f.closeRetainingIncident();
    assert.equal(f.status().phase,'INCIDENT');
    // Verify persisted payload after Miniflare shutdown, before test-only cleanup.
    const files=await readdir(f.storage,{recursive:true,withFileTypes:true});
    let copies=0;
    for(const file of files)if(file.isFile()){
      const p=join(file.parentPath,file.name);
      if((await lstat(p)).size===2068&&sha(await readFile(p))===photo)copies++;
    }
    assert.equal(copies,1);
  }else{
    const {snapshotSha256}=await f.prepareReview(opts);
    const receipt={format:'RHINO-R4C-SETTLEMENT-1',...scope,runId:f.runId,snapshotSha256,
      issuedAt:Date.now()-100,expiresAt:Date.now()+30000,authoritySettled:true,custodySettled:true,
      active:0,wireActive:0,frozen:true,listenersClosed:true,disposition:'DISPOSABLE_SYNTHETIC_ONLY'};
    const signature=sign(null,canonicalSettlementReceipt(receipt),privateKey).toString('base64url');
    assert.deepEqual(await f.disposeWithReceipt(receipt,signature,publicKey),
      {fixtureDestroyed:true,storageAbsent:true,receiptPersisted:true,connectedDisposalAuthorized:false});
    await absent(f.storage);
    await f.closeRetainingIncident();
    execFileSync(process.execPath,['--input-type=module','--eval',replay],{windowsHide:true,timeout:15000,
      input:JSON.stringify({path:ledgerPath,receipt,signature,key:publicKey.export({type:'spki',format:'pem'})})});
  }
  // Cleanup only on a successful detached check. No production disposition.
  assert.equal(await realpath(f.root),f.root);
  await rm(f.root,{recursive:true,maxRetries:3});
  await absent(f.root);
});
