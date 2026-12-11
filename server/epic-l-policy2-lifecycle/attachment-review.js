const $=id=>document.getElementById(id);
const states={RESERVED:'Reserved · awaiting original',QUARANTINED:'Original in quarantine',CANDIDATE:'Inspection recorded · reconcile preview',AWAITING_REVIEW:'Awaiting independent review',APPROVED_SYNTHETIC:'Synthetic preview approved',REJECTED:'Rejected · preserve original',UNAVAILABLE:'Scanner unavailable · retry when ready',UNCERTAIN:'Inspection uncertain · review before retry',UNSUPPORTED:'Unsupported document · preserve original',OUTCOME_UNCERTAIN:'Interrupted inspection · custody review required'};
const types={'image/jpeg':'JPEG photo','image/png':'PNG image','application/pdf':'PDF document'};
let busy=false,previewUrl=null,returnFocus=null;
const status=text=>{$('status').textContent=text;};
function clearPreview(restore=false){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('preview').removeAttribute('src');$('preview-panel').hidden=true;if(restore&&returnFocus?.isConnected)returnFocus.focus();returnFocus=null;}
async function api(path,body){
 const r=await fetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok){let e;try{e=await r.json();}catch{}throw Error(e?.code==='EVIDENCE_ACCESS_DENIED'?'You do not have access to this action.':e?.code==='WORKSPACE_BUSY'?'Another operation is running. Refresh and try again.':'Action blocked. Refresh the record and review its permissions or custody state.');}
 return r;
}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function action(parent,label,work,secondary=false){const b=el('button',label,secondary?'secondary':undefined);b.type='button';b.addEventListener('click',()=>execute(work));parent.append(b);return b;}
async function execute(work){if(busy)return;busy=true;document.querySelectorAll('button,select').forEach(n=>n.disabled=true);try{await work();}catch(e){clearPreview();$('queue').replaceChildren();status(e.message);}finally{busy=false;document.querySelectorAll('button,select').forEach(n=>n.disabled=false);}}
async function showPreview(g,f,candidate,trigger){
 clearPreview();const r=await api('/api/'+(candidate?'candidate':'preview')+'?group='+encodeURIComponent(g.reference)+'&slot='+f.slot);
 previewUrl=URL.createObjectURL(await r.blob());$('preview').src=previewUrl;$('preview-description').textContent=types[f.mediaType]+(f.mediaType==='application/pdf'?' · First page only':' · Pixels only')+' · Synthetic review, not admission';
 $('preview-panel').hidden=false;returnFocus=trigger;$('preview-title').focus();status('Preview retrieved with current permission.');
}
async function refresh(){
 const cases=await (await api('/api/queue')).json();const root=$('queue');root.replaceChildren();
 if(!cases.length){root.append(el('p','No cases are available for this identity.'));return;}
 for(const c of cases){
  const card=el('article');card.append(el('h3',c.state==='SAFETY_HOLD'?'Serious safety case':c.state==='CLOSED'?'Closed case':'Support case'),el('small',c.reference,'reference'));
  card.append(el('p',c.groups.length+' attachment groups · Preserve all originals'));
  if(c.upload)action(card,'Generate sample attachments',async()=>{clearPreview();await api('/api/sample',{caseRef:c.reference});await refresh();status('Generated originals stored in quarantine.');});
  for(const g of c.groups){
   const group=el('section',undefined,'group');group.append(el('h4','Technical attachments'),el('small',g.created+' · '+g.reference,'reference'));
   const files=el('div',undefined,'files');
   for(const f of g.files){
    const tile=el('div',undefined,'file');tile.append(el('strong',types[f.mediaType]),el('p',states[f.state]??f.state),el('small',f.size.toLocaleString()+' bytes'));
    if(f.inspection){tile.append(el('p',f.inspection.engine?'ClamAV '+f.inspection.engine+' · database '+f.inspection.databaseRevision:'No verified engine result'));if(f.inspection.previewPage)tile.append(el('small','Preview: first page only'));}
    const actions=el('div',undefined,'actions');
    const command=async(path,extra)=>{clearPreview();await api(path,{group:g.reference,slot:f.slot,...extra});await refresh();status('Attachment record refreshed. Originals remain preserved.');};
    if(f.actions.inspect)action(actions,'Inspect attachment',()=>command('/api/inspect',{}));
    if(f.actions.candidate){let b;b=action(actions,'View candidate',()=>showPreview(g,f,true,b),true);}
    if(f.actions.decide){action(actions,'Approve synthetic preview',()=>command('/api/decide',{decision:'APPROVED_SYNTHETIC'}));action(actions,'Reject preview',()=>command('/api/decide',{decision:'REJECTED'}),true);}
    if(f.actions.preview){let b;b=action(actions,'View approved preview',()=>showPreview(g,f,false,b),true);}
    tile.append(actions);files.append(tile);
   }group.append(files);card.append(group);
  }root.append(card);
 }
}
$('identity').addEventListener('submit',e=>{e.preventDefault();const role=$('role').value;clearPreview();$('queue').replaceChildren();execute(async()=>{await api('/api/session',{role});await refresh();status('Synthetic identity switched.');});});
$('close-preview').addEventListener('click',()=>clearPreview(true));
$('refresh').addEventListener('click',()=>execute(async()=>{clearPreview();await refresh();status('Cases refreshed.');}));
(async()=>{try{const session=await (await api('/api/session')).json();$('role').value=session.role;await refresh();status('Synthetic session restored.');}catch{}})();
