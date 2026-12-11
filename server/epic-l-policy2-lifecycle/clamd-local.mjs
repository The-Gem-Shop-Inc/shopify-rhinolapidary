// Loopback-only protocol fixture. Not a production scanner or clearance authority.
import net from 'node:net';
import {sha256,evidenceError} from './evidence-image.mjs';
import {limits,mode} from './evidence-processor.mjs';
export function createLocalClamdClient({environment,port,timeoutMs=limits.scanTimeoutMs}={}){
  if(environment!==mode||process.env.NODE_ENV==='production'||!Number.isInteger(port)||port<1024||port>65535||
    !Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>limits.scanTimeoutMs)throw evidenceError('EVIDENCE_INACTIVE');
  return async({bytes,digest})=>{
    if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>limits.bytesPerFile)throw evidenceError('EVIDENCE_INTEGRITY');
    const original=Buffer.from(bytes);
    if(await sha256(original)!==digest)throw evidenceError('EVIDENCE_INTEGRITY');
    const result=status=>({status,digest,source:'LOCAL_CLAMD_PROTOCOL_FIXTURE'});
    return new Promise(resolve=>{
      const socket=net.createConnection({host:'127.0.0.1',port});
      let response=Buffer.alloc(0),settled=false,sent=false;
      const timer=setTimeout(()=>finish('unavailable'),timeoutMs);
      function finish(status){if(settled)return;settled=true;clearTimeout(timer);socket.destroy();resolve(result(status));}
      socket.on('error',()=>finish('unavailable'));
      socket.on('end',()=>{
        if(!sent||response.indexOf(0)!==response.length-1||!response.length){finish('uncertain');return;}
        const text=response.subarray(0,-1).toString('ascii');
        finish(text==='stream: OK'?'clean':/^stream: [A-Za-z0-9_. -]{1,200} FOUND$/.test(text)?'infected':'uncertain');
      });
      socket.on('close',()=>finish('uncertain'));
      socket.on('connect',async()=>{
        try{
          const write=chunk=>new Promise((ok,bad)=>socket.write(chunk,e=>e?bad(e):ok()));
          await write(Buffer.from('zINSTREAM\0'));
          for(let p=0;p<original.length;p+=65536){
            if(settled)return;
            const chunk=original.subarray(p,p+65536),length=Buffer.alloc(4);length.writeUInt32BE(chunk.length);
            await write(length);await write(chunk);
          }
          sent=true;await write(Buffer.alloc(4));
        }catch{finish('unavailable');}
      });
      socket.on('data',chunk=>{
        if(response.length+chunk.length>1024){finish('uncertain');return;}
        response=Buffer.concat([response,chunk]);

      });
    });
  };
}
