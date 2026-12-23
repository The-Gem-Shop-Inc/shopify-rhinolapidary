// Additional detached race. A startup error, SQLite contention or a child crash
// must never count as an authenticated ledger refusal.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync,fork} from 'node:child_process';
import {generateKeyPairSync,hash,randomUUID,sign,verify} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';

const revision='309a39287e22c71eddecebb91f1e13855efd7f3a';
const sha=b=>hash('sha256',b);
const mode='LOCAL_SYNTHETIC_R4C_SETTLEMENT_REVIEW';
const child=`
import {openDetachedSettlementLedger} from './r4c-durable-settlement-review.mjs';
process.once('message',({path,mode,receipt,signature,key})=>{
  const ledger=openDetachedSettlementLedger({path,mode,now:()=>1500});
  const before=ledger.status(receipt.runId);
  process.once('message',command=>{
    if(command!=='GO')throw Error('wrong barrier');
    let result;
    try{result=ledger.redeem(receipt,signature,key);}
    catch(e){
      if(e.message!=='RECON03 LEDGER REFUSED')throw e;
      result='REFUSED';
    }
    const after=ledger.status(receipt.runId);
    ledger.close();
    process.send({result,after},()=>process.disconnect());
  });
  process.send({before});
});
`;

test('two already-open processes, one exact refusal, signed row and a fresh process replay',{timeout:30000},async t=>{
  const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'rhino-recon03-settlement-'));
  const path=join(dir,'settlement-review.sqlite'),worker=join(dir,'child.mjs');
  const children=[];
  t.after(async()=>{
    for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill();
    await Promise.allSettled(children.map(c=>c.completion));
    assert.equal(realpathSync(dir),dir);
    assert.equal(dirname(dir),base);
    rmSync(dir,{recursive:true,maxRetries:3});
  });
  for(const [file,digest] of [
    ['r4c-settlement-review.mjs','5a413371e0c0fbedfee93bfb3f0095ddb3b37d243d3cd32a832f2ffd65100e7a'],
    ['r4c-durable-settlement-review.mjs','3a7cccd1cfed6cbea711bf1710b74c43e21eda6e9e04876bda3d2752c3eec8f0']
  ]){
    const bytes=execFileSync('git',['-C','C:/rlcc','show',revision+':scripts/lib/epic-l-policy2/'+file]);
    assert.equal(sha(bytes),digest);
    writeFileSync(join(dir,file),bytes,{flag:'wx'});
  }
  writeFileSync(worker,child,{flag:'wx'});
  const moduleAt=file=>import(pathToFileURL(join(dir,file)).href);
  const {openDetachedSettlementLedger}=await moduleAt('r4c-durable-settlement-review.mjs');
  const {canonicalSettlementReceipt}=await moduleAt('r4c-settlement-review.mjs');
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const key=publicKey.export({type:'spki',format:'pem'});
  const id={runId:randomUUID(),caseId:'R4-C10',variant:'partial-write',tupleSha256:sha('test tuple')};
  const settled={authoritySettled:true,custodySettled:true,active:0,wireActive:0,frozen:true,listenersClosed:true};
  const ledger=openDetachedSettlementLedger({path,mode,now:()=>1500});
  let snapshotSha256;
  try{
    ({snapshotSha256}=ledger.register({scope:'DETACHED_SYNTHETIC_LEDGER_FIXTURE',...id,...settled,
      outstanding:0,revision:1,evidenceSha256:sha('disposable')},sha(publicKey.export({type:'spki',format:'der'}))));
  }finally{ledger.close();}
  const receipt={format:'RHINO-R4C-SETTLEMENT-1',...id,snapshotSha256,issuedAt:1000,expiresAt:2000,
    ...settled,disposition:'DISPOSABLE_SYNTHETIC_ONLY'};
  const bytes=canonicalSettlementReceipt(receipt),signature=sign(null,bytes,privateKey).toString('base64url');
  async function prepare(redeemed,signed={receipt,signature}){
    const c=fork(worker,[],{silent:true,execArgv:[],timeout:10000,windowsHide:true});
    children.push(c);
    const ready=Promise.withResolvers();
    c.completion=new Promise((resolve,reject)=>{
      let outcome;
      c.on('error',reject);
      c.on('message',msg=>{if(msg.before)ready.resolve(msg.before);else outcome=msg;});
      c.once('exit',code=>code===0&&outcome?resolve(outcome):reject(Error('child failed')));
    });
    c.send({path,mode,key,...signed});
    assert.deepEqual(await Promise.race([ready.promise,c.completion]),{registered:true,redeemed});
    return c;
  }
  const go=async c=>{
    c.send('GO');
    const {result,after}=await c.completion;
    assert.deepEqual(after,{registered:true,redeemed:true});
    if(result==='REFUSED')return result;
    assert.deepEqual(result,{redeemedForReview:true,disposalAuthorized:false,fixtureDestroyed:false});
    return 'REDEEMED';
  };
  const a=await prepare(false),b=await prepare(false);
  assert.notEqual(a.pid,b.pid);
  assert.deepEqual((await Promise.all([go(a),go(b)])).sort(),['REDEEMED','REFUSED']);
  assert.equal(await go(await prepare(true)),'REFUSED');
  // A second valid, distinct receipt for the same run must also fail across restart.
  const alternate={...receipt,issuedAt:1200};
  const otherBytes=canonicalSettlementReceipt(alternate);
  const otherSig=sign(null,otherBytes,privateKey);
  assert.ok(!otherBytes.equals(bytes)&&verify(null,otherBytes,publicKey,otherSig));
  assert.equal(await go(await prepare(true,{receipt:alternate,signature:otherSig.toString('base64url')})),'REFUSED');
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    const rows=db.prepare('SELECT * FROM review_redemptions').all();
    assert.equal(rows.length,1);
    const row=rows[0];
    assert.equal(row.receipt_sha,sha(bytes));
    assert.equal(row.snapshot_sha,snapshotSha256);
    assert.ok(Buffer.from(row.receipt).equals(bytes)&&row.signature===signature);
    assert.ok(verify(null,bytes,publicKey,Buffer.from(row.signature,'base64url')));
  }finally{db.close();}
});
