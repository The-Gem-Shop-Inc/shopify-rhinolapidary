import policy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with { type: 'json' };

export const limits = policy.syntheticLimits;
export const evidenceError = (code) => Object.assign(new Error(code), { code });

export async function readExactly(stream, size) {
  if (!stream || !Number.isInteger(size) || size < 1 || size > limits.bytesPerFile) throw evidenceError('EVIDENCE_SIZE');
  const reader = stream.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length > size - offset) throw evidenceError('EVIDENCE_SIZE');
      bytes.set(value, offset);
      offset += value.length;
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (offset !== size) throw evidenceError('EVIDENCE_SIZE');
  return bytes;
}

export async function sha256(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2,'0')).join('');
}

const magic = [137,80,78,71,13,10,26,10];
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});
function crc32(bytes, from, to) {
  let value = 0xffffffff;
  for (let i = from; i < to; i++) value = (value >>> 8) ^ crcTable[(value ^ bytes[i]) & 255];
  return (value ^ 0xffffffff) >>> 0;
}
const invalid = () => evidenceError('EVIDENCE_INVALID_PNG');

// The pilot accepts non-interlaced, truecolor RGB/RGBA PNGs with no ancillary chunks.
export async function inspectPng(bytes) {
  if (!magic.every((byte,index) => bytes[index] === byte)) throw evidenceError('EVIDENCE_MEDIA_MISMATCH');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const compressed = [];
  let stride = 0;
  let height = 0;
  let end = false;
  for (let offset = 8, chunks = 0; offset < bytes.length;) {
    if (++chunks > 256 || offset + 12 > bytes.length) throw invalid();
    const length = data.getUint32(offset);
    const start = offset + 8;
    const next = start + length;
    if (next + 4 > bytes.length || crc32(bytes,offset + 4,next) !== data.getUint32(next)) throw invalid();
    const type = data.getUint32(offset + 4);
    if (type === 0x49484452 && offset === 8 && length === 13) {
      const width = data.getUint32(start);
      height = data.getUint32(start + 4);
      if (!width || !height || width > limits.edgePixels || height > limits.edgePixels || width * height > limits.pixels) {
        throw evidenceError('EVIDENCE_DIMENSIONS');
      }
      const channels = { 2:3, 6:4 }[bytes[start+9]];
      if (bytes[start+8] !== 8 || !channels || bytes[start+10] || bytes[start+11] || bytes[start+12]) throw invalid();
      stride = 1 + channels * width;
    } else if (type === 0x49444154 && stride && length) {
      compressed.push(bytes.subarray(start,next));
    } else if (type === 0x49454e44 && !length && compressed.length && next + 4 === bytes.length) {
      end = true;
    } else {
      throw invalid();
    }
    offset = next + 4;
  }
  if (!end) throw invalid();

  // Bound inflated output by the exact scanline budget and validate each row filter.
  let chunkIndex = 0;
  let position = 0;
  const input = new ReadableStream({ pull(controller) {
    const chunk = compressed[chunkIndex];
    if (!chunk) { controller.close(); return; }
    // Backpressure can stop inflation before the next slice of compressed data is fed to zlib.
    const next = Math.min(position + 1024,chunk.length);
    controller.enqueue(chunk.subarray(position,next));
    position = next;
    if (position === chunk.length) { chunkIndex++; position = 0; }
  } });
  const reader = input.pipeThrough(new DecompressionStream('deflate')).getReader();
  let expanded = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (expanded + value.length > stride * height) throw invalid();
      for (let i = (stride - expanded % stride) % stride; i < value.length; i += stride) {
        if (value[i] > 4) throw invalid();
      }
      expanded += value.length;
    }
    if (expanded !== stride * height) throw invalid();
  } catch {
    await reader.cancel().catch(() => {});
    throw invalid();
  } finally {
    reader.releaseLock();
  }
  return 'image/png';
}
