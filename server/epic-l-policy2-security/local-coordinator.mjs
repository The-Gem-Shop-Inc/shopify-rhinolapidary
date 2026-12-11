// Isolated SQLite conformance fixture, NOT the B09/B11C authority or a production coordinator.
import {randomUUID} from 'node:crypto';
import {canonical,digest,fail,reference,hexDigest} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {APPLICATION,ENVIRONMENT,AUDIENCE,MAX_PERMIT_MS,scopeDigest,validateScope} from './protocol.mjs';

export const schema=`
CREATE TABLE IF NOT EXISTS custody_workspace (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), purpose TEXT NOT NULL CHECK(purpose='LOCAL_SYNTHETIC_ARCHIVE'),
  schema_version INTEGER NOT NULL CHECK(schema_version=1)
);
CREATE TABLE IF NOT EXISTS custody_grants (
  principal_ref TEXT NOT NULL, archive_ref TEXT NOT NULL, action TEXT NOT NULL,
  authority TEXT NOT NULL CHECK(authority IN ('REQUEST','APPROVE')),
  revision INTEGER NOT NULL CHECK(revision>0), expires_ms INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1)),
  PRIMARY KEY(principal_ref,archive_ref,action,authority)
);
CREATE TABLE IF NOT EXISTS custody_permits (
  permit_ref TEXT PRIMARY KEY, operation_ref TEXT NOT NULL UNIQUE, scope_json TEXT NOT NULL,
  scope_digest TEXT NOT NULL, requester_ref TEXT NOT NULL, approver_ref TEXT NOT NULL,
  requester_revision INTEGER NOT NULL, approver_revision INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('READY','PENDING','CONFIRMED','UNCERTAIN')),
  result_digest TEXT, CHECK(requester_ref<>approver_ref)
);
CREATE TABLE IF NOT EXISTS custody_nonces (
  key_ref TEXT NOT NULL, nonce TEXT NOT NULL, permit_ref TEXT NOT NULL REFERENCES custody_permits(permit_ref),
  PRIMARY KEY(key_ref,nonce)
);
`;

export function createLocalCoordinator(db,{environment,verifyPrincipal,now=Date.now}) {
  if (environment!==ENVIRONMENT || process.env.NODE_ENV==='production') fail('CUSTODY_INACTIVE');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  const existing=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
  const expected=['custody_grants','custody_nonces','custody_permits','custody_workspace'];
  if(existing.length===0){
    db.exec('BEGIN IMMEDIATE;'+schema+"INSERT INTO custody_workspace VALUES (1,'LOCAL_SYNTHETIC_ARCHIVE',1); COMMIT;");
  }else if(canonical(existing)!==canonical(expected)||!db.prepare("SELECT 1 FROM custody_workspace WHERE singleton=1 AND purpose='LOCAL_SYNTHETIC_ARCHIVE' AND schema_version=1").get()) fail('CUSTODY_WORKSPACE');
  const transaction=work=>{
    db.exec('BEGIN IMMEDIATE');
    try {const result=work();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  return createSqlCoordinator(db,{environment,verifyPrincipal,now,transaction});
}

// Shared synchronous transaction contract; adapters own schema initialization and isolation.
export function createSqlCoordinator(db,{environment,verifyPrincipal,now=Date.now,transaction}){
  if(environment!==ENVIRONMENT||process.env.NODE_ENV==='production'||typeof transaction!=='function')fail('CUSTODY_INACTIVE');
  const get=(id)=>db.prepare('SELECT * FROM custody_permits WHERE permit_ref=?').get(id);
  function currentGrant(principal,scope,authority) {
    const row=db.prepare('SELECT * FROM custody_grants WHERE principal_ref=? AND archive_ref=? AND action=? AND authority=?')
      .get(principal,scope.archiveRef,scope.action,authority);
    if (!row||row.active!==1||row.expires_ms<=now()) fail('CUSTODY_AUTHORITY');
    return row;
  }
  async function principal(evidence,scope,authority) {
    // Only the injected trusted verifier may attest these claims; the fixture is not a live identity provider.
    const identity=await verifyPrincipal(evidence);
    if (!identity||identity.kind!=='human'||identity.applicationId!==APPLICATION||
        identity.environment!==ENVIRONMENT||identity.audience!==AUDIENCE||
        identity.authority!==authority||identity.scopeDigest!==scopeDigest(scope)||
        !reference(identity.principalRef)||!Number.isSafeInteger(identity.expiresAtMs)||
        identity.expiresAtMs<=now()) fail('CUSTODY_IDENTITY');
    return Object.freeze({...identity});
  }
  function verifyCurrent(row,scope) {
    if (!row||row.scope_digest!==scopeDigest(scope)||row.scope_json!==canonical(scope)||row.expires_ms<=now()) fail('CUSTODY_PERMIT');
    const requester=currentGrant(row.requester_ref,scope,'REQUEST');
    const approver=currentGrant(row.approver_ref,scope,'APPROVE');
    if (requester.revision!==row.requester_revision||approver.revision!==row.approver_revision) fail('CUSTODY_AUTHORITY_CHANGED');
  }
  return Object.freeze({
    async issue(scope,requestEvidence,approvalEvidence) {
      scope=Object.freeze({...validateScope(scope)});
      const requester=await principal(requestEvidence,scope,'REQUEST');
      const approver=await principal(approvalEvidence,scope,'APPROVE');
      if (requester.principalRef===approver.principalRef) fail('CUSTODY_INDEPENDENT_APPROVAL');
      return transaction(()=>{
        const a=currentGrant(requester.principalRef,scope,'REQUEST');
        const b=currentGrant(approver.principalRef,scope,'APPROVE');
        const expiry=Math.min(now()+MAX_PERMIT_MS,a.expires_ms,b.expires_ms,requester.expiresAtMs,approver.expiresAtMs);
        if (expiry<=now()) fail('CUSTODY_PERMIT');
        if (db.prepare('SELECT 1 FROM custody_permits WHERE operation_ref=?').get(scope.operationId)) fail('CUSTODY_OPERATION_EXISTS');
        const id='b11s_permit_'+randomUUID();
        db.prepare('INSERT INTO custody_permits VALUES (?,?,?,?,?,?,?,?,?,?,NULL)')
          .run(id,scope.operationId,canonical(scope),scopeDigest(scope),requester.principalRef,approver.principalRef,a.revision,b.revision,expiry,'READY');
        return {permitRef:id,expiresAtMs:expiry};
      });
    },
    claim(transport,scope) {
      // Internal only: caller must have verified the signed transport in the same trusted service.
      return transaction(()=>{
        const row=get(transport.permitId);
        verifyCurrent(row,scope);
        if (row.state!=='READY') fail('CUSTODY_ALREADY_CLAIMED');
        if (db.prepare('SELECT 1 FROM custody_nonces WHERE key_ref=? AND nonce=?').get(transport.keyRef,transport.nonce)) fail('CUSTODY_REPLAY');
        db.prepare('INSERT INTO custody_nonces VALUES (?,?,?)').run(transport.keyRef,transport.nonce,row.permit_ref);
        db.prepare("UPDATE custody_permits SET state='PENDING' WHERE permit_ref=?").run(row.permit_ref);
        return row.permit_ref;
      });
    },
    executeClaim(id,scope,operation) {
      // A bounded synchronous local crypto operation executes under the same SQLite writer fence.
      // Future hosted implementation needs an equivalent authoritative dispatch fence; no remote I/O here.
      return transaction(()=>{
        const row=get(id);verifyCurrent(row,scope);
        if (row.state!=='PENDING') fail('CUSTODY_ALREADY_CLAIMED');
        const result=operation();
        if (result&&typeof result.then==='function') fail('CUSTODY_SYNCHRONOUS_ONLY');
        verifyCurrent(row,scope);
        const resultDigest=digest(Buffer.isBuffer(result)?result:canonical(result));
        if (!hexDigest(resultDigest)) fail('CUSTODY_RESULT');
        db.prepare("UPDATE custody_permits SET state='CONFIRMED', result_digest=? WHERE permit_ref=?").run(resultDigest,id);
        return result;
      });
    },
    preserveUncertainty(id) {
      db.prepare("UPDATE custody_permits SET state='UNCERTAIN' WHERE permit_ref=? AND state='PENDING'").run(id);
    },
  });
}
