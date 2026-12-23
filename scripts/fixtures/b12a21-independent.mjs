// Only for the isolated RECON-05 export. No Miniflare, browser, listener or real authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,hash,randomUUID,sign} from 'node:crypto';
import {mkdtemp,mkdir,realpath,rename,readFile,writeFile,rm,lstat} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDetachedSettlementLedger} from '../lib/epic-l-policy2/r4c-durable-settlement-review.mjs';
import {canonicalSettlementReceipt} from '../lib/epic-l-policy2/r4c-settlement-review.mjs';
import {openDetachedDispositionJournal,canonicalDispositionPermit,canonicalDispositionCompletion}
  from '../lib/epic-l-policy2/r4c-disposition-journal-review.mjs';

const role=()=>generateKeyPairSync('ed25519');
const signature=(key,bytes)=>sign(null,bytes,key.privateKey).toString('base64url');
const digest=b=>hash('sha256',b);
const refusal={message:'RECON05 DISPOSITION REFUSED'};
const missing=path=>assert.rejects(lstat(path),{code:'ENOENT'});

for(const replacement of [true,false])test(replacement?
  'replacement after durable attempt refuses final action and favorable readback':
  'signed path absence after rename coexists with the intact synthetic original',async()=>{
  const base=await realpath(tmpdir());
  const root=await realpath(await mkdtemp(join(base,'rhino-recon03-settlement-')));
  assert.equal(dirname(root),base);
  assert.match(basename(root),/^rhino-recon03-settlement-[a-zA-Z0-9]+$/);
  const path=join(root,'settlement-review.sqlite'),storage=join(root,'disposable-d1-r2');
  const preserved=join(root,'original'),marker=randomUUID();
  await mkdir(storage);
  await writeFile(join(storage,'marker'),marker,{flag:'wx'});
  const reviewer=role(),issuer=role(),witness=role();
  const runId=randomUUID(),now=()=>1800000000000;
  const scope={runId,caseId:'R4-C10',variant:'offline-path-check',tupleSha256:digest(randomUUID())};
  const ready={authoritySettled:true,custodySettled:true,active:0,wireActive:0,frozen:true,listenersClosed:true};
  const open=()=>openDetachedDispositionJournal({mode:'LOCAL_SYNTHETIC_R4C_RECON05_DISPOSITION_REVIEW',path,now});
  const ledger=openDetachedSettlementLedger({mode:'LOCAL_SYNTHETIC_R4C_SETTLEMENT_REVIEW',path,now});
  let journal;
  try{
    const pin=digest(reviewer.publicKey.export({type:'spki',format:'der'}));
    const {snapshotSha256}=ledger.register({scope:'DETACHED_SYNTHETIC_LEDGER_FIXTURE',...scope,...ready,
      revision:1,evidenceSha256:digest(marker),outstanding:0},pin);
    journal=open();
    journal.register({runId,reviewerPublicKey:reviewer.publicKey,permitPublicKey:issuer.publicKey,witnessPublicKey:witness.publicKey});
    const receipt={format:'RHINO-R4C-SETTLEMENT-1',...scope,...ready,snapshotSha256,issuedAt:now(),expiresAt:now()+10000,
      disposition:'DISPOSABLE_SYNTHETIC_ONLY'};
    ledger.redeem(receipt,signature(reviewer,canonicalSettlementReceipt(receipt)),reviewer.publicKey);
    const identity=journal.redemptionIdentity(runId);
    const permit={format:'RHINO-R4C-DETACHED-DISPOSITION-1',...identity,attemptId:randomUUID(),issuedAt:now(),
      expiresAt:now()+10000,action:'REMOVE_EXACT_DISPOSABLE_STORAGE'};
    const encoded=canonicalDispositionPermit(permit);
    const attempt=journal.beginAttempt(permit,signature(issuer,encoded));
    assert.equal(attempt.permitSha256,digest(encoded));
    assert.equal(journal.status(runId).phase,'ATTEMPT_UNKNOWN_PRESENT');
    // No removal and no successful action claim in either branch.
    await rename(storage,preserved);
    if(replacement){
      await mkdir(storage);
      assert.throws(()=>journal.recheckAttempt(runId,attempt.attemptId),refusal);
      assert.throws(()=>journal.status(runId),refusal);
    }else{
      journal.close();
      journal=open();
      assert.throws(()=>journal.recheckAttempt(runId,attempt.attemptId),refusal);
      await missing(storage);
      assert.equal(journal.status(runId).phase,'ATTEMPT_UNKNOWN_ABSENT');
      const record={format:'RHINO-R4C-DETACHED-COMPLETION-1',...identity,attemptId:attempt.attemptId,
        permitSha256:attempt.permitSha256,observedAt:now(),expiresAt:now()+10000,observation:'EXACT_STORAGE_ABSENT'};
      journal.recordCompletion(record,signature(witness,canonicalDispositionCompletion(record)));
      journal.close();
      journal=open();
      const status=journal.status(runId);
      assert.equal(status.phase,'COMPLETE_VERIFIED_ABSENT');
      assert.equal(status.completionVerified,true);
      assert.equal(status.connectedDisposalAuthorized,false);
      assert.equal(status.automaticRetryAuthorized,false);
    }
    assert.equal(await readFile(join(preserved,'marker'),'utf8'),marker);
  }finally{
    journal?.close();
    ledger.close();
  }
  // Test-only teardown after all assertions, separate from the observation.
  assert.equal(await realpath(root),root);
  await rm(root,{recursive:true,maxRetries:3});
  await missing(root);
});
