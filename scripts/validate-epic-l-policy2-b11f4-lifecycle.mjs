import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import {migratedSQLite} from './validate-epic-l-policy2-b11a-inventory.mjs';
import inventory from '../data/epic-l-policy2-b11f4-lifecycle.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
import schema from '../schemas/epic-l-policy2-r3-engineering-progress.schema.json' with {type:'json'};
const sort=x=>[...x].sort();
const db=migratedSQLite({includeArchives:true});
try{
 for(const file of ['0019_synthetic_customer_quarantine.sql','0020_synthetic_customer_reservation_renewals.sql','0021_synthetic_customer_inspection.sql','0022_synthetic_customer_preservation.sql'])db.exec(readFileSync(new URL('../migrations/epic-l-policy2-evidence-next/'+file,import.meta.url),'utf8'));
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'b11f4_*'").all().map(x=>x.name);
 assert.deepEqual(sort(tables),sort(Object.keys(inventory.tables)));
 for(const name of tables){const f=db.prepare('SELECT name FROM pragma_table_xinfo(?)').all(name).map(x=>x.name);assert.deepEqual(sort(f),sort(inventory.tables[name].fields));}
 const views=db.prepare("SELECT name FROM sqlite_schema WHERE type='view' AND name GLOB 'b11f4_*'").all().map(x=>x.name);
 assert.deepEqual(sort(views),sort(inventory.views));
 for(const name of views)db.prepare('SELECT * FROM "'+name+'" LIMIT 1').all();
 assert.equal(inventory.tables.b11f4_claims.strategy,'EXCLUDE_AUTHORITY_OR_CONFIGURATION');
 assert.equal(inventory.tables.b11f4_review_grants.strategy,'INERT_GRANT_HISTORY');
 for(const name of ['applicationRestore','productionAdmission','portability','legacyExport','detachedRecoveryIntegration'])assert.equal(inventory[name],false);
 assert.equal(inventory.disposition,'PRESERVE_ALL_PENDING_APPROVED_POLICY');
 const ajv=new Ajv({strict:false});ajv.addFormat('date',/^\d{4}-\d{2}-\d{2}$/);
 const validate=ajv.compile(schema);assert.ok(validate(register),JSON.stringify(validate.errors));
 for(const letter of ['b','c','d']){
  const path='data/epic-l-policy2-b11f4'+letter+'-progress.json',p=JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
  assert.deepEqual(register.continuations.find(x=>x.batchId===p.batchId),{itemId:p.itemId,batchId:p.batchId,engineeringStatus:p.engineeringStatus,operationalStatus:'BLOCKED',evidence:path});
  assert.equal(p.externalMutations,0);assert.equal(p.productionActivations,0);assert.equal(p.scope.productionAdmission,false);
 }
 assert.equal(register.m1OperationallyReady,false);
 console.log('F4 lifecycle: '+tables.length+' classified tables, '+views.length+' classified views; exact fields, inactive recovery authority and three blocked continuation records verified.');
}finally{db.close();}
