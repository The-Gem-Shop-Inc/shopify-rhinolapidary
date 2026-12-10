const purposes={
  portability:'Customer portability',case:'Internal case review',archive:'Restricted administrative archive',
  backup:'Disaster recovery backup',restore:'Isolated restoration',disposition:'Synthetic evidence disposition',
  identity_restriction:'Synthetic identity restriction',payload_restriction:'Synthetic payload restriction',
};
const stages={
  PREPARED:'Awaiting independent approval',APPROVED:'Independently approved',CREATED:'Encrypted archive saved',
  RESTORED:'Candidate awaits independent validation',VALIDATED:'Verified isolated recovery candidate',
  REMOVAL_AUTHORIZED:'Removal authorized',REMOVAL_ATTEMPTED:'Storage removal started',
  REMOVAL_UNCERTAIN:'Removal needs reconciliation',ABSENCE_VERIFIED:'Original absence verified',
  DISPOSITION_COMPLETED:'Synthetic disposition completed',REMOVAL_CANCELLED:'Original retained after custody review',
  RESTRICTION_RECORDED:'Subsequent recovery restriction recorded',
};
const classes={case:'Support cases',registration:'Registrations',resource:'Resource records',receipt:'Submission receipts',
  contact:'Private contact records',narrative:'Submitted descriptions',event:'Case events',notification:'Notification history',
  attachment:'Evidence files',safety_warranty:'Safety and warranty records',provider_evidence:'Delivery evidence',
  staff_audit:'Restricted staff audit',staff_identity:'Restricted staff history',privacy_audit:'Restricted privacy history',configuration:'Restricted configuration'};

export function createArchiveView({$,element,api,action,message}) {
  let generation=0;
  let selectedPurpose;
  let selectedScope;
  const pending=new Map();
  function reset(){generation++;selectedPurpose=undefined;selectedScope=undefined;pending.clear();}
  async function post(route,body,text) {
    if (route==='restore') $('status').textContent='Restoring the verified data into a fresh isolated workspace.';
    if (route==='validate') $('status').textContent='Checking the recovery candidate against the archive and current restrictions.';
    await api('archive/'+route,body);
    await refresh();
    message(text);
  }
  async function request(purpose,scope) {
    const key=purpose+'|'+scope;
    if (!pending.has(key)) pending.set(key,crypto.randomUUID());
    await post('prepare',{purpose,scope,command:pending.get(key)},'Request saved for independent approval.');
    pending.delete(key);
  }
  async function showPlan(target,purpose,scope,active) {
    const summary=await api('archive/plan?purpose='+encodeURIComponent(purpose)+'&scope='+encodeURIComponent(scope));
    if (generation!==active) return;
    const list=element('ul');
    for (const line of summary.classes) list.append(element('li',(classes[line.id]||'Other governed records')+' · '+line.count));
    target.replaceChildren(element('h4','Disclosure scope'),element('p',purposes[purpose]),
      element('p',summary.objectDependencies+' evidence dependencies'+(summary.quarantined?' · '+summary.quarantined+' quarantined or incomplete':'')),list);
  }
  function card(job,active) {
    const panel=element('article');
    panel.className='evidence-card';
    const blocked=job.history.some(({action})=>action==='REMOVAL_ATTEMPTED'||action==='REMOVAL_UNCERTAIN');
    const events=new Map(job.history.map((entry)=>[entry.action,entry]));
    panel.append(element('h3',purposes[job.purpose]),element('p',stages[job.history.at(-1)?.action]||'Review in progress'));
    const details=element('details');
    details.append(element('summary','Review history'));
    const history=element('ol');
    for (const entry of job.history) history.append(element('li',stages[entry.action]||'Review recorded'));
    details.append(history);
    panel.append(details);
    const approved=events.has('APPROVED');
    const restore=job.purpose==='restore';
    const removal=job.purpose==='disposition';
    const isExport=['case','backup','archive','portability'].includes(job.purpose);
    if (isExport) {
      const output=element('div');
      panel.append(action('Review disclosure and dependencies',()=>showPlan(output,job.purpose,job.scope,active)),output);
    }
    if (!approved&&!job.own&&job.actions.includes(restore?'RESTORE_APPROVE':removal?'DISPOSITION_APPROVE':'APPROVE')) {
      panel.append(action(removal?'Approve synthetic disposition':restore?'Approve isolated restore':'Approve archive request',
        ()=>post('approve',{reference:job.reference},'Independent approval recorded.')));
    }
    if (approved&&isExport&&!events.has('CREATED')&&job.own&&job.actions.includes('CREATE')) {
      panel.append(action('Create encrypted archive',()=>post('create',{reference:job.reference},'Encrypted archive saved to restricted custody.')));
    }
    const archive=events.get('CREATED')?.details;
    if (archive) {
      panel.append(element('p',archive.records+' records · '+archive.objects+' evidence dependencies · '+archive.bytes+' encrypted bytes'));
      if (!archive.complete) panel.append(element('p','Incomplete preservation archive. Resolve missing or uncertain custody before recovery.'));
      if (job.actions.includes('CUSTODY')) {
        panel.append(action('Verify ciphertext and scope',async ()=>{
          const verified=await api('archive/verify',{reference:job.reference});
          message('Archive verified. '+verified.records+' records and '+verified.objects+' evidence dependencies.');
        }));
        const download=element('a','Download encrypted archive');download.className='archive-download';
        download.href='/api/archive/ciphertext?reference='+encodeURIComponent(job.reference);
        download.download='rhino-synthetic-archive.rha';panel.append(download);
      }
      if (archive.complete&&job.actions.includes('REQUEST_RESTORE')) {
        panel.append(action('Request isolated restoration',()=>request('restore',job.reference)));
      }
    }
    if (restore&&approved&&job.own&&!events.has('RESTORED')&&job.actions.includes('RESTORE')) {
      panel.append(action('Restore to a fresh isolated workspace',()=>post('restore',{reference:job.reference},'Restore verified. Independent validation is required.')));
    }
    const recovery=events.get('RESTORED')?.details;
    if (recovery) {
      panel.append(element('p',recovery.records+' records · '+recovery.restoredObjects+' restored originals · '+recovery.quarantined+' held in quarantine'));
      panel.append(element('p','Subsequent restrictions applied · '+recovery.applied.disposed+' dispositions · '+recovery.applied.revocations+
        ' staff revocations · '+recovery.applied.laterHolds+' additional holds'));
      panel.append(element('p','Customer intake, staff sessions, and external delivery are disabled on this candidate.'));
      if (!job.own&&!events.has('VALIDATED')&&job.actions.includes('VALIDATE')) {
        panel.append(action('Record verified recovery candidate',()=>post('validate',{reference:job.reference},'Independent recovery validation recorded.')));
      }
    }
    if (removal&&approved&&!events.has('DISPOSITION_COMPLETED')&&!events.has('REMOVAL_CANCELLED')&&
      job.actions.includes(blocked?'RECONCILE':'EXECUTE')) {
      const form=element('form');
      const confirm=element('input');confirm.type='checkbox';confirm.required=true;
      const label=element('label',blocked?'Confirm recovery review of the original.':'Confirm irreversible removal of this disposable synthetic original.');
      label.prepend(confirm);form.append(label);
      const submit=element('button',blocked?'Reconcile removal':'Remove synthetic original');
      form.append(submit);
      form.onsubmit=async (event)=>{
        event.preventDefault();submit.disabled=true;
        try {
          const result=await api('archive/'+(blocked?'reconcile':'disposition'),{reference:job.reference,confirm:confirm.checked});
          await refresh();
          message(result.state==='REMOVAL_CANCELLED'?'Original retained and the attempt was closed.':'Object absence verified. Synthetic disposition recorded.');
        } catch(error){if(!error.stale) message(error.message);}
        finally {submit.disabled=false;}
      };
      panel.append(form);
    }
    return panel;
  }
  async function refresh() {
    const active=++generation;
    const result=await api('archive/work');
    if (active!==generation) return;
    const panel=$('archive-detail');
    panel.replaceChildren();
    const available=Object.keys(result.choices).filter((name)=>result.choices[name].length);
    if (available.length) {
      const form=element('form');
      const purpose=element('select');purpose.id='archive-purpose';
      const scope=element('select');scope.id='archive-scope';
      const label=element('label','Review purpose');label.htmlFor=purpose.id;
      const record=element('label','Authorized scope');record.htmlFor=scope.id;
      const preview=element('div');
      const inspect=action('Preview export scope',()=>showPlan(preview,purpose.value,scope.value,active));
      const submit=element('button','Request independent approval');
      function populate() {
        scope.replaceChildren();preview.replaceChildren();
        for (const [index,option] of result.choices[purpose.value].entries()) {
          const text=option.state==='SAFETY_HOLD'?'Safety hold evidence':option.state==='CLOSED'?
            (purpose.value==='disposition'?'Disposable closed-case evidence':'Closed support case '+(index+1)):
            option.kind==='REGISTRATION'?'Verified registration request':option.kind==='SUPPORT'?'Verified support request':
            purpose.value==='case'?'Open support case '+(index+1):'Dedicated B11C workspace';
          const item=element('option',text);item.value=option.reference;scope.append(item);
        }
        if (result.choices[purpose.value].some(({reference})=>reference===selectedScope)) scope.value=selectedScope;
        inspect.hidden=purpose.value==='disposition';
      }
      for (const item of available) {const option=element('option',purposes[item]);option.value=item;purpose.append(option);}
      if (available.includes(selectedPurpose)) purpose.value=selectedPurpose;
      purpose.onchange=()=>{ selectedPurpose=purpose.value;selectedScope=undefined;populate(); };
      scope.onchange=()=>{selectedScope=scope.value;preview.replaceChildren();};
      populate();
      form.append(label,purpose,record,scope,inspect,submit);
      form.onsubmit=async (event)=>{
        event.preventDefault();submit.disabled=true;
        try { await request(purpose.value,scope.value); }
        catch(error){if(!error.stale) message(error.message);}
        finally {submit.disabled=false;}
      };
      panel.append(element('h3','Prepare an export or disposition'),form,preview);
    }
    panel.append(element('h3','Authorized archive and recovery queue'));
    if (!result.jobs.length) panel.append(element('p','No archive or recovery requests are visible to this identity.'));
    for (const job of result.jobs) panel.append(card(job,active));
  }
  return {refresh,reset};
}
