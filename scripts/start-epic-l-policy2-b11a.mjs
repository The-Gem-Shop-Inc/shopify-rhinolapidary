import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openB11Demo, reviewDate, actors } from './lib/epic-l-policy2/b11a-local.mjs';
import { createEvidenceObjects } from '../server/epic-l-policy2-lifecycle/evidence-objects.mjs';
import { createEvidenceRepository, evidenceMode } from '../server/epic-l-policy2-lifecycle/evidence.mjs';
import { sha256 } from '../server/epic-l-policy2-lifecycle/evidence-image.mjs';
import { samplePng } from './lib/epic-l-policy2/b11b-fixture.mjs';
import evidencePolicy from '../data/epic-l-policy2-b11b-evidence-policy.json' with { type:'json' };

const files = { '/': ['review.html','text/html'], '/review.js': ['review.js','application/javascript'],
  '/evidence-ui.js':['evidence-ui.js','application/javascript'], '/archive-ui.js':['archive-ui.js','application/javascript'],
  '/review.css': ['review.css','text/css'] };
const messages = { LIFECYCLE_ACCESS_DENIED: 'You do not have access to this review.', INDEPENDENT_APPROVAL_REQUIRED: 'An independent approver must review this request.',
  REQUEST_TRANSITION_DENIED: 'Refresh the request and check its current status.', DISPOSITION_DISABLED: 'Disposition is disabled in this dry-run workspace.',
  PRESERVATION_REQUIRED: 'The record must be preserved while a hold is active.',
  EVIDENCE_ACCESS_DENIED:'You do not have permission for this evidence action.',
  EVIDENCE_UNSUPPORTED_TYPE:'Choose a PNG image. JPEG, PDF and other files are unavailable in this pilot.',
  EVIDENCE_SIZE:'Choose a PNG image no larger than 2 MiB.',
  EVIDENCE_DIMENSIONS:'Choose an image up to 2,048 pixels per side and 1,048,576 pixels total.',
  EVIDENCE_INVALID_PNG:'The PNG structure is unsupported or damaged. Choose a different sample.',
  EVIDENCE_MEDIA_MISMATCH:'The uploaded bytes do not match a PNG image.',
  EVIDENCE_INTEGRITY:'The bytes do not match the reservation. Check the file and start a new upload.',
  EVIDENCE_QUARANTINED:'The file stays in quarantine until an inspector admits it.',
  EVIDENCE_INSPECTION_PENDING:'Inspection has not approved this file. Keep it in quarantine.',
  EVIDENCE_ADMISSION_CHANGED:'The reservation or permissions changed. Refresh the case before proceeding.',
  EVIDENCE_CASE_CHANGED:'The case changed. Refresh it and reserve the upload again.',
  EVIDENCE_EXPIRED:'The upload reservation expired. Start a new upload.',
  EVIDENCE_STORAGE_UNCERTAIN:'Storage may have succeeded. Check the evidence history and reconcile before retrying.',
  EVIDENCE_STORAGE_MISSING:'The original is currently unavailable. Ask for a custody review.',
  EVIDENCE_SAMPLE_REQUIRED:'Download a generated sample from this workspace and choose that file.',
  EVIDENCE_DISPOSED:'This synthetic original was removed. Its revision history remains available.',
  ARCHIVE_ACCESS_DENIED:'You do not have permission for this archive or recovery action.',
  ARCHIVE_SNAPSHOT_CHANGED:'The workspace changed during capture. Review the source and try again.',
  ARCHIVE_ORPHAN_REVIEW:'Ciphertext exists without a matching custody record. Preserve it for independent review.',
  DISPOSITION_PRESERVATION_REQUIRED:'An active preservation requirement prevents removal.',
  DISPOSITION_IDENTITY_OR_DEPENDENCY:'This record is outside the disposable fixture policy or has an unresolved dependency.',
  DISPOSITION_CONFIRMATION_REQUIRED:'Confirm the irreversible synthetic removal before continuing.',
  DISPOSITION_RECONCILIATION_REQUIRED:'Removal outcome is uncertain. Check the original before any further action.',
  RECOVERY_RESTRICTIONS_CHANGED:'New restrictions require a fresh recovery candidate.',
  RECOVERY_REGISTER_STALE:'The saved recovery restrictions are stale. Record the current restrictions before restoring.',
  RECOVERY_REGISTER_UNAVAILABLE:'The independent restriction register is incomplete. Recovery is blocked.',
  RECOVERY_INCOMPLETE_ARCHIVE:'This archive is incomplete and cannot be used for verified recovery.',
  RECOVERY_ORDER_USED:'An isolated attempt already used this recovery order. Request a fresh independent approval.',
  RECOVERY_CHANGE_UNWITNESSED:'An authoritative change lacks a settled checkpoint. Recovery is blocked until it is reconciled.',
};
const error = (code) => Object.assign(new Error(code), { code });

function requestBody(request) {
  const input = request.iterator({destroyOnReturn:false});
  return new ReadableStream({
    async pull(controller) {
      const {value,done}=await input.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() { await input.return(); },
  });
}

export async function startReview({ port = 0, directory, evidence = false, archive } = {}) {
  const app = archive || await openB11Demo({ directory, evidence });
  const samples = evidence ? {original:samplePng(),replacement:samplePng({color:77}),
    malformed:Buffer.concat([samplePng(),Buffer.from('trailing')])} : {};
  const sampleDigests = new Set(await Promise.all(Object.values(samples).map(sha256)));
  const repository = evidence && createEvidenceRepository(app.db,createEvidenceObjects(app.bucket),{
    environment:evidenceMode, dispositionAware:!!archive,inspect:async ({digest}) => ({status:'accepted',source:'SYNTHETIC_FIXTURE',digest}),
  });
  const sessions = new Map();
  const cookie = archive ? 'b11archive' : evidence ? 'b11evidence' : 'b11review';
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
        const asset=await readFile(new URL('../server/epic-l-policy2-lifecycle/' + name,import.meta.url));
        res.writeHead(200,{'Content-Type':type + '; charset=utf-8'});
        return res.end(asset);
      }
      let body;
      const session = new RegExp('(?:^|; )' + cookie + '=([a-f0-9-]{36})(?:;|$)').exec(req.headers.cookie || '')?.[1];
      if ((req.method === 'POST' || req.method === 'PUT') && req.headers.origin !== origin) return reply({message:'Open the local review workspace to continue.'},403);
      if (req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return reply({message:'Open the local review workspace to continue.'},403);
        let bytes = 0;
        const chunks = [];
        for await (const chunk of req) { bytes += chunk.length; if (bytes > 4096) return reply({message:'Request is too large.'},413); chunks.push(chunk); }
        body = JSON.parse(Buffer.concat(chunks));
        if (url.pathname === '/api/session' && Object.hasOwn(actors,body.role)) {
          const key = randomUUID();
          if (sessions.size >= 80) sessions.delete(sessions.keys().next().value);
          sessions.delete(session);
          sessions.set(key,{actor:actors[body.role],expires:Date.now()+30*60*1000});
          res.setHeader('Set-Cookie',`${cookie}=${key}; HttpOnly; SameSite=Strict; Path=/`);
          return reply({active:true,evidence,archive:!!archive});
        }
      }
      const current = sessions.get(session);
      const actor = current?.expires > Date.now() && current.actor;
      if (!actor) throw error('LIFECYCLE_ACCESS_DENIED');
      const { store } = app;
      const policyMutation=(work)=>archive?archive.service.policyMutation(work):work();
      if (url.pathname.startsWith('/api/archive/')) {
        if (!archive) return reply({message:'Archive tools are unavailable in this workspace.'},404);
        const {service,choices}=archive;
        const path=url.pathname.slice('/api/archive/'.length);
        if (req.method==='GET'&&path==='work') {
          const groups={archive:[{reference:'administrative_archive'}],backup:[{reference:'disaster_recovery_backup'}],...choices};
          const allowed={};
          for (const [purpose,options] of Object.entries(groups)) {
            allowed[purpose]=[];
            for (const option of options) if (await service.can(actor,purpose==='disposition'?'DISPOSITION':'PREPARE',option.reference)) allowed[purpose].push(option);
          }
          return reply({choices:allowed,jobs:await service.queue(actor)});
        }
        if (req.method==='GET'&&path==='plan') return reply(await service.plan(actor,{
          purpose:url.searchParams.get('purpose'),scope:url.searchParams.get('scope'),
        }));
        if (req.method==='GET'&&path==='ciphertext') {
          const bytes=await service.loadForCustody(actor,url.searchParams.get('reference'));
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="rhino-synthetic-archive.rha"'});
          return res.end(bytes);
        }
        if (req.method==='POST') {
          const operations={
            prepare:()=>service.prepare(actor,body),approve:()=>service.approve(actor,body.reference),
            create:()=>service.create(actor,body.reference),verify:()=>service.verifyArchive(actor,body.reference),
            restore:()=>service.restore(actor,body.reference),validate:()=>service.validate(actor,body.reference),
            disposition:()=>service.disposition(actor,body.reference,{confirm:body.confirm}),
            reconcile:()=>service.disposition(actor,body.reference,{confirm:body.confirm,reconcile:true}),
          };
          if (Object.hasOwn(operations,path)) return reply(await operations[path]());
        }
        return reply({message:'Archive action unavailable.'},404);
      }
      if (url.pathname.startsWith('/api/evidence/')) {
        if (!repository) return reply({message:'Evidence is unavailable in this workspace.'},404);
        const reference = url.searchParams.get('reference');
        if (req.method === 'GET' && url.pathname === '/api/evidence/sample') {
          const variant=url.searchParams.get('variant');
          if (!Object.hasOwn(samples,variant)) return reply({message:'Sample unavailable.'},404);
          res.writeHead(200,{'Content-Type':'image/png','Content-Disposition':`attachment; filename="rhino-${variant}-sample.png"`});
          return res.end(samples[variant]);
        }
        if (req.method === 'GET' && url.pathname === '/api/evidence/download') {
          const result = await repository.retrieve(actor,reference);
          res.writeHead(result.status,Object.fromEntries(result.headers));
          return res.end(Buffer.from(await result.arrayBuffer()));
        }
        if (req.method === 'GET' && url.pathname === '/api/evidence/case') {
          const actions = await repository.capabilities(actor,reference);
          return reply({actions,records:await repository.list(actor,reference),limits:evidencePolicy.syntheticLimits,
            purposes:Object.entries(evidencePolicy.purposes).filter(([,rule])=>rule.syntheticUpload).map(([id,rule])=>({id,label:rule.label}))});
        }
        if (req.method === 'PUT' && url.pathname === '/api/evidence/content') {
          res.setHeader('Connection','close');
          return reply(await repository.upload(actor,reference,requestBody(req),req.headers['content-type']));
        }
        if (req.method === 'POST' && url.pathname === '/api/evidence/reserve') {
          if (!(await repository.capabilities(actor,body.caseRef)).includes('upload')) throw error('EVIDENCE_ACCESS_DENIED');
          if (!sampleDigests.has(body.digest)) throw error('EVIDENCE_SAMPLE_REQUIRED');
          return reply(await repository.reserve(actor,body));
        }
        if (req.method === 'POST' && url.pathname === '/api/evidence/admit') return reply(await repository.admit(actor,body.reference,body.reason ?? null));
        if (req.method === 'POST' && url.pathname === '/api/evidence/reconcile') return reply(await repository.reconcile(actor,body.reference));
        return reply({message:'Action unavailable.'},404);
      }
      if (!body && req.method === 'GET' && url.pathname === '/api/cases') return reply(await store.reviewCases(actor,reviewDate));
      if (!body && req.method === 'GET' && url.pathname === '/api/requests') return reply(await store.listRequests(actor));
      if (!body && req.method === 'GET' && url.pathname === '/api/request') {
        return reply(await store.reviewRequest(actor,url.searchParams.get('reference')));
      }
      if (!body || req.method !== 'POST') return reply({message:'Action unavailable.'},404);
      if (url.pathname === '/api/hold' || url.pathname === '/api/create') {
        const row = await lookup(body.caseRef);
        if (!row) throw error('LIFECYCLE_ACCESS_DENIED');
        return reply(await policyMutation(()=>url.pathname === '/api/hold'
          ? store.placeHold(actor,{ subject:row.customer_reference, caseRef:body.caseRef,kind:'INVESTIGATION',evidence:'b11_fixture_investigation' })
          : store.createRequest(actor,row.customer_reference,body.kind,body.command)));
      }
      if (url.pathname === '/api/legal-hold') {
        const row = await lookup(body.caseRef);
        if (!row) throw error('LIFECYCLE_ACCESS_DENIED');
        return reply(await policyMutation(()=>store.placeHold(actor,{subject:row.customer_reference,caseRef:body.caseRef,
          kind:'LEGAL',evidence:'b11_fixture_legal_review'})));
      }
      if (url.pathname === '/api/release') return reply(await policyMutation(()=>store.releaseHold(actor,body.reference,'b11_fixture_release_review')));
      if (url.pathname === '/api/advance') {
        const request = await store.readRequest(actor,body.reference);
        const verified = body.state === 'VERIFIED' ? await app.db.prepare('SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?')
          .bind(request.subject_ref).first() : null;
        return reply(await policyMutation(()=>store.advanceRequest(actor,{...body,evidence:verified?.evidence_ref || 'b11_fixture_staff_review'})));
      }
      if (url.pathname === '/api/export') return reply(await store.exportPlan(actor,{purpose:body.purpose, reference:body.reference}));
      return reply({message:'Action unavailable.'},404);
    } catch (failure) {
      if (res.headersSent) {res.destroy();return;}
      const code = failure.code || (String(failure.message).includes('B11_') ? 'REQUEST_TRANSITION_DENIED' :
        String(failure.message).includes('EVIDENCE_AUTHORITY_CHANGED') ? 'EVIDENCE_ACCESS_DENIED' : 'REVIEW_UNAVAILABLE');
      reply({code,message:messages[code] || 'The review could not be updated. Refresh the record and check your access.'},code.endsWith('ACCESS_DENIED')?403:422);
    }
  });
  try {
    await new Promise((resolve,reject) => { server.once('error',reject); server.listen(port,'127.0.0.1',resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
    return { ...app, repository, url:origin, async close() { await new Promise((resolve) => server.close(resolve)); await app.close(); } };
  } catch (failure) { await app.close(); throw failure; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.env.LOCALAPPDATA || tmpdir();
  const app = await startReview({ port:4211,directory:join(base,'RhinoLapidary','Policy2B11A') });
  console.log('Rhino synthetic privacy review ' + app.url);
  process.once('SIGINT',() => { void app.close(); });
}
