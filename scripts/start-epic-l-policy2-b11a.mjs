import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openB11Demo, reviewDate, actors } from './lib/epic-l-policy2/b11a-local.mjs';

const files = { '/': ['review.html','text/html'], '/review.js': ['review.js','application/javascript'], '/review.css': ['review.css','text/css'] };
const messages = { LIFECYCLE_ACCESS_DENIED: 'You do not have access to this review.', INDEPENDENT_APPROVAL_REQUIRED: 'An independent approver must review this request.',
  REQUEST_TRANSITION_DENIED: 'Refresh the request and check its current status.', DISPOSITION_DISABLED: 'Disposition is disabled in this dry-run workspace.',
  PRESERVATION_REQUIRED: 'The record must be preserved while a hold is active.' };
const error = (code) => Object.assign(new Error(code), { code });

export async function startReview({ port = 0, directory } = {}) {
  const app = await openB11Demo({ directory });
  const sessions = new Map();
  const lookup = (reference) => app.db.prepare('SELECT customer_reference FROM private_support_cases WHERE case_reference=?').bind(reference).first();
  let origin;
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    const reply = (data,status=200) => { res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(data)); };
    try {
      if (!origin || req.headers.host !== new URL(origin).host || req.socket.remoteAddress !== '127.0.0.1') return reply({message:'Local workspace only.'},403);
      const url = new URL(req.url,origin);
      if (url.origin !== origin) return reply({message:'Local workspace only.'},403);
      if (req.method === 'GET' && Object.hasOwn(files,url.pathname)) {
        const [name,type] = files[url.pathname];
        res.writeHead(200,{'Content-Type':type + '; charset=utf-8'});
        return res.end(await readFile(new URL('../server/epic-l-policy2-lifecycle/' + name,import.meta.url)));
      }
      let body;
      if (req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return reply({message:'Open the local review workspace to continue.'},403);
        let bytes = 0;
        const chunks = [];
        for await (const chunk of req) { bytes += chunk.length; if (bytes > 4096) return reply({message:'Request is too large.'},413); chunks.push(chunk); }
        body = JSON.parse(Buffer.concat(chunks));
        if (url.pathname === '/api/session' && Object.hasOwn(actors,body.role)) {
          const key = randomUUID();
          if (sessions.size >= 80) sessions.delete(sessions.keys().next().value);
          sessions.set(key, actors[body.role]);
          res.setHeader('Set-Cookie',`b11review=${key}; HttpOnly; SameSite=Strict; Path=/`);
          return reply({active:true});
        }
      }
      const session = /(?:^|; )b11review=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
      const actor = sessions.get(session);
      if (!actor) throw error('LIFECYCLE_ACCESS_DENIED');
      const { store } = app;
      if (!body && req.method === 'GET' && url.pathname === '/api/cases') return reply(await store.listCases(actor,reviewDate));
      if (!body && req.method === 'GET' && url.pathname === '/api/requests') return reply(await store.listRequests(actor));
      if (!body && req.method === 'GET' && url.pathname === '/api/request') {
        const { reference,kind,state,version } = await store.readRequest(actor,url.searchParams.get('reference'));
        return reply({ reference,kind,state,version });
      }
      if (!body || req.method !== 'POST') return reply({message:'Action unavailable.'},404);
      if (url.pathname === '/api/hold' || url.pathname === '/api/create') {
        const row = await lookup(body.caseRef);
        if (!row) throw error('LIFECYCLE_ACCESS_DENIED');
        return reply(url.pathname === '/api/hold'
          ? await store.placeHold(actor,{ subject:row.customer_reference, caseRef:body.caseRef,kind:'INVESTIGATION',evidence:'b11_fixture_investigation' })
          : await store.createRequest(actor,row.customer_reference,body.kind));
      }
      if (url.pathname === '/api/release') return reply(await store.releaseHold(actor,body.reference,'b11_fixture_release_review'));
      if (url.pathname === '/api/advance') {
        const request = await store.readRequest(actor,body.reference);
        const verified = body.state === 'VERIFIED' ? await app.db.prepare('SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?')
          .bind(request.subject_ref).first() : null;
        return reply(await store.advanceRequest(actor,{...body,evidence:verified?.evidence_ref || 'b11_fixture_staff_review'}));
      }
      if (url.pathname === '/api/export') return reply(await store.exportPlan(actor,{purpose:body.purpose, reference:body.reference}));
      return reply({message:'Action unavailable.'},404);
    } catch (failure) {
      const code = failure.code || (String(failure.message).includes('B11_') ? 'REQUEST_TRANSITION_DENIED' : 'REVIEW_UNAVAILABLE');
      reply({code,message:messages[code] || 'The review could not be updated. Check the record and your access.'},code==='LIFECYCLE_ACCESS_DENIED'?403:422);
    }
  });
  try {
    await new Promise((resolve,reject) => { server.once('error',reject); server.listen(port,'127.0.0.1',resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
    return { ...app, url:origin, async close() { await new Promise((resolve) => server.close(resolve)); await app.close(); } };
  } catch (failure) { await app.close(); throw failure; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.env.LOCALAPPDATA || tmpdir();
  const app = await startReview({ port:4211,directory:join(base,'RhinoLapidary','Policy2B11A') });
  console.log('Rhino synthetic privacy review ' + app.url);
  process.once('SIGINT',() => { void app.close(); });
}
