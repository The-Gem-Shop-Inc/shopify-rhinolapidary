// Local processor qualification only. No authority to admit, serve or dispose of originals.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import policy from '../../data/epic-l-policy2-b11d1-processor-policy.json' with {type:'json'};
import {evidenceError,inspectPng,sha256} from './evidence-image.mjs';
import {deflateSync} from 'node:zlib';
const fail=code=>{throw evidenceError(code);};
export const limits=Object.freeze({...policy.limits});
export const mode=policy.environment;
const imageTypes=new Set(['image/jpeg','image/png']);
const pngMagic=Buffer.from([137,80,78,71,13,10,26,10]);
const digestPattern=/^[a-f0-9]{64}$/;
const crcTable=Uint32Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0;});
function crc(bytes){let v=0xffffffff;for(const b of bytes)v=(v>>>8)^crcTable[(v^b)&255];return (v^0xffffffff)>>>0;}
export function validateBatch(files){
  if(!Array.isArray(files)||files.length<1||files.length>limits.files)fail('EVIDENCE_BATCH_COUNT');
  const refs=new Set();let total=0;
  for(const f of files){
    if(!f||typeof f.reference!=='string'||!/^fixture_[a-zA-Z0-9_-]{8,100}$/.test(f.reference)||refs.has(f.reference)||
      typeof f.digest!=='string'||!digestPattern.test(f.digest)||!Number.isSafeInteger(f.size)||f.size<1||f.size>limits.bytesPerFile)fail('EVIDENCE_BATCH_FILE');
    if(!Object.hasOwn(policy.formats,f.mediaType)||policy.formats[f.mediaType]==='DEFERRED')fail('EVIDENCE_UNSUPPORTED_TYPE');
    refs.add(f.reference);total+=f.size;
  }
  if(total>limits.aggregateBytes)fail('EVIDENCE_BATCH_SIZE');
  return {files:files.length,bytes:total};
}
function pngFrame(b){
  if(!b.subarray(0,8).equals(pngMagic))fail('EVIDENCE_MEDIA_MISMATCH');
  let idat=false,closed=false;
  for(let p=8,n=0;p<b.length;){
    if(++n>4096||p+12>b.length)fail('EVIDENCE_INVALID_PNG');
    const length=b.readUInt32BE(p),end=p+12+length,name=b.toString('ascii',p+4,p+8);
    if(end>b.length||! /^[A-Za-z]{4}$/.test(name)||crc(b.subarray(p+4,end-4))!==b.readUInt32BE(end-4))fail('EVIDENCE_INVALID_PNG');
    if(p===8&&(name!=='IHDR'||length!==13))fail('EVIDENCE_INVALID_PNG');
    if(p!==8&&name==='IHDR'||['acTL','fcTL','fdAT'].includes(name))fail('EVIDENCE_INVALID_PNG');
    if(name==='IDAT'){if(closed||!length)fail('EVIDENCE_INVALID_PNG');idat=true;}
    else if(idat)closed=true;
    if(name==='IEND'){if(length||!idat||end!==b.length)fail('EVIDENCE_INVALID_PNG');return;}
    p=end;
  }
  fail('EVIDENCE_INVALID_PNG');
}
// Framing check, not a substitute for a decoder. Walk JPEG segments and entropy scans,
// respecting stuffed bytes and restart markers, to reject suffixes and concatenated images.
function jpegFrame(b){
  if(b.length<4||b[0]!==255||b[1]!==216)fail('EVIDENCE_MEDIA_MISMATCH');
  let p=2,scan=false,seenScan=false,segments=0;
  while(p<b.length){
    if(scan){while(p<b.length&&b[p]!==255)p++;if(p===b.length)break;}
    if(b[p++]!==255)fail('EVIDENCE_INVALID_JPEG');
    while(b[p]===255)p++;
    const marker=b[p++];
    if(scan&&(marker===0||marker>=208&&marker<=215))continue;
    scan=false;
    if(marker===217){if(!seenScan||p!==b.length)fail('EVIDENCE_INVALID_JPEG');return;}
    if(++segments>4096||marker===216||marker===0||marker===1||marker>=208&&marker<=215||p+2>b.length)fail('EVIDENCE_INVALID_JPEG');
    const length=b.readUInt16BE(p);
    if(length<2||p+length>b.length)fail('EVIDENCE_INVALID_JPEG');
    p+=length;
    if(marker===218){scan=true;seenScan=true;}
  }
  fail('EVIDENCE_INVALID_JPEG');
}
function minimalPng(data,width,height,channels){
  // Re-encode decoded pixels into the already qualified B11B strict PNG subset.
  const stride=width*channels,rows=Buffer.alloc((stride+1)*height);
  for(let i=0;i<height;i++)data.copy(rows,i*(stride+1)+1,i*stride,(i+1)*stride);
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);
  header[8]=8;header[9]=channels===4?6:2;
  function chunk(name,payload){const body=Buffer.concat([Buffer.from(name),payload]);const result=Buffer.alloc(body.length+8);result.writeUInt32BE(payload.length);body.copy(result,4);result.writeUInt32BE(crc(body),result.length-4);return result;}
  // Ensure the existing preview byte limit; callers may reduce dimensions, not truncate.
  return Buffer.concat([pngMagic,chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
export async function previewImage(bytes,declared){
  const {default:sharp}=await import('sharp');
  if(declared==='image/png')pngFrame(bytes);else jpegFrame(bytes);
  const options={failOn:'warning',limitInputPixels:limits.pixels,limitInputChannels:4,sequentialRead:true};
  try{
    const image=sharp(bytes,options),m=await image.metadata();
    if(m.format!==(declared==='image/png'?'png':'jpeg'))fail('EVIDENCE_MEDIA_MISMATCH');
    if(!m.width||!m.height||m.width>limits.edgePixels||m.height>limits.edgePixels||m.width*m.height>limits.pixels||(m.pages??1)!==1)fail('EVIDENCE_DIMENSIONS');
    // Full pixel decode with EXIF orientation applied. Output contains no EXIF, ICC, XMP or text.
    // A lower bound on output size is not a security guarantee; validate the actual bytes.
    for(const edge of [limits.previewEdge,768,512]){
      const {data,info}=await sharp(bytes,options).autoOrient().resize({width:edge,height:edge,fit:'inside',withoutEnlargement:true})
        .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
      if(info.channels!==4||info.width*info.height>limits.previewPixels)fail('EVIDENCE_DIMENSIONS');
      const png=minimalPng(data,info.width,info.height,info.channels);
      if(png.length>limits.previewBytes)continue;
      await inspectPng(png);
      return {bytes:png,width:info.width,height:info.height,mediaType:'image/png',digest:await sha256(png)};
    }
    fail('EVIDENCE_PREVIEW_SIZE');
  }catch(error){if(error?.code?.startsWith('EVIDENCE_'))throw error;fail('EVIDENCE_IMAGE_DECODE');}
}
export async function isolatedPreview(bytes,type){
  // Child process is a local resource boundary, not a hardened OS sandbox.
  const executable=fileURLToPath(new URL('./evidence-preview-child.mjs',import.meta.url));
  const env=Object.fromEntries(['SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const png=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--max-old-space-size=128',executable,type],{env,windowsHide:true,stdio:['pipe','pipe','pipe']});
    let output=[],size=0,diagnostic='',settled=false;
    const timer=setTimeout(()=>abort('EVIDENCE_PREVIEW_TIMEOUT'),15000);
    function abort(code){if(settled)return;settled=true;clearTimeout(timer);child.kill();reject(evidenceError(code));}
    child.on('error',()=>abort('EVIDENCE_IMAGE_DECODE'));
    child.stdout.on('data',part=>{size+=part.length;if(size>limits.previewBytes)abort('EVIDENCE_PREVIEW_SIZE');else output.push(part);});
    child.stderr.on('data',part=>{if(diagnostic.length+part.length>256)abort('EVIDENCE_IMAGE_DECODE');else diagnostic+=part.toString('ascii');});
    child.stdin.on('error',()=>{}); // Decoder may reject before consuming all bytes.
    child.on('close',code=>{
      if(settled)return;
      settled=true;clearTimeout(timer);
      if(code!==0){reject(evidenceError(/^EVIDENCE_[A-Z_]+$/.test(diagnostic)?diagnostic:'EVIDENCE_IMAGE_DECODE'));return;}
      resolve(Buffer.concat(output,size));
    });
    child.stdin.end(bytes);
  });
  await inspectPng(png);
  return {bytes:png,width:png.readUInt32BE(16),height:png.readUInt32BE(20),mediaType:'image/png',digest:await sha256(png)};
}
export function createLocalProcessor({environment,scan}={}){
  if(environment!==mode||process.env.NODE_ENV==='production'||typeof scan!=='function')fail('EVIDENCE_INACTIVE');
  let busy=false;
  return Object.freeze({async process(file,input){
    if(busy)fail('EVIDENCE_PROCESSOR_BUSY');
    busy=true;
    try{
    file=Object.freeze({...file});
    validateBatch([file]);
    if(!Buffer.isBuffer(input)||input.length!==file.size)fail('EVIDENCE_SIZE');
    const original=Buffer.from(input);
    const digest=await sha256(original);
    if(digest!==file.digest)fail('EVIDENCE_INTEGRITY');
    if(file.mediaType==='application/pdf'){
      if(!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(original.subarray(0,16).toString('ascii')))fail('EVIDENCE_MEDIA_MISMATCH');
      return {state:'QUARANTINE_PDF_PENDING',digest,preview:null,admission:false};
    }
    if(!imageTypes.has(file.mediaType))fail('EVIDENCE_UNSUPPORTED_TYPE');
    let result;
    try{result=await scan({bytes:Buffer.from(original),digest});}catch{result=null;}
    if(result?.digest!==digest||result?.source!=='LOCAL_CLAMD_PROTOCOL_FIXTURE'||result?.status!=='clean'){
      return {state:result?.digest===digest&&result?.source==='LOCAL_CLAMD_PROTOCOL_FIXTURE'&&result.status==='infected'?'QUARANTINE_REJECTED':'QUARANTINE_INSPECTION_PENDING',digest,preview:null,admission:false};
    }
    const preview=await isolatedPreview(original,file.mediaType);
    // Return candidate bytes only to the local test harness; never mark evidence admitted.
    return {state:'QUARANTINE_PREVIEW_CANDIDATE',digest,preview,admission:false};
    }finally{busy=false;}
  }});
}
