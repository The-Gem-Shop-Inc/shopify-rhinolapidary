// Local-only workerd conformance. No deploy configuration or production identity adapter.
import {DurableObject,WorkerEntrypoint} from 'cloudflare:workers';
import {createPublicKey} from 'node:crypto';
import {canonical,decodeBase64,digest,fail,reference,verifySigned} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {APPLICATION,ENVIRONMENT,AUDIENCE,exact,scopeDigest,createTransportVerifier} from './protocol.mjs';
import {schema,createSqlCoordinator} from './local-coordinator.mjs';
import {createSyntheticArchiveProvider,createLocalCustodyService} from './archive-key-provider.mjs';

const MODE='B11S2_LOCAL_SYNTHETIC';
const OBJECT='rhino-b11s2-custody-fixture';
const deny=()=>new Response(null,{status:404});
function enabled(env){if(env.CUSTODY_MODE!==MODE||env.CUSTODY_ENVIRONMENT!==ENVIRONMENT)fail('CUSTODY_INACTIVE');}
const publicKey=value=>createPublicKey({key:decodeBase64(value,256),format:'der',type:'spki'});
function signedClaim(wire,key,keys){
  if(!exact(wire,['claim','signature'])||!exact(wire.claim,keys)||!verifySigned(wire.claim,wire.signature,key))fail('CUSTODY_IDENTITY');
  const claim=wire.claim;
  if(claim.applicationId!==APPLICATION||claim.environment!==ENVIRONMENT||claim.audience!==AUDIENCE||
     !Number.isSafeInteger(claim.expiresAtMs)||!Number.isSafeInteger(claim.issuedAtMs)||
     claim.issuedAtMs>Date.now()+30000||claim.expiresAtMs<=Date.now()||claim.expiresAtMs-claim.issuedAtMs>300000||
     claim.expiresAtMs<=claim.issuedAtMs)fail('CUSTODY_IDENTITY');
  return Object.freeze({...claim});
}
const identityFields=['issuer','kind','applicationId','environment','audience','authority','scopeDigest','principalRef','issuedAtMs','expiresAtMs'];
const revokeFields=['issuer','action','applicationId','environment','audience','principalRef','archiveRef','operation','authority','expectedRevision','issuedAtMs','expiresAtMs'];
function safeError(error){return {ok:false,code:typeof error?.code==='string'&&/^(CUSTODY|ARCHIVE)_[A-Z_]+$/.test(error.code)?error.code:'CUSTODY_OUTCOME_UNCERTAIN'};}
async function outcome(work){try{return {ok:true,value:await work()};}catch(error){return safeError(error);}}
function sqlAdapter(storage){
  return {prepare(query){return {
    get:(...args)=>storage.sql.exec(query,...args).toArray()[0],
    run:(...args)=>{storage.sql.exec(query,...args).toArray();},
  };}};
}
export class CustodyCoordinator extends DurableObject {
  #coordinator; #service; #sql; #control; #env;
  constructor(ctx,env){
    super(ctx,env);
    enabled(env);
    this.#env=env; const storage=ctx.storage;this.#sql=storage.sql;
    const db=sqlAdapter(storage);
    storage.transactionSync(()=>{
      // Fixture grants are seeded only on first initialization; restart never regrants revoked authority.
      const exists=storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='custody_workspace'").toArray().length;
      if(!exists){
        storage.sql.exec(schema);
        storage.sql.exec("INSERT INTO custody_workspace VALUES(1,'LOCAL_SYNTHETIC_ARCHIVE',1)");
        const grants=JSON.parse(env.FIXTURE_GRANTS);
        if(!Array.isArray(grants)||grants.length>16)fail('CUSTODY_WORKSPACE');
        for(const g of grants) {
          if(!exact(g,['principalRef','archiveRef','action','authority','expiresMs'])||
            !reference(g.principalRef)||!reference(g.archiveRef)||!['SEAL_ARCHIVE','OPEN_ARCHIVE'].includes(g.action)||
            !['REQUEST','APPROVE'].includes(g.authority)||!Number.isSafeInteger(g.expiresMs))fail('CUSTODY_WORKSPACE');
          storage.sql.exec('INSERT INTO custody_grants VALUES(?,?,?,?,1,?,1)',g.principalRef,g.archiveRef,g.action,g.authority,g.expiresMs);
        }
      }
      if(!db.prepare("SELECT 1 FROM custody_workspace WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC_ARCHIVE' AND schema_version=1").get())fail('CUSTODY_WORKSPACE');
    });
    const identityKey=publicKey(env.FIXTURE_IDENTITY_PUBLIC_KEY);
    this.#control=publicKey(env.FIXTURE_CONTROL_PUBLIC_KEY);
    this.#coordinator=createSqlCoordinator(db,{environment:ENVIRONMENT,transaction:work=>storage.transactionSync(work),
      verifyPrincipal:async wire=>{
        const claim=signedClaim(wire,identityKey,identityFields);
        return claim.issuer==='rhino-b11s2-fixture-identity'?claim:null;
      }});
    const catalog=JSON.parse(env.FIXTURE_CATALOG);
    const wrapping={},attestation={};
    for(const row of catalog.wrapping) if(Object.hasOwn(env,row.binding)) {
      // Optional synthetic barrier makes an asynchronous key lookup race reproducible.
      // It carries no key or archive content and is absent outside the local test fixture.
      wrapping[row.binding]=env.FIXTURE_KEY_GATE?{get:async()=>{
        const gate=await env.FIXTURE_KEY_GATE.fetch('https://fixture.invalid/ready',{method:'POST'});
        if(!gate.ok)fail('CUSTODY_KEY_UNAVAILABLE');
        return env[row.binding];
      }}:env[row.binding];
    }
    for(const row of catalog.attestors) if(row.privateBinding&&Object.hasOwn(env,row.privateBinding))attestation[row.privateBinding]=env[row.privateBinding];
    const provider=createSyntheticArchiveProvider({catalog,wrappingBindings:wrapping,attestationBindings:attestation,environment:ENVIRONMENT});
    const verifyTransport=createTransportVerifier({keyRefs:['b11s_transport_1'],readKey:async()=>decodeBase64(env.FIXTURE_TRANSPORT_KEY,32,32)});
    this.#service=createLocalCustodyService({coordinator:this.#coordinator,verifyTransport,provider,environment:ENVIRONMENT});
  }
  fetch(){return deny();}
  async issue(scope,request,approval){return outcome(()=>this.#coordinator.issue(scope,request,approval));}
  async execute(scope,input,wire){return outcome(async()=>{
    if(scope?.action==='OPEN_ARCHIVE'&&scope.targetRef!==this.#env.FIXTURE_TARGET_REF)fail('CUSTODY_TARGET');
    const value=scope?.action==='OPEN_ARCHIVE'?decodeBase64(input,24*1024*1024):input;
    const result=await this.#service.execute(scope,value,wire);
    // Only the digest is returned for a synthetic open. No plaintext delivery or recovery activation.
    return scope.action==='OPEN_ARCHIVE'?{documentDigest:digest(canonical(result)),targetRef:scope.targetRef,restored:false}
      :{archive:result.toString('base64'),archiveDigest:digest(result)};
  });}
  async revokeFixture(wire){return outcome(()=>{
    const c=signedClaim(wire,this.#control,revokeFields);
    if(c.issuer!=='rhino-b11s2-fixture-control'||c.action!=='REVOKE_FIXTURE_GRANT'||
      !reference(c.principalRef)||!reference(c.archiveRef)||!Number.isSafeInteger(c.expectedRevision)||c.expectedRevision<1)fail('CUSTODY_AUTHORITY');
    return this.ctx.storage.transactionSync(()=>{
      const row=this.#sql.exec('SELECT revision,active FROM custody_grants WHERE principal_ref=? AND archive_ref=? AND action=? AND authority=?',c.principalRef,c.archiveRef,c.operation,c.authority).toArray()[0];
      if(!row||row.active!==1||row.revision!==c.expectedRevision)fail('CUSTODY_AUTHORITY_CHANGED');
      this.#sql.exec('UPDATE custody_grants SET active=0,revision=revision+1 WHERE principal_ref=? AND archive_ref=? AND action=? AND authority=?',c.principalRef,c.archiveRef,c.operation,c.authority);
      return {revoked:true};
    });
  });}
  // Separate fixture diagnostics. Only opaque state and counts, never keys or content.
  async fixtureStatus(id){return outcome(()=>{
    if(!reference(id))fail('CUSTODY_PERMIT');
    const row=this.#sql.exec('SELECT state,result_digest FROM custody_permits WHERE permit_ref=?',id).toArray()[0];
    return {state:row?.state??null,resultDigest:row?.result_digest??null,
      claims:this.#sql.exec('SELECT count(*) AS count FROM custody_nonces').one().count};
  });}
}
function stub(env){enabled(env);return env.COORDINATOR.get(env.COORDINATOR.idFromName(OBJECT));}
export class CustodyService extends WorkerEntrypoint {
  async issue(scope,request,approval){return stub(this.env).issue(scope,request,approval);}
  async execute(scope,input,wire){return stub(this.env).execute(scope,input,wire);}
}
export class FixtureControl extends WorkerEntrypoint {
  async revoke(wire){return stub(this.env).revokeFixture(wire);}
  async status(id){return stub(this.env).fixtureStatus(id);}
}
export default {fetch:deny};
