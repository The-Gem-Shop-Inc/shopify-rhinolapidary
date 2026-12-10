import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import {checkCoverage,inspectSQLite,migratedSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import policy from '../data/epic-l-policy2-b11b-evidence-policy.json' with {type:'json'};
import retention from '../data/epic-l-policy2-b11a-retention.json' with {type:'json'};
import inventory from '../data/epic-l-policy2-b11a-inventory.json' with {type:'json'};
import progress from '../data/epic-l-policy2-b11b-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
import registerSchema from '../schemas/epic-l-policy2-r3-engineering-progress.schema.json' with {type:'json'};
import evidenceSchema from '../schemas/epic-l-policy2-b11b-evidence.schema.json' with {type:'json'};
import exportSchema from '../schemas/epic-l-policy2-b11b-export.schema.json' with {type:'json'};

const ajv=new Ajv({strict:false});
ajv.addFormat('date',/^\d{4}-\d{2}-\d{2}$/);
assert.ok(ajv.compile(registerSchema)(register));
ajv.compile(evidenceSchema);
ajv.compile(exportSchema);
assert.deepEqual(register.continuations.find(({batchId})=>batchId===progress.batchId),{
  itemId:progress.itemId,batchId:progress.batchId,engineeringStatus:progress.engineeringStatus,
  operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11b-progress.json',
});
assert.deepEqual(Object.keys(policy.purposes),evidenceSchema.properties.purpose.enum);
assert.deepEqual(policy.sources,evidenceSchema.properties.source.enum);
for (const rule of Object.values(policy.purposes)) {
  assert.ok(rule.label && rule.sources.every((source)=>policy.sources.includes(source)));
  if (rule.syntheticUpload) assert.ok(rule.sources.includes('STAFF'));
}
assert.equal(policy.environment,'LOCAL_SYNTHETIC');
assert.equal(policy.futureCustomerReservation.enabled,false);
assert.equal(policy.futureCustomerReservation.receiptCapabilityAloneSufficient,false);
assert.equal(policy.productionInspectionApproved,false);
assert.equal(policy.dispositionApproved,false);
assert.equal(retention.rules.attachment.years,null);
assert.equal(register.m1OperationallyReady,false);
assert.equal(progress.externalMutations,0);
assert.equal(progress.productionActivations,0);
for (const property of ['inventory','migration','policy','metadataSchema','exportSchema','implementation']) assert.ok(existsSync(progress[property]));
assert.equal(inventory.stores.b11b_private_objects.class,'attachment');
assert.equal(inventory.stores.b11b_local_workspace.class,'configuration');
const db=migratedSQLite();
try { checkCoverage(inspectSQLite(db)); } finally { db.close(); }
console.log('B11B evidence policy, migration inventory, custody schemas and engineering status validated.');
