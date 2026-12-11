import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import progress from '../data/epic-l-policy2-b11s4-progress.json' with {type:'json'};
import register from '../data/epic-l-policy2-r3-engineering-progress.json' with {type:'json'};
assert.equal(progress.operationalStatus,'BLOCKED');
assert.equal(progress.environment,'LOCAL_SYNTHETIC_ARCHIVE');
assert.equal(progress.externalMutations,0);assert.equal(progress.productionActivations,0);
for(const k of ['productionKeys','actualIndependentHumanCustody','hostedSecretsStoreVerified','atomicCrossServiceRevocation','archiveCreationMigrated','independentValidationMigrated','productionDisasterRecoveryVerified'])assert.equal(progress.scope[k],false);
for(const k of ['twoOfTwoEncryptedKeyShares','independentApprovalSignatures','witnessedCatalogChain','rollbackAgainstPinnedHead','monotonicKeyStates','detachedPrimaryUnavailableRecovery','actualFreshD1R2Restore','durableOrderReservation','isolatedRecoveryReceipt'])assert.equal(progress.scope[k],true);
assert.equal(progress.fixtureInventory.productionData,false);
assert.equal(progress.fixtureInventory.archiveInclusion,false);
assert.equal(Object.keys(progress.fixtureInventory.artifacts).length,5);
for(const a of Object.values(progress.fixtureInventory.artifacts)){assert.ok(a.class);assert.ok(a.fields.length);}
assert.ok(existsSync(progress.implementation));
assert.equal(register.m1OperationallyReady,false);
assert.deepEqual(register.continuations.find(r=>r.batchId===progress.batchId),{itemId:progress.itemId,batchId:progress.batchId,engineeringStatus:progress.engineeringStatus,operationalStatus:'BLOCKED',evidence:'data/epic-l-policy2-b11s4-progress.json'});
console.log('B11S4 independent synthetic custody, inventory and inactive production boundaries verified.');
