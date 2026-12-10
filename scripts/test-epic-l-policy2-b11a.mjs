import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openB11Demo, actors, reviewDate } from './lib/epic-l-policy2/b11a-local.mjs';
import { evaluateRetention, projectAudit, revision, validPolicy } from '../server/epic-l-policy2-lifecycle/retention.mjs';
import { validateManifest } from '../server/epic-l-policy2-lifecycle/exports.mjs';
import { createLifecycleStore } from '../server/epic-l-policy2-lifecycle/store.mjs';
import { migratedSQLite, inspectSQLite, checkCoverage } from './validate-epic-l-policy2-b11a-inventory.mjs';
import policy from '../data/epic-l-policy2-b11a-retention.json' with { type: 'json' };

test('inventory detects new schema and retention uses explicit calendar boundaries', () => {
  const db = migratedSQLite();
  try {
    checkCoverage(inspectSQLite(db));
    db.exec('ALTER TABLE private_contact_values ADD COLUMN unknown_custody TEXT');
    assert.throws(()=>checkCoverage(inspectSQLite(db)),/Unclassified.*private_contact_values/);
    db.exec('CREATE TABLE unclassified_data (value TEXT)');
    assert.throws(()=>checkCoverage(inspectSQLite(db)),/Unclassified.*table/);
  } finally { db.close(); }
  assert.equal(validPolicy({...policy,productionDisposition:true}),false);
  const evaluate = (options={}) => evaluateRetention({dataClass:'case',workspace:'LOCAL_SYNTHETIC',policyRevision:revision,
    asOf:'2031-02-28T12:00:00.000Z',dates:{created:'2023-08-02T00:00:00.000Z',closed:'2024-02-29T12:00:00.000Z'},
    recordHasCase:true,state:'CLOSED',holds:[],...options});
  assert.equal(evaluate({asOf:'2031-02-28T11:59:59.999Z'}).status,'waiting');
  assert.equal(evaluate().status,'eligible_for_review');
  assert.equal(evaluate().dispositionPermitted,false);
  assert.deepEqual(evaluate({policyRevision:'unapproved'}).blockers,['POLICY_OR_WORKSPACE_UNVERIFIED']);
  assert.deepEqual(evaluate({dataClass:'contact'}).blockers,['DURATION_UNAPPROVED']);
  assert.deepEqual(evaluate({dates:{created:'2023-08-02T00:00:00.000Z'}}).blockers,['CLOCK_NOT_STARTED']);
  assert.equal(evaluate({dates:{created:'2023-02-30T00:00:00.000Z'}}).status,'blocked');
  assert.equal(evaluate({dates:{created:'2024-03-01T00:00:00.000Z',closed:'2024-02-29T00:00:00.000Z'}}).status,'blocked');
  assert.equal(evaluate({warrantyDisputed:true}).status,'preserved');
  assert.equal(evaluate({workspace:'production'}).status,'blocked');
  assert.throws(()=>createLifecycleStore({}, {environment:'production'}),/LIFECYCLE_INACTIVE/);
  assert.deepEqual(projectAudit({eventId:'event_fixture',eventType:'HOLD_PLACED',occurredAt:'2031-02-28T12:00:00.000Z',reference:'fixture_record',
    email:'private@example.invalid',note:'private'}),{eventId:'event_fixture',eventType:'HOLD_PLACED',occurredAt:'2031-02-28T12:00:00.000Z',reference:'fixture_record'});
});

test('isolated D1 persists holds, scoped privacy review and export plans across restarts', async () => {
  const directory = join(await mkdtemp(join(tmpdir(),'rhino-b11a-tests-')),'workspace');
  let revoke;
  let app = await openB11Demo({ directory, beforeCommit: async () => {
    if (revoke) { const run = revoke; revoke = null; await run(); }
  } });
  try {
    const many = async (sql,...params) => (await app.db.prepare(sql).bind(...params).all()).results;
    const existing = await many("SELECT name,type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'");
    const tables = {};
    for (const {name,type} of existing) if (type==='table') tables[name]=(await many('SELECT name FROM pragma_table_xinfo(?)',name)).map(x=>x.name);
    checkCoverage({tables,views:existing.filter(x=>x.type==='view').map(x=>x.name)},{includeEvidence:false});
    const { reviewer, approver, scoped, visitor } = actors;
    const list = await app.store.listCases(reviewer,reviewDate);
    const closed = list.find(x=>x.state==='CLOSED'), open = list.find(x=>x.state==='OPEN'), safety = list.find(x=>x.state==='SAFETY_HOLD');
    assert.equal(closed.status,'eligible_for_review');
    assert.deepEqual(open.blockers,['OPEN_SUPPORT']);
    assert.ok(safety.blockers.includes('SERIOUS_SAFETY'));
    assert.equal((await app.store.listCases(scoped,reviewDate)).length,1);
    await assert.rejects(app.store.inspectCase(scoped,open.reference,reviewDate),/LIFECYCLE_ACCESS_DENIED/);
    await assert.rejects(app.store.listCases(visitor,reviewDate),/LIFECYCLE_ACCESS_DENIED/);
    const subject = (await many('SELECT customer_reference FROM private_support_cases WHERE case_reference=?',closed.reference))[0].customer_reference;
    const payloadBefore = await many('SELECT record_json FROM private_support_cases ORDER BY case_reference');
    const historyBefore = await many('SELECT event_id,details_json FROM private_events ORDER BY event_id');
    const holdDraft = { subject,caseRef:closed.reference,kind:'INVESTIGATION',evidence:'fixture_evidence_b11' };
    const hold = await app.store.placeHold(reviewer,holdDraft);
    const legal = await app.store.placeHold(reviewer,{...holdDraft,kind:'LEGAL'});
    assert.deepEqual((await app.store.inspectCase(reviewer,closed.reference,reviewDate)).blockers,['INVESTIGATION','LEGAL']);
    await assert.rejects(app.store.releaseHold(scoped,hold.reference,'fixture_release_b11'),/LIFECYCLE_ACCESS_DENIED/);
    await assert.rejects(app.store.releaseHold(reviewer,legal.reference,'fixture_release_b11'),/B11_RELEASE_DENIED/);
    await app.store.releaseHold(reviewer,hold.reference,'fixture_release_b11');
    assert.deepEqual((await app.store.inspectCase(reviewer,closed.reference,reviewDate)).blockers,['LEGAL']);
    await app.store.releaseHold(approver,legal.reference,'fixture_release_b11');
    assert.equal((await app.store.inspectCase(reviewer,closed.reference,reviewDate)).status,'eligible_for_review');
    revoke = () => many("UPDATE b11_grants SET version=version+1,active=0 WHERE staff_ref=? AND operation='manage_hold' RETURNING active",reviewer);
    await assert.rejects(app.store.placeHold(reviewer,holdDraft),/B11_AUTHORITY_CHANGED/);
    const request = await app.store.createRequest(reviewer,subject,'export');
    assert.deepEqual((await app.store.inspectCase(reviewer,closed.reference,reviewDate)).blockers,['PRIVACY_REQUEST']);
    await assert.rejects(app.store.exportPlan(reviewer,{purpose:'portability',reference:request.reference}),/EXPORT_SCOPE_DENIED/);
    const step = (actor,version,state,evidence) => app.store.advanceRequest(actor,{reference:request.reference,version,state,evidence});
    await assert.rejects(step(reviewer,1,'VERIFIED','unrelated_evidence'),/SUBJECT_UNVERIFIED/);
    const check = (await many('SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?',subject))[0].evidence_ref;
    await step(reviewer,1,'VERIFIED',check);
    await assert.rejects(step(reviewer,1,'AUTHORIZED'),/REQUEST_TRANSITION_DENIED/);
    await step(reviewer,2,'AUTHORIZED');
    const discovery = await step(reviewer,3,'DISCOVERED');
    assert.equal(discovery.discovery.find(({id})=>id==='case').count,1);
    await step(reviewer,4,'ASSESSED');
    await assert.rejects(step(reviewer,5,'APPROVED','independent_fixture_review'),/LIFECYCLE_ACCESS_DENIED/);
    await step(approver,5,'APPROVED','independent_fixture_review');
    await step(approver,6,'READY');
    const manifest = await app.store.exportPlan(reviewer,{purpose:'portability',reference:request.reference});
    assert.ok(validateManifest(manifest));
    assert.equal(validateManifest({...manifest,classes:manifest.classes.slice(1)}),false);
    assert.equal(validateManifest({...manifest,scope:{kind:'case',reference:closed.reference}}),false);
    assert.ok(!JSON.stringify(manifest).includes('example.invalid'));
    assert.ok(validateManifest(await app.store.exportPlan(reviewer,{purpose:'case',reference:closed.reference})));
    assert.ok(validateManifest(await app.store.exportPlan(reviewer,{purpose:'archive'})));
    const backup=await app.store.exportPlan(reviewer,{purpose:'backup'});
    assert.equal(backup.classes.find(({id})=>id==='registration').count,1);
    await assert.rejects(app.store.exportPlan(scoped,{purpose:'backup'}),/LIFECYCLE_ACCESS_DENIED/);
    const other = (await many('SELECT customer_reference FROM private_support_cases WHERE case_reference=?',open.reference))[0].customer_reference;
    await assert.rejects(app.store.createRequest(scoped,other,'export'),/LIFECYCLE_ACCESS_DENIED/);
    const deletion = await app.store.createRequest(reviewer,other,'deletion');
    const otherCheck = (await many('SELECT evidence_ref FROM b11_subject_verifications WHERE subject_ref=?',other))[0].evidence_ref;
    for (const [i,state] of ['VERIFIED','AUTHORIZED','DISCOVERED','ASSESSED','APPROVED'].entries()) {
      await app.store.advanceRequest(i===4?approver:reviewer,{reference:deletion.reference,version:i+1,state,
        evidence:i===0?otherCheck:'independent_fixture_review'});
    }
    await assert.rejects(app.store.advanceRequest(approver,{reference:deletion.reference,version:6,state:'READY'}),/PRESERVATION_REQUIRED/);
    await step(reviewer,7,'RECORDED','synthetic_dry_run_evidence');
    assert.equal((await app.store.inspectCase(reviewer,closed.reference,reviewDate)).status,'eligible_for_review');
    const audit = await app.store.audit(reviewer,subject);
    assert.ok(audit.length > 8);
    assert.ok(!JSON.stringify(audit).includes(check));
    await assert.rejects(many('DELETE FROM b11_actions RETURNING audit_id'),/B11_APPEND_ONLY/);
    await assert.rejects(many("UPDATE b11_workspace SET policy_revision='UNAPPROVED' RETURNING policy_revision"),/B11_APPEND_ONLY/);
    await assert.rejects(many('UPDATE private_events SET details_json=? RETURNING event_id','{}'),/append-only/);
    assert.deepEqual(await many('SELECT record_json FROM private_support_cases ORDER BY case_reference'),payloadBefore);
    assert.deepEqual(await many('SELECT event_id,details_json FROM private_events ORDER BY event_id'),historyBefore);
    const staleRequest = await app.store.createRequest(reviewer,other,'access');
    revoke = () => many("UPDATE b11_grants SET version=version+1,active=0 WHERE staff_ref=? AND operation='privacy_review' RETURNING active",reviewer);
    await assert.rejects(app.store.advanceRequest(reviewer,{reference:staleRequest.reference,version:1,state:'VERIFIED',evidence:otherCheck}),/B11_AUTHORITY_CHANGED/);
    assert.equal((await app.store.readRequest(reviewer,staleRequest.reference)).state,'CREATED');
    await app.close();
    app = await openB11Demo({directory});
    assert.equal((await app.store.readRequest(reviewer,request.reference)).state,'RECORDED');
    assert.deepEqual(await app.store.audit(reviewer,subject),audit);
    assert.equal((await app.store.listRequests(scoped)).length,1);
    const decisions = await many('SELECT state,proposed_action,discovery_json FROM b11_request_decisions WHERE request_ref=?',request.reference);
    assert.ok(decisions.some((row)=>row.state==='ASSESSED' && row.proposed_action==='review_scoped_export'));
    assert.ok(decisions.some((row)=>row.state==='DISCOVERED' && JSON.parse(row.discovery_json).find(({id})=>id==='case').count===1));
    const saved = (await many('SELECT manifest_json FROM b11_export_manifests WHERE reference=?',manifest.auditRef))[0];
    assert.equal(JSON.parse(saved.manifest_json).artifactDigest,manifest.artifactDigest);
  } finally { await app.close(); }
});
