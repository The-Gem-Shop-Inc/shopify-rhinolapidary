(async () => {
 'use strict';
  // SF05 uses the original loopback-only fixture. All other origins require the gated client.
  const sendRequest = location.hostname === '127.0.0.1'
    ? window.fetch.bind(window)
    : typeof rhinoCustomerGateway !== 'undefined' && await rhinoCustomerGateway;
  if (!sendRequest) return;
 const root=document.querySelector('[data-customer-evidence]');if(!root)return;
 const copy=root.dataset;
 const receipt=root.closest('[data-receipt]'),$=s=>root.querySelector(s),target=$('[data-evidence-target]'),purpose=$('[data-evidence-purpose]'),button=$('[data-evidence-send]'),status=$('[data-evidence-status]');
 let id=null,busy=false,submitted=null,options=[];
 const kind=copy.kind, restart=receipt.querySelector('[data-new]');
 const setStatus=m=>{status.textContent=m;};
 function reset(){
  id=receipt.querySelector('[data-receipt-id]').textContent;
  submitted=null;button.textContent=copy.upload;
  for(const c of root.querySelectorAll('input[type=checkbox]')){c.checked=false;c.disabled=false;}
  target.replaceChildren();purpose.replaceChildren();
  button.disabled=true;target.disabled=true;purpose.disabled=true;options=[];
  const requested=id;
  setStatus(copy.loading);
  void (async()=>{
   try{
    const result=await (await request('/v1/customer-evidence/options',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({receipt:requested})})).json();
    if(id!==requested)return;
    if(!Array.isArray(result.targets)||!result.targets.length)throw Error();
    options=result.targets;
    for(const t of options)target.add(new Option(kind==='registration'?'Machine '+(t.index+1):copy.support,String(t.index)));
    updatePurpose();target.disabled=false;purpose.disabled=false;button.disabled=false;
    setStatus(copy.ready);
   }catch{if(id===requested)setStatus(copy.unavailable);}
  })();
 }
 function updatePurpose(){
  const labels={PURCHASE:copy.purchase,MACHINE_PHOTO:copy.photo,CORRESPONDENCE:copy.correspondence,CARRIER:copy.carrier,WARRANTY:copy.warranty,SAFETY:copy.safety};
  purpose.replaceChildren();
  for(const p of options.find(t=>t.index===Number(target.value))?.purposes??[])purpose.add(new Option(labels[p],p));
 }
 target.addEventListener('change',updatePurpose);
 new MutationObserver(()=>{if(!receipt.hidden&&receipt.querySelector('[data-receipt-id]').textContent!==id)reset();}).observe(receipt,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true,characterData:true});
 async function request(path,options){
  const r=await sendRequest(path,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('unavailable');return r;
 }
 button.addEventListener('click',async()=>{
  if(busy||!id)return;
  const chosen=[...root.querySelectorAll('input[type=checkbox]:checked')].map(c=>c.value);
  if(!submitted&&!chosen.length){setStatus(copy.empty);return;}
  if(!submitted)submitted={receipt:id,targetIndex:Number(target.value),purpose:purpose.value,samples:chosen};
  if(restart)restart.disabled=true;
  busy=true;button.disabled=true;target.disabled=true;purpose.disabled=true;for(const c of root.querySelectorAll('input[type=checkbox]'))c.disabled=true;
  try{
   setStatus(copy.reserving);
   const reservation=await (await request('/v1/customer-evidence/reserve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(submitted)})).json();
   if(!/^b11f4_[a-f0-9-]{36}$/.test(reservation.group)||reservation.slots!==submitted.samples.length)throw Error('reservation');
   for(const [slot,sample] of submitted.samples.entries()){
    setStatus('Uploading example '+(slot+1)+' of '+reservation.slots+'.');
    const bytes=await (await request('/v1/customer-evidence/sample/'+sample)).arrayBuffer();
    const result=await (await request('/v1/customer-evidence/upload/'+reservation.group+'/'+slot,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:bytes})).json();
    if(result.state!=='QUARANTINED'||result.admission!==false)throw Error('custody');
   }
   setStatus(copy.success);
   button.textContent=copy.received;
  }catch{setStatus(copy.failure);button.textContent=copy.retry;button.disabled=false;}
  finally{busy=false;if(restart)restart.disabled=false;}
 });
})();