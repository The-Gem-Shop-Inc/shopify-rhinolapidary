import fs from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import p from '../data/epic-l-policy2-b11f4a-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
const db=new DatabaseSync(':memory:');
try{
 db.exec('CREATE TABLE intake_receipts(receipt_id TEXT PRIMARY KEY)');
 db.exec(fs.readFileSync(p.migration,'utf8'));
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'b11f4_%' ORDER BY name").all().map(x=>x.name);
 assert.deepEqual(tables,Object.keys(p.inventory).sort());
 for(const name of tables)assert.deepEqual(db.prepare('PRAGMA table_info('+name+')').all().map(x=>x.name).sort(),Object.keys(p.inventory[name]).sort());
 assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='trigger' AND name LIKE 'b11f4_%'").get().n,6);
 assert.equal(p.inventory.b11f4_claims.session_digest,'credential_verifier_exclude_from_recovery');
 for(const k of ['staffImpersonation','independentInspectionIntegrated','customerFilePicker','archiveInclusion','operationalCustomerUpload','productionAdmission','staffUiChanged'])assert.equal(p.scope[k],false);
 assert.equal(p.externalMutations,0);assert.equal(p.productionActivations,0);assert.equal(p.operationalStatus,'BLOCKED');
 assert.equal(register.m1OperationallyReady,false);
 assert.deepEqual(register.continuations.find(r=>r.batchId===p.batchId),{itemId:p.itemId,batchId:p.batchId,engineeringStatus:p.engineeringStatus,operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11f4a-progress.json'});
 console.log('F4A exact schema inventory, immutable ledger and blocked authority verified');
}finally{db.close();}