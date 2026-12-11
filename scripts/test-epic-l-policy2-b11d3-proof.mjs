import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {createEngineProof,createPdfProof,createImageInspectionProof,parseScannerVersion,proofMode} from '../server/epic-l-policy2-lifecycle/inspection-proof.mjs';
import {sha256,inspectPng} from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
const fixture=async bytes=>({reference:'fixture_'+randomUUID(),size:bytes.length,digest:await sha256(bytes),mediaType:'application/pdf'});
function pdf({action=false,pages=1,width=612,height=792,attachment=false}={}){
  const stream='1 0 0 rg 20 20 100 100 re f\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R'+(action?' /OpenAction << /S /Named /N /NextPage >>':'')+(attachment?' /Names << /EmbeddedFiles << /Names [] >> >>':'')+' >>',
    '<< /Type /Pages /Count '+pages+' /Kids ['+Array.from({length:pages},(_,i)=>(3+i)+' 0 R').join(' ')+'] >>',
    ...Array.from({length:pages},()=> '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+height+'] /Resources << >> /Contents '+(3+pages)+' 0 R >>'),
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
  let text='%PDF-1.7\n',offsets=[0];
  for(const [i,object] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+object+'\nendobj\n';}
  const start=Buffer.byteLength(text);
  text+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  text+='trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
  return Buffer.from(text);
}
test('freshness and synthetic boundary',()=>{
  const now=Date.parse('2026-12-11T17:00:00Z');
  assert.equal(parseScannerVersion('ClamAV 1.5.5/28208/Fri Dec 11 06:28:04 2026',now).databaseRevision,28208);
  assert.equal(parseScannerVersion('ClamAV 1.5.5/28196/Sun Nov 29 06:25:42 2026',now),null);
  assert.equal(parseScannerVersion('ClamAV 1.5.5/28209/Sat Dec 12 06:28:04 2026',now),null);
  assert.equal(parseScannerVersion('malformed',now),null);
  assert.throws(()=>createEngineProof({environment:'PRODUCTION'}),{code:'EVIDENCE_INACTIVE'});
});
test('actual private ClamD streaming and isolated PDF first-page raster proof', {timeout:180000},async()=>{
  const scan=createEngineProof({environment:proofMode});
  const clean=Buffer.from('Rhino synthetic evidence fixture');
  const benign=await scan({bytes:clean,digest:await sha256(clean)});
  assert.equal(benign.status,'clean',JSON.stringify(benign));assert.equal(benign.admission,false);
  const eicar=Buffer.from('WDVPIVAlQEFQWzRcUFpYNTQoUF4pN0NDKTd9JEVJQ0FSLVNUQU5EQVJELUFOVElWSVJVUy1URVNULUZJTEUhJEgrSCo=','base64');
  const adverse=await scan({bytes:eicar,digest:await sha256(eicar)});
  assert.equal(adverse.status,'infected');assert.equal(adverse.admission,false);
  assert.notEqual(adverse.attempt,benign.attempt);
  await assert.rejects(scan({bytes:clean,digest:'0'.repeat(64)}),{code:'EVIDENCE_INTEGRITY'});
  const stale=createEngineProof({environment:proofMode,now:()=>Date.now()+48*3600000});
  assert.equal((await stale({bytes:clean,digest:await sha256(clean)})).status,'unavailable');
  const process=createPdfProof({environment:proofMode,scan});
  const bytes=pdf(),f=await fixture(bytes),copy=Buffer.from(bytes);
  const result=await process(f,bytes);
  assert.equal(result.state,'QUARANTINE_PDF_FIRST_PAGE_CANDIDATE',JSON.stringify({state:result.state,evidence:result.evidence}));
  assert.equal(result.admission,false);assert.deepEqual(bytes,copy);
  assert.equal(result.preview.digest,await sha256(result.preview.bytes));
  assert.equal(await inspectPng(result.preview.bytes),'image/png');
  assert.equal(result.preview.page,1);
  // Verify the raster actually contains the generated red drawing, not a blank page.
  const {data,info}=await sharp(result.preview.bytes).raw().toBuffer({resolveWithObject:true});
  assert.equal(info.channels,3);
  let red=0;for(let i=0;i<data.length;i+=3)if(data[i]>200&&data[i+1]<40&&data[i+2]<40)red++;
  assert.ok(red>1000);
  const imageProcessor=createImageInspectionProof({environment:proofMode,scan});
  for(const type of ['image/jpeg','image/png']){
    const image=sharp({create:{width:64,height:48,channels:3,background:'red'}});
    const input=await (type==='image/jpeg'?image.jpeg():image.png()).toBuffer();
    const imageResult=await imageProcessor({...await fixture(input),mediaType:type},input);
    assert.equal(imageResult.state,'QUARANTINE_PREVIEW_CANDIDATE');
    assert.equal(imageResult.evidence.status,'clean');
    assert.equal(imageResult.admission,false);
    assert.equal(await inspectPng(imageResult.preview.bytes),'image/png');
  }

  for(const rejected of [pdf({action:true}),pdf({attachment:true}),pdf({pages:6}),pdf({width:14401}),Buffer.concat([bytes,Buffer.from('trailing')]),bytes.subarray(0,-20)]){
    const out=await process(await fixture(rejected),rejected);
    assert.equal(out.preview,null);assert.equal(out.admission,false);
  }
  const pending=createPdfProof({environment:proofMode,scan:async()=>({...benign,digest:'0'.repeat(64)})});
  assert.equal((await pending(f,bytes)).preview,null);
  console.log(JSON.stringify({version:benign.version,scannerClean:benign.status,scannerTestSignature:adverse.status,pdfOriginalBytes:bytes.length,pdfPreviewBytes:result.preview.bytes.length,width:result.preview.width,height:result.preview.height,admission:false}));
});
