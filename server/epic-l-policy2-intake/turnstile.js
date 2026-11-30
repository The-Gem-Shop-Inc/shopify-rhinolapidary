'use strict';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SYNTHETIC_PREFIX = 'b08b2-test-pass';

class TurnstileError extends Error {
  constructor(code, message, status = 403) {
    super(message);
    this.name = 'TurnstileError';
    this.code = code;
    this.status = status;
  }
}

function csvSet(value) {
  return new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean));
}

function syntheticResult(token) {
  if (token === 'b08b2-test-unavailable') throw new TurnstileError('TURNSTILE_UNAVAILABLE', 'Verification is temporarily unavailable', 503);
  if (token === 'b08b2-test-expired') return { success: false, 'error-codes': ['timeout-or-duplicate'] };
  if (token === 'b08b2-test-invalid') return { success: false, 'error-codes': ['invalid-input-response'] };
  const match = new RegExp(`^${SYNTHETIC_PREFIX}:([a-z0-9_-]{1,32}):(localhost|127\\.0\\.0\\.1):([A-Za-z0-9_-]{8,128})$`).exec(token || '');
  if (!match) return { success: false, 'error-codes': ['invalid-input-response'] };
  return { success: true, action: match[1], hostname: match[2], challenge_ts: new Date().toISOString() };
}

async function verifyTurnstile({ token, action, remoteIp, env, fetchImpl = fetch }) {
  if (typeof token !== 'string' || token.length < 1 || token.length > 2048) {
    throw new TurnstileError('TURNSTILE_TOKEN_REQUIRED', 'Verification is required');
  }
  const expectedActions = csvSet(env.TURNSTILE_EXPECTED_ACTIONS);
  const expectedHostnames = csvSet(env.TURNSTILE_EXPECTED_HOSTNAMES);
  if (!expectedActions.has(action) || expectedHostnames.size === 0) {
    throw new TurnstileError('TURNSTILE_CONFIGURATION_INVALID', 'Verification is unavailable', 503);
  }

  let result;
  if (env.TURNSTILE_MODE === 'synthetic') {
    if (env.EXECUTION_MODE !== 'isolated-synthetic') {
      throw new TurnstileError('SYNTHETIC_TURNSTILE_FORBIDDEN', 'Synthetic verification is unavailable', 503);
    }
    result = syntheticResult(token);
  } else {
    if (!env.TURNSTILE_SECRET) throw new TurnstileError('TURNSTILE_CONFIGURATION_INVALID', 'Verification is unavailable', 503);
    try {
      const response = await fetchImpl(SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`siteverify ${response.status}`);
      result = await response.json();
    } catch (_error) {
      throw new TurnstileError('TURNSTILE_UNAVAILABLE', 'Verification is temporarily unavailable', 503);
    }
  }

  if (!result?.success) {
    const codes = Array.isArray(result?.['error-codes']) ? result['error-codes'] : [];
    const replay = codes.includes('timeout-or-duplicate');
    throw new TurnstileError(replay ? 'TURNSTILE_EXPIRED_OR_REPLAYED' : 'TURNSTILE_REJECTED', 'Verification failed');
  }
  if (result.action !== action) throw new TurnstileError('TURNSTILE_ACTION_MISMATCH', 'Verification failed');
  if (!expectedHostnames.has(result.hostname)) throw new TurnstileError('TURNSTILE_HOSTNAME_MISMATCH', 'Verification failed');
  return { action: result.action, hostname: result.hostname, challengeAt: result.challenge_ts || null };
}

module.exports = { SITEVERIFY_URL, SYNTHETIC_PREFIX, TurnstileError, verifyTurnstile };
