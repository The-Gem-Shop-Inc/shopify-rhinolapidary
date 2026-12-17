(() => {
 'use strict';
 if(location.hostname!=='127.0.0.1')return;
 const root=document.querySelector('[data-customer-evidence]');if(!root)return;
 const receipt=root.closest('[data-receipt]'),$=s=>root.querySelector(s),target=$('[data-evidence-target]'),purpose=$('[data-evidence-purpose]'),button=$('[data-evidence-send]'),status=$('[data-evidence-status]');
 let id=null,busy=false,submitted=null,options=[];
 const kind=root.dataset.kind;
 const setStatus=m=>{status.textContent=m;};
 function reset(){
  id=receipt.querySelector('[data-receipt-id]').textContent;
  submitted=null;button.disabled=false;button.textContent='Upload selected examples';
  for(const c of root.querySelectorAll('input[type=checkbox]')){c.checked=false;c.disabled=false;}
  target.disabled=false;purpose.disabled=false;target.replaceChildren();purpose.replaceChildren();
  button.disabled=true;target.disabled=true;purpose.disabled=true;options=[];
  const requested=id;
  setStatus('Loading evidence options.');
  void (async()=>{
   try{
    const result=await (await request('/v1/customer-evidence/options',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({receipt:requested})})).json();
    if(id!==requested)return;
    if(!Array.isArray(result.targets)||!result.targets.length)throw Error();
    options=result.targets;
    for(const t of options)target.add(new Option(kind==='registration'?'Machine '+(t.index+1):'This support request',String(t.index)));
    updatePurpose();target.disabled=false;purpose.disabled=false;button.disabled=false;
    setStatus('Optional. Your request has already been received.');
   }catch{if(id===requested)setStatus('Evidence options are unavailable. Your request has already been received.');}
  })();
 }
 function updatePurpose(){
  const labels={PURCHASE:'Purchase evidence',MACHINE_PHOTO:'Machine photographs',CORRESPONDENCE:'Supporting correspondence',CARRIER:'Shipping evidence',WARRANTY:'Warranty evidence',SAFETY:'Safety concern'};
  purpose.replaceChildren();
  for(const p of options.find(t=>t.index===Number(target.value))?.purposes??[])purpose.add(new Option(labels[p],p));
 }
 target.addEventListener('change',updatePurpose);
 new MutationObserver(()=>{if(!receipt.hidden&&receipt.querySelector('[data-receipt-id]').textContent!==id)reset();}).observe(receipt,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true,characterData:true});
 async function request(path,options){
  const r=await fetch(path,{...options,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('unavailable');return r;
 }
 button.addEventListener('click',async()=>{
  if(busy||!id)return;
  const chosen=[...root.querySelectorAll('input[type=checkbox]:checked')].map(c=>c.value);
  if(!submitted&&!chosen.length){setStatus('Select at least one example, or continue without attachments.');return;}
  if(!submitted)submitted={receipt:id,targetIndex:Number(target.value),purpose:purpose.value,samples:chosen};
  busy=true;button.disabled=true;target.disabled=true;purpose.disabled=true;for(const c of root.querySelectorAll('input[type=checkbox]'))c.disabled=true;
  try{
   setStatus('Reserving private storage for your selected examples.');
   const reservation=await (await request('/v1/customer-evidence/reserve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(submitted)})).json();
   if(!/^b11f4_[a-f0-9-]{36}$/.test(reservation.group)||reservation.slots!==submitted.samples.length)throw Error('reservation');
   for(const [slot,sample] of submitted.samples.entries()){
    setStatus('Uploading example '+(slot+1)+' of '+reservation.slots+'.');
    const bytes=await (await request('/v1/customer-evidence/sample/'+sample)).arrayBuffer();
    const result=await (await request('/v1/customer-evidence/upload/'+reservation.group+'/'+slot,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:bytes})).json();
    if(result.state!=='QUARANTINED'||result.admission!==false)throw Error('custody');
   }
   setStatus('Examples received in private quarantine. They have not been inspected or accepted as evidence.');
   button.textContent='Examples received';
  }catch{setStatus('Upload could not be confirmed. Retry the same selection. Your original request remains received.');button.textContent='Retry same examples';button.disabled=false;}
  finally{busy=false;}
 });
})();