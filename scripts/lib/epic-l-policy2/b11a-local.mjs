import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unstable_splitSqlQuery as splitSql } from 'wrangler';
import { startB09B, submitB09B } from './b09b-local.mjs';
import { createLifecycleStore, mode } from '../../../server/epic-l-policy2-lifecycle/store.mjs';
import { revision } from '../../../server/epic-l-policy2-lifecycle/retention.mjs';
import identity from '../../../server/epic-l-policy2-staff/synthetic-identity.js';
import localPaths from '../../../server/epic-l-policy2-resource-admin/local-persistence.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const migrationFolder = join(root,'migrations','epic-l-policy2-staff');
export const reviewDate = '2040-01-01T00:00:00.000Z';
export const actors = { reviewer: identity.C1.stephanie, approver: identity.C1.sarah,
  scoped: identity.C1.kevin, visitor: identity.C1.warehouse_shared };

export async function openB11Demo({ directory, beforeCommit, evidence = false, extraDisposableFixture = false } = {}) {
  if (process.env.NODE_ENV === 'production') throw new Error('Synthetic lifecycle workspace only.');
  if (directory) {
    directory = localPaths.assertOutsideRepository(root, directory);
    const marker = join(directory,evidence ? '.b11b-local' : '.b11a-local');
    const markerValue = evidence ? 'b11b-loopback-synthetic' : mode;
    if (existsSync(directory) && !existsSync(marker)) throw new Error('Choose a dedicated synthetic directory.');
    await mkdir(directory, { recursive: true });
    if (!existsSync(marker)) await writeFile(marker, markerValue, { flag: 'wx', mode: 0o600 });
    if (await readFile(marker,'utf8') !== markerValue) throw new Error('Invalid lifecycle workspace marker.');
  }
  const app = await startB09B({ ...(directory ? { directory: join(directory,'intake-fixture') } : {}),
    responsibilities: true, scopedProof: true, evidence });
  try {
    const { db } = app;
    const stmt = (sql,...params) => db.prepare(sql).bind(...params);
    const hasWorkspace = await stmt("SELECT 1 FROM sqlite_schema WHERE name='b11_workspace'").first();
    const alreadySeeded = hasWorkspace && await stmt('SELECT 1 FROM b11_workspace WHERE singleton=1').first();
    if (!alreadySeeded) {
      const cases = [];
      for (const [key, safety] of [['closed','NO'],['open','NO'],['safety','YES'],...(extraDisposableFixture?[['disposition','NO']]:[])]) {
        const { receipt } = await submitB09B(app.url,{ submissionKey: 'b11a-lifecycle-demo-case-' + key, summary: 'Lifecycle fixture ' + key, safety });
        const record = await stmt('SELECT * FROM private_support_cases WHERE receipt_id=?', receipt.receiptId).first();
        if (!record) throw new Error('Expected synthetic case did not commit.');
        cases.push(record);
      }
      // Fixture-only imported historical closure, before notification migration and without modifying any historic event.
      const closed = cases[0];
      const record = JSON.parse(closed.record_json);
      record.state = 'CLOSED';
      record.version += 1;
      const time = new Date().toISOString();
      if (!await stmt("SELECT 1 FROM private_events WHERE event_id='b11_fixture_closed'").first()) await db.batch([
        stmt("UPDATE private_support_cases SET state='CLOSED',record_json=? WHERE case_reference=?", JSON.stringify(record),closed.case_reference),
        stmt('INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json) VALUES (?,?,?,?,?,?)',
          'b11_fixture_closed',closed.receipt_id,closed.case_reference,'B11_SYNTHETIC_CASE_CLOSED',time,'{}'),
      ]);
      await submitB09B(app.url,{ submissionKey: 'b11a-lifecycle-demo-registration',kind:'registration' });
      const names = (await readdir(migrationFolder)).filter((name) => /^00(?:0[89]|1[0-3])_.*\.sql$/.test(name)).sort();
      for (const name of names) {
        if (await stmt('SELECT 1 FROM b09b_local_migrations WHERE name=?', name).first()) continue;
        const sql = await readFile(join(migrationFolder,name),'utf8');
        await db.batch([...splitSql(sql).map((query) => stmt(query)),stmt('INSERT INTO b09b_local_migrations VALUES (?)',name)]);
      }
      await db.batch([
        stmt("INSERT INTO b11_workspace VALUES (1,'LOCAL_SYNTHETIC',?)", revision),
        ...Object.entries({ reviewer: ['inspect','manage_hold','legal_hold','privacy_review','archive_review','backup_review'],
          approver: ['inspect','legal_hold','privacy_approve'], scoped: ['inspect','privacy_review'] }).flatMap(([actor,ops]) => ops.map((op) =>
          stmt('INSERT INTO b11_grants VALUES (?,?,?,1,1)',actors[actor],op,actor==='scoped'?closed.customer_reference:'*'))),
        ...cases.map(({customer_reference},i) => stmt('INSERT INTO b11_subject_verifications VALUES (?,?,?)',
          customer_reference,'b11_fixture_verified_' + i,reviewDate)),
      ]);
    }
    if (evidence && !await stmt("SELECT 1 FROM b09b_local_migrations WHERE name='0014_synthetic_private_evidence.sql'").first()) {
      const name = '0014_synthetic_private_evidence.sql';
      const sql = await readFile(join(migrationFolder,name),'utf8');
      const cases = await db.prepare("SELECT case_reference,state FROM private_support_cases ORDER BY case_reference").all();
      const grants = cases.results.flatMap(({case_reference,state}) => [
        ...['metadata','download','upload','replace','recover','disposition_review'].map((op) =>
          stmt('INSERT INTO b11_evidence_grants VALUES (?,?,?,1,1)',actors.reviewer,case_reference,op)),
        ...['metadata','inspect','recover'].map((op) =>
          stmt('INSERT INTO b11_evidence_grants VALUES (?,?,?,1,1)',actors.approver,case_reference,op)),
        ...(state==='CLOSED' ? [stmt('INSERT INTO b11_evidence_grants VALUES (?,?,?,1,1)',actors.scoped,case_reference,'metadata')] : []),
      ]);
      await db.batch([...splitSql(sql).map((query) => stmt(query)),
        stmt("INSERT INTO b11_evidence_workspace VALUES (1,'LOCAL_SYNTHETIC','B11B-SYNTHETIC-1')"),...grants,
        stmt('INSERT INTO b09b_local_migrations VALUES (?)',name)]);
    }
    return { ...app, store: createLifecycleStore(db,{ environment: mode, beforeCommit, evidence }) };
  } catch (error) { await app.close(); throw error; }
}
