import { mkdir,open,readdir,link,unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,randomUUID } from 'node:crypto';
import { archiveLimit,canonical,decodeCanonical,digest,fail,hashDocument,hexDigest,reference,signedBytes,verifySigned } from './archive-format.mjs';

export async function readBounded(path,limit) {
  const file=await open(path,'r');
  try {
    const {size}=await file.stat();
    if (size>limit) fail('ARCHIVE_SIZE');
    const bytes=Buffer.alloc(size+1);
    let used=0;
    while (used<bytes.length) {
      const {bytesRead}=await file.read(bytes,used,bytes.length-used,used);
      if (!bytesRead) break;
      used+=bytesRead;
    }
    if (used!==size) fail('ARCHIVE_FILE_CHANGED');
    return bytes.subarray(0,used);
  } finally { await file.close(); }
}

// Link is an atomic no-overwrite publication on the same local volume. Partial files are never opened as archives.
export async function publish(dir,name,bytes) {
  const tmp=join(dir,'.pending-'+randomUUID());
  const file=await open(tmp,'wx',0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
    await file.close();
    await link(tmp,join(dir,name));
  } finally { await file.close().catch(()=>{}); await unlink(tmp).catch(()=>{}); }
}

async function provision(directory,name,create,allowCreate) {
  const path=join(directory,name);
  try { return await readBounded(path,8192); }
  catch(error) { if(error.code!=='ENOENT') throw error; }
  if (!allowCreate) fail('ARCHIVE_KEY_UNAVAILABLE');
  const bytes=create();
  try { await publish(directory,name,bytes); }
  catch(error) { if(error.code!=='EEXIST') throw error; }
  return readBounded(path,8192);
}
const keyVersion='b11c_kek_1';
const archiveSigner='b11c_archive_signer_1';
const registerSigner='b11c_register_signer_1';
export async function syntheticAuthorities(directory,{allowCreate=false}={}) {
  await mkdir(directory,{recursive:true,mode:0o700});
  const newSigner=()=>generateKeyPairSync('ed25519').privateKey.export({format:'der',type:'pkcs8'});
  const [wrappingKey,archiveSeed,journalSeed]=await Promise.all([
    provision(directory,'wrapping-v1.bin',()=>randomBytes(32),allowCreate),
    provision(directory,'archive-attestor-v1.bin',newSigner,allowCreate),
    provision(directory,'restriction-attestor-v1.bin',newSigner,allowCreate),
  ]);
  if (wrappingKey.length!==32) fail('ARCHIVE_KEY_UNAVAILABLE');
  const signingKey=createPrivateKey({key:archiveSeed,format:'der',type:'pkcs8'});
  const restrictionKey=createPrivateKey({key:journalSeed,format:'der',type:'pkcs8'});
  const archivePublic=createPublicKey(signingKey);
  const journalPublic=createPublicKey(restrictionKey);
  archiveSeed.fill(0); journalSeed.fill(0);
  return {
    seal:{keyRef:keyVersion,wrappingKey,signerRef:archiveSigner,signingKey},
    open:{wrappingKey:(id)=>id===keyVersion?wrappingKey:null,archiveTrust:(id)=>id===archiveSigner?archivePublic:null},
    register:{signer:registerSigner,signingKey:restrictionKey,publicKey:journalPublic},
  };
}

export async function archiveCustody(directory) {
  await mkdir(directory,{recursive:true,mode:0o700});
  const filename=(id)=>{
    if (!reference(id) || !id.startsWith('b11c_job_')) fail('ARCHIVE_REFERENCE');
    return id+'.rha';
  };
  return {
    async save(id,bytes){await publish(directory,filename(id),bytes); return digest(bytes);},
    load:(id)=>readBounded(join(directory,filename(id)),Math.ceil(archiveLimit*4/3)+8192),
  };
}

export async function restrictionRegister(directory,witnessDirectory,source,authority) {
  await Promise.all([mkdir(directory,{recursive:true,mode:0o700}),mkdir(witnessDirectory,{recursive:true,mode:0o700})]);
  const pattern=/^(\d{8})\.json$/;
  const listing=async (dir)=>(await readdir(dir)).filter((name)=>pattern.test(name)).sort();
  async function latest({fresh=false,sequence,internalCheckpoint=false}={}) {
    const settledCheckpoints=[];
    if (!internalCheckpoint) {
      const names=await readdir(witnessDirectory);
      const intents=names.filter((name)=>/^intent-[a-f0-9-]{36}\.json$/.test(name));
      if (intents.length>1000 || intents.some((intent)=>!names.includes(intent.replace(/^intent-/,'settled-')))) {
        fail('RECOVERY_CHANGE_UNWITNESSED');
      }
      for (const intent of intents) {
        const id=intent.slice(7,-5);
        const settled=decodeCanonical(await readBounded(join(witnessDirectory,'settled-'+id+'.json'),1024),1024);
        if (settled.record?.source!==source||settled.record.id!==id||!hexDigest(settled.record.checkpoint)||
          !verifySigned(settled.record,settled.signature,authority.publicKey)) fail('RECOVERY_CHANGE_UNWITNESSED');
        settledCheckpoints.push(settled.record.checkpoint);
      }
    }
    const [journals,witnesses]=await Promise.all([listing(directory),listing(witnessDirectory)]);
    if (!journals.length && !witnesses.length && fresh) return null;
    if (!journals.length || journals.length!==witnesses.length || journals.length>1000) fail('RECOVERY_REGISTER_UNAVAILABLE');
    let previous=null;
    let selected;
    const known=new Set();
    for (const [index,name] of journals.entries()) {
      if (name!==witnesses[index] || Number(name.slice(0,8))!==index+1) fail('RECOVERY_REGISTER_GAP');
      const row=decodeCanonical(await readBounded(join(directory,name),2*1024*1024),2*1024*1024);
      const tip=decodeCanonical(await readBounded(join(witnessDirectory,name),1024),1024);
      if (row.entry?.source!==source || row.entry.signer!==authority.signer ||
        row.entry.sequence!==index+1 || row.entry.previous!==(previous?.digest??null) ||
        !verifySigned(row.entry,row.signature,authority.publicKey) ||
        tip.source!==source || tip.sequence!==index+1 || tip.digest!==hashDocument(row) || !hexDigest(tip.digest)) fail('RECOVERY_REGISTER_INVALID');
      previous={...row.entry,digest:tip.digest};
      known.add(tip.digest);
      if (previous.sequence===sequence) selected=previous;
    }
    if (sequence!==undefined && !selected) fail('RECOVERY_REGISTER_GAP');
    if (settledCheckpoints.some((checkpoint)=>!known.has(checkpoint))) fail('RECOVERY_REGISTER_ROLLBACK');
    return sequence===undefined?previous:selected;
  }
  return {
    latest,
    async beginChange() {
      const id=randomUUID();
      await publish(witnessDirectory,'intent-'+id+'.json',Buffer.from(canonical({source,id})));
      return id;
    },
    async settleChange(id,checkpoint) {
      const record={source,id,checkpoint};
      await publish(witnessDirectory,'settled-'+id+'.json',Buffer.from(canonical({record,signature:signedBytes(record,authority.signingKey)})));
    },
    async checkpoint(restrictions) {
      const prior=await latest({fresh:true,internalCheckpoint:true});
      if (prior && hashDocument(prior.restrictions)===hashDocument(restrictions)) return prior;
      if (prior && restrictions.epoch<prior.restrictions.epoch) fail('RECOVERY_REGISTER_ROLLBACK');
      const entry={source,signer:authority.signer,sequence:(prior?.sequence||0)+1,previous:prior?.digest??null,restrictions};
      const row={entry,signature:signedBytes(entry,authority.signingKey)};
      const digest=hashDocument(row);
      const name=String(entry.sequence).padStart(8,'0')+'.json';
      await publish(directory,name,Buffer.from(canonical(row)));
      await publish(witnessDirectory,name,Buffer.from(canonical({source,sequence:entry.sequence,digest})));
      return {...entry,digest};
    }
  };
}
