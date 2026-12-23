// RECON-03 joint review draft. Supersedes the locked B12A17 wire design. No imports, HTTP surface, launch path or runtime unlock.
// The controller is custodian-side. Every browser method denotes an owner-reviewed
// IPC observation or action. No DB, key, cookie or raw Playwright page crosses it.
const LOCKED=true;
const requireProof=value=>{if(value!==true)throw Error('R4C OBSERVATION REQUIRED');};

// Closed test-owner schedule. No route, phase or release action comes from a request.
// Delaying the empty revoke response is possible only before its headers.
const schedule=Object.freeze({
  'R4-C05/pooled-loss':['support','BEFORE_HEADERS','ABORT'],
  'R4-C05/truncated':['support','AFTER_PREFIX','ABORT'],
  'R4-C06/bound-confirm':['bootstrap','BEFORE_HEADERS','SEND'],
  'R4-C07/rotate-first':['verify','BEFORE_HEADERS','SEND'],
  'R4-C08/verify-before-cookie':['verify','BEFORE_HEADERS','ABORT'],
  'R4-C08/verify-after-cookie':['verify','AFTER_HEADERS','ABORT'],
  'R4-C08/confirmation-loss':['bootstrap','BEFORE_HEADERS','ABORT'],
  'R4-C08/delayed-cookie':['verify','BEFORE_HEADERS','SEND'],
  'R4-C08/delayed-revoke':['revoke','BEFORE_HEADERS','SEND']
});

function slots(t){
  const r=t.reviewFaults();
  for(const n of [r.active,r.wireActive,r.outstanding])requireProof(Number.isSafeInteger(n)&&n>=0&&n<=8);
  requireProof(r.active<=r.outstanding&&r.wireActive<=r.outstanding&&r.outstanding<=r.active+r.wireActive);
  return r;
}

function armExact(transport,observer,pending,route,phase){
  return observer.withEphemeralEnvelope(pending,fields=>{
    const {nonce,credentialDigest,bodySha256,path,stamp}=fields;
    // All scheduled operations have a cookie, including ROTATION_CONFIRM.
    requireProof(typeof credentialDigest==='string'&&/^[a-f0-9]{64}$/.test(credentialDigest));
    return transport.armFault(route,phase,{nonce,credentialDigest,bodySha256,path,stamp});
  });
}

async function wireOrder(id,{transport,browser,observer,authority,watch}){
  requireProof(Object.hasOwn(schedule,id));
  const [route,phase,release]=schedule[id];
  // ticket is an opaque case handle. Only the trusted custodian-side observer
  // may see the derived fields, never page script, the reporter or the driver.
  const ticket=await observer.exclusiveCompletion(id,route);
  requireProof(ticket.quiescent);
  if(route==='bootstrap')requireProof(await authority.exclusiveRecoveryAttemptBound(ticket));
  if(id==='R4-C05/pooled-loss')requireProof(await observer.pooledConnectionReady(ticket));
  await browser.observeBeforeAction(ticket);
  const reservation=await observer.reserveOnePreDispatchPause(ticket,route);
  await browser.initiateWithoutAwaitingResponse(ticket);
  // Observe the actual pending request after credential selection. No spoofed
  // header or substituted response. Failure must leave traffic cut off.
  const pending=await watch.boundedObservation(reservation.paused);
  requireProof(await observer.verifyInitiatorOriginMethodFrameAndOperation(ticket,pending));
  requireProof(await observer.proveOnlyOneCopyAndUntouchedWireBytes(ticket,pending));
  requireProof(await watch.boundedPriorSlotsSettled(transport,pending));
  const initial=slots(transport);
  requireProof(!initial.pending&&!initial.frozen&&!initial.stopped&&initial.outstanding===0);
  const arm=await armExact(transport,observer,pending,route,phase);
  requireProof(await observer.resumeExactlyOnceWithoutEdits(ticket,pending));
  // Timer is independent of browser and service. Cancellation is never an arrival.
  const event=await watch.beforeArmDeadline(arm.reached);
  requireProof(event.route===route&&event.phase===phase&&event.privateSettled===true);
  requireProof(event.serverWriteAttempted===(phase!=='BEFORE_HEADERS'));
  const held=slots(transport);
  requireProof(held.pending&&held.wireActive>0&&held.outstanding>0&&held.reached===initial.reached+1);
  requireProof(await observer.soleExpectedCompletionOnOriginalConnection(ticket));
  requireProof(await authority.checkCommittedOperation(ticket));
  if(route==='bootstrap')requireProof(await authority.confirmedOwnChallengeAndVerifyNonce(ticket));
  if(phase==='BEFORE_HEADERS'){
    requireProof(await browser.noHeadersOrCookieChange(ticket));
  }else{
    requireProof(await browser.headersReceived(ticket));
    if(phase==='AFTER_HEADERS'){
      // Separate browser-store evidence while the body is still withheld.
      requireProof(await browser.exactRotatedCookieInstalled(ticket));
      requireProof(await browser.noBodyOrStatusDisclosure(ticket));
    }else{
      const {received,declared,complete}=await browser.decodedPrefixObservation(ticket);
      requireProof(Number.isSafeInteger(received)&&Number.isSafeInteger(declared)&&
        received>0&&received<declared&&complete===false);
      requireProof(await observer.prefixMatchesPrivateProjection(ticket));
    }
  }
  if(id==='R4-C07/rotate-first'){
    await browser.revokeObsoletePeer(ticket);
    requireProof(await authority.obsoleteRevokeDeniedWithoutEffect(ticket));
    requireProof(await browser.revokeUnconfirmed(ticket));
  }
  if(id==='R4-C08/delayed-revoke'||id==='R4-C08/delayed-cookie'){
    if(id==='R4-C08/delayed-cookie')await browser.invalidateOldViewBeforeRelease(ticket);
    await browser.freshExplicitOptInInPeer(ticket);
    requireProof(await observer.newerBootstrapAndCookiePrecedeRelease(ticket));
  }
  if(route==='bootstrap')requireProof(await browser.noResultBeforeConfirmation(ticket));
  requireProof(await observer.noAmbiguousCopiesBeforeRelease(ticket));
  if(id==='R4-C05/pooled-loss')requireProof(await observer.samePooledSocket(ticket));
  requireProof(await watch.withinHoldDeadline(ticket));
  requireProof(!transport.reviewFaults().frozen);
  arm.release(release);
  await observer.waitForSpecificResponseEndOrLoss(ticket);
  requireProof(await observer.terminalAndDispatchSettledForClaim(ticket));
  const end=slots(transport);
  requireProof(!end.pending&&!end.frozen&&end.expired===initial.expired);
  const counter=release==='SEND'?'released':'aborted';
  requireProof(end[counter]===initial[counter]+1);
  if(release==='ABORT')requireProof(await browser.noCompletedSuccess(ticket));
  if(id==='R4-C08/verify-before-cookie')requireProof(await browser.noRotationCookieInstalled(ticket));
  if(id==='R4-C06/bound-confirm')requireProof(await browser.exactConfirmationBeforeDisplay(ticket));
  if(id==='R4-C05/truncated'){
    requireProof(await browser.actualTruncationAndManualRetryOnly(ticket));
    await browser.retryImmutableWithFreshProof(ticket);
    requireProof(await authority.singleIntakeAndExpectedTargets(ticket));
  }
  if(id==='R4-C05/pooled-loss'){
    requireProof(await observer.reconcileCaseOrder(ticket));
    return duplicateObservation(ticket,observer,authority,false);
  }
  if(id==='R4-C07/rotate-first'){
    requireProof(await browser.exactConfirmationBeforeDisplay(ticket));
    await browser.explicitlyRevokeCurrent(ticket);
    requireProof(await browser.exactLocalizedNoticeAfterEmpty204AndCookieRemoval(ticket));
    requireProof(await authority.currentRevoked(ticket));
  }
  if(id.startsWith('R4-C08/')){
    requireProof(await browser.checkActualCookieOrderAndNoLateRepaint(ticket));
    requireProof(await authority.staleAuthorityDenied(ticket));
  }
  requireProof(await observer.reconcileCaseOrder(ticket));
}

async function revokeFirst({privateHooks,browser,authority,watch}){
  privateHooks.arm('beforeVerifyCommit','HOLD');
  const observed=privateHooks.paused();
  await browser.initiateVerification();
  await watch.beforeArmDeadline(observed);
  requireProof(await authority.actualVerifyBarrierReachedWithoutAbort());
  await browser.revokePeer();
  requireProof(await browser.exactLocalizedNoticeAfterEmpty204AndCookieRemoval());
  requireProof(await authority.revocationCommitted());
  privateHooks.release();
  requireProof(await authority.noRotationOrGrant());
  requireProof(await browser.invalidatedTabsStayCleared());
}

// Controlled TLS duplication and Chromium's own retransmission are different observations.
async function duplicateObservation(ticket,observer,authority,controlled){
  const sample=await observer.correlateNetworkAndAdmission(ticket);
  requireProof(sample.complete&&sample.singleNonce&&sample.sameEnvelope);
  requireProof(Number.isSafeInteger(sample.deliveries)&&sample.deliveries>=1);
  if(controlled)requireProof(sample.deliveries===2&&sample.distinctTlsConnections===2);
  else requireProof(sample.noManualRetryInWindow&&sample.browserOriginated);
  requireProof(sample.durableAdmissions===1&&sample.deniedReplays===sample.deliveries-1);
  requireProof(await authority.singleIntakeAndExpectedTargets(ticket));
  if(controlled)return 'CONTROLLED_ONLY';
  return sample.deliveries>1?'OBSERVED':'UNOBSERVED';
}

// C09 uses dedicated synthetic probes. Only the custodian can prepare the
// catalog hold. Keep the real browser exit before the irreversible freeze.
async function concurrency(lab){
  const {transport,probe,observer,watch,authority,browser}=lab;
  function check(active,wire,outstanding,pending){
    const r=slots(transport);
    requireProof(!r.frozen&&!r.stopped&&r.pending===pending&&r.active===active&&
      r.wireActive===wire&&r.outstanding===outstanding);
  }
  check(0,0,0,false);
  const base=transport.counts(),initial=slots(transport);
  const run=await probe.holdPrivateCatalogPastTimeout();
  requireProof(await observer.timeout503AndServerTerminalWithDispatchPending(run));
  check(1,0,1,false);
  const pending=await probe.prepareSeparateCatalogWithoutDispatch(run);
  requireProof(await observer.proveOnlyOneCopyAndUntouchedWireBytes(run,pending));
  const arm=await armExact(transport,observer,pending,'catalog','BEFORE_HEADERS');
  requireProof(await probe.sendPreparedOnceWithoutEdits(pending));
  const event=await watch.beforeArmDeadline(arm.reached);
  requireProof(event.route==='catalog'&&event.phase==='BEFORE_HEADERS'&&
    event.privateSettled===true&&event.serverWriteAttempted===false);
  requireProof(await observer.soleExpectedCompletionOnOriginalConnection(pending));
  check(1,1,2,true);
  const held=slots(transport);
  requireProof(held.armed===initial.armed+1&&held.reached===initial.reached+1);
  requireProof(await probe.holdSixIndependentPrivateCatalogCalls(run));
  check(7,7,8,true);
  const before=transport.counts();
  requireProof(before.privateCalls===base.privateCalls+8);
  requireProof(await probe.ninthCatalogRefused403WithoutCookie(run));
  const denied=transport.counts();
  requireProof(denied.privateCalls===before.privateCalls&&denied.perimeterDenied===before.perimeterDenied+1);
  check(7,7,8,true);
  requireProof(await observer.noAmbiguousCopiesBeforeRelease(pending));
  requireProof(await watch.withinHoldDeadline(pending));
  arm.release('SEND');
  requireProof(await observer.terminalAndDispatchSettledForClaim(pending));
  check(7,6,7,false);
  const released=slots(transport);
  requireProof(released.released===initial.released+1&&released.expired===initial.expired&&
    released.aborted===initial.aborted&&released.cancelled===initial.cancelled);
  requireProof(await probe.freshCatalogSucceededAndSettled(run));
  requireProof(transport.counts().privateCalls===before.privateCalls+1);
  check(7,6,7,false);
  await probe.releaseSevenPrivateCalls(run);
  await watch.untilSettled(transport);
  check(0,0,0,false);
  requireProof(await authority.exactAdmissionsIncludingLateSettlementAndNinthDenial(run));
  await browser.explicitlyRevokeCurrent(run);
  requireProof(await browser.exactLocalizedNoticeAfterEmpty204AndCookieRemoval(run));
  requireProof(await authority.currentRevoked(run));
  await watch.untilSettled(transport);
  check(0,0,0,false);
  // The incomplete probe needs independent live authority and a new baseline.
  requireProof(await authority.independentValidProbeReady());
  await watch.untilSettled(transport);
  await incompleteAtFreeze(lab);
}

// Dedicated bounded sub-check under C09 concurrency. The writer is a separate
// synthetic TLS probe, never a forged Playwright response or a new customer route.
async function incompleteAtFreeze({transport,probe,observer,authority,watch}){
  const baseline=transport.counts(),wire=slots(transport);
  requireProof(!wire.frozen&&!wire.pending&&baseline.active===0&&wire.wireActive===0&&wire.outstanding===0);
  const ticket=await probe.beginApprovedRequestWithLastByteWithheld();
  requireProof(await observer.collectionInProgress(ticket));
  const frozen=transport.freezeAdmissions();
  requireProof(frozen.frozen&&frozen.active===1&&frozen.wireActive===1&&frozen.outstanding===1);
  // Deliberately keep this local probe alive during the controlled freeze test only.
  // An emergency stop always isolates immediately and invalidates this observation.
  await probe.completeOnlyThatRequest(ticket);
  requireProof(await probe.genericRefusalWithoutCookie(ticket,503));
  await watch.untilSettled(transport);
  requireProof(slots(transport).outstanding===0);
  requireProof(transport.counts().privateCalls===baseline.privateCalls);
  requireProof(await authority.noAdmissionOrEffectsSinceBaseline(ticket));
  requireProof(await observer.furtherWorkRefusedIncludingKeepAlive());
  await watch.untilSettled(transport);
  const end=slots(transport);
  requireProof(end.frozen&&!end.pending&&end.outstanding===0);
  requireProof(transport.counts().privateCalls===baseline.privateCalls);
  requireProof(await authority.noAdmissionOrEffectsSinceBaseline(ticket));
}

export async function reviewOnly(id,lab){
  if(LOCKED)throw Error('SOURCE ONLY');
  try{
    requireProof(await lab.verifyJointControlsAndExternalLease(id));
    requireProof(await lab.verifyOwnerApprovedObserverAndSlotAccounting());
    if(id==='R4-C07/revoke-first')return await revokeFirst(lab);
    if(id==='R4-C09/concurrency')return await concurrency(lab);
    if(id==='R4-C05/two-connections'){
      const ticket=await lab.probe.controlledDuplicateOnSeparateTlsConnections();
      return await duplicateObservation(ticket,lab.observer,lab.authority,true);
    }
    return await wireOrder(id,lab);
  }catch{
    try{lab.stop.tripSynchronously();}finally{lab.transport.freezeAdmissions();}
    throw Error('STOP AND PRESERVE');
  }
}
