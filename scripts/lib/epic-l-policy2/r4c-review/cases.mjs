// Inert scenario definitions. Private barriers and reconciliation belong to the custodian.
// Each variant gets independent storage, clocks and browser. No private result can satisfy a UI assertion.
import assert from 'node:assert/strict';

const status='request-status', registration='machine-registration', support='support-request';
const result='[data-status-result]', end='[data-guest-end]', evidence='[data-evidence-status]';
const enter=(p,s)=>p.locator(s).press('Enter');
const notice=(p,hasText)=>p.locator('[data-guest-notice]').filter({hasText}).waitFor();
const cleared=async p=>{
  await p.locator('[data-service-content]').waitFor({state:'hidden'});
  assert.ok(await p.locator(result).isHidden());
};
async function open(p){
  const checkbox=p.locator('[data-guest-start] input');
  assert.ok(!await checkbox.isChecked()&&await p.locator('[data-guest-open]').isDisabled());
  await checkbox.press('Space');
  await enter(p,'[data-guest-open]');
  await p.locator('[data-service-content]').waitFor();
  return p;
}
async function challenge(p,control){
  await p.locator('#StatusReceipt').fill(await control.syntheticReference());
  await enter(p,'[data-status-begin]');
  await p.locator('#StatusCode').fill(await control.consumeLocalCode());
  assert.ok(await p.locator(result).isHidden());
}
async function form(p,handle,answer='No'){
  if(handle===registration){
    await p.locator('[name=machineKey]').selectOption({index:1});
    await enter(p,'[data-add-machine]');
    await p.locator('[name=machineKey]').nth(1).selectOption({index:1});
  }else{
    if(handle===support)await p.locator('#SupportTopic').selectOption(answer==='Not sure'?'PARTS_QUESTION':'TECHNICAL_GUIDANCE');
    await p.getByRole('radio',{name:answer,exact:true}).check();
    if(answer!=='No')await p.locator('[data-safety-warning]').waitFor();
  }
  assert.equal(await p.locator('script[src*="customer-evidence"]').count(),0);
  await enter(p,'[data-review]');
}
const submitted=p=>p.locator(evidence).filter({hasText:'Optional.'}).waitFor();
const pressVerify=p=>enter(p,'#StatusCode');
const revoke=p=>enter(p,end);
const scenario=(id,name,variants,required,exercise)=>({id,name,variants,required,exercise});

export const cases=[
  scenario('R4-C01','INACTIVE_OPT_IN',['sibling','disabled','no-js','keyboard'],
    ['no-early-request','no-silent-start','contact-fallback','consent-state'],async({tab,variant,monitor})=>{
      const p=await tab(status,{negative:variant==='sibling',enabled:variant!=='disabled',js:variant!=='no-js'});
      assert.equal(monitor.attempts(),0);
      if(variant==='keyboard')await open(p);
      else{
        if(variant==='sibling')assert.ok(await p.locator('a[href="/pages/contact"]').count());
        else assert.ok(await p.locator('[data-guest-open]').isDisabled());
        assert.equal(monitor.attempts(),0);
      }
    }),
  scenario('R4-C02','TRANSPORT',['cold','warm','negative-envelopes'],
    ['12-operation-matrix','preflight-zero-private','exact-origin-sni','timing-nonce-framing','generic-errors'],
    async({tab,control,variant})=>{
      const p=await open(await tab(status));
      // Test-owner matrix includes browser journeys plus separate bounded framing probes.
      const obs=await control.transportMatrix(p,variant);
      assert.ok(obs.operations===12&&obs.preflightDispatches===0&&obs.unexpected===0);
    }),
  scenario('R4-C03','SESSION_EXPIRY',['deadline','rollback','restart'],
    ['same-family','original-expiry','stale-denial','no-credential-disclosure'],async({tab,control,variant})=>{
      const p=await open(await tab(status));
      const peer=await open(await tab(status,{context:p.context()}));
      await control.exerciseClockBoundary(variant);
      await control.advanceToOriginalDeadline();
      await Promise.all([cleared(p),cleared(peer)]);
    }),
  scenario('R4-C04','INTAKE',['registration','support','reported','uncertain','warranty','before-commit','after-commit','timeout'],
    ['immutable-retry','fresh-proof','one-receipt','one-domain-effect','safety-and-warranty','validation'],
    async({tab,control,variant})=>{
      const handle=['support','reported','uncertain'].includes(variant)?support:variant==='warranty'?'warranty-inquiry':registration;
      const p=await open(await tab(handle));
      const answer=variant==='reported'?'Yes':variant==='uncertain'?'Not sure':'No';
      await form(p,handle,answer);
      if(answer!=='No')await p.locator('[data-review-warning]').waitFor();
      await enter(p,'[data-edit]');
      await enter(p,'[data-review]');
      await control.arm(variant);
      await enter(p,'[data-send]');
      if(['before-commit','after-commit','timeout'].includes(variant)){
        const retry=p.getByRole('button',{name:'Retry same submission'});
        await retry.waitFor();
        assert.ok(await p.locator('[data-edit]').isDisabled());
        await retry.press('Enter');
      }
      await submitted(p);
      if(answer!=='No')await p.locator('[data-receipt-warning]').waitFor();
    }),
  scenario('R4-C05','DUPLICATE_DELIVERY',['pooled-loss','two-connections','truncated'],
    ['network-vs-durable','single-admission','replay-denied','manual-retry-only'],
    async({tab,control,variant})=>{
      const p=await open(await tab(support));
      await form(p,support);
      await control.arm(variant);
      await enter(p,'[data-send]');
      const observation=await control.deliveryBarrier(variant);
      assert.ok(['OBSERVED','UNOBSERVED'].includes(observation.automatic));
      if(variant==='two-connections')assert.equal(observation.controlledDeliveries,2);
      if(variant==='truncated')await p.getByRole('button',{name:'Retry same submission'}).press('Enter');
      await control.requireSettledIntake(p);
      return observation.automatic;
    }),
  scenario('R4-C06','RECOVERY',['bound-confirm','limits','unknown','stale-proof'],
    ['generic-begin','attempt-and-time-bounds','exact-binding','status-only','original-deadline'],
    async({tab,control,variant})=>{
      const p=await open(await tab(status));
      if(variant!=='bound-confirm'){
        await control.recoveryDenials(p,variant);
        assert.ok(await p.locator(result).isHidden());
        return;
      }
      await challenge(p,control);
      await control.arm('hold-confirm');
      await pressVerify(p);
      await control.paused();
      assert.ok(await p.locator(result).isHidden());
      await control.release();
      await p.locator('#StatusResultHeading:focus').waitFor();
      await enter(p,'#StatusReceipt');
      await p.locator(result).waitFor();
    }),
  scenario('R4-C07','COMPETING_COMMITS',['revoke-first','rotate-first'],
    ['commit-order','obsolete-authority-denied','grant-count','final-revocation'],async({tab,variant,control})=>{
      const p=await open(await tab(status,{silent:true,isolated:true}));
      const peer=await open(await tab(status,{context:p.context()}));
      await challenge(p,control);
      await control.arm(variant==='revoke-first'?'before-verify-commit':'hold-rotated-headers');
      await pressVerify(p);
      await control.paused();
      const reply=peer.waitForResponse(r=>r.url().endsWith('/revoke'));
      await revoke(peer);
      assert.equal((await reply).status(),variant==='revoke-first'?204:403);
      if(variant==='revoke-first'){
        await notice(peer,'Session ended.');
        await control.release();
        await cleared(p);
      }else{
        await notice(peer,'could not confirm');
        await control.release();
        await p.locator(result).waitFor();
        await revoke(p);
        await notice(p,'Session ended.');
      }
    }),
  scenario('R4-C08','UNCERTAIN_RESPONSES',['verify-before-cookie','verify-after-cookie','confirmation-loss',
    'delayed-cookie','delayed-revoke','frozen-no-channel','no-signals'],
    ['no-stale-ui','no-replay','cookie-order','no-inferred-authority','peer-denial'],
    async({tab,control,variant})=>{
      const p=await open(await tab(status,{silent:true,isolated:variant==='no-signals'}));
      const peer=await open(await tab(status,{context:p.context()}));
      if(variant==='delayed-revoke'||variant==='delayed-cookie'){
        await control.delayedCookieOrder(p,peer,variant);
        await cleared(p);
        return;
      }
      await challenge(p,control);
      const session=await peer.context().newCDPSession(peer);
      if(variant==='frozen-no-channel')await session.send('Page.setWebLifecycleState',{state:'frozen'});
      await control.arm(variant);
      await pressVerify(p);
      await notice(p,'Session unavailable');
      await cleared(p);
      if(variant==='frozen-no-channel')await session.send('Page.setWebLifecycleState',{state:'active'});
      await control.requireObsoletePeerDenied(peer);
      await cleared(peer);
    }),
  scenario('R4-C09','RATES_PERIMETER',['ordinary','malformed','concurrency'],
    ['60-family','30-malformed','private-call-count','settled-inflight','revoke-outcome'],
    async({tab,control,variant})=>{
      const p=await open(await tab(status));
      await control.reachBoundary(p,variant);
      if(variant==='ordinary')await notice(p,'Session unavailable');
      assert.ok(await p.locator(end).isEnabled());
      // A denied preflight may leave Chromium without a visible actual response.
      await revoke(p);
      const observed=await control.revokeBoundary();
      if(variant==='malformed')assert.ok(observed.perimeterDenied&&observed.privateCalls===0);
      else assert.equal(observed.status,204);
      await notice(p,variant==='malformed'?'could not confirm':'Session ended.');
      await cleared(p);
    }),
  scenario('R4-C10','EVIDENCE_CUSTODY',['interrupted','obsolete-version','partial-write','orphan'],
    ['ordered-digests','immutable-renewal','obsolete-denied','no-adoption','exact-quarantine','no-public-read'],
    async({tab,control,variant})=>{
      const p=await open(await tab(registration));
      await form(p,registration);
      await enter(p,'[data-send]');
      await submitted(p);
      await p.locator('[data-evidence-target]').selectOption('1');
      await p.locator('[data-evidence-purpose]').selectOption('MACHINE_PHOTO');
      assert.ok(await p.getByLabel('Sample PDF document').isDisabled());
      await p.locator('[data-evidence-purpose]').selectOption('PURCHASE');
      for(const label of ['Sample JPEG photograph','Sample PNG photograph','Sample PDF document']){
        await p.getByLabel(label).check();
      }
      await control.arm(variant);
      await enter(p,'[data-evidence-send]');
      await p.locator(evidence).filter({hasText:'could not be confirmed'}).waitFor();
      await control.evidenceBoundary(variant);
      if(variant==='orphan')return; // requires independent custody disposition
      await enter(p,'[data-evidence-send]');
      await p.locator(evidence).filter({hasText:'private quarantine'}).waitFor();
    }),
  scenario('R4-C11','ISOLATION',['unrelated','recovered'],
    ['family-isolation','no-staff-data','no-evidence-grant','no-permission-change'],async({tab,control,variant})=>{
      const owner=await open(await tab(status)),other=await open(await tab(status));
      assert.ok(owner.context()!==other.context());
      await control.crossFamilyChecks(owner,other,variant);
      assert.ok(await other.locator(result).isHidden());
      for(const p of [owner,other])assert.ok(await p.evaluate(()=>
        !/synthetic-staff-canary|__Host-rhino_guest|receiptToken/.test(document.body.innerText)));
    }),
  scenario('R4-C12','ACCESSIBILITY_PERFORMANCE',['1140','768','390','320'],
    ['axe-zero','overflow-zero','keyboard-focus','zero-egress','deferred-once','route-bytes','fallback'],
    async({tab,control,variant})=>{
      const {default:Axe}=await import('@axe-core/playwright');
      const Builder=Axe.default??Axe;
      for(const handle of ['support','contact',status,registration,support,'warranty-inquiry']){
        const p=await tab(handle,{width:Number(variant)});
        const audit=async()=>{
          assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          assert.equal((await new Builder({page:p}).analyze()).violations.length,0);
        };
        await audit();
        if(!['support','contact'].includes(handle)){
          await open(p);
          if(handle!==status)await form(p,handle);
          await audit();
          await revoke(p);
          await notice(p,'Session ended.');
        }
        await control.checkColdAssetsAndFocus(p,handle);
        await p.context().close();
      }
    })
];
