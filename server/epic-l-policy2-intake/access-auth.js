'use strict';

class AccessAuthorizationError extends Error {
  constructor(code = 'ACCESS_REQUIRED', status = 403) {
    super('Authenticated proof access is required');
    this.name = 'AccessAuthorizationError';
    this.code = code;
    this.status = status;
  }
}

function decodeBase64Url(value) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function decodeJson(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

function audienceIncludes(audience, expected) {
  return Array.isArray(audience) ? audience.includes(expected) : audience === expected;
}

async function verifyAccessAssertion(token, { issuer, audience }, fetchImpl, nowEpoch) {
  if (!token || token.length > 8192) throw new AccessAuthorizationError();
  const segments = token.split('.');
  if (segments.length !== 3) throw new AccessAuthorizationError();
  let header;
  let claims;
  try {
    header = decodeJson(segments[0]);
    claims = decodeJson(segments[1]);
  } catch {
    throw new AccessAuthorizationError();
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AccessAuthorizationError();
  if (claims.iss !== issuer || !audienceIncludes(claims.aud, audience)) throw new AccessAuthorizationError();
  const now = nowEpoch();
  if (!Number.isFinite(claims.exp) || claims.exp <= now || (Number.isFinite(claims.nbf) && claims.nbf > now + 30)) {
    throw new AccessAuthorizationError('ACCESS_SESSION_EXPIRED');
  }
  const response = await fetchImpl(`${issuer}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json', 'User-Agent': 'rhino-policy2-intake-proof/1.0' },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new AccessAuthorizationError('ACCESS_VERIFICATION_UNAVAILABLE', 503);
  const jwks = await response.json();
  const jwk = Array.isArray(jwks?.keys) ? jwks.keys.find((candidate) => candidate.kid === header.kid) : null;
  if (!jwk) throw new AccessAuthorizationError();
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' }, key, decodeBase64Url(segments[2]), new TextEncoder().encode(`${segments[0]}.${segments[1]}`),
  );
  if (!valid) throw new AccessAuthorizationError();
  return claims;
}

async function verifyAccessRequest(request, env, fetchImpl = fetch, nowEpoch = () => Math.floor(Date.now() / 1000)) {
  if (env.EXECUTION_MODE !== 'hosted-synthetic-acceptance') return { syntheticLocal: true };
  const required = ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'AUTHORIZED_TESTER_EMAIL'];
  if (required.some((key) => !String(env[key] || '').trim())) {
    throw new AccessAuthorizationError('ACCESS_CONFIGURATION_INCOMPLETE', 503);
  }
  const claims = await verifyAccessAssertion(request.headers.get('Cf-Access-Jwt-Assertion'), {
    issuer: `https://${String(env.ACCESS_TEAM_DOMAIN).toLowerCase()}`, audience: env.ACCESS_AUD,
  }, fetchImpl, nowEpoch);
  const email = String(claims.email || '').toLowerCase();
  if (email !== String(env.AUTHORIZED_TESTER_EMAIL).toLowerCase()) throw new AccessAuthorizationError('ACCESS_TESTER_NOT_AUTHORIZED');
  return { email, subject: claims.sub || null, expiresAt: claims.exp };
}

module.exports = { AccessAuthorizationError, verifyAccessRequest, verifyAccessAssertion };
