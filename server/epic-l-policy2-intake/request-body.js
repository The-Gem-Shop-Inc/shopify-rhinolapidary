'use strict';

const { IntakeValidationError } = require('./validation');

async function readBoundedJsonBytes(request, maximumBytes) {
  const contentType = String(request.headers.get('Content-Type') || '').toLowerCase().replace(/\s/g, '');
  if (!/^application\/json(?:;charset=utf-8)?$/.test(contentType)) {
    throw new IntakeValidationError('CONTENT_TYPE_REQUIRED', 'Use application/json', 415);
  }
  const announced = Number(request.headers.get('Content-Length') || 0);
  if (announced > maximumBytes) throw new IntakeValidationError('REQUEST_TOO_LARGE', 'The request is too large', 413);
  if (!request.body) throw new IntakeValidationError('INVALID_JSON', 'The request body is not valid JSON');
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel('request body limit exceeded');
        throw new IntakeValidationError('REQUEST_TOO_LARGE', 'The request is too large', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function readBoundedJson(request, maximumBytes) {
  const bytes = await readBoundedJsonBytes(request, maximumBytes);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new IntakeValidationError('INVALID_JSON', 'The request body is not valid JSON');
  }
}

module.exports = { readBoundedJson, readBoundedJsonBytes };
