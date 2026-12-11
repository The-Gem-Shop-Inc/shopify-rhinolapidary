// B11D3 isolated local evidence qualification. Never an admission authority.
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {sha256,inspectPng,evidenceError} from './evidence-image.mjs';
import {limits,validateBatch,isolatedPreview} from './evidence-processor.mjs';
export const proofMode='LOCAL_SYNTHETIC_INSPECTION_PROOF';
const image='clamav/clamav@sha256:cc5dfc094ba3afcec914ce00a860e9263d24ac6625131fc69c943cdd2bae5f56';
export const scannerName='rhino-b11d3-daemon';
export const pdfImage='rhino-b11d3-pdf:20261211';
const fail=code=>{throw evidenceError(code);};
function run(args,input,maxBuffer=4096,timeout=20000){
  return spawnSync('docker',args,{input,maxBuffer,timeout,windowsHide:true});
}
function allowed(environment){if(environment!==proofMode||process.env.NODE_ENV==='production')fail('EVIDENCE_INACTIVE');}
export function parseScannerVersion(text,now=Date.now()){
  const m=/^ClamAV (\d+\.\d+\.\d+)\/(\d+)\/(.+)$/.exec(text.trim());
  if(!m||!Number.isSafeInteger(now))return null;
  const date=Date.parse(m[3]+' UTC'),revision=Number(m[2]);
  if(!Number.isFinite(date)||date>now+300000||now-date>86400000||!Number.isSafeInteger(revision)||revision<1)return null;
  return {engine:m[1],databaseRevision:revision,databaseDate:new Date(date).toISOString()};
}
function scannerVersion(now){
  const r=run(['exec',scannerName,'clamdscan','--config-file=/tmp/rhino-clamd.conf','--version']);
  return r.status===0&&!r.stderr?.length?parseScannerVersion(r.stdout.toString('utf8'),now):null;
}
function containerVerified(){
  const result=run(['inspect',scannerName],undefined,32768);
  const expected=run(['image','inspect',image,'--format','{{.Id}}']);
  if(result.status!==0||expected.status!==0)return false;
  try{
    const [c]=JSON.parse(result.stdout.toString('utf8'));
    return c.State.Running&&c.Image===expected.stdout.toString('utf8').trim()&&c.HostConfig.NetworkMode==='none'&&
      Object.keys(c.HostConfig.PortBindings??{}).length===0&&c.HostConfig.Memory===2147483648&&
      c.HostConfig.NanoCpus===1000000000&&c.Mounts.length===1&&c.Mounts[0].Name==='rhino-b11d3-signatures-20261211'&&
      c.Mounts[0].Destination==='/var/lib/clamav'&&c.Mounts[0].RW===false;
  }catch{return false;}
}
export function createEngineProof({environment,now=Date.now}={}){
  allowed(environment);
  return async ({bytes,digest})=>{
    if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>limits.bytesPerFile)fail('EVIDENCE_SIZE');
    const input=Buffer.from(bytes);
    if(await sha256(input)!==digest)fail('EVIDENCE_INTEGRITY');
    const attempt='b11d3_'+randomUUID(),base={attempt,digest,source:'LOCAL_CLAMD_ENGINE_PROOF',admission:false};
    if(!containerVerified())return {...base,status:'unavailable',version:null};
    const before=scannerVersion(now());
    if(!before)return {...base,status:'unavailable',version:null};
    const result=run(['exec','-i',scannerName,'clamdscan','--config-file=/tmp/rhino-clamd.conf','--stream','--no-summary','-'],input);
    const after=scannerVersion(now());
    if(!after||JSON.stringify(before)!==JSON.stringify(after))return {...base,status:'uncertain',version:before};
    const text=result.stdout?.toString('ascii').trim()??'';
    const status=result.error||result.stderr?.length?'uncertain':result.status===0&&text==='stream: OK'?'clean':
      result.status===1&&/^stream: [A-Za-z0-9_. -]{1,200} FOUND$/.test(text)?'infected':'uncertain';
    return {...base,status,version:before};
  };
}
export function createPdfProof({environment,scan}={}){
  allowed(environment);
  if(typeof scan!=='function')fail('EVIDENCE_INACTIVE');
  const code=readFileSync(new URL('../../scripts/fixtures/epic-l-policy2/b11d3-pdf-preview.py',import.meta.url),'utf8');
  return async(file,bytes)=>{
    validateBatch([file]);
    if(file.mediaType!=='application/pdf'||!Buffer.isBuffer(bytes)||bytes.length!==file.size)fail('EVIDENCE_REQUEST');
    const original=Buffer.from(bytes),digest=await sha256(original);
    if(digest!==file.digest)fail('EVIDENCE_INTEGRITY');
    const evidence=await scan({bytes:Buffer.from(original),digest});
    if(evidence?.digest!==digest||evidence?.source!=='LOCAL_CLAMD_ENGINE_PROOF'||evidence?.admission!==false||evidence?.status!=='clean')
      return {state:'QUARANTINE_INSPECTION_PENDING_OR_REJECTED',admission:false,digest,evidence,preview:null};
    const name='rhino-b11d3-pdf-'+randomUUID();
    const result=run(['run','--rm','-i','--name',name,'--network','none','--read-only','--tmpfs','/tmp:size=16m',
      '--memory','512m','--cpus','1','--pids-limit','64','--cap-drop','ALL','--security-opt','no-new-privileges',
      '--user','65534:65534',pdfImage,'-c',code],original,limits.previewBytes+4096,20000);
    if(result.error)run(['rm','-f',name],undefined,4096,10000);
    if(result.status!==0||result.stderr?.length||!result.stdout?.length||result.stdout.length>limits.previewBytes)
      return {state:'QUARANTINE_PDF_PENDING_OR_REJECTED',admission:false,digest,evidence,preview:null};
    await inspectPng(result.stdout);
    return {state:'QUARANTINE_PDF_FIRST_PAGE_CANDIDATE',admission:false,digest,evidence,
      preview:{bytes:result.stdout,digest:await sha256(result.stdout),mediaType:'image/png',page:1,width:result.stdout.readUInt32BE(16),height:result.stdout.readUInt32BE(20)}};
  };
}

export function createImageInspectionProof({environment,scan}={}){
  allowed(environment);
  if(typeof scan!=='function')fail('EVIDENCE_INACTIVE');
  return async(file,bytes)=>{
    validateBatch([file]);
    if(!['image/jpeg','image/png'].includes(file.mediaType)||!Buffer.isBuffer(bytes)||bytes.length!==file.size)fail('EVIDENCE_REQUEST');
    const original=Buffer.from(bytes),digest=await sha256(original);
    if(digest!==file.digest)fail('EVIDENCE_INTEGRITY');
    const evidence=await scan({bytes:Buffer.from(original),digest});
    if(evidence?.digest!==digest||evidence?.source!=='LOCAL_CLAMD_ENGINE_PROOF'||evidence?.admission!==false||evidence?.status!=='clean')
      return {state:'QUARANTINE_INSPECTION_PENDING_OR_REJECTED',admission:false,digest,evidence,preview:null};
    const preview=await isolatedPreview(original,file.mediaType);
    return {state:'QUARANTINE_PREVIEW_CANDIDATE',admission:false,digest,evidence,preview};
  };
}
