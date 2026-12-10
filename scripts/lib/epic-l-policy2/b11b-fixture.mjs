import { deflateSync } from 'node:zlib';

function chunk(name,body) {
  const data=Buffer.concat([Buffer.from(name),body]);
  let crc=0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  const out=Buffer.alloc(data.length+8);
  out.writeUInt32BE(body.length);
  data.copy(out,4);
  out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);
  return out;
}
export function samplePng({width=8,height=8,color=30,metadata=false,overflow=false,overflowBytes=0,random=false,compressedSuffix=false}={}) {
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height,4); header[8]=8; header[9]=2;
  const stride=1+Math.min(width,1024)*3;
  const pixels=Buffer.alloc(stride*Math.min(height,1024)+(overflow?1:0)+overflowBytes,color);
  let pseudo=0x880184;
  for (let offset=0;offset<stride*Math.min(height,1024);offset+=stride) {
    pixels[offset]=0;
    if (random) for (let channel=1;channel<stride && offset+channel<pixels.length;channel++) {
      pseudo=(Math.imul(pseudo,1664525)+1013904223)|0;
      pixels[offset+channel]=pseudo>>>24;
    }
  }
  const compressed=deflateSync(pixels);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    ...(metadata?[chunk('tEXt',Buffer.from('Synthetic\0Sample'))]:[]),
    chunk('IDAT',compressedSuffix?Buffer.concat([compressed,Buffer.from('unexpected')]):compressed),chunk('IEND',Buffer.alloc(0))]);
}
