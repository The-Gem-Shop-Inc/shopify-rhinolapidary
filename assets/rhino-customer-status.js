(async () => {
 'use strict';
  // SF05 uses the original loopback-only fixture. All other origins require the gated client.
  const sendRequest = location.hostname === '127.0.0.1'
    ? window.fetch.bind(window)
    : typeof rhinoCustomerGateway !== 'undefined' && await rhinoCustomerGateway;
  if (!sendRequest) return;
 const root=document.querySelector('[data-customer-status]');if(!root)return;
 const copy=root.dataset;
 const $=s=>root.querySelector(s),form=$('[data-status-form]'),verifyForm=$('[data-status-verify-form]'),message=$('[data-status-message]'),result=$('[data-status-result]'),input=form.elements.receipt,code=verifyForm.elements.code,begin=$('[data-status-begin]');
 let challenge=null,busy=false;
 function reset(){result.hidden=true;$('[data-status-summary]').textContent='';$('[data-status-reference]').textContent='';}
 function setBusy(value){busy=value;for(const b of root.querySelectorAll('button'))b.disabled=value;input.disabled=value;code.disabled=value;}
 async function post(action,value){
  const r=await sendRequest('/v1/customer-status/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('unavailable');return r.json();
 }
 function show(receipt){
  const text={RECEIVED_FOR_PRIVATE_REVIEW:copy.received,NOT_ACCEPTED:copy.rejected,PROCESSING:copy.processing}[receipt?.status];
  if(!text||receipt.receiptId!==input.value.trim())throw Error('unavailable');
  $('[data-status-summary]').textContent=text;
  $('[data-status-reference]').textContent='Reference: '+receipt.receiptId;
  result.hidden=false;message.textContent=copy.success;
 }
 async function run(work){if(busy)return;setBusy(true);reset();try{await work();}catch{message.textContent=copy.failure;}finally{
   setBusy(false);
   if(!result.hidden)$('#StatusResultHeading').focus();
   else if(!verifyForm.hidden)code.focus();
   else input.focus();
  }}
 input.addEventListener('input',()=>{challenge=null;verifyForm.hidden=true;code.value='';reset();message.textContent='';});
 form.addEventListener('submit',e=>{e.preventDefault();void run(async()=>{message.textContent=copy.checking;show((await post('read',{receipt:input.value.trim()})).receipt);});});
 begin.addEventListener('click',()=>{if(!form.reportValidity())return;void run(async()=>{challenge=null;verifyForm.hidden=true;code.value='';const response=await post('begin',{receipt:input.value.trim()});challenge=response.challenge;verifyForm.hidden=false;message.textContent=copy.challenge;});});
 verifyForm.addEventListener('submit',e=>{e.preventDefault();if(!challenge)return;void run(async()=>{const value=code.value;code.value='';const response=await post('verify',{challenge,code:value});challenge=null;verifyForm.hidden=true;show(response.receipt);});});
 window.addEventListener('pagehide',()=>{challenge=null;input.value=code.value='';reset();});
 form.hidden=false;
})();
