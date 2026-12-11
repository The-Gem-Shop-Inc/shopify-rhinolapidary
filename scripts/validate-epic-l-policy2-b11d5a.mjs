import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {migratedSQLite,inspectSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import d2 from '../data/epic-l-policy2-b11d2-progress.json' with {type:'json'};
import d4 from '../data/epic-l-policy2-b11d4-progress.json' with {type:'json'};
import legacy from '../data/epic-l-policy2-b11c-disclosure.json' with {type:'json'};
import p from '../data/epic-l-policy2-b11d5a-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
import {successorBackupPolicyDigest} from '../server/epic-l-policy2-lifecycle/archive-snapshot.mjs';
import {hexDigest} from '../server/epic-l-policy2-lifecycle/archive-format.mjs';
const db=migratedSQLite({includeArchives:true});
try{
 for(const m of [d2.migration,d4.migration])db.exec(readFileSync(m,'utf8'));
 const actual=inspectSQLite(db),expected={...Object.fromEntries(Object.entries(legacy.tables).map(([n,r])=>[n,r.fields])),...d2.fixtureInventory.tables,...d4.inventory};
 assert.deepEqual(Object.keys(actual.tables).sort(),Object.keys(expected).sort());
 for(const [name,fields] of Object.entries(expected))assert.deepEqual(actual.tables[name].sort(),Object.keys(fields).sort());
 assert.equal(Object.keys(expected).length,p.proof.tables);
}finally{db.close();}
assert.ok(hexDigest(successorBackupPolicyDigest));
for(const k of ['fullSuccessorRestore','independentLatestRestrictionReplay','successorDisposition','customerUpload','productionAdmission','staffUiChanged'])assert.equal(p.scope[k],false);
assert.equal(p.proof.restoreEnabled,false);assert.equal(p.operationalStatus,'BLOCKED');
assert.equal(p.externalMutations,0);assert.equal(p.productionActivations,0);assert.equal(p.fixtureInventory.productionData,false);
assert.ok(existsSync(p.implementation));assert.equal(register.m1OperationallyReady,false);
assert.deepEqual(register.continuations.find(r=>r.batchId===p.batchId),{itemId:p.itemId,batchId:p.batchId,engineeringStatus:p.engineeringStatus,operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11d5a-progress.json'});
console.log('B11D5A exact successor schema and preservation-only boundary verified.');
