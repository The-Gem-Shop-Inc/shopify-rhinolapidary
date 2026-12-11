import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {randomUUID,randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {samplePng} from './lib/epic-l-policy2/b11b-fixture.mjs';
import {inspectPng,sha256} from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
import {createLocalProcessor,validateBatch,mode,limits} from '../server/epic-l-policy2-lifecycle/evidence-processor.mjs';
import {createLocalClamdClient} from '../server/epic-l-policy2-lifecycle/clamd-local.mjs';
const fixture=async(bytes,mediaType)=>({reference:'fixture_'+randomUUID(),size:bytes.length,digest:await sha256(bytes),mediaType});
const clean=async({digest})=>({status:'clean',digest,source:'LOCAL_CLAMD_PROTOCOL_FIXTURE'});
const processor=scan=>createLocalProcessor({environment:mode,scan});
const png=samplePng({metadata:true});
test('approved target batch limits, duplicates and deferred types',async()=>{
  const f=await fixture(png,'image/png');
  const full=Array.from({length:5},()=>({...f,reference:'fixture_'+randomUUID(),size:limits.bytesPerFile}));
  assert.deepEqual(validateBatch(full),{files:5,bytes:52428800});
  assert.throws(()=>validateBatch([...full, f]),{code:'EVIDENCE_BATCH_COUNT'});
  assert.throws(()=>validateBatch([f,f]),{code:'EVIDENCE_BATCH_FILE'});
  assert.throws(()=>validateBatch([{...f,size:limits.bytesPerFile+1}]),{code:'EVIDENCE_BATCH_FILE'});
  assert.throws(()=>validateBatch([{...f,mediaType:'image/heic'}]),{code:'EVIDENCE_UNSUPPORTED_TYPE'});
  assert.throws(()=>createLocalProcessor({environment:'PRODUCTION',scan:clean}),{code:'EVIDENCE_INACTIVE'});
});
test('real JPEG orientation, progressive scans and PNG metadata produce independently validated pixel-only derivatives',async()=>{
  const jpeg=await sharp({create:{width:1600,height:800,channels:3,background:'#bd5b22'}})
    .withMetadata({orientation:6}).withExifMerge({IFD0:{ImageDescription:'synthetic-private-description'}}).jpeg({progressive:true}).toBuffer();
  const before=Buffer.from(jpeg),m=await sharp(jpeg).metadata();
  assert.equal(m.orientation,6);assert.ok(m.exif);
  const result=await processor(clean).process(await fixture(jpeg,'image/jpeg'),jpeg);
  assert.equal(result.admission,false);assert.equal(result.state,'QUARANTINE_PREVIEW_CANDIDATE');
  assert.deepEqual(jpeg,before);assert.equal(result.digest,await sha256(before));
  assert.equal(result.preview.width,512);assert.equal(result.preview.height,1024);
  assert.equal(await inspectPng(result.preview.bytes),'image/png');
  assert.equal(result.preview.digest,await sha256(result.preview.bytes));
  const p=await sharp(result.preview.bytes).metadata();
  for(const field of ['exif','icc','xmp','iptc','orientation','comments'])assert.equal(p[field],undefined,field);
  assert.equal(result.preview.bytes.includes(Buffer.from('synthetic-private-description')),false);
  const pngCopy=Buffer.from(png),out=await processor(clean).process(await fixture(png,'image/png'),png);
  assert.deepEqual(png,pngCopy);
  assert.equal(await inspectPng(out.preview.bytes),'image/png');
  assert.equal(out.preview.bytes.includes(Buffer.from('Synthetic')),false);
  console.log(JSON.stringify({jpegBytes:jpeg.length,previewBytes:result.preview.bytes.length,previewWidth:result.preview.width,previewHeight:result.preview.height,sharp:sharp.versions.sharp,heifSuffix:sharp.format.heif.input.fileSuffix,pdfInput:sharp.format.pdf.input.buffer}));
});
test('wrong types, trailing content, malformed image, oversized dimensions and digest mismatches fail closed',async()=>{
  const jpeg=await sharp({create:{width:16,height:16,channels:3,background:'red'}}).jpeg().toBuffer();
  for(const [bytes,type,code] of [
    [png,'image/jpeg','EVIDENCE_MEDIA_MISMATCH'],[jpeg,'image/png','EVIDENCE_MEDIA_MISMATCH'],
    [Buffer.concat([jpeg,Buffer.from('suffix')]),'image/jpeg','EVIDENCE_INVALID_JPEG'],
    [Buffer.concat([jpeg,jpeg]),'image/jpeg','EVIDENCE_INVALID_JPEG'],
    [jpeg.subarray(0,-1),'image/jpeg','EVIDENCE_INVALID_JPEG'],
    [Buffer.concat([png,Buffer.from('suffix')]),'image/png','EVIDENCE_INVALID_PNG'],
    [png.subarray(0,-1),'image/png','EVIDENCE_INVALID_PNG']
  ])await assert.rejects(processor(clean).process(await fixture(bytes,type),bytes),{code});
  const huge=await sharp({create:{width:8193,height:1,channels:3,background:'black'}}).png().toBuffer();
  await assert.rejects(processor(clean).process(await fixture(huge,'image/png'),huge),{code:'EVIDENCE_DIMENSIONS'});
  const f=await fixture(jpeg,'image/jpeg');
  await assert.rejects(processor(clean).process({...f,digest:'a'.repeat(64)},jpeg),{code:'EVIDENCE_INTEGRITY'});
});
test('PDF is quarantine-only, scanner failure or mismatched digest never yields a preview',async()=>{
  const pdf=Buffer.from('%PDF-1.7\nsynthetic candidate, not a parsed PDF\n%%EOF\n');
  const result=await processor(()=>{throw Error('must not scan PDF yet');}).process(await fixture(pdf,'application/pdf'),pdf);
  assert.deepEqual(result,{state:'QUARANTINE_PDF_PENDING',digest:await sha256(pdf),preview:null,admission:false});
  await assert.rejects(processor(clean).process(await fixture(png,'application/pdf'),png),{code:'EVIDENCE_MEDIA_MISMATCH'});
  const f=await fixture(png,'image/png');
  for(const scan of [async()=>{throw Error('unavailable');},async()=>({status:'clean',digest:'0'.repeat(64),source:'LOCAL_CLAMD_PROTOCOL_FIXTURE'}),async()=>({status:'clean',digest:f.digest,source:'UNVERIFIED'})]){
    assert.deepEqual(await processor(scan).process(f,png),{state:'QUARANTINE_INSPECTION_PENDING',digest:f.digest,preview:null,admission:false});
  }
});
async function fakeClamd(t,reply,expected){
  const sockets=new Set();let observed;
  const server=net.createServer(socket=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});
    let pending=Buffer.alloc(0),command=false,complete=false,parts=[];
    socket.on('data',chunk=>{
      if(complete)return;pending=Buffer.concat([pending,chunk]);
      if(!command){if(pending.length<10)return;assert.equal(pending.subarray(0,10).toString(),'zINSTREAM\0');pending=pending.subarray(10);command=true;}
      while(pending.length>=4){
        const n=pending.readUInt32BE();if(pending.length<4+n)return;
        pending=pending.subarray(4);
        if(!n){complete=true;observed=Buffer.concat(parts);assert.deepEqual(observed,expected);if(reply!==null)socket.end(reply);return;}
        parts.push(pending.subarray(0,n));pending=pending.subarray(n);
      }
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{for(const s of sockets)s.destroy();await new Promise(resolve=>server.close(resolve));});
  return {port:server.address().port,observed:()=>observed};
}
test('actual TCP INSTREAM framing, bounded response, rejected findings and deadline',async t=>{
  const bytes=Buffer.concat([png,Buffer.alloc(140000)]),digest=await sha256(bytes);
  for(const [reply,status] of [
    ['stream: OK\0','clean'],['stream: Synthetic.Test FOUND\0','infected'],
    ['stream: INSTREAM size limit exceeded. ERROR\0','uncertain'],
    ['stream: OK\0unexpected','uncertain'],['stream: OK','uncertain'],
    ['x'.repeat(1025),'uncertain'],[null,'unavailable']
  ]){
    const fixtureServer=await fakeClamd(t,reply,bytes);
    const scan=createLocalClamdClient({environment:mode,port:fixtureServer.port,timeoutMs:500});
    assert.deepEqual(await scan({bytes,digest}),{status,digest,source:'LOCAL_CLAMD_PROTOCOL_FIXTURE'});
    assert.deepEqual(fixtureServer.observed(),bytes);
  }
  const f=await fixture(png,'image/png'),infected=await fakeClamd(t,'stream: Synthetic.Test FOUND\0',png);
  const scan=createLocalClamdClient({environment:mode,port:infected.port});
  assert.deepEqual(await processor(scan).process(f,png),{state:'QUARANTINE_REJECTED',digest:f.digest,preview:null,admission:false});
});

test('near-limit valid PNG, independent derivative bound and single active processor slot',async()=>{
  const pixels=randomBytes(3000*1100*3);
  const large=await sharp(pixels,{raw:{width:3000,height:1100,channels:3}}).png({compressionLevel:0}).toBuffer();
  assert.ok(large.length>9*1024*1024&&large.length<=limits.bytesPerFile);
  const f=await fixture(large,'image/png');
  let reached,release;
  const entered=new Promise(resolve=>{reached=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const p=processor(async({digest})=>{reached();await gate;return {status:'clean',digest,source:'LOCAL_CLAMD_PROTOCOL_FIXTURE'};});
  const started=performance.now();
  const active=p.process(f,large);
  await entered;
  try{await assert.rejects(p.process(f,large),{code:'EVIDENCE_PROCESSOR_BUSY'});}finally{release();}
  const out=await active;
  assert.equal(out.digest,await sha256(large));
  assert.ok(out.preview.bytes.length<=limits.previewBytes);
  assert.ok(out.preview.width<=limits.previewEdge&&out.preview.height<=limits.previewEdge);
  assert.equal(await inspectPng(out.preview.bytes),'image/png');
  console.log(JSON.stringify({nearLimitOriginalBytes:large.length,previewBytes:out.preview.bytes.length,elapsedMs:Math.round(performance.now()-started),admission:out.admission}));
});
