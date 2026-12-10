import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import {checkCoverage,inspectSQLite,migratedSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import schema from '../schemas/epic-l-policy2-b11c-archive.schema.json' with {type:'json'};
import registerSchema from '../schemas/epic-l-policy2-r3-engineering-progress.schema.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
import inventory from '../data/epic-l-policy2-b11a-inventory.json' with {type:'json'};
import progress from '../data/epic-l-policy2-b11c-progress.json' with {type:'json'};
import decisions from '../data/epic-l-policy2-b11c-disposition-policy.json' with {type:'json'};
import disclosure from '../data/epic-l-policy2-b11c-disclosure.json' with {type:'json'};

const keys=(object)=>Object.keys(object).sort();
assert.deepEqual(keys(disclosure.tables),keys(inventory.tables));
assert.deepEqual(keys(disclosure.views),keys(inventory.projections));
assert.deepEqual(keys(disclosure.stores),keys(inventory.stores));
assert.deepEqual(disclosure.fieldColumns,['portability','case','administrativeArchive','disasterRecovery']);
assert.equal(decisions.productionExecution,false);
assert.equal(decisions.legalAdequacyApproved,false);
for (const [name,entry] of Object.entries(disclosure.tables)) {
  assert.deepEqual(keys(entry.fields),keys(inventory.tables[name].fields),'Missing or unexpected field for '+name);
  for (const [field,strategy] of Object.entries(entry.fields)) {
    const parts=strategy.split('/');
    assert.equal(parts.length,4);
    assert.ok(parts.every((part)=>['EXCLUDE','INCLUDE','PROJECT','REPLACE'].includes(part)));
    if (inventory.tables[name].fields[field]==='credentials') assert.ok(parts.every((part)=>['EXCLUDE','REPLACE'].includes(part)),name+'.'+field);
    if (entry.recovery!=='RESTRICTED_RECORDS') assert.deepEqual(parts.slice(2),['EXCLUDE','EXCLUDE']);
    if (!['intake_receipts','private_contact_values','private_submission_payloads','private_registrations','private_support_cases',
      'private_events','notification_ledger','b10d_warning_evidence'].includes(name)) assert.equal(parts[0],'EXCLUDE');
  }
}
assert.deepEqual(keys(inventory.structuredPayloads.b11c_restore_targets).sort(),
  ['checkpoint','restrictions_json','review_state','source_ref','target_ref']);
const sqlite=migratedSQLite({includeArchives:true});
try { checkCoverage(inspectSQLite(sqlite),{includeArchives:true}); } finally {sqlite.close();}
const ajv=new Ajv({strict:false});
ajv.addFormat('date',/^\d{4}-\d{2}-\d{2}$/);
ajv.compile(schema);
const verifyRegister=ajv.compile(registerSchema);
assert.ok(verifyRegister(register),JSON.stringify(verifyRegister.errors));
assert.deepEqual(register.continuations.find(({batchId})=>batchId===progress.batchId),{
  itemId:progress.itemId,batchId:progress.batchId,engineeringStatus:progress.engineeringStatus,
  operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11c-progress.json',
});
for (const field of ['implementation','migration','disclosure','schema','policy','specification']) assert.ok(existsSync(progress[field]),progress[field]);
assert.equal(progress.externalMutations,0);
assert.equal(progress.productionActivations,0);
console.log('B11C exact table, field, view and custody coverage; archive validation and production boundaries confirmed.');
