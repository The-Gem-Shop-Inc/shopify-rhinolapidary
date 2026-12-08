'use strict';

function inspectAssertion(token, issuer, audience, now) {
  if (!token) return { stage: 'MISSING_ASSERTION' };
  if (typeof token !== 'string' || token.length > 8192) return { stage: 'TOKEN_STRUCTURE' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part) || part.length % 4 === 1)) {
    return { stage: 'TOKEN_STRUCTURE' };
  }
  let header;
  let claims;
  try {
    const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    [header, claims] = parts.slice(0, 2).map(decode);
    if ([header, claims].some((value) => !value || typeof value !== 'object' || Array.isArray(value))) return { stage: 'TOKEN_STRUCTURE' };
  } catch {
    return { stage: 'TOKEN_STRUCTURE' };
  }
  if (header.alg !== 'RS256') return { stage: 'SIGNING_ALGORITHM' };
  if (typeof header.kid !== 'string' || !header.kid) return { stage: 'MISSING_KEY_ID' };
  if (claims.iss !== issuer) return { stage: 'ISSUER_MISMATCH' };
  if (claims.aud !== audience && !(Array.isArray(claims.aud) && claims.aud.length === 1 && claims.aud[0] === audience)) {
    return { stage: 'AUDIENCE_MISMATCH' };
  }
  if (Number.isFinite(claims.exp) && claims.exp <= now) return { stage: 'TOKEN_EXPIRED' };
  if (!Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) || claims.iat > now + 30 || claims.iat >= claims.exp
    || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now || claims.nbf >= claims.exp))) {
    return { stage: 'TOKEN_VALIDITY_TIME' };
  }
  return { keyId: header.kid };
}

function traceSigningKeys(fetchKeys, keyId) {
  let stage = 'SIGNING_KEY_RETRIEVAL';
  return {
    stage: () => stage,
    fetch: async (...args) => {
      const response = await fetchKeys(...args);
      return { ok: response.ok, json: async () => {
        const set = await response.json();
        if (Array.isArray(set?.keys)) {
          stage = set.keys.some((key) => key?.kid === keyId) ? 'INVALID_SIGNATURE' : 'UNKNOWN_SIGNING_KEY';
        }
        return set;
      } };
    },
  };
}

module.exports = { inspectAssertion, traceSigningKeys };
