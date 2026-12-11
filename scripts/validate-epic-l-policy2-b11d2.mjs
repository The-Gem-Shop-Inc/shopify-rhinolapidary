import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {migratedSQLite,inspectSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import p from '../data/epic-l-policy2-b11d2-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
const db=migratedSQLite({includeArchives:true});
try{
 const before=inspectSQLite(db);db.exec(readFileSync(p.migration,'utf8'));const after=inspectSQLite(db);
 const added=Object.keys(after.tables).filter(n=>!Object.hasOwn(before.tables,n)).sort();
 assert.deepEqual(added,Object.keys(p.fixtureInventory.tables).sort());
 for(const n of added)assert.deepEqual([...after.tables[n]].sort(),Object.keys(p.fixtureInventory.tables[n]).sort());
 for(const n of Object.keys(before.tables))assert.deepEqual(after.tables[n],before.tables[n]);
 assert.deepEqual(after.views,before.views);
}finally{db.close();}
assert.equal(p.operationalStatus,'BLOCKED');assert.equal(p.externalMutations,0);assert.equal(p.productionActivations,0);
for(const k of ['applicationAdmissionChanged','customerUploadEnabled','fullSuccessorArchiveRestore','successorDispositionEnabled','signatureFreshnessVerified','actualClamdIntegrated','pdfParser','productionInspectionApproved'])assert.equal(p.scope[k],false);
assert.equal(p.scannerExercise.stale,true);assert.equal(p.scannerExercise.productionClearance,false);
assert.equal(p.fixtureInventory.productionData,false);assert.equal(p.fixtureInventory.archiveInclusion,false);
assert.ok(existsSync(p.implementation));assert.equal(register.m1OperationallyReady,false);
assert.deepEqual(register.continuations.find(r=>r.batchId===p.batchId),{itemId:p.itemId,batchId:p.batchId,engineeringStatus:p.engineeringStatus,operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11d2-progress.json'});
console.log('B11D2 successor inventory, migration isolation, scanner limitations and operational boundaries verified.');
