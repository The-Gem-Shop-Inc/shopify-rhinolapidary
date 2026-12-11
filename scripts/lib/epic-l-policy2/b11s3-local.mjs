// Dedicated test/local integration; never enabled by an HTTP parameter.
import {randomBytes,randomUUID,generateKeyPairSync} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {canonical,decodeCanonical,digest,fail,archiveLimit} from '../../../server/epic-l-policy2-lifecycle/archive-format.mjs';
import {executeRecoveryOrder} from '../../../server/epic-l-policy2-lifecycle/archive-restore.mjs';
import {createApplicationRecoveryAuthority} from '../../../server/epic-l-policy2-security/application-recovery-authority.mjs';
import {APPLICATION,ENVIRONMENT,AUDIENCE,ISSUER,POLICY,scopeDigest,signSyntheticTransport} from '../../../server/epic-l-policy2-security/protocol.mjs';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const harness=`export default {async fetch(req,env){
  if(req.method!=='POST')return new Response(null,{status:404});
  try{
    const args=await req.json(),path=new URL(req.url).pathname;
    if(path==='/recover')return Response.json(await env.RECOVERY.recover(...args));
    if(path==='/status')return Response.json(await env.DIAGNOSTICS.status(...args));
    return new Response(null,{status:404});
  }catch{return Response.json({ok:false,code:'CUSTODY_OUTCOME_UNCERTAIN'},{status:503});}
}};`;
const b64=v=>v.toString('base64');
async function boundedCanonical(request,limit){
  const reader=request.body?.getReader();
  if(!reader)fail('CUSTODY_PAYLOAD');
  const parts=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail('CUSTODY_PAYLOAD');}parts.push(Buffer.from(value));}}
  finally{reader.releaseLock();}
  return decodeCanonical(Buffer.concat(parts,size),limit);
}
export async function openApplicationRecovery(source,{directory,requesterToken,approverToken,beforeAuthority,omitHistoricalKey=false}){
  if(process.env.NODE_ENV==='production')fail('CUSTODY_INACTIVE');
  const authority=createApplicationRecoveryAuthority(source,{requesterToken,approverToken});
  const id=randomUUID(),targetRef='b11s_isolated_target_'+id,targetIdentity='b11c_restore_'+id;
  const transport=randomBytes(32),nextWrapping=randomBytes(32),nextSigner=generateKeyPairSync('ed25519');
  const {keyRef,signerRef,wrappingKey}=source.keys.seal;
  const historical={keyRef,signerRef,wrappingKey};
  // Synthetic rotation: original B11C version can only decrypt; new key is active.
  const catalog={revision:'b11s3_rotated_catalog_2',environment:ENVIRONMENT,
    wrapping:[{ref:historical.keyRef,state:'READ_ONLY',binding:'RHINO_SYNTHETIC_WRAP_V1'},
      {ref:'b11s3_wrap_v2',state:'ACTIVE',binding:'RHINO_SYNTHETIC_WRAP_V2'}],
    attestors:[{ref:historical.signerRef,state:'VERIFY_ONLY',privateBinding:null,publicKey:b64(source.keys.open.archiveTrust(historical.signerRef).export({format:'der',type:'spki'}))},
      {ref:'b11s3_sign_v2',state:'ACTIVE',privateBinding:'RHINO_SYNTHETIC_SIGN_V2',publicKey:b64(nextSigner.publicKey.export({format:'der',type:'spki'}))}]};
  const {outputFiles}=await build({absWorkingDir:root,entryPoints:['server/epic-l-policy2-security/application-recovery-worker.mjs'],bundle:true,platform:'node',format:'esm',external:['cloudflare:workers'],write:false});
  let active=null,mf,authorityCalls=0;
  async function authorizeRequest(request){
    try{
      if(!active||request.method!=='POST'||new URL(request.url).pathname!=='/authorize')return new Response(null,{status:404});
      const scope=await boundedCanonical(request,4096);
      if(canonical(scope)!==canonical(active.scope))fail('CUSTODY_SCOPE');
      authorityCalls++;
      await beforeAuthority?.(authorityCalls);
      return Response.json(await authority.authorize(scope,active.signed));
    }catch{return new Response(null,{status:403});}
  }
  async function acceptDocument(request){
    try{
      if(!active||active.received||request.method!=='POST'||new URL(request.url).pathname!=='/accept')return new Response(null,{status:404});
      const {scope,authorityDigest,document}=await boundedCanonical(request,archiveLimit+8192);
      if(canonical(scope)!==canonical(active.scope)||!active.reserved)fail('CUSTODY_TARGET');
      const checked=await authority.authorize(scope,active.signed);
      if(checked.authorityDigest!==authorityDigest)fail('CUSTODY_AUTHORITY_CHANGED');
      if(document.manifest?.archiveRef!==scope.archiveRef||document.manifest?.purpose!=='backup')fail('CUSTODY_PAYLOAD');
      active.received=document;
      return Response.json({documentDigest:digest(canonical(document)),targetRef});
    }catch{return new Response(null,{status:403});}
  }
  async function start(){
    const options=convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[
      {name:'harness',compatibilityDate:'2026-10-30',modules:true,script:harness,
        serviceBindings:{RECOVERY:{name:'recovery',entrypoint:'ApplicationRecovery'},DIAGNOSTICS:{name:'recovery',entrypoint:'RecoveryFixtureDiagnostics'}}},
      {name:'recovery',compatibilityDate:'2026-10-30',compatibilityFlags:['nodejs_compat'],
        modules:[{type:'ESModule',path:join(root,'b11s3-local-bundle.mjs'),contents:outputFiles[0].text}],
        durableObjects:{COORDINATOR:{className:'ApplicationRecoveryCoordinator',useSQLite:true}},
        serviceBindings:{APPLICATION_AUTHORITY:authorizeRequest,RECOVERY_RECEIVER:acceptDocument},
        bindings:{CUSTODY_MODE:'B11S3_LOCAL_APPLICATION_RECOVERY',CUSTODY_ENVIRONMENT:ENVIRONMENT,
          FIXTURE_CATALOG:JSON.stringify(catalog),FIXTURE_TARGET_REF:targetRef,FIXTURE_TRANSPORT_KEY:b64(transport),
          ...(!omitHistoricalKey?{RHINO_SYNTHETIC_WRAP_V1:b64(historical.wrappingKey)}:{}),RHINO_SYNTHETIC_WRAP_V2:b64(nextWrapping)}}]});
    options.resourcePersistencePath=directory;
    mf=new Miniflare(options);await mf.ready;
  }
  async function call(path,...args){
    const worker=await mf.getWorker('harness');
    const response=await worker.fetch('http://localhost/'+path,{method:'POST',body:JSON.stringify(args)});
    return response.json();
  }
  function scopeFor(signed){
    const order=signed.order;
    return {applicationId:APPLICATION,environment:ENVIRONMENT,operationId:order.reference,action:'OPEN_ARCHIVE',
      archiveRef:order.archiveRef,purpose:'backup',payloadDigest:order.ciphertextDigest,policyRevision:POLICY,
      catalogRevision:catalog.revision,keyRef:historical.keyRef,signerRef:historical.signerRef,targetRef};
  }
  async function restoreThroughCustody(signed,kit){
    if(active)fail('CUSTODY_ALREADY_CLAIMED');
    const scope=scopeFor(signed);
    active={scope,signed,reserved:false,received:null};
    let targetOpened=false;
    try{
      const result=await executeRecoveryOrder(signed,{...kit,
        // B11C's established signature/checkpoint/validation logic remains authoritative.
        // The original local decryption key interface is deliberately not available here.
        keys:{register:kit.keys.register,open:{wrappingKey:()=>fail('CUSTODY_LEGACY_OPEN_FORBIDDEN')}},
        openDocument:async(bytes)=>{
          await authority.authorize(scope,signed);
          // Consume the SAME recovery order before any decrypt, including legacy-path reuse.
          await kit.reserveOrder(signed.order);active.reserved=true;
          const wire=signSyntheticTransport({version:'RHINO-CUSTODY-TRANSPORT-1',issuer:ISSUER,audience:AUDIENCE,
            applicationId:APPLICATION,environment:ENVIRONMENT,keyRef:'b11s_transport_1',method:'POST',path:'/archive/execute',
            permitId:'b11s3_permit_'+randomUUID(),scopeDigest:scopeDigest(scope),issuedAtMs:Date.now(),nonce:'b11s3_nonce_'+randomUUID()},transport);
          const receipt=await call('recover',scope,b64(bytes),wire);
          if(!receipt.ok)fail(receipt.code);
          if(!active.received||receipt.value.targetRef!==targetRef||
              receipt.value.documentDigest!==digest(canonical(active.received)))fail('CUSTODY_RECEIVER_REJECTED');
          await authority.authorize(scope,signed);
          const document=active.received;active.received=null;return document;
        },
        reserveOrder:async order=>{if(!active.reserved||canonical(order)!==canonical(signed.order))fail('CUSTODY_RECOVERY_ORDER');},
        openTarget:async()=>{
          if(targetOpened||!active.reserved)fail('CUSTODY_TARGET');
          await authority.authorize(scope,signed);targetOpened=true;
          const target=await kit.openTarget(targetIdentity);
          if(target.identity!==targetIdentity){await target.close();fail('CUSTODY_TARGET');}
          return target;
        },
        check:async stage=>{await kit.check?.(stage);await authority.authorize(scope,signed);}});
      if(result.target!==targetIdentity)fail('CUSTODY_TARGET');
      await authority.authorize(scope,signed);
      return result;
    }finally{active=null;}
  }
  try{await start();}catch(error){await mf?.dispose();transport.fill(0);nextWrapping.fill(0);throw error;}
  return {authority,restoreThroughCustody,targetIdentity,targetRef,
    status:id=>call('status',id),
    directProbe:async path=>(await (await mf.getWorker('recovery')).fetch('http://localhost/'+path,{method:'POST',body:'{}'})).status,
    restart:async()=>{if(active)fail('CUSTODY_ALREADY_CLAIMED');await mf.dispose();await start();},
    close:async()=>{await mf.dispose();transport.fill(0);nextWrapping.fill(0);}};
}
