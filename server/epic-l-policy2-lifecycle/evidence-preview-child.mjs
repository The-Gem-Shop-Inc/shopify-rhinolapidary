// Local generated fixture decoder. No network, customer routes or admission permissions.
import {previewImage,limits} from './evidence-processor.mjs';
import sharp from 'sharp';
sharp.cache(false);sharp.concurrency(1);
try{
  const type=process.argv[2];
  if(!['image/png','image/jpeg'].includes(type))throw Object.assign(Error('unsupported'),{code:'EVIDENCE_UNSUPPORTED_TYPE'});
  const chunks=[];let size=0;
  for await(const part of process.stdin){size+=part.length;if(size>limits.bytesPerFile)throw Object.assign(Error('size'),{code:'EVIDENCE_SIZE'});chunks.push(part);}
  const result=await previewImage(Buffer.concat(chunks,size),type);
  process.stdout.write(result.bytes);
}catch(error){
  process.stderr.write(typeof error?.code==='string'&&/^EVIDENCE_[A-Z_]+$/.test(error.code)?error.code:'EVIDENCE_IMAGE_DECODE');
  process.exitCode=1;
}
