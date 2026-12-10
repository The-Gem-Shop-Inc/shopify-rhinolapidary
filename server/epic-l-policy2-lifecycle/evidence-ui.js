const timeline = {
  STORED:'Original in quarantine', STRUCTURE_REJECTED:'File validation failed', INSPECTION_UNAVAILABLE:'Inspection unavailable',
  INSPECTION_UNCERTAIN:'Inspection inconclusive', INSPECTION_REJECTED:'Inspection rejected this file', ADMITTED:'Admitted by synthetic inspection',
  STORAGE_MISSING:'Storage requires review', RECONCILED:'Stored bytes reconciled',
};
const holdLabels = { OPEN_SUPPORT:'Open case', SERIOUS_SAFETY:'Unresolved safety concern', INVESTIGATION:'Investigation hold',
  LEGAL:'Legal hold', WARRANTY_DISPUTE:'Warranty dispute', PRIVACY_REQUEST:'Pending privacy request', RESTORE_REVIEW:'Restore review',
  DURATION_UNAPPROVED:'Attachment retention awaits approval' };

export function createEvidenceView({$,element,api,action,message}) {
  let retry;
  let generation=0;
  function reset() { retry=undefined; generation++; $('evidence-detail').replaceChildren(); }
  function cases(records) {
    const field=$('evidence-case');
    const saved=field.value;
    field.replaceChildren();
    for (const record of records) {
      const option=element('option',({CLOSED:'Closed support case',OPEN:'Open support case',SAFETY_HOLD:'Serious safety case'})[record.state]);
      option.value=record.reference;
      field.append(option);
    }
    if (Array.from(field.options).some(({value})=>value===saved)) field.value=saved;
  }
  function uploadForm(data,caseRef,replacement,purpose) {
    const form=element('form');
    const caption=element('label',replacement?'Replacement PNG image':'Sample PNG image');
    const file=element('input'); file.type='file'; file.accept='image/png'; file.required=true;
    caption.append(file); form.append(caption);
    const category=element('select'); category.setAttribute('aria-label','Evidence purpose');
    if (!replacement) {
      const categoryLabel=element('label','Evidence purpose'); categoryLabel.append(category); form.append(categoryLabel);
      for (const {id,label} of data.purposes) { const option=element('option',label); option.value=id; category.append(option); }
    }
    const submit=element('button',replacement?'Reserve replacement':'Reserve and store privately'); form.append(submit);
    form.onsubmit=async (event) => {
      event.preventDefault();
      submit.disabled=true;
      const active=generation;
      try {
        const sample=file.files[0];
        if (sample.type!==data.limits.mediaType || sample.size<1 || sample.size>data.limits.bytesPerFile) throw new Error('Choose a PNG image no larger than 2 MiB.');
        const bytes=await sample.arrayBuffer();
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        if (active!==generation) return;
        const digest=Array.from(new Uint8Array(hash),(byte)=>byte.toString(16).padStart(2,'0')).join('');
        const metadata={caseRef,purpose:purpose || category.value,digest,size:sample.size,mediaType:sample.type,replaces:replacement};
        const fingerprint=JSON.stringify(metadata);
        if (retry?.fingerprint!==fingerprint) retry={fingerprint,command:crypto.randomUUID()};
        const reservation=await api('evidence/reserve',{...metadata,command:retry.command});
        if (active!==generation) return;
        const stored=await api('evidence/content?reference=' + encodeURIComponent(reservation.reference),null,sample);
        retry=undefined;
        await refresh(); message(stored.state==='ADMITTED'?'This original was already admitted.':
          'Original stored in quarantine. An inspector must approve it before anyone can open it.');
      } catch (error) { if (!error.stale && active===generation) message(error.message); }
      finally { submit.disabled=false; }
    };
    return form;
  }
  async function refresh() {
    const caseRef=$('evidence-case').value;
    const active=++generation;
    const panel=$('evidence-detail');
    panel.replaceChildren();
    if (!caseRef) return;
    const data=await api('evidence/case?reference=' + encodeURIComponent(caseRef));
    if (active!==generation) return;
    if (data.actions.includes('upload') && $('evidence-case').selectedOptions[0]?.text!=='Closed support case') {
      panel.append(element('p','Pilot limit: one PNG up to 2 MiB. Use generated RGB or RGBA images without embedded metadata.'));
      const samples=element('ul');
      for (const [variant,label] of [['original','Download generated sample'],['replacement','Download generated replacement'],
        ['malformed','Download generated validation-failure sample']]) {
        const item=element('li'); const link=element('a',label); link.href='/api/evidence/sample?variant='+variant;
        item.append(link); samples.append(item);
      }
      panel.append(samples);
      panel.append(uploadForm(data,caseRef,null));
    }
    if (!data.records.length) panel.append(element('p','No evidence on this case.'));
    for (const item of data.records) {
      const box=element('article'); box.className='evidence-card';
      const title=data.purposes.find(({id})=>id===item.purpose)?.label || 'Restricted evidence';
      const history=item.history.map(({kind})=>kind);
      box.append(element('h3',title + (item.revision ? ' · Revision ' + item.revision : '')),
        element('p',item.disposed ? 'Original removed under the synthetic disposition policy.' : item.revision ? 'Admitted original' : item.expired ? 'Reservation expired. Content stays in custody.' :
          history.includes('STORED') ? 'In quarantine. Only admitted originals can be opened.' : 'Waiting for original or custody review.'));
      const restriction=item.preservation.blockers.map((kind)=>holdLabels[kind] || 'Preservation review required');
      if (restriction.length) box.append(element('p','Preservation: ' + restriction.join(' · ')));
      const details=element('details'); details.append(element('summary','Custody and revision history'));
      const events=element('ul');
      for (const entry of item.history) events.append(element('li',(timeline[entry.kind]||'Custody reviewed')+' · '+entry.occurred_at));
      if (!item.history.length) events.append(element('li','No custody events yet.'));
      details.append(events); box.append(details);
      if (item.storageReview) box.append(element('p','Original unavailable. Reconcile storage before downloading.'));
      if (item.revision && !item.disposed && !item.storageReview && data.actions.includes('download')) {
        const download=element('a','Download admitted original');
        download.href='/api/evidence/download?reference='+encodeURIComponent(item.reference); download.download='rhino-evidence.png';
        box.append(download);
      }
      if (!item.revision && !item.expired && history.includes('STORED') && !history.includes('INSPECTION_REJECTED') && data.actions.includes('inspect')) {
        const reason=element('select'); reason.setAttribute('aria-label','Replacement reason');
        for (const [id,label] of [['CORRECTED_CAPTURE','Corrected capture'],['ADDITIONAL_CLARITY','Additional clarity']]) {
          const option=element('option',label); option.value=id; reason.append(option);
        }
        if (item.replaces) box.append(reason);
        box.append(action('Record synthetic inspection and admit',async () => {
          await api('evidence/admit',{reference:item.reference,reason:item.replaces?reason.value:null}); await refresh(); message('Synthetic inspection recorded. Original admitted.');
        }));
      }
      if ((item.storageReview || !history.includes('STORED')) && data.actions.includes('recover')) {
        box.append(action('Reconcile stored original',async () => {
          const result=await api('evidence/reconcile',{reference:item.reference}); await refresh();
          message(result.state==='STORAGE_MISSING'?'Original unavailable. Reservation stays in custody.':'Stored original verified. Inspection is still required.');
        }));
      }
      if (item.revision && !item.disposed && data.actions.includes('replace') &&
          !data.records.some(({replaces,revision})=>replaces===item.reference && revision)) {
        const replace=element('details'); replace.append(element('summary','Reserve a replacement'),uploadForm(data,caseRef,item.reference,item.purpose));
        box.append(replace);
      }
      panel.append(box);
    }
  }
  $('evidence-case').onchange=() => refresh().catch((error)=>{ if (!error.stale) message(error.message); });
  return {reset,cases,refresh};
}
