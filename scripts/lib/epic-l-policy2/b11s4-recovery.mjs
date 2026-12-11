// Detached local synthetic runner; the independent trust provider must be administered outside primary custody.
import {mkdir} from 'node:fs/promises';
import {canonical,digest,fail,hashDocument,verifySigned} from '../../../server/epic-l-policy2-lifecycle/archive-format.mjs';
import {publish} from '../../../server/epic-l-policy2-lifecycle/archive-custody.mjs';
import {executeRecoveryOrder} from '../../../server/epic-l-policy2-lifecycle/archive-restore.mjs';
import {verifyCatalog,verifyRecoveryApproval,openWithRecoveryCapsule,fingerprint} from '../../../server/epic-l-policy2-security/independent-recovery.mjs';

export async function recoverIndependently(signed,approval,{history,capsule,recipients,trust,readHead,claimsDirectory,
  custody,register,target,openTarget,ddl,restoreResources,validateResources,now=()=>new Date().toISOString()}){
  if(process.env.NODE_ENV==='production')fail('CUSTODY_INACTIVE');
  // readHead is a trusted independent adapter, never selected by an incoming request.
  if(!Array.isArray(trust.approvalKeys)||trust.approvalKeys.length!==2)fail('RECOVERY_CUSTODIANS');
  const authorities=[trust.witnessKey,trust.restrictionKey,...trust.approvalKeys];
  if(authorities.some(key=>key?.type!=='public'||key.asymmetricKeyType!=='ed25519')||new Set(authorities.map(fingerprint)).size!==4)fail('RECOVERY_CUSTODIANS');
  const head=await readHead();
  const catalog=verifyCatalog(history,{source:trust.source,witnessKey:trust.witnessKey,head});
  const order=signed?.order;
  if(!order||order.source!==trust.source||!verifySigned(order,signed.signature,trust.restrictionKey)||
    !/^b11c_job_[a-f0-9-]{36}$/.test(order.reference))fail('RECOVERY_ORDER_INVALID');
  async function recheck(){
    if(canonical(await readHead())!==canonical(head))fail('RECOVERY_CATALOG_ROLLBACK');
    verifyRecoveryApproval(approval,{signed,head,target,approvalKeys:trust.approvalKeys,now:Date.parse(now())});
    const checkpoint=await register.latest();
    if(checkpoint.source!==trust.source||checkpoint.digest!==head.checkpoint)fail('RECOVERY_RESTRICTIONS_CHANGED');
  }
  await recheck();
  let reserved=false,opened=false;
  const result=await executeRecoveryOrder(signed,{
    keys:{register:{publicKey:trust.restrictionKey}},custody,register,now,ddl,restoreResources,validateResources,
    openDocument:async(bytes)=>{
      await recheck();
      if(digest(bytes)!==order.ciphertextDigest)fail('ARCHIVE_CUSTODY_INTEGRITY');
      await mkdir(claimsDirectory,{recursive:true,mode:0o700});
      // Durable no-overwrite reservation. The same signed order cannot be used with a different approval.
      try{await publish(claimsDirectory,order.reference+'.used',Buffer.from(canonical({
        orderDigest:hashDocument(signed),approvalDigest:hashDocument(approval),catalogDigest:head.digest,target})));}
      catch(e){if(e.code==='EEXIST')fail('RECOVERY_ORDER_USED');throw e;}
      reserved=true;
      await recheck();
      return openWithRecoveryCapsule({bytes,capsule,catalog,source:trust.source,recipients});
    },
    reserveOrder:async claimed=>{if(!reserved||canonical(claimed)!==canonical(order))fail('RECOVERY_ORDER_INVALID');},
    openTarget:async()=>{
      await recheck();
      if(!reserved||opened)fail('RECOVERY_TARGET_IDENTITY');opened=true;
      const instance=await openTarget(target);
      if(instance.identity!==target){await instance.close();fail('RECOVERY_TARGET_IDENTITY');}
      return instance;
    },
    check:recheck
  });
  await recheck();
  if(result.target!==target||result.state!=='ISOLATED_REVIEW_REQUIRED')fail('RECOVERY_TARGET_IDENTITY');
  await publish(claimsDirectory,order.reference+'.confirmed',Buffer.from(canonical({
    orderDigest:hashDocument(signed),catalogDigest:head.digest,target,resultDigest:hashDocument(result)})));
  return result;
}
