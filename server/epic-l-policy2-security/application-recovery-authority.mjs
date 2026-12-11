// Local application authority bridge. Caller-supplied staff references are never authority.
import provider from '../epic-l-policy2-staff/provider.js';
import identity from '../epic-l-policy2-staff/synthetic-identity.js';
import {fail,hashDocument,reference,verifySigned} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {readSnapshotRows,restrictionState} from '../epic-l-policy2-lifecycle/archive-snapshot.mjs';
import {scopeDigest} from './protocol.mjs';

export function createApplicationRecoveryAuthority(source,{requesterToken,approverToken,now=()=>new Date().toISOString()}){
  if(process.env.NODE_ENV==='production'||!source?.db||!source?.publicJwk)fail('CUSTODY_INACTIVE');
  const verify=provider.createStaffProvider({issuer:identity.LOCAL_ISSUER,audience:identity.LOCAL_AUDIENCE,
    fetchKeys:async()=>Response.json({keys:[source.publicJwk]})});
  const one=(sql,...args)=>source.db.prepare(sql).bind(...args).first();
  async function principal(token){
    let p;
    try{p=await verify(token);}catch{fail('CUSTODY_IDENTITY');}
    if(p.type!=='human')fail('CUSTODY_IDENTITY');
    const row=await one(`SELECT staff_ref,version FROM staff_bindings WHERE issuer=? AND subject=?
      AND principal_type='human' AND state='ACTIVE' AND verification='VERIFIED'`,p.issuer,p.subject);
    if(!row)fail('CUSTODY_AUTHORITY');
    return {ref:row.staff_ref,version:row.version,expiresAtMs:p.expiresAt*1000};
  }
  async function actors(){
    const [requester,approver]=await Promise.all([principal(requesterToken),principal(approverToken)]);
    if(requester.ref===approver.ref)fail('CUSTODY_INDEPENDENT_APPROVAL');
    return {requester,approver};
  }
  async function authorize(scope,signed){
    const order=signed?.order;
    if(!order||!verifySigned(order,signed.signature,source.keys.register.publicKey)||
      order.format!=='RHINO-SYNTHETIC-RECOVERY-ORDER-1'||!reference(order.reference)||
      !Number.isFinite(Date.parse(order.expires))||Date.parse(order.expires)<=Date.parse(now())||
      scope.action!=='OPEN_ARCHIVE'||scope.purpose!=='backup'||scope.operationId!==order.reference||
      scope.archiveRef!==order.archiveRef||scope.payloadDigest!==order.ciphertextDigest)fail('CUSTODY_RECOVERY_ORDER');
    const {requester,approver}=await actors();
    if(order.requestedBy!==requester.ref||order.approvedBy!==approver.ref)fail('CUSTODY_AUTHORITY');
    const at=now();
    const row=await one(`SELECT j.reference,j.expires_at,j.scope_ref,w.source_ref,w.epoch,
        r.version AS requester_version,a.version AS approver_version,
        rg.version AS requester_grant,ag.version AS approver_grant,
        rg.expires_at AS requester_expiry,ag.expires_at AS approver_expiry,
        pe.grant_scope AS requester_scope,ae.grant_scope AS approver_scope,created.details_json
      FROM b11c_jobs j
      JOIN b11c_job_events pe ON pe.job_ref=j.reference AND pe.action='PREPARED' AND pe.operation='RESTORE' AND pe.actor=j.requester
      JOIN b11c_job_events ae ON ae.job_ref=j.reference AND ae.action='APPROVED' AND ae.operation='RESTORE_APPROVE' AND ae.actor<>j.requester
      JOIN staff_bindings r ON r.staff_ref=pe.actor AND r.version=pe.binding_version
      JOIN staff_bindings a ON a.staff_ref=ae.actor AND a.version=ae.binding_version
      JOIN b11c_grants rg ON rg.staff_ref=r.staff_ref AND rg.operation=pe.operation AND rg.scope_ref=pe.grant_scope AND rg.version=pe.grant_version
      JOIN b11c_grants ag ON ag.staff_ref=a.staff_ref AND ag.operation=ae.operation AND ag.scope_ref=ae.grant_scope AND ag.version=ae.grant_version
      JOIN b11c_jobs backup ON backup.reference=j.scope_ref AND backup.purpose='backup'
      JOIN b11c_job_events created ON created.job_ref=backup.reference AND created.action='CREATED'
      CROSS JOIN b11c_workspace w CROSS JOIN staff_workspace_guard s
      WHERE j.reference=? AND j.purpose='restore' AND j.scope_ref=? AND j.expires_at>?
      AND r.staff_ref=? AND a.staff_ref=? AND r.version=? AND a.version=?
      AND r.state='ACTIVE' AND a.state='ACTIVE' AND r.verification='VERIFIED' AND a.verification='VERIFIED'
      AND r.principal_type='human' AND a.principal_type='human'
      AND rg.active=1 AND ag.active=1 AND rg.expires_at>? AND ag.expires_at>?
      AND rg.scope_ref IN (j.scope_ref,'*') AND ag.scope_ref IN (j.scope_ref,'*')
      AND w.purpose='LOCAL_SYNTHETIC_ARCHIVE' AND s.purpose='LOCAL_SYNTHETIC'
      AND NOT EXISTS(SELECT 1 FROM b11c_job_events e WHERE e.job_ref=j.reference AND e.action='RESTORED')`,
      order.reference,order.archiveRef,at,requester.ref,approver.ref,requester.version,approver.version,at,at);
    if(!row||row.source_ref!==order.source)fail('CUSTODY_AUTHORITY_CHANGED');
    const created=JSON.parse(row.details_json);
    if(!created.complete||created.digest!==order.ciphertextDigest)fail('CUSTODY_RECOVERY_ORDER');
    const checkpoint=await source.register.latest();
    if(checkpoint.digest!==order.checkpoint||checkpoint.source!==row.source_ref||
       hashDocument(checkpoint.restrictions)!==hashDocument(restrictionState(await readSnapshotRows(source.db))))fail('CUSTODY_RESTRICTIONS_CHANGED');
    const expiresAtMs=Math.min(requester.expiresAtMs,approver.expiresAtMs,Date.parse(order.expires),Date.parse(row.expires_at),
      Date.parse(row.requester_expiry),Date.parse(row.approver_expiry));
    if(!Number.isSafeInteger(expiresAtMs)||expiresAtMs<=Date.parse(now()))fail('CUSTODY_AUTHORITY_CHANGED');
    const authorityDigest=hashDocument({order,scopeDigest:scopeDigest(scope),requester,approver,row,checkpoint:checkpoint.digest});
    return {scopeDigest:scopeDigest(scope),authorityDigest,expiresAtMs};
  }
  return {actors,authorize};
}
