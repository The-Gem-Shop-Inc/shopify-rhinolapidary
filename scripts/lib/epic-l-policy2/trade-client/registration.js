rhinoIntake('registration', ($, form, text, fail) => {
  const list = $('[data-machine-list]'), add = $('[data-add-machine]'), error = $('[data-registration-error]');
  let catalog = [], maximum = 0;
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
  function entriesData(){
    return entries().map(entry=>{
      const get=n=>entry.querySelector('[name='+n+']'),v=n=>get(n).value;
      return {machineKey:v('machineKey'),registrationPath:v('registrationPath'),purchaseEvidenceChoice:v('purchaseEvidenceChoice'),priorRegistrationChoice:get('priorRegistrationChoice').disabled?'NOT_APPLICABLE':v('priorRegistrationChoice'),firstUseState:v('firstUseState'),...(v('firstUseState')==='DECLARED_DATE'?{firstUseDate:v('firstUseDate')}:{})};
    });
  }
  add.addEventListener('click', () => addMachine(true));
  return {
    control: add,
    populate(machines, max) {
      catalog = machines;
      maximum = max;
      list.replaceChildren();
      addMachine();
    },
    capture() {
      text(error, '');
      const machines = entriesData();
      if (machines.some(m => !catalog.some(c => c.machineKey === m.machineKey))) {
        return fail(error, 'Select a listed machine for each entry.');
      }
      const rows=$('[data-review-list]');rows.replaceChildren();
      for(const entry of entries()){
        const li=document.createElement('li'),get=n=>entry.querySelector('[name='+n+']');
        li.textContent=[selectLabel(get('machineKey')),selectLabel(get('registrationPath')),selectLabel(get('purchaseEvidenceChoice')),selectLabel(get('firstUseState')),get('firstUseDate').disabled?'':get('firstUseDate').value,get('priorRegistrationChoice').disabled?'':selectLabel(get('priorRegistrationChoice'))].filter(Boolean).join(' · ');
        rows.append(li);
      }
      return {machines};
    },
    message({machines}) {
      return machines.length + ' machine registration' + (machines.length === 1 ? ' was' : 's were') + ' received for private review.';
    },
    restart() {
      list.replaceChildren();
      addMachine(true);
    }
  };
});
