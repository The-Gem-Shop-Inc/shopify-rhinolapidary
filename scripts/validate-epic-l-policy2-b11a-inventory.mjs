import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import Ajv from 'ajv/dist/2020.js';
import inventory from '../data/epic-l-policy2-b11a-inventory.json' with { type: 'json' };
import policy from '../data/epic-l-policy2-b11a-retention.json' with { type: 'json' };
import progress from '../data/epic-l-policy2-b11a-progress.json' with { type: 'json' };
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with { type: 'json' };
import registerSchema from '../schemas/epic-l-policy2-r3-engineering-progress.schema.json' with { type: 'json' };
import backlog from '../data/epic-l-policy2-next-engineering-backlog-r3.json' with { type: 'json' };
import attachment from '../schemas/epic-l-policy2-b11a-private-evidence.schema.json' with { type: 'json' };
import { validPolicy } from '../server/epic-l-policy2-lifecycle/retention.mjs';
import resources from './lib/epic-l-policy2/resource-admin-fixture.js';
import { pathToFileURL } from 'node:url';

const sorted = (items) => [...items].sort();
export function checkCoverage(schema,{ includeEvidence = true, includeArchives = false } = {}) {
  const expected = Object.keys(inventory.tables).filter((name) => (includeEvidence || !name.startsWith('b11_evidence_')) &&
    (includeArchives || !name.startsWith('b11c_')));
  assert.deepEqual(sorted(Object.keys(schema.tables)), sorted(expected), 'Unclassified or missing persistent table');
  assert.deepEqual(sorted(schema.views), sorted(Object.keys(inventory.projections)), 'Unclassified or missing persistent view');
  for (const [table, fields] of Object.entries(schema.tables)) {
    const entry = inventory.tables[table];
    assert.deepEqual(sorted(fields), sorted(Object.keys(entry.fields)), 'Unclassified or missing persistent field in ' + table);
    assert.ok(entry.authoritativeStorage && Object.hasOwn(inventory.classes,entry.class));
    assert.ok(Object.values(entry.fields).every((key) => Object.hasOwn(inventory.classes,key)));
  }
}
export function inspectSQLite(db) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  return { tables: Object.fromEntries(tables.map(({name}) => [name,db.prepare('SELECT name FROM pragma_table_xinfo(?)').all(name).map((r)=>r.name)])),
    views: db.prepare("SELECT name FROM sqlite_schema WHERE type='view'").all().map((r)=>r.name) };
}
export function migratedSQLite({ includeArchives = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE b09b_local_migrations (name TEXT PRIMARY KEY)');
  const dirs = ['epic-l-policy2-intake','epic-l-policy2-staff'].map((dir) => new URL('../migrations/' + dir + '/',import.meta.url));
  const files = dirs.flatMap((dir) => readdirSync(dir).filter((file) => file.endsWith('.sql')).map((file) => ({file,dir})))
    .sort((a,b) => a.file.localeCompare(b.file));
  for (const {file,dir} of files) if (includeArchives || !file.startsWith('0015_')) db.exec(readFileSync(new URL(file,dir),'utf8'));
  return db;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert.ok(validPolicy(policy), JSON.stringify(validPolicy.errors));
  assert.deepEqual(sorted(Object.keys(policy.rules)),sorted(Object.keys(inventory.classes)));
  for (const dataClass of Object.values(inventory.classes)) for (const key of ['sensitivity','purpose','owner','readers','writers','export','disposition','holds','processorExposure']) {
    assert.ok(dataClass[key]);
  }
  const db = migratedSQLite();
  try { checkCoverage(inspectSQLite(db)); } finally { db.close(); }
  const system = resources.createB07ResourceAdminSystem();
  const archive = system.administration.exportRegistry({actor:system.actors.productOwner});
  assert.deepEqual(sorted(Object.keys(archive)),sorted(inventory.stores.b07_resource_registry.keys));
  for (const [kind,records] of Object.entries({ resources:archive.resources, revisions:archive.resources.flatMap((r)=>r.revisions),audit:archive.audit })) {
    assert.deepEqual(sorted(new Set(records.flatMap(Object.keys))), sorted(inventory.stores.b07_resource_registry.nestedKeys[kind]));
  }
  for (const [reference,fields] of Object.entries(inventory.structuredPayloads)) {
    const [source,field] = reference.split('.');
    assert.ok(Object.hasOwn(inventory.stores,source) || Object.hasOwn(inventory.tables,source));
    if (field && Object.hasOwn(inventory.tables,source)) assert.ok(Object.hasOwn(inventory.tables[source].fields,field));
    assert.ok(Object.values(fields).every((kind)=>Object.hasOwn(inventory.classes,kind)));
  }
  const ajv = new Ajv({strict:false});
  ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(ajv.compile(registerSchema)(register));
  assert.deepEqual(register.continuations.find(({batchId})=>batchId===progress.batchId),{
    itemId:progress.itemId,batchId:progress.batchId,engineeringStatus:progress.engineeringStatus,
    operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11a-progress.json',
  });
  assert.deepEqual(backlog.items.find(({itemId})=>itemId==='R3-009').dependsOn,progress.operationalDependencies);
  assert.equal(progress.operationalAuthorization,false);
  assert.equal(progress.productionActivations,0);
  const validateEvidence = ajv.compile(attachment);
  const fixture = { reference:'fixture_object_01',caseReference:'fixture_case_01',eventReference:'fixture_event_01',sha256:'a'.repeat(64),sizeBytes:12,
    declaredMediaType:'application/pdf',detectedMediaType:null,state:'QUARANTINED',storageReference:'private_fixture_01',uploadedBy:'fixture_identity_01',
    accessScope:'RESTRICTED_CASE_EVIDENCE',retentionClass:'attachment',activeHolds:[],revision:1,replaces:null };
  assert.ok(validateEvidence(fixture));
  assert.equal(validateEvidence({...fixture,state:'VALIDATED'}),false);
  assert.equal(validateEvidence({...fixture,revision:2}),false);
  const fields = Object.values(inventory.tables).reduce((total,{fields})=>total+Object.keys(fields).length,0);
  console.log(`B11A classified ${Object.keys(inventory.tables).length} tables, ${fields} fields, ${Object.keys(inventory.projections).length} views and ${Object.keys(inventory.stores).length} additional custody entries.`);
}
