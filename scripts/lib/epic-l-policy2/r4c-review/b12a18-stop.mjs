// RECON-03 successor. Two separately hosted responsibilities. Source only. No process launcher,
// signing key, trust store, network controls, disposal implementation or executable gate.
const LOCKED=true;
const requireProof=ok=>{if(ok!==true)throw Error('RETAIN INCIDENT');};

// Stop owner's supervisor lives outside the browser, private service, harness,
// and their process trees. Its OS lease expires closed even if this loop stalls.
export async function supervise(owner){
  if(LOCKED)throw Error('SOURCE ONLY');
  try{
    const binding=await owner.verifySignedScopeAndHardDeadline();
    requireProof(await owner.interlock.independentDefaultDeny(binding));
    let previous=0;
    for(;;){
      // Bounded monotonic wait. Silence, repeated counters and stop commands fail closed.
      const pulse=await owner.receiveUntilEarlierOfLeaseAndRunDeadline(binding);
      requireProof(await owner.verifyFreshAuthenticatedPulse(binding,pulse));
      requireProof(pulse.sequence===previous+1&&pulse.stop===false);
      previous=pulse.sequence;
      if(pulse.phase==='SEALED'){
        requireProof(await owner.interlock.observedIsolatedAndClosed(binding));
        return;
      }
      // No extension of a hold, variant deadline or final hard stop via heartbeat.
      requireProof(await owner.checkPhaseProgressAndAllProcessHeartbeats(binding,pulse));
      requireProof(await owner.interlock.renewWithinFixedDeadline(binding));
    }
  }catch{
    try{owner.interlock.denyImmediatelyIncludingExistingSockets();}
    finally{owner.signalCustodianAndPreserveWorkspace();}
    throw Error('STOP AND PRESERVE');
  }
}

function quiescent(transport){
  const f=transport.reviewFaults(),c=transport.counts();
  return f.active===0&&c.active===0&&f.wireActive===0&&f.outstanding===0&&!f.pending&&f.frozen;
}

async function seal(lab){
  // Independent cutoff must still work if Node hangs in any of these operations.
  const t=lab.transport;
  try{lab.stop.closeAdmissionsSynchronously();}finally{t.freezeAdmissions();}
  requireProof(await lab.stop.verifyCutoffIncludingEstablishedSockets());
  await lab.browser.closeAndVerify();
  // Draining can commit already accepted work. Never treat abort as rollback.
  lab.privateHooks.abort();
  await lab.watch.untilSettled(t);
  requireProof(lab.privateHooks.settled()&&quiescent(t));
  requireProof(await lab.monitor.writesAndSocketOutcomesAccounted());
  await t.stop();
  await lab.front.closeAndVerify();
  requireProof(t.reviewFaults().stopped&&quiescent(t));
  requireProof(await lab.portsReleasedAndWritersSealed());
}

async function settle(lab){
  // No changes between independent reads and disposition. The external ledger must
  // outlive disposable storage. A failed or ambiguous redemption cannot be reused.
  const scope=await lab.custody.authenticatePinnedCaseAndVariant();
  requireProof(await lab.custody.confirmExclusiveD1AndObjectWriteFence(scope));
  const frozen=await lab.custody.snapshotUnderExclusiveFence(scope);
  requireProof(frozen.active===0&&frozen.wireActive===0&&frozen.outstanding===0);
  requireProof(await lab.custody.verifyAllCasePredicatesAndPriorDelta(scope,frozen));
  const witness=await lab.reviewer.readIndependentlyAndAttest(scope);
  requireProof(witness.snapshotSha256===frozen.sha256);
  const verifier=await lab.trust.pinnedVerifierFor(scope,frozen.sha256);
  const verified=verifier.consume(witness.receipt,witness.signature,frozen.sha256);
  requireProof(verified.verified&&verified.consumed&&verified.disposition==='DISPOSABLE_SYNTHETIC_ONLY');
  // The detached SQLite result (redeemedForReview only) is never a disposal permit.
  const record=await lab.ledger.redeemUnderFinalFence(scope,witness,frozen.sha256);
  requireProof(record.redeemedForReview===false&&record.firstRedemption===true);
  requireProof(await lab.reviewer.verifyIndependentDurableRecord(scope,record));
  requireProof(await lab.custody.recomputeAndCompareUnderSameFence(scope,frozen.sha256));
  requireProof(await lab.custody.stillFreshClosedAndAuthorized(scope,witness));
  const permit=await lab.disposition.independentAuthenticatedPermit(scope,record,frozen.sha256);
  requireProof(await lab.custody.recomputeAndCompareUnderSameFence(scope,frozen.sha256));
  requireProof(await lab.custody.stillFreshClosedAndAuthorized(scope,witness));
  requireProof(await lab.custody.disposeWithAuthenticatedPermitAndVerify(scope,permit));
  requireProof(await lab.ledger.confirmVerifiedDisposal(scope));
}

export async function settlementReviewOnly(lab){
  if(LOCKED)throw Error('SOURCE ONLY');
  try{
    requireProof(await lab.independentSupervisorActive());
    requireProof(await lab.noPendingFaultsOrIncidents());
    await seal(lab);
    requireProof(await lab.noPendingFaultsOrIncidents());
    await settle(lab);
  }catch{
    // Includes failed startup and stop refusal. Do not sign, auto-retry or delete.
    try{lab.stop.tripSynchronously();}
    finally{
      try{lab.transport?.freezeAdmissions();}
      finally{
        // Custodian records the incident first, then supervises abort and drain. Never dispose here.
        await lab.custody.isolateAndPreserveIncludingPartialStartup();
        await lab.custody.superviseOutstandingWorkUnderCutoff();
      }
    }
    throw Error('STOP AND PRESERVE');
  }
}
