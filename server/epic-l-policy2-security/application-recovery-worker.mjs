// B11S3 local workerd application recovery bridge. No public endpoint or deployed authority.
import {DurableObject,WorkerEntrypoint} from 'cloudflare:workers';
import {canonical,decodeBase64,digest,fail,hexDigest,reference} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {ENVIRONMENT,exact,validateScope,scopeDigest,createTransportVerifier} from './protocol.mjs';
import {createSyntheticArchiveProvider} from './archive-key-provider.mjs';

const mode='B11S3_LOCAL_APPLICATION_RECOVERY';
const tables={
  application_recovery_workspace:['singleton','purpose','schema_version'],
  application_recovery_claims:['operation_ref','scope_digest','authority_digest','permit_ref','state','result_digest'],
  application_recovery_nonces:['key_ref','nonce','operation_ref']
};
const schema=`
CREATE TABLE application_recovery_workspace(singleton INTEGER PRIMARY KEY CHECK(singleton=1),purpose TEXT NOT NULL CHECK(purpose='B11S3_LOCAL_APPLICATION_RECOVERY'),schema_version INTEGER NOT NULL CHECK(schema_version=1));
CREATE TABLE application_recovery_claims(operation_ref TEXT PRIMARY KEY,scope_digest TEXT NOT NULL,authority_digest TEXT NOT NULL,permit_ref TEXT NOT NULL UNIQUE,state TEXT NOT NULL CHECK(state IN ('PENDING','CONFIRMED','UNCERTAIN')),result_digest TEXT);
CREATE TABLE application_recovery_nonces(key_ref TEXT NOT NULL,nonce TEXT NOT NULL,operation_ref TEXT NOT NULL REFERENCES application_recovery_claims(operation_ref),PRIMARY KEY(key_ref,nonce));
`;
const deny=()=>new Response(null,{status:404});
const enabled=env=>{if(env.CUSTODY_MODE!==mode||env.CUSTODY_ENVIRONMENT!==ENVIRONMENT)fail('CUSTODY_INACTIVE');};
const errorCode=e=>typeof e?.code==='string'&&/^(CUSTODY|ARCHIVE)_[A-Z_]+$/.test(e.code)?e.code:'CUSTODY_OUTCOME_UNCERTAIN';
const post=(binding,path,value)=>binding.fetch('https://b11s3.internal/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:canonical(value)});
export class ApplicationRecoveryCoordinator extends DurableObject{
  #sql;#provider;#verify;
  constructor(ctx,env){
    super(ctx,env);enabled(env);const sql=ctx.storage.sql;this.#sql=sql;
    ctx.storage.transactionSync(()=>{
      const existing=sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").toArray().map(r=>r.name);
      if(!existing.length){sql.exec(schema);sql.exec("INSERT INTO application_recovery_workspace VALUES(1,'B11S3_LOCAL_APPLICATION_RECOVERY',1)");}
      else if(canonical(existing)!==canonical(Object.keys(tables).sort())||!sql.exec("SELECT 1 FROM application_recovery_workspace WHERE singleton=1 AND purpose='B11S3_LOCAL_APPLICATION_RECOVERY' AND schema_version=1").toArray().length)fail('CUSTODY_WORKSPACE');
    });
    const catalog=JSON.parse(env.FIXTURE_CATALOG),wrapping={},attestation={};
    for(const row of catalog.wrapping)if(Object.hasOwn(env,row.binding))wrapping[row.binding]=env[row.binding];
    // Recovery only. The active signer is catalog metadata; no private signing binding.
    this.#provider=createSyntheticArchiveProvider({catalog,wrappingBindings:wrapping,attestationBindings:attestation,environment:ENVIRONMENT});
    this.#verify=createTransportVerifier({keyRefs:['b11s_transport_1'],readKey:async()=>decodeBase64(env.FIXTURE_TRANSPORT_KEY,32,32)});
  }
  fetch(){return deny();}
  async #authority(scope){
    const response=await post(this.env.APPLICATION_AUTHORITY,'authorize',scope);
    if(!response.ok)fail('CUSTODY_AUTHORITY_CHANGED');
    const result=await response.json();
    if(!exact(result,['scopeDigest','authorityDigest','expiresAtMs'])||result.scopeDigest!==scopeDigest(scope)||
       !hexDigest(result.authorityDigest)||!Number.isSafeInteger(result.expiresAtMs)||result.expiresAtMs<=Date.now())fail('CUSTODY_AUTHORITY_CHANGED');
    return result;
  }
  async recover(scope,encoded,wire){
    let claimed=false,prepared;
    try{
      scope=Object.freeze({...validateScope(scope)});
      if(scope.action!=='OPEN_ARCHIVE'||scope.targetRef!==this.env.FIXTURE_TARGET_REF)fail('CUSTODY_TARGET');
      const transport=await this.#verify(wire,scope);
      const bytes=decodeBase64(encoded,24*1024*1024);
      if(digest(bytes)!==scope.payloadDigest)fail('CUSTODY_PAYLOAD');
      const initial=await this.#authority(scope);
      this.ctx.storage.transactionSync(()=>{
        if(this.#sql.exec('SELECT 1 FROM application_recovery_claims WHERE operation_ref=? OR permit_ref=?',scope.operationId,transport.permitId).toArray().length)fail('CUSTODY_ALREADY_CLAIMED');
        if(this.#sql.exec('SELECT 1 FROM application_recovery_nonces WHERE key_ref=? AND nonce=?',transport.keyRef,transport.nonce).toArray().length)fail('CUSTODY_REPLAY');
        this.#sql.exec("INSERT INTO application_recovery_claims VALUES (?,?,?,?,'PENDING',NULL)",scope.operationId,initial.scopeDigest,initial.authorityDigest,transport.permitId);
        this.#sql.exec('INSERT INTO application_recovery_nonces VALUES (?,?,?)',transport.keyRef,transport.nonce,scope.operationId);
      });
      claimed=true;
      prepared=await this.#provider.prepare(scope,bytes);
      const current=await this.#authority(scope);
      if(current.authorityDigest!==initial.authorityDigest)fail('CUSTODY_AUTHORITY_CHANGED');
      const document=this.ctx.storage.transactionSync(()=>{
        const row=this.#sql.exec('SELECT state FROM application_recovery_claims WHERE operation_ref=?',scope.operationId).one();
        if(row.state!=='PENDING'||current.expiresAtMs<=Date.now())fail('CUSTODY_AUTHORITY_CHANGED');
        return prepared.run();
      });
      const final=await this.#authority(scope);
      if(final.authorityDigest!==initial.authorityDigest)fail('CUSTODY_AUTHORITY_CHANGED');
      const documentDigest=digest(canonical(document));
      const response=await post(this.env.RECOVERY_RECEIVER,'accept',{scope,authorityDigest:final.authorityDigest,document});
      if(!response.ok)fail('CUSTODY_RECEIVER_REJECTED');
      const receipt=await response.json();
      if(!exact(receipt,['documentDigest','targetRef'])||receipt.documentDigest!==documentDigest||receipt.targetRef!==scope.targetRef)fail('CUSTODY_RECEIVER_REJECTED');
      const confirmed=await this.#authority(scope);
      if(confirmed.authorityDigest!==initial.authorityDigest)fail('CUSTODY_AUTHORITY_CHANGED');
      this.ctx.storage.transactionSync(()=>{
        this.#sql.exec("UPDATE application_recovery_claims SET state='CONFIRMED',result_digest=? WHERE operation_ref=? AND state='PENDING'",documentDigest,scope.operationId);
      });
      return {ok:true,value:{documentDigest,targetRef:scope.targetRef}};
    }catch(e){
      if(claimed)try{this.#sql.exec("UPDATE application_recovery_claims SET state='UNCERTAIN' WHERE operation_ref=? AND state='PENDING'",scope.operationId);}catch{}
      return {ok:false,code:errorCode(e)};
    }finally{prepared?.dispose();}
  }
  async fixtureStatus(id){
    if(!reference(id))fail('CUSTODY_SCOPE');
    const row=this.#sql.exec('SELECT state,result_digest FROM application_recovery_claims WHERE operation_ref=?',id).toArray()[0];
    return {state:row?.state??null,resultDigest:row?.result_digest??null,claims:this.#sql.exec('SELECT count(*) AS n FROM application_recovery_claims').one().n,
      inventory:Object.fromEntries(Object.keys(tables).map(name=>[name,this.#sql.exec('PRAGMA table_info('+name+')').toArray().map(r=>r.name)]))};
  }
}
function stub(env){enabled(env);return env.COORDINATOR.get(env.COORDINATOR.idFromName('rhino-b11s3-application-recovery'));}
export class ApplicationRecovery extends WorkerEntrypoint{async recover(scope,encoded,wire){return stub(this.env).recover(scope,encoded,wire);}}
export class RecoveryFixtureDiagnostics extends WorkerEntrypoint{async status(id){return stub(this.env).fixtureStatus(id);}}
export default {fetch:deny};
