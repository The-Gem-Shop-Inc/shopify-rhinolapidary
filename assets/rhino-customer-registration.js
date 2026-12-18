(async () => {
  'use strict';
  // SF05 uses the original loopback-only fixture. All other origins require the gated client.
  const sendRequest = location.hostname === '127.0.0.1'
    ? window.fetch.bind(window)
    : typeof rhinoCustomerGateway !== 'undefined' && await rhinoCustomerGateway;
  if (!sendRequest) return;
  const root=document.querySelector('[data-registration-preview]');
  if(!root)return;
  const $=s=>root.querySelector(s),form=$('[data-registration-form]'),list=$('[data-machine-list]'),review=$('[data-confirmation]'),receipt=$('[data-receipt]');
  const add=$('[data-add-machine]'),reviewButton=$('[data-review]'),send=$('[data-send]'),edit=$('[data-edit]'),error=$('[data-registration-error]'),submitError=$('[data-submission-error]');
  let catalog=[],maximum=0,snapshot=null,key=null,inFlight=false,uncertain=false,finished=false;
  const text=(target,message)=>{target.textContent=message;target.hidden=!message;};
  const fail=(target,message)=>{text(target,message);target.focus();};
  const entries=()=>[...list.children];
  const selectLabel=s=>s.selectedOptions[0]?.textContent||'';
  function renumber(){
    const all=entries();all.forEach((entry,i)=>{
      entry.querySelector('[data-number]').textContent=String(i+1);
      const button=entry.querySelector('[data-remove-machine]');button.disabled=all.length===1;button.setAttribute('aria-label','Remove machine '+(i+1));
    });
    add.disabled=!maximum||all.length>=maximum;
    $('[data-machine-count]').textContent=all.length+' of '+maximum+' machines in this request. Additional machines can be registered separately.';
  }
  function addMachine(focus=false){
    if(!maximum||entries().length>=maximum)return;
    const fragment=$('[data-machine-template]').content.cloneNode(true),entry=fragment.firstElementChild;
    const q=s=>entry.querySelector(s),model=q('[name=machineKey]'),path=q('[name=registrationPath]'),first=q('[name=firstUseState]'),date=q('[name=firstUseDate]'),prior=q('[name=priorRegistrationChoice]');
    for(const item of catalog)model.add(new Option(item.title,item.machineKey));
    date.max=new Date().toISOString().slice(0,10);
    path.addEventListener('change',()=>{const on=path.value==='PRIOR_REGISTRATION_EXCEPTION';q('[data-prior-field]').hidden=!on;prior.disabled=!on;if(!on)prior.value='UNAVAILABLE';});
    first.addEventListener('change',()=>{const on=first.value==='DECLARED_DATE';q('[data-date-field]').hidden=!on;date.disabled=!on;date.required=on;if(!on)date.value='';});
    q('[data-remove-machine]').addEventListener('click',()=>{if(entries().length>1){entry.remove();renumber();add.focus();}});
    list.append(fragment);renumber();if(focus)model.focus();
  }
  async function loadCatalog(){
    const retry=$('[data-catalog-retry]');retry.hidden=true;add.disabled=true;reviewButton.disabled=true;$('[data-catalog-status]').textContent='Loading machine choices.';
    try{
      const response=await sendRequest('/v1/catalog',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!Array.isArray(data.machines)||!data.machines.length||!Number.isInteger(data.maxMachinesPerSubmission)||data.maxMachinesPerSubmission<1||data.maxMachinesPerSubmission>25||data.machines.some(m=>typeof m.title!=='string'||typeof m.machineKey!=='string')||new Set(data.machines.map(m=>m.machineKey)).size!==data.machines.length)throw Error();
      catalog=data.machines;maximum=data.maxMachinesPerSubmission;list.replaceChildren();addMachine();reviewButton.disabled=false;$('[data-catalog-status]').textContent='Choose your machine model.';
    }catch{$('[data-catalog-status]').textContent='Machine choices could not load. No request was sent.';retry.hidden=false;}
  }
  function capture(){
    return entries().map(entry=>{
      const get=n=>entry.querySelector('[name='+n+']'),v=n=>get(n).value;
      return {machineKey:v('machineKey'),registrationPath:v('registrationPath'),purchaseEvidenceChoice:v('purchaseEvidenceChoice'),priorRegistrationChoice:get('priorRegistrationChoice').disabled?'NOT_APPLICABLE':v('priorRegistrationChoice'),firstUseState:v('firstUseState'),...(v('firstUseState')==='DECLARED_DATE'?{firstUseDate:v('firstUseDate')}:{})};
    });
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();if(inFlight||uncertain||finished||!maximum||!form.reportValidity())return;
    text(error,'');
    const machines=capture();
    if(machines.some(m=>!catalog.some(c=>c.machineKey===m.machineKey))){fail(error,'Select a listed machine for each entry.');return;}
    snapshot={schemaVersion:'1.1.0',kind:'REGISTRATION',contact:{email:'synthetic@example.invalid'},machines};
    key='browser-'+crypto.randomUUID();
    const rows=$('[data-review-list]');rows.replaceChildren();
    for(const entry of entries()){
      const li=document.createElement('li'),get=n=>entry.querySelector('[name='+n+']');
      li.textContent=[selectLabel(get('machineKey')),selectLabel(get('registrationPath')),selectLabel(get('purchaseEvidenceChoice')),selectLabel(get('firstUseState')),get('firstUseDate').disabled?'':get('firstUseDate').value,get('priorRegistrationChoice').disabled?'':selectLabel(get('priorRegistrationChoice'))].filter(Boolean).join(' · ');
      rows.append(li);
    }
    form.hidden=true;review.hidden=false;edit.disabled=false;send.disabled=false;send.textContent='Send registration';text(submitError,'');$('[data-submission-status]').textContent='';$('[id=RegistrationReview]').focus();
  });
  edit.addEventListener('click',()=>{if(inFlight||uncertain||finished)return;review.hidden=true;form.hidden=false;snapshot=null;key=null;reviewButton.focus();});
  send.addEventListener('click',async()=>{
    if(inFlight||finished||!snapshot||!key)return;
    inFlight=true;uncertain=true;send.disabled=true;edit.disabled=true;text(submitError,'');$('[data-submission-status]').textContent='Sending your request.';
    try{
      const response=await sendRequest('/v1/intake/registration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...snapshot,idempotencyKey:key,turnstileToken:'b08b2-test-pass:private_registration:127.0.0.1:'+crypto.randomUUID()}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
      const result=await response.json();
      if(!response.ok){
        // Unknown transport outcomes never unlock the submitted snapshot.
        if([400,422].includes(response.status)&&!uncertainBeforeRetry){uncertain=false;edit.disabled=false;fail(submitError,'Review the information and try again.');return;}
        throw Error();
      }
      const r=result.receipt;
      if(!r||r.kind!=='REGISTRATION'||!/^rcpt_[a-f0-9]{32}$/.test(r.receiptId)||r.customerActivationPermitted!==false||r.productionAuthority!==false)throw Error();
      if(r.status==='PROCESSING'){
        uncertainBeforeRetry=true;send.textContent='Check submission again';$('[data-submission-status]').textContent='Your request is pending. Check again using the same submission.';return;
      }
      if(r.status==='NOT_ACCEPTED'){finished=true;send.disabled=true;fail(submitError,'The request was not accepted. Return to support for assistance.');return;}
      if(r.status!=='RECEIVED_FOR_PRIVATE_REVIEW'||r.targetCount!==snapshot.machines.length)throw Error();
      finished=true;review.hidden=true;receipt.hidden=false;$('[data-receipt-id]').textContent=r.receiptId;$('[data-receipt-message]').textContent=r.targetCount+' machine registration'+(r.targetCount===1?' was':'s were')+' received for private review.';$('[id=RegistrationReceipt]').focus();
    }catch{uncertainBeforeRetry=true;send.textContent='Retry same submission';fail(submitError,'We could not confirm receipt. Retry the same submission to avoid creating another request.');}
    finally{inFlight=false;send.disabled=finished;$('[data-submission-status]').textContent=uncertain&&!finished?'The submitted information is retained on this page.':'';}
  });
  let uncertainBeforeRetry=false;
  $('[data-new]').addEventListener('click',()=>{finished=false;uncertain=false;uncertainBeforeRetry=false;snapshot=null;key=null;receipt.hidden=true;form.hidden=false;list.replaceChildren();addMachine(true);});
  add.addEventListener('click',()=>addMachine(true));
  $('[data-catalog-retry]').addEventListener('click',loadCatalog);
  loadCatalog();
})();
