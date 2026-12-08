'use strict';

const { verifyAccessAssertion } = require('../epic-l-policy2-intake/access-auth');
const { StaffError } = require('./authorization');
const { inspectAssertion, traceSigningKeys } = require('./proof-assertion-diagnostics');

const STABLE_SUBJECT = /^[A-Za-z0-9][A-Za-z0-9.:_@-]{0,191}$/;
const ACCESS_ISSUER = /^https:\/\/[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;

function createStaffProvider({ issuer, audience, fetchKeys = fetch, clock = () => Math.floor(Date.now() / 1000), includeEmail = false, diagnostics = false }) {
  if (!ACCESS_ISSUER.test(issuer || '') || typeof audience !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(audience)) {
    throw new StaffError(503, 'STAFF_PROVIDER_UNCONFIGURED', 'A dedicated Access issuer and audience are required.');
  }
  return async (token) => {
    const denied = (stage, unavailable = false) => {
      const error = unavailable ? new StaffError(503, 'STAFF_PROVIDER_UNAVAILABLE', 'Staff verification is temporarily unavailable.')
        : new StaffError(401, 'STAFF_ASSERTION_INVALID', 'A valid staff application assertion is required.');
      if (diagnostics) error.assertionStage = stage;
      return error;
    };
    const inspection = diagnostics ? inspectAssertion(token, issuer, audience, clock()) : null;
    if (inspection?.stage) throw denied(inspection.stage);
    if (typeof token !== 'string' || !token || token.length > 8192) throw denied('TOKEN_STRUCTURE');
    const trace = inspection ? traceSigningKeys(fetchKeys, inspection.keyId) : null;
    let claims;
    try {
      claims = await verifyAccessAssertion(token, { issuer, audience }, trace?.fetch || fetchKeys, clock);
    } catch (error) {
      let stage = trace?.stage();
      if (stage === 'INVALID_SIGNATURE' && ['DataError', 'NotSupportedError', 'SyntaxError'].includes(error.name)) stage = 'SIGNING_KEY_INVALID';
      if (error.code === 'ACCESS_SESSION_EXPIRED') stage = 'TOKEN_EXPIRED';
      throw denied(stage, error.status === 503);
    }
    const exactAudience = claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.length === 1 && claims.aud[0] === audience);
    const now = clock();
    if (!exactAudience) throw denied('AUDIENCE_MISMATCH');
    if (claims.type !== 'app') throw denied('TOKEN_TYPE');
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= now
      || !Number.isSafeInteger(claims.iat) || claims.iat > now + 30 || claims.iat >= claims.exp
      || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now || claims.nbf >= claims.exp))) throw denied('TOKEN_VALIDITY_TIME');
    const service = Object.hasOwn(claims, 'common_name') || /^non_identity@/i.test(claims.email || '');
    const subject = service ? claims.common_name : claims.sub;
    if (diagnostics && service) throw denied('HUMAN_IDENTITY_CLAIMS');
    if (typeof subject !== 'string' || !STABLE_SUBJECT.test(subject)) throw denied('SUBJECT_FORMAT');
    if (!service && (typeof claims.email !== 'string' || !claims.email.includes('@'))) throw denied('HUMAN_IDENTITY_CLAIMS');
    return Object.freeze({ issuer, subject, type: service ? 'service' : 'human', expiresAt: claims.exp,
      ...(includeEmail && !service ? { email: claims.email.trim().toLowerCase() } : {}) });
  };
}

module.exports = { createStaffProvider };
