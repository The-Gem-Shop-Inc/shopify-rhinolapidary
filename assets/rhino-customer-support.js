(async () => {
  'use strict';
  // SF05 uses the original loopback-only fixture. All other origins require the gated client.
  const sendRequest = location.hostname === '127.0.0.1'
    ? window.fetch.bind(window)
    : typeof rhinoCustomerGateway !== 'undefined' && await rhinoCustomerGateway;
  if (!sendRequest) return;
  const root=document.querySelector('[data-support-preview]');
  if(!root)return;
  const $=s=>root.querySelector(s),form=$('[data-support-form]'),review=$('[data-confirmation]'),receipt=$('[data-receipt]'),machine=form.elements.machineKey,category=form.elements.category;
  const send=$('[data-send]'),edit=$('[data-edit]'),reviewButton=$('[data-review]'),error=$('[data-submission-error]'),status=$('[data-submission-status]');
  const text=(node,value)=>{node.textContent=value;node.hidden=!value;};
  const fail=(node,value)=>{text(node,value);node.focus();};
  let snapshot=null,key=null,uncertain=false,busy=false,done=false;
  const safety=()=>form.elements.safetyConcern.value;
  const warning=answer=>answer==='YES'||answer==='UNSURE';
  form.addEventListener('change',()=>{$('[data-safety-warning]').hidden=!warning(safety());});
  async function catalog(){
    const retry=$('[data-catalog-retry]');retry.hidden=true;machine.disabled=true;reviewButton.disabled=true;$('[data-catalog-status]').textContent='Loading machine choices.';
    try{
      const response=await sendRequest('/v1/catalog',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!Array.isArray(data.machines)||!data.machines.length||data.machines.some(m=>typeof m.title!=='string'||typeof m.machineKey!=='string')||new Set(data.machines.map(m=>m.machineKey)).size!==data.machines.length)throw Error();
      machine.replaceChildren(new Option('Not sure or not applicable',''));for(const item of data.machines)machine.add(new Option(item.title,item.machineKey));
      machine.disabled=false;$('[data-catalog-status]').textContent='Select a model if you know it.';
    }catch{$('[data-catalog-status]').textContent='Machine choices are unavailable. You can continue without identifying the machine.';retry.hidden=false;}
    finally{reviewButton.disabled=false;}
  }
  $('[data-catalog-retry]').addEventListener('click',catalog);
  form.addEventListener('submit',event=>{
    event.preventDefault();if(busy||uncertain||done||!form.reportValidity())return;
    const answer=safety();
    if(!['YES','NO','UNSURE'].includes(answer))return fail($('[data-form-error]'),'Choose a safety answer.');
    snapshot={schemaVersion:'1.0.0',kind:'SUPPORT',contact:{email:'synthetic@example.invalid'},category:category.value,summary:form.elements.summary.value,safetyConcern:answer,...(machine.value&&!machine.disabled?{machineKey:machine.value}:{})};
    key='browser-'+crypto.randomUUID();
    const list=$('[data-review-list]');list.replaceChildren();
    const values=[['Topic',root.dataset.kind==='warranty'?'Warranty assistance':category.selectedOptions[0]?.textContent],['Machine',machine.value?machine.selectedOptions[0]?.textContent:'Not sure or not applicable'],['Description',snapshot.summary],['Safety concern',{YES:'Yes',NO:'No',UNSURE:'Not sure'}[answer]]];
    for(const [label,value] of values){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;list.append(dt,dd);}
    $('[data-review-warning]').hidden=!warning(answer);form.hidden=true;review.hidden=false;send.disabled=false;edit.disabled=false;send.textContent='Send request';text(error,'');status.textContent='';$('#SupportReview').focus();
  });
  edit.addEventListener('click',()=>{if(busy||uncertain||done)return;review.hidden=true;form.hidden=false;snapshot=null;key=null;reviewButton.focus();});
  send.addEventListener('click',async()=>{
    if(busy||done||!snapshot||!key)return;
    const previouslyUncertain=uncertain;busy=true;uncertain=true;send.disabled=true;edit.disabled=true;text(error,'');status.textContent='Sending your request.';
    try{
      const response=await sendRequest('/v1/intake/support',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...snapshot,idempotencyKey:key,turnstileToken:'b08b2-test-pass:private_support:127.0.0.1:'+crypto.randomUUID()}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
      const result=await response.json();
      if(!response.ok){
        if([400,422].includes(response.status)&&!previouslyUncertain){uncertain=false;edit.disabled=false;status.textContent='';fail(error,'Review your information before trying again.');return;}
        throw Error();
      }
      const r=result.receipt;
      if(!r||r.kind!=='SUPPORT'||!/^rcpt_[a-f0-9]{32}$/.test(r.receiptId)||r.customerActivationPermitted!==false||r.productionAuthority!==false)throw Error();
      if(r.status==='PROCESSING'){send.textContent='Check submission again';status.textContent='Your request is pending. Check again using the same submission.';return;}
      if(r.status==='NOT_ACCEPTED'){done=true;status.textContent='';fail(error,'The request was not accepted. Return to support for assistance.');return;}
      if(r.status!=='RECEIVED_FOR_PRIVATE_REVIEW'||r.targetCount!==1)throw Error();
      done=true;review.hidden=true;receipt.hidden=false;$('[data-receipt-id]').textContent=r.receiptId;
      $('[data-receipt-message]').textContent=snapshot.safetyConcern==='YES'?'Your reported safety concern was recorded for private review.':snapshot.safetyConcern==='UNSURE'?'Your uncertain safety concern was recorded for private review.':'Your request was recorded for private review.';
      $('[data-receipt-warning]').hidden=!warning(snapshot.safetyConcern);$('#SupportReceipt').focus();
    }catch{send.textContent='Retry same submission';status.textContent='The submitted information is retained on this page.';fail(error,'We could not confirm receipt. Retry the same submission to avoid creating another request.');}
    finally{busy=false;send.disabled=done;}
  });
  catalog();
})();
