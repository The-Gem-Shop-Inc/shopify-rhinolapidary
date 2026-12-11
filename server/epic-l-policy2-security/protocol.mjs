// B11S local conformance contract. This is not a deployed identity verifier.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {canonical,hashDocument,hexDigest,reference,fail} from '../epic-l-policy2-lifecycle/archive-format.mjs';

export const APPLICATION='rhino-policy2';
export const ENVIRONMENT='LOCAL_SYNTHETIC_ARCHIVE';
export const AUDIENCE='rhino-policy2-archive-custody';
export const ISSUER='rhino-policy2-synthetic-service';
export const POLICY='B11S-CUSTODY-1';
export const CLOCK_TOLERANCE_MS=30_000;
export const MAX_PERMIT_MS=300_000;
export const ACTIONS=['SEAL_ARCHIVE','OPEN_ARCHIVE'];
export const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const scopeFields=['applicationId','environment','operationId','action','archiveRef','purpose','payloadDigest','policyRevision','catalogRevision','keyRef','signerRef','targetRef'];

export function validateScope(scope) {
  if (!exact(scope,scopeFields) || scope.applicationId!==APPLICATION || scope.environment!==ENVIRONMENT ||
      scope.policyRevision!==POLICY || !ACTIONS.includes(scope.action) ||
      !['portability','case','archive','backup'].includes(scope.purpose) ||
      ![scope.operationId,scope.archiveRef,scope.catalogRevision,scope.keyRef,scope.signerRef].every(reference) ||
      !hexDigest(scope.payloadDigest) ||
      (scope.action==='SEAL_ARCHIVE' ? scope.targetRef!==null :
        scope.purpose!=='backup'||!reference(scope.targetRef)||!scope.targetRef.startsWith('b11s_isolated_target_'))) {
    fail('CUSTODY_SCOPE');
  }
  return scope;
}
export const scopeDigest=scope=>hashDocument(validateScope(scope));
const transportFields=['version','issuer','audience','applicationId','environment','keyRef','method','path','permitId','scopeDigest','issuedAtMs','nonce'];
function validateTransport(claim) {
  if (!exact(claim,transportFields) || claim.version!=='RHINO-CUSTODY-TRANSPORT-1' ||
      claim.issuer!==ISSUER || claim.audience!==AUDIENCE || claim.applicationId!==APPLICATION ||
      claim.environment!==ENVIRONMENT || claim.method!=='POST' || claim.path!=='/archive/execute' ||
      ![claim.keyRef,claim.permitId,claim.nonce].every(reference) || !hexDigest(claim.scopeDigest) ||
      !Number.isSafeInteger(claim.issuedAtMs)) fail('CUSTODY_TRANSPORT');
  return claim;
}
function mac(claim,key) {
  if (!Buffer.isBuffer(key)||key.length!==32) fail('CUSTODY_TRANSPORT_KEY');
  return createHmac('sha256',key).update(canonical(claim)).digest();
}
// Fixture signing helper. A transport signature proves service key possession, not human approval.
export function signSyntheticTransport(claim,key) {
  return {claim:validateTransport(claim),signature:mac(claim,key).toString('base64url')};
}
export function createTransportVerifier({keyRefs,readKey,now=Date.now}) {
  const allowed=new Set(keyRefs);
  return async function verifyTransport(wire,scope) {
    if (!exact(wire,['claim','signature'])) fail('CUSTODY_TRANSPORT');
    const claim=Object.freeze({...validateTransport(wire.claim)});
    const signature=wire.signature;
    if (!allowed.has(claim.keyRef)||claim.scopeDigest!==scopeDigest(scope) ||
        Math.abs(now()-claim.issuedAtMs)>CLOCK_TOLERANCE_MS ||
        typeof signature!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(signature)) fail('CUSTODY_TRANSPORT');
    let key;
    try {
      const value=await readKey(claim.keyRef);
      if (!Buffer.isBuffer(value)||value.length!==32) fail('CUSTODY_TRANSPORT_KEY');
      key=Buffer.from(value);
      const actual=Buffer.from(signature,'base64url');
      if (actual.toString('base64url')!==signature||!timingSafeEqual(mac(claim,key),actual) ||
          Math.abs(now()-claim.issuedAtMs)>CLOCK_TOLERANCE_MS) fail('CUSTODY_TRANSPORT');
      return Object.freeze({...claim});
    } catch {fail('CUSTODY_TRANSPORT');} finally {key?.fill(0);}
  };
}
