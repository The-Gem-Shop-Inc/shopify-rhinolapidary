// Key-bound archive provider prototype. No public route and no production key creation.
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {archiveLimit,canonical,decodeCanonical,decodeBase64,digest,fail,openArchive,sealArchive,verifySigned,reference} from '../epic-l-policy2-lifecycle/archive-format.mjs';
import {ENVIRONMENT,exact,validateScope} from './protocol.mjs';

const envelopeLimit=Math.ceil(archiveLimit*4/3)+8192;
function validateCatalog(input) {
  if (!exact(input,['revision','environment','wrapping','attestors'])||input.environment!==ENVIRONMENT||
      !reference(input.revision)||!Array.isArray(input.wrapping)||!Array.isArray(input.attestors)||
      input.wrapping.length<1||input.wrapping.length>32||input.attestors.length<1||input.attestors.length>32) fail('CUSTODY_CATALOG');
  const catalog=structuredClone(input), names=new Set(), refs=new Set();
  const binding=name=>{
    if (typeof name!=='string'||!/^RHINO_SYNTHETIC_[A-Z0-9_]{1,64}$/.test(name)||names.has(name)) fail('CUSTODY_CATALOG');
    names.add(name);
  };
  const ref=id=>{if(!reference(id)||refs.has(id))fail('CUSTODY_CATALOG');refs.add(id);};
  for(const row of catalog.wrapping){
    if(!exact(row,['ref','state','binding'])||!['ACTIVE','READ_ONLY','DISABLED'].includes(row.state))fail('CUSTODY_CATALOG');
    ref(row.ref);binding(row.binding);
  }
  for(const row of catalog.attestors){
    if(!exact(row,['ref','state','privateBinding','publicKey'])||!['ACTIVE','VERIFY_ONLY','DISABLED'].includes(row.state))fail('CUSTODY_CATALOG');
    ref(row.ref);
    if(row.state==='ACTIVE') binding(row.privateBinding);
    else if(row.privateBinding!==null) fail('CUSTODY_CATALOG');
    try {
      const key=createPublicKey({key:decodeBase64(row.publicKey,256),format:'der',type:'spki'});
      if(key.asymmetricKeyType!=='ed25519')fail('CUSTODY_CATALOG');
    }catch{fail('CUSTODY_CATALOG');}
  }
  if(catalog.wrapping.filter(x=>x.state==='ACTIVE').length!==1||catalog.attestors.filter(x=>x.state==='ACTIVE').length!==1)fail('CUSTODY_CATALOG');
  return catalog;
}
// Binding name comes exclusively from the trusted catalog. Supports local strings or a Secrets Store-style get().
async function readSecret(bindings,name,limit,count) {
  try {
    if (!Object.hasOwn(bindings,name)) fail('CUSTODY_KEY_UNAVAILABLE');
    const binding=bindings[name];
    const value=typeof binding==='string'?binding:await binding?.get?.();
    return decodeBase64(value,limit,count);
  } catch {fail('CUSTODY_KEY_UNAVAILABLE');}
}
const publicKey=row=>createPublicKey({key:decodeBase64(row.publicKey,256),format:'der',type:'spki'});
export function createSyntheticArchiveProvider({catalog,wrappingBindings,attestationBindings,environment}) {
  if(environment!==ENVIRONMENT||process.env.NODE_ENV==='production')fail('CUSTODY_INACTIVE');
  catalog=validateCatalog(catalog);
  return Object.freeze({
    // Internal capability; the service, not the client, owns the provider.
    async prepare(scope,input) {
      scope=validateScope(scope);
      if(scope.catalogRevision!==catalog.revision)fail('CUSTODY_CATALOG_CHANGED');
      const wrap=catalog.wrapping.find(x=>x.ref===scope.keyRef);
      const attestor=catalog.attestors.find(x=>x.ref===scope.signerRef);
      if(!wrap||!attestor||wrap.state==='DISABLED'||attestor.state==='DISABLED')fail('CUSTODY_KEY_UNAVAILABLE');
      const trusted=publicKey(attestor);
      let wrappingKey,privateBytes;
      try {
        let document,bytes,signingKey;
        if(scope.action==='SEAL_ARCHIVE'){
          if(wrap.state!=='ACTIVE'||attestor.state!=='ACTIVE')fail('CUSTODY_KEY_RETIRED');
          // Snapshot the caller's exact canonical content before any asynchronous lookup.
          const plain=Buffer.from(canonical(input));
          try{
            if(digest(plain)!==scope.payloadDigest)fail('CUSTODY_PAYLOAD');
            document=decodeCanonical(plain,archiveLimit);
          }finally{plain.fill(0);}
          if(document.manifest?.archiveRef!==scope.archiveRef||document.manifest?.purpose!==scope.purpose)fail('CUSTODY_PAYLOAD');
          privateBytes=await readSecret(attestationBindings,attestor.privateBinding,256);
          signingKey=createPrivateKey({key:privateBytes,format:'der',type:'pkcs8'});
          if(signingKey.asymmetricKeyType!=='ed25519'||!createPublicKey(signingKey).export({format:'der',type:'spki'}).equals(trusted.export({format:'der',type:'spki'})))fail('CUSTODY_ATTESTOR_MISMATCH');
        }else{
          if(!Buffer.isBuffer(input)||input.length>envelopeLimit)fail('CUSTODY_PAYLOAD');
          bytes=Buffer.from(input);
          if(digest(bytes)!==scope.payloadDigest)fail('CUSTODY_PAYLOAD');
          const wire=decodeCanonical(bytes,envelopeLimit);
          if(!exact(wire,['header','wrappedKey','body','signature'])||wire.header?.archiveRef!==scope.archiveRef||
              wire.header?.purpose!==scope.purpose||wire.header?.keyRef!==wrap.ref||wire.header?.signerRef!==attestor.ref||
              !verifySigned({header:wire.header,wrappedKey:wire.wrappedKey,body:wire.body},wire.signature,trusted))fail('CUSTODY_ARCHIVE_SIGNATURE');
        }
        wrappingKey=await readSecret(wrappingBindings,wrap.binding,32,32);
        let used=false;
        return {
          run(){
            if(used)fail('CUSTODY_PREPARATION_USED');
            used=true;
            return scope.action==='SEAL_ARCHIVE'
              ? sealArchive(document,{keyRef:wrap.ref,wrappingKey,signerRef:attestor.ref,signingKey})
              : openArchive(bytes,{wrappingKey:id=>id===wrap.ref?wrappingKey:null,archiveTrust:id=>id===attestor.ref?trusted:null}).document;
          },
          dispose(){used=true;wrappingKey?.fill(0);privateBytes?.fill(0);},
        };
      }catch(error){wrappingKey?.fill(0);privateBytes?.fill(0);throw error;}
    },
  });
}
// Private local test harness only: returned plaintext is synthetic, not an authorized delivery mechanism.
// A hosted adapter must route opened data directly into an independently verified isolated target.
export function createLocalCustodyService({coordinator,verifyTransport,provider,environment}){
  if(environment!==ENVIRONMENT||process.env.NODE_ENV==='production')fail('CUSTODY_INACTIVE');
  return Object.freeze({
    async execute(scope,input,signedRequest){
      scope=Object.freeze({...validateScope(scope)});
      const transport=await verifyTransport(signedRequest,scope);
      const id=coordinator.claim(transport,scope);
      let prepared;
      try{
        prepared=await provider.prepare(scope,input);
        return coordinator.executeClaim(id,scope,()=>prepared.run());
      }catch(error){
        try{coordinator.preserveUncertainty(id);}catch{/* A durable PENDING claim also blocks replay. */}
        // Do not return provider exceptions or binding values to clients.
        if(typeof error?.code==='string'&&/^(CUSTODY|ARCHIVE)_[A-Z_]+$/.test(error.code))fail(error.code);
        fail('CUSTODY_OUTCOME_UNCERTAIN');
      }finally{prepared?.dispose();}
    }
  });
}
