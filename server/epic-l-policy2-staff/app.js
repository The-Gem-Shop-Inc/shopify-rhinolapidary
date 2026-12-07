'use strict';

const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createStaffAuthorization, StaffError, ISOLATION } = require('./authorization');
const { createStaffWorkspace, states, categories } = require('./workspace');
const { createSQLiteStaffStore } = require('./database');

const COOKIE_NAME = 'b09a_staff_session';
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/workspace.js', ['workspace.js', 'text/javascript; charset=utf-8']],
  ['/presentation.js', ['presentation.js', 'text/javascript; charset=utf-8']],
]);
const exactReference = /^[a-z]+_[A-Za-z0-9_-]{8,80}$/;

function reply(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new StaffError(415, 'JSON_REQUIRED', 'A JSON request is required.');
  if (Number(req.headers['content-length']) > 12_288) throw new StaffError(413, 'BODY_TOO_LARGE', 'Request is too large.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 12_288) throw new StaffError(413, 'BODY_TOO_LARGE', 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid body');
    return body;
  } catch {
    throw new StaffError(400, 'BODY_INVALID', 'Request JSON is invalid.');
  }
}
function tokenFor(req) {
  return req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
}
function sessionCookie(token) {
  return `${COOKIE_NAME}=${token || ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? 7200 : 0}`;
}
function actorSummary(actor, auth) {
  return { label: actor.label, scope: actor.scope, registration: auth.can(actor, 'registration'), recovery: auth.can(actor, 'recovery') };
}

function createStaffServer({ mode, sql, clock, beforeCommit }) {
  const auth = createStaffAuthorization(mode);
  const workspace = createStaffWorkspace({ store: createSQLiteStaffStore(sql, beforeCommit), authorization: auth, clock });
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const host = `127.0.0.1:${req.socket.localPort}`;
      const origin = `http://${host}`;
      if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host || req.headers['sec-fetch-site'] === 'cross-site'
        || (req.headers.origin && req.headers.origin !== origin)) {
        throw new StaffError(403, 'LOOPBACK_REQUIRED', 'Open the workspace through its exact local address.');
      }
      const url = new URL(req.url, origin);
      if (url.origin !== origin || (req.method === 'POST' && req.headers.origin !== origin)) {
        throw new StaffError(403, 'ORIGIN_DENIED', 'The workspace requires a same-origin request.');
      }
      if (req.method === 'GET' && publicFiles.has(url.pathname)) {
        const [file, type] = publicFiles.get(url.pathname);
        res.writeHead(200, { 'Content-Type': type });
        res.end(readFileSync(path.join(__dirname, 'public', file)));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/health') return reply(res, 200, { mode: ISOLATION });
      if (req.method === 'GET' && url.pathname === '/api/session') {
        let actor = null;
        try { actor = actorSummary(auth.authenticate(tokenFor(req)), auth); } catch (error) {
          if (error.code !== 'SESSION_REQUIRED') throw error;
        }
        return reply(res, 200, { actor, choices: auth.roster(), states, categories });
      }
      if (req.method === 'POST' && url.pathname === '/api/session') {
        const input = await readBody(req);
        if (Object.keys(input).length !== 1 || typeof input.identity !== 'string') throw new StaffError(400, 'IDENTITY_INPUT_INVALID', 'Select an existing fixture identity.');
        const token = auth.issue(input.identity, tokenFor(req));
        res.setHeader('Set-Cookie', sessionCookie(token));
        return reply(res, 200, { actor: actorSummary(auth.authenticate(token), auth) });
      }
      if (req.method === 'POST' && url.pathname === '/api/sign-out') {
        auth.revoke(tokenFor(req));
        res.setHeader('Set-Cookie', sessionCookie());
        return reply(res, 200, { signedOut: true });
      }
      const actor = auth.authenticate(tokenFor(req));
      const [, api, area, reference, action, ...extra] = url.pathname.split('/');
      if (api === 'api' && !extra.length && (!reference || exactReference.test(reference))) {
        if (req.method === 'GET' && !action) {
          if (area === 'cases') return reply(res, 200, await (reference ? workspace.detail(actor, reference, url.searchParams) : workspace.listCases(actor, url.searchParams)));
          if (area === 'registrations') return reply(res, 200, await (reference ? workspace.registration(actor, reference) : workspace.registrations(actor, url.searchParams)));
          if (area === 'recovery' && !reference) return reply(res, 200, await workspace.recovery(actor, url.searchParams));
        }
        if (req.method === 'POST' && area === 'cases' && reference && action === 'commands') {
          return reply(res, 200, await workspace.mutate(actor, reference, await readBody(req)));
        }
      }
      throw new StaffError(404, 'WORKSPACE_ROUTE_NOT_FOUND', 'This workspace route is unavailable.');
    } catch (error) {
      const status = error instanceof StaffError ? error.status
        : error.name === 'AuthorizationError' ? 403 : error.name === 'ConflictError' ? 409
          : ['ValidationError', 'TransitionError'].includes(error.name) ? 422 : 500;
      reply(res, status, { error: { code: status === 500 ? 'WORKSPACE_UNAVAILABLE' : error.code,
        message: status === 500 ? 'The workspace could not save or read the record.' : error.message } });
    }
  });
}

module.exports = { createStaffServer };
