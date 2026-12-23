// Custodian-side successor design only. No adapter or unlock supplied.
// All arguments represent trusted internal services or opaque case handles.
// No fixture, raw observation or test receipt crosses to the page or runner.
const LOCKED=true;
const requireProof=value=>{if(value!==true)throw Error('RETAIN INCIDENT');};

async function reconcile(scope,{privateOwner,wire,browserWitness,stop,reviewer}){
  requireProof(await stop.externalLeaseAndEnclosureIntact(scope));
  requireProof(await reviewer.exactCaseAndIndependentBaseline(scope));
  // Never use the pre-admission request-loss predicate for a committed response prefix.
  if(scope.caseId==='R4-C05'&&scope.variant==='truncated'){
    requireProof(await reviewer.jointlyApprovedResponsePrefixCorrection(scope));
    requireProof(await wire.originalCommittedResponsePrefixThenLoss(scope));
    requireProof(await browserWitness.manualRetryOnlyWithNoFalseSuccess(scope));
    requireProof(await privateOwner.twoBoundAttemptsOneReceiptAndDomainEffect(scope));
  }
  // observe() is a temporary read exclusion. Coordinate any in-progress
  // observation before sealing. Emergency cutoff must never wait for it.
  requireProof(await stop.cutOffNewAndExistingChannels(scope));
  requireProof(await wire.freezeAndVerifyNoNewDispatch(scope));
  requireProof(await privateOwner.freezeAfterObservationOrRetain(scope));
  requireProof(await privateOwner.drainIncludingReleasedBarriers(scope));
  requireProof(await wire.terminalAndPrivateCountsAllZeroIncludingDistinct(scope));
  requireProof(await stop.listenersClosedAndWritersSealed(scope));
  requireProof(await reviewer.externalExclusiveStorageFence(scope));
  requireProof(await privateOwner.checkFrozenWitnessesAgainstPriorExpectations(scope));
  requireProof(await reviewer.recomputeFullDeltaAndEveryVariantPredicate(scope));
  requireProof(await wire.independentDeliveryEvidence(scope));
  requireProof(await browserWitness.independentOutcomeAndCookieEvidence(scope));
  requireProof(await privateOwner.noLiveFamiliesOrUnresolvedCustody(scope));
  requireProof(!(scope.caseId==='R4-C10'&&scope.variant==='orphan'));
}

// Supersedes the final transition in the B12A18 draft. A successful review
// redemption, test storage absence or local flag alone cannot close the run.
export async function finalReviewOnly(scope,lab){
  if(LOCKED)throw Error('SOURCE ONLY');
  let phase='BEFORE_REDEMPTION';
  try{
    await reconcile(scope,lab);
    const {reviewer,ledger,disposition}=lab;
    const seal=await reviewer.signAndVerifyCurrentSealedSnapshot(scope);
    requireProof(await reviewer.fenceTimeKeyAndQuiescenceIntact(scope,seal));
    phase='REDEMPTION_OUTCOME_UNKNOWN';
    const record=await ledger.redeemOnceUnderExternalFence(scope,seal);
    requireProof(record.firstRedemption===true&&record.redeemedForReview===false);
    requireProof(await reviewer.verifyDurableRedemption(scope,seal,record));
    phase='REDEEMED';
    const permit=await disposition.separatelyAuthenticatedPermit(scope,seal,record);
    requireProof(await reviewer.recheckFenceDigestTimeKeyAndPermit(scope,seal,record,permit));
    phase='DISPOSAL_OUTCOME_UNKNOWN';
    requireProof(await disposition.destroyOnlyPermittedStorage(scope,permit));
    const completion=await reviewer.independentlyWitnessAbsenceAndSign(scope,seal,record,permit);
    requireProof(await ledger.persistAuthenticatedCompletion(scope,seal,record,permit,completion));
    requireProof(await reviewer.reopenAndVerifyCompletionAndFence(scope,completion));
    return Object.freeze({completionVerified:true});
  }catch{
    // Recovery must independently read the durable record, even after process death.
    // Never retry redemption or destruction on an unknown outcome.
    try{lab.stop.tripSynchronously();}
    finally{await lab.incident.retainAndReconcileWithoutRetry(scope,phase);}
    throw Error('STOP AND PRESERVE');
  }
}
