import { createCipheriv,createDecipheriv,createHash,randomBytes,sign,verify } from 'node:crypto';

export const archiveLimit = 16 * 1024 * 1024;
export const maxObjectBytes = 8 * 1024 * 1024;
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const reference = (value) => typeof value==='string' && /^[A-Za-z0-9_-]{8,120}$/.test(value);
export const hexDigest = (value) => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
export const fail = (code) => { throw Object.assign(new Error(code),{code}); };

export function canonical(value) {
  return JSON.stringify(value,(_name,entry)=>entry && typeof entry==='object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([left],[right])=>left<right?-1:left>right?1:0)) : entry);
}
export const hashDocument = (value) => digest(canonical(value));

export function decodeCanonical(bytes,limit) {
  if (bytes.length===0 || bytes.length>limit) fail('ARCHIVE_SIZE');
  try {
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const value=JSON.parse(text);
    // Reject duplicate JSON keys and alternate representations, including trailing bytes.
    if (canonical(value)!==text) fail('ARCHIVE_NONCANONICAL');
    return value;
  } catch (error) { if (error.code) throw error; fail('ARCHIVE_FORMAT'); }
}

function exact(value,keys) {
  return value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every((key)=>Object.hasOwn(value,key));
}
export function decodeBase64(value,limit,count) {
  if (typeof value!=='string' || value.length>Math.ceil(limit/3)*4) fail('ARCHIVE_SIZE');
  const result=Buffer.from(value,'base64');
  if (result.length>limit || (count!=null && result.length!==count) || result.toString('base64')!==value) fail('ARCHIVE_FORMAT');
  return result;
}

function encrypt(key,plaintext,aad) {
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
  cipher.setAAD(Buffer.from(aad));
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
  return {iv:nonce.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:ciphertext.toString('base64')};
}
function decrypt(key,value,aad,limit,length) {
  if (!exact(value,['iv','tag','data'])) fail('ARCHIVE_FORMAT');
  const nonce=decodeBase64(value.iv,12,12);
  const tag=decodeBase64(value.tag,16,16);
  const ciphertext=decodeBase64(value.data,limit,length);
  try {
    const cipher=createDecipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
    cipher.setAAD(Buffer.from(aad)); cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(ciphertext),cipher.final()]);
  } catch { fail('ARCHIVE_AUTHENTICATION'); }
}
const headerKeys=['version','purpose','archiveRef','algorithm','keyRef','signerRef'];
const outerKeys=['header','wrappedKey','body','signature'];
const version='RHINO-ENCRYPTED-ARCHIVE-1';
export const purposes=['portability','case','archive','backup'];

export function signedBytes(value,signingKey) {
  return sign(null,Buffer.from(canonical(value)),signingKey).toString('base64');
}
export function verifySigned(value,signature,publicKey) {
  return !!publicKey && verify(null,Buffer.from(canonical(value)),publicKey,decodeBase64(signature,64,64));
}

export function sealArchive(document,{keyRef,wrappingKey,signerRef,signingKey}) {
  if (!wrappingKey || !signingKey) fail('ARCHIVE_KEY_UNAVAILABLE');
  const header={version,purpose:document.manifest.purpose,archiveRef:document.manifest.archiveRef,algorithm:'A256GCM+A256GCM+Ed25519',keyRef,signerRef};
  const plain=Buffer.from(canonical(document));
  if (plain.length>archiveLimit) fail('ARCHIVE_SIZE');
  const dek=randomBytes(32);
  try {
    const wrappedKey=encrypt(wrappingKey,dek,canonical(['WRAP',header]));
    const body=encrypt(dek,plain,canonical(['BODY',header,wrappedKey]));
    const envelope={header,wrappedKey,body};
    return Buffer.from(canonical({...envelope,signature:signedBytes(envelope,signingKey)}));
  } finally { dek.fill(0); plain.fill(0); }
}
export function openArchive(bytes,{wrappingKey,archiveTrust}) {
  const envelope=decodeCanonical(bytes,Math.ceil(archiveLimit*4/3)+8192);
  if (!exact(envelope,outerKeys)) fail('ARCHIVE_FORMAT');
  const {header,wrappedKey,body,signature}=envelope;
  if (!exact(header,headerKeys) || header.version!==version || !purposes.includes(header.purpose) ||
    header.algorithm!=='A256GCM+A256GCM+Ed25519' || ![header.archiveRef,header.keyRef,header.signerRef].every(reference)) fail('ARCHIVE_FORMAT');
  if (!verifySigned({header,wrappedKey,body},signature,archiveTrust(header.signerRef))) fail('ARCHIVE_SIGNATURE');
  const key=wrappingKey(header.keyRef);
  if (!key) fail('ARCHIVE_KEY_UNAVAILABLE');
  const dek=decrypt(key,wrappedKey,canonical(['WRAP',header]),32,32);
  let plain;
  try {
    plain=decrypt(dek,body,canonical(['BODY',header,wrappedKey]),archiveLimit);
    const document=decodeCanonical(plain,archiveLimit);
    if (document.manifest?.archiveRef!==header.archiveRef || document.manifest?.purpose!==header.purpose) fail('ARCHIVE_HEADER_MISMATCH');
    return {header,document};
  } finally { dek.fill(0); plain?.fill(0); }
}
