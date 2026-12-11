import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {migratedSQLite,inspectSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import p from '../data/epic-l-policy2-b11d4-progress.json' with {type:'json'};
import previous from '../data/epic-l-policy2-b11d2-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
const db=migratedSQLite({includeArchives:true});
try{
 db.exec(readFileSync(previous.migration,'utf8'));const before=inspectSQLite(db);
 db.exec(readFileSync(p.migration,'utf8'));const after=inspectSQLite(db);
 assert.deepEqual(Object.keys(after.tables).filter(n=>!Object.hasOwn(before.tables,n)).sort(),Object.keys(p.inventory).sort());
 for(const [name,fields] of Object.entries(p.inventory))assert.deepEqual([...after.tables[name]].sort(),Object.keys(fields).sort());
 for(const n of Object.keys(before.tables))assert.deepEqual(after.tables[n],before.tables[n]);
 assert.deepEqual(after.views,before.views);
}finally{db.close();}
for(const k of ['productionAdmission','customerUpload','successorArchiveRestore','successorDisposition'])assert.equal(p.scope[k],false);
assert.equal(p.operationalStatus,'BLOCKED');assert.equal(p.externalMutations,0);assert.equal(p.productionActivations,0);
assert.ok(existsSync(p.implementation));assert.equal(register.m1OperationallyReady,false);
assert.deepEqual(register.continuations.find(r=>r.batchId===p.batchId),{itemId:p.itemId,batchId:p.batchId,engineeringStatus:p.engineeringStatus,operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11d4-progress.json'});
console.log('B11D4 successor inspection and decision inventory, migration isolation and inactive operational boundaries verified.');
