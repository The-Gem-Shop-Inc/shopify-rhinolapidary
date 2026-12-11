// Synthetic independent recovery custody. No deployed authority or production keys.
import {createPublicKey,publicEncrypt,privateDecrypt,constants,randomBytes} from 'node:crypto';
import {canonical,decodeBase64,decodeCanonical,digest,fail,hashDocument,hexDigest,reference,openArchive,verifySigned,archiveLimit} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {exact,ENVIRONMENT,APPLICATION} from './protocol.mjs';

export const revision='B11S4-INDEPENDENT-RECOVERY-1';
const publicDer=key=>(key.type==='public'?key:createPublicKey(key)).export({type:'spki',format:'der'});
export const fingerprint=key=>digest(publicDer(key));
const context=(source,keyRef)=>({revision,applicationId:APPLICATION,environment:ENVIRONMENT,source,keyRef});
const ensureLocal=()=>{if(process.env.NODE_ENV==='production')fail('CUSTODY_INACTIVE');};
function trustedPair(keys,type){
  if(!Array.isArray(keys)||keys.length!==2||keys.some(k=>!k||k.asymmetricKeyType!==type)||
    (type==='rsa'&&keys.some(k=>k.asymmetricKeyDetails.modulusLength<3072))||
    fingerprint(keys[0])===fingerprint(keys[1]))fail('RECOVERY_CUSTODIANS');
  return keys;
}
function xor(a,b){const result=Buffer.alloc(32);for(let i=0;i<32;i++)result[i]=a[i]^b[i];return result;}
function oaepOptions(key,label){return {key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',oaepLabel:Buffer.from(canonical(label))};}

// Standard two-of-two XOR secret sharing over a uniformly random 256-bit wrapping key.
// Each independent RSA-OAEP recipient receives only one share; neither share reveals the key.
export function createRecoveryCapsule({source,keyRef,wrappingKey,recipients}){
  ensureLocal();trustedPair(recipients,'rsa');
  if(!reference(source)||!reference(keyRef)||!Buffer.isBuffer(wrappingKey)||wrappingKey.length!==32)fail('RECOVERY_CAPSULE');
  const meta=context(source,keyRef),first=randomBytes(32),second=xor(wrappingKey,first);
  try{
    return {...meta,shares:[first,second].map((share,index)=>{
      const recipient=fingerprint(recipients[index]);
      return {recipient,ciphertext:publicEncrypt(oaepOptions(recipients[index],{...meta,index,recipient}),share).toString('base64')};
    })};
  }finally{first.fill(0);second.fill(0);}
}
const catalogFields=['revision','applicationId','environment','source','sequence','previous','checkpoint','wrapping','attestors'];
function catalogShape(entry,source){
  if(!exact(entry,catalogFields)||entry.revision!==revision||entry.applicationId!==APPLICATION||entry.environment!==ENVIRONMENT||
    entry.source!==source||!Number.isSafeInteger(entry.sequence)||entry.sequence<1||!hexDigest(entry.checkpoint)||
    !Array.isArray(entry.wrapping)||!Array.isArray(entry.attestors)||!entry.wrapping.length||!entry.attestors.length||
    entry.wrapping.length>32||entry.attestors.length>32)fail('RECOVERY_CATALOG');
  const refs=new Set();
  for(const row of [...entry.wrapping,...entry.attestors]){
    if(!reference(row.ref)||refs.has(row.ref))fail('RECOVERY_CATALOG');refs.add(row.ref);
  }
  for(const row of entry.wrapping)if(!exact(row,['ref','state','capsuleDigest'])||!['ACTIVE','READ_ONLY','DISABLED'].includes(row.state)||!hexDigest(row.capsuleDigest))fail('RECOVERY_CATALOG');
  for(const row of entry.attestors){
    if(!exact(row,['ref','state','publicKey'])||!['ACTIVE','VERIFY_ONLY','DISABLED'].includes(row.state))fail('RECOVERY_CATALOG');
    try{if(createPublicKey({key:decodeBase64(row.publicKey,256),format:'der',type:'spki'}).asymmetricKeyType!=='ed25519')fail('RECOVERY_CATALOG');}catch{fail('RECOVERY_CATALOG');}
  }
  if(entry.wrapping.filter(r=>r.state==='ACTIVE').length>1||entry.attestors.filter(r=>r.state==='ACTIVE').length>1)fail('RECOVERY_CATALOG');
}
function transitions(prior,next,field,retired,value){
  for(const old of prior[field]){
    const current=next[field].find(row=>row.ref===old.ref);
    if(!current||current[value]!==old[value]||
      !(old.state===current.state||old.state==='ACTIVE'&&[retired,'DISABLED'].includes(current.state)||old.state===retired&&current.state==='DISABLED'))fail('RECOVERY_CATALOG_TRANSITION');
  }
}
// Trust anchor and latest head MUST come from a separately administered witness,
// not from the catalog bundle or primary application. A signed chain alone is not freshness.
export function verifyCatalog(history,{source,witnessKey,head}){
  ensureLocal();
  if(!reference(source)||witnessKey?.asymmetricKeyType!=='ed25519'||!exact(head,['sequence','digest','checkpoint'])||
    !Number.isSafeInteger(head.sequence)||head.sequence<1||!hexDigest(head.digest)||!hexDigest(head.checkpoint)||
    !Array.isArray(history)||history.length!==head.sequence||history.length>256)fail('RECOVERY_CATALOG_ROLLBACK');
  let previous=null,prior=null;
  for(const [index,row] of history.entries()){
    if(!exact(row,['entry','signature']))fail('RECOVERY_CATALOG');
    catalogShape(row.entry,source);
    if(row.entry.sequence!==index+1||row.entry.previous!==previous||!verifySigned(row.entry,row.signature,witnessKey))fail('RECOVERY_CATALOG_SIGNATURE');
    if(prior){transitions(prior,row.entry,'wrapping','READ_ONLY','capsuleDigest');transitions(prior,row.entry,'attestors','VERIFY_ONLY','publicKey');}
    previous=hashDocument(row);prior=row.entry;
  }
  if(previous!==head.digest||prior.checkpoint!==head.checkpoint)fail('RECOVERY_CATALOG_ROLLBACK');
  return structuredClone(prior);
}
const approvalFields=['revision','applicationId','environment','source','orderDigest','catalogDigest','checkpoint','archiveDigest','target','expiresAt'];
export function verifyRecoveryApproval(approval,{signed,head,target,approvalKeys,now}){
  trustedPair(approvalKeys,'ed25519');
  if(!Number.isSafeInteger(now))fail('RECOVERY_INDEPENDENT_APPROVAL');
  const order=signed?.order,claim=approval?.claim;
  if(!order||!exact(approval,['claim','signatures'])||!exact(claim,approvalFields)||
    claim.revision!==revision||claim.applicationId!==APPLICATION||claim.environment!==ENVIRONMENT||
    claim.source!==order.source||claim.orderDigest!==hashDocument(signed)||claim.catalogDigest!==head.digest||
    claim.checkpoint!==head.checkpoint||claim.checkpoint!==order.checkpoint||claim.archiveDigest!==order.ciphertextDigest||
    claim.target!==target||!/^b11c_restore_[a-f0-9-]{36}$/.test(target)||
    !Number.isSafeInteger(claim.expiresAt)||claim.expiresAt<=now||claim.expiresAt>now+300000||
    !Number.isFinite(Date.parse(order.expires))||claim.expiresAt>Date.parse(order.expires)||!Array.isArray(approval.signatures)||approval.signatures.length!==2||
    approval.signatures.some((signature,i)=>!verifySigned(claim,signature,approvalKeys[i])))fail('RECOVERY_INDEPENDENT_APPROVAL');
}
export function openWithRecoveryCapsule({bytes,capsule,catalog,source,recipients}){
  ensureLocal();trustedPair(recipients,'rsa');
  const wire=decodeCanonical(bytes,Math.ceil(archiveLimit*4/3)+8192);
  const wrap=catalog.wrapping.find(row=>row.ref===wire.header?.keyRef);
  const signer=catalog.attestors.find(row=>row.ref===wire.header?.signerRef);
  if(!wrap||!signer||wrap.state==='DISABLED'||signer.state==='DISABLED')fail('RECOVERY_KEY_DISABLED');
  const trust=createPublicKey({key:decodeBase64(signer.publicKey,256),format:'der',type:'spki'});
  if(!verifySigned({header:wire.header,wrappedKey:wire.wrappedKey,body:wire.body},wire.signature,trust))fail('ARCHIVE_SIGNATURE');
  const meta=context(source,wrap.ref);
  if(!exact(capsule,[...Object.keys(meta),'shares'])||Object.keys(meta).some(k=>capsule[k]!==meta[k])||
    hashDocument(capsule)!==wrap.capsuleDigest||!Array.isArray(capsule.shares)||capsule.shares.length!==2)fail('RECOVERY_CAPSULE');
  const shares=[];let key;
  try{
    for(const [index,part] of capsule.shares.entries()){
      const recipient=fingerprint(recipients[index]);
      if(!exact(part,['recipient','ciphertext'])||part.recipient!==recipient||recipients[index].type!=='private')fail('RECOVERY_CUSTODIANS');
      try{shares.push(privateDecrypt(oaepOptions(recipients[index],{...meta,index,recipient}),decodeBase64(part.ciphertext,1024)));}
      catch{fail('RECOVERY_CAPSULE');}
      if(shares[index].length!==32)fail('RECOVERY_CAPSULE');
    }
    key=xor(shares[0],shares[1]);
    return openArchive(bytes,{wrappingKey:id=>id===wrap.ref?key:null,archiveTrust:id=>id===signer.ref?trust:null}).document;
  }finally{key?.fill(0);for(const share of shares)share.fill(0);}
}
