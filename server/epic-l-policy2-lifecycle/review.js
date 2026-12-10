import { createEvidenceView } from './evidence-ui.js';
import { createArchiveView } from './archive-ui.js';

const $ = (id) => document.getElementById(id);
const status = $('status');
let view = 'preservation';
let epoch = 0;
let cases = [];
let requests = [];
let selected;
let pendingCreate;
const protection = { OPEN_SUPPORT:'Automatic open case preservation', SERIOUS_SAFETY:'Unresolved safety case', LEGAL:'Legal preservation',
  INVESTIGATION:'Investigation hold', WARRANTY_DISPUTE:'Warranty dispute', PRIVACY_REQUEST:'Pending privacy request', RESTORE_REVIEW:'Backup or restore review',
  CLOCK_NOT_STARTED:'The qualifying event has not occurred', DURATION_UNAPPROVED:'Retention duration awaits approval',
  INCOMPLETE_OR_INCONSISTENT_RECORD:'Record dates need review' };
const names = { CLOSED:'Closed support case', OPEN:'Open support case', SAFETY_HOLD:'Serious safety case' };
const statuses = { eligible_for_review:'Eligible for review', preserved:'Preserved', waiting:'Retention clock pending', blocked:'Policy or record review needed' };
const stages = { CREATED:'Request received', VERIFIED:'Identity verified', AUTHORIZED:'Scope authorized', DISCOVERED:'Records located',
  ASSESSED:'Awaiting independent approval', APPROVED:'Independently approved', READY:'Ready for dry-run outcome', RECORDED:'Dry-run outcome recorded', REJECTED:'Review declined' };
const labels = { VERIFIED:'Verify synthetic identity', AUTHORIZED:'Review authorization', DISCOVERED:'Discover records',
  ASSESSED:'Evaluate holds', APPROVED:'Approve review', REJECTED:'Reject review', READY:'Check execution eligibility', RECORDED:'Record dry-run outcome' };
const categories = { access:'Access', export:'Export', correction:'Correction', deletion:'Deletion review' };
const types = { receipt:'Receipts', case:'Support cases', contact:'Private contact records', narrative:'Submissions', registration:'Registrations',
  event:'Activity records', notification:'Notifications', safety_warranty:'Safety and warranty records', attachment:'Evidence export dependencies' };
const date = (value) => new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'medium',timeZone:'UTC'}).format(new Date(value)) + ' UTC';
const complete = (state) => ['RECORDED','REJECTED'].includes(state);

function element(tag, value) { const node = document.createElement(tag); if (value !== undefined) node.textContent = value; return node; }
function message(value) { status.textContent = value; status.focus(); }
function clear() {
  cases=[]; requests=[]; selected=undefined;
  for (const id of ['cases','queue','request','request-case','evidence-case','evidence-detail','archive-detail','case-summary','request-summary']) $(id).replaceChildren();
  for (const id of ['views','preservation-panel','requests-panel','evidence-panel','archives-panel','request-create']) $(id).hidden=true;
}

async function api(path, data, file) {
  const generation = epoch;
  let response;
  try {
    response = await fetch('/api/' + path, file ? {method:'PUT',body:file,headers:{'Content-Type':file.type}} :
      data ? {method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}} : {});
  } catch {
    throw new Error('Connection interrupted. Refresh the review before repeating an action. For a request creation retry, keep the same selection.');
  }
  if (generation !== epoch) throw Object.assign(new Error(),{stale:true});
  const result = await response.json();
  if (response.status === 403 && result.code === 'LIFECYCLE_ACCESS_DENIED') { epoch++; clear(); }
  if (response.status === 403 && result.code === 'EVIDENCE_ACCESS_DENIED') $('evidence-detail').replaceChildren();
  if (response.status === 403 && result.code === 'ARCHIVE_ACCESS_DENIED') $('archive-detail').replaceChildren();
  if (!response.ok) throw new Error(result.message);
  return result;
}
function action(label, fn) {
  const button = element('button',label);
  button.type = 'button';
  button.onclick = async () => {
    button.disabled = true;
    try { await fn(); }
    catch (error) { if (!error.stale) message(error.message); }
    finally { button.disabled = false; }
  };
  return button;
}
const evidence = createEvidenceView({$,element,api,action,message});
const archives = createArchiveView({$,element,api,action,message});

function navigate(newView) {
  view=newView;
  for (const panel of ['preservation','requests','evidence','archives']) $(panel + '-panel').hidden = panel!==view;
  for (const button of $('views').querySelectorAll('button')) {
    if (button.dataset.view===view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  if (view==='evidence') evidence.refresh().catch((error)=>{if(!error.stale) message(error.message);});
  if (view==='archives') archives.refresh().catch((error)=>{if(!error.stale) message(error.message);});
}
function showCases() {
  const current = $('request-case').value;
  $('cases').replaceChildren();
  $('request-case').replaceChildren();
  const kept=cases.filter(({status})=>status==='preserved').length;
  const eligible=cases.filter(({status})=>status==='eligible_for_review').length;
  $('case-summary').textContent = kept + ' preserved · ' + eligible + ' eligible for review · ' + cases.length + ' visible records';
  for (const item of cases) {
    const row = element('li');
    const heading=names[item.state];
    const badge = element('span',statuses[item.status]); badge.className='badge'; badge.dataset.status=item.state==='SAFETY_HOLD'?'safety':item.status;
    row.append(element('h3',heading),badge,element('p',item.clockStarted?'Retention clock started.':'Retention clock has not started.'));
    if (item.eligibilityDate) row.append(element('p','Nominal review date ' + item.eligibilityDate.slice(0,10)));
    if (item.blockers.length) {
      const reasons=element('ul');
      for (const reason of item.blockers) reasons.append(element('li',protection[reason] || 'Confirm the policy or record state'));
      row.append(reasons);
    }
    const details = element('details'); details.append(element('summary','Technical details'),element('p','Policy ' + item.policyRevision),element('code',item.reference));
    row.append(details);
    if (item.actions.hold) row.append(action('Place investigation hold',async () => {
      await api('hold',{caseRef:item.reference}); await refresh(); message('Investigation hold recorded.');
    }));
    if (item.actions.legalHold) row.append(action('Place synthetic legal hold',async () => {
      await api('legal-hold',{caseRef:item.reference}); await refresh(); message('Synthetic legal hold recorded. Release requires an independent reviewer.');
    }));
    for (const hold of item.holds.filter(({reference}) => item.actions.releases.includes(reference))) {
      row.append(action(hold.kind==='LEGAL'?'Release legal hold':'Release investigation hold',async () => {
        await api('release',{ reference:hold.reference }); await refresh(); message('Hold released. Eligibility was reevaluated.');
      }));
    }
    $('cases').append(row);
    if (item.actions.create) {
      const option = element('option',heading); option.value=item.reference; $('request-case').append(option);
    }
  }
  if (Array.from($('request-case').options).some(({value})=>value===current)) $('request-case').value=current;
  $('request-create').hidden = !$('request-case').options.length;
}
function showQueue() {
  const filter = $('stage-filter').value;
  const rows = requests.filter(({state}) => !filter || filter==='active' && !complete(state) || filter==='complete' && complete(state) || state===filter);
  const pending = requests.filter(({state})=>!complete(state)).length;
  const independent=requests.filter(({state})=>state==='ASSESSED').length;
  $('request-summary').textContent = pending + ' pending · ' + independent + ' awaiting independent approval in this view';
  $('queue').replaceChildren();
  if (!rows.length) $('queue').append(element('li','No requests match this view.'));
  rows.forEach((row) => {
    const item=element('li');
    const button=action(categories[row.kind] + ' request',async () => { selected=row.reference; await showRequest(); showQueue(); $('request-title')?.focus(); });
    const context=JSON.parse(row.context).map((state)=>names[state] || 'Support case');
    button.append(element('span',context.join(' · ') || 'Registration record'));
    button.append(element('span',stages[row.state] + ' · ' + date(row.updatedAt || row.createdAt)));
    if (row.reference===selected) button.setAttribute('aria-current','true');
    item.append(button); $('queue').append(item);
  });
}
function assessment(heading, values, recordedAt) {
  const group=element('section');
  group.append(element('h4',heading));
  if (recordedAt) group.append(element('p','Recorded ' + date(recordedAt)));
  const list=element('ul');
  for (const value of values) list.append(element('li',value));
  if (!values.length) list.append(element('li','No applicable restrictions found.'));
  group.append(list);
  return group;
}
async function showRequest() {
  const panel=$('request');
  if (!selected) { panel.replaceChildren(element('p','Select a request to review its progress.')); return; }
  const reference=selected;
  const item=await api('request?reference=' + encodeURIComponent(reference));
  if (reference!==selected) return;
  const title=element('h3',categories[item.kind] + ' request'); title.id='request-title'; title.tabIndex=-1;
  panel.replaceChildren(title,element('p',item.context.map((state)=>names[state] || 'Support case').join(' · ') || 'Registration record'));
  const path = Object.keys(stages).filter((state)=>state!=='REJECTED');
  const stage=path.indexOf(item.state);
  const sequence=element('ol'); sequence.className='progress';
  for (const [index,state] of path.entries()) {
    const step=element('li',stages[state] + (index===stage?' · Current stage':index<stage?' · Completed':' · Upcoming'));
    if (index===stage) step.setAttribute('aria-current','step');
    sequence.append(step);
  }
  if (item.state==='REJECTED') panel.append(element('p','This request was declined during independent review.'));
  else panel.append(sequence);
  const discovery=item.decisions.find(({discovery})=>discovery);
  if (discovery) panel.append(assessment('Recorded discovery',discovery.discovery.map(({id,count})=>(types[id] || 'Records') + ': ' + count),discovery.at));
  const prior=item.decisions.findLast(({preservation})=>preservation);
  const reasons=(entries)=>entries.map((kind)=>protection[kind] || 'Preservation review needed');
  if (prior) panel.append(assessment('Recorded preservation assessment',reasons(prior.preservation),prior.at));
  panel.append(assessment('Current preservation conditions',reasons(item.currentPreservation)));
  if (!complete(item.state)) {
    const responsibility=['ASSESSED','APPROVED'].includes(item.state)?'Independent approver':'Privacy reviewer';
    panel.append(element('p','Responsible review function: ' + responsibility + '.'));
    if (!item.actions.length) panel.append(element('p',item.state==='ASSESSED' ?
      'An independent approver must review the recorded findings. The original reviewer cannot approve this request.' :
      'No next action is available to this identity. Keep the request for the responsible review function.'));
  }
  for (const state of item.actions) panel.append(action(labels[state],async () => {
    await api('advance',{reference,state,version:item.version}); await refresh(); message('Request review saved.');
  }));
  if (item.canExport) panel.append(action('Validate export manifest',async () => {
    await api('export',{purpose:'portability',reference}); await refresh(); message('Dry-run manifest validated.');
  }));
  if (item.manifest) {
    panel.append(assessment('Saved dry-run manifest',item.manifest.classes.map(({id,count})=>(types[id]||'Records') + ': ' + count)));
    const technical=element('details'); technical.append(element('summary','Manifest technical details'),
      element('p',item.manifest.format),element('code',item.manifest.digest)); panel.append(technical);
  }
}
async function refresh() {
  const [nextCases,nextRequests] = await Promise.all([api('cases'),api('requests')]);
  cases=nextCases; requests=nextRequests;
  if (!requests.some(({reference})=>reference===selected)) selected=undefined;
  showCases(); showQueue(); evidence.cases(cases);
  await showRequest();
}

$('views').onclick = (event) => { if (event.target.dataset.view) navigate(event.target.dataset.view); };
$('refresh').onclick = async () => {
  try {
    await refresh();
    if (view==='evidence') await evidence.refresh();
    if (view==='archives') await archives.refresh();
    message('Review refreshed.');
  }
  catch (error) { if (!error.stale) message(error.message); }
};
$('stage-filter').onchange=showQueue;
$('session').onsubmit = async (event) => {
  event.preventDefault();
  const remember=selected;
  const previousView=view;
  const button=event.submitter;
  button.disabled=true;
  const generation=++epoch; clear(); pendingCreate=undefined; evidence.reset(); archives.reset();
  try {
    const session=await api('session',{role:$('actor').value});
    selected=remember;
    $('evidence-view').hidden=!session.evidence;
    $('archives-view').hidden=!session.archive;
    await refresh();
    $('views').hidden=false;
    navigate((previousView==='evidence'&&!session.evidence)||(previousView==='archives'&&!session.archive)?'preservation':previousView);
    message('Synthetic identity switched.');
  } catch (error) { if (epoch===generation) clear(); if (!error.stale) message(error.message); }
  finally { button.disabled=false; }
};
$('request-start').onsubmit = async (event) => {
  event.preventDefault();
  const caseRef=$('request-case').value;
  const kind=$('request-kind').value;
  if (pendingCreate?.caseRef!==caseRef || pendingCreate.kind!==kind) pendingCreate={caseRef,kind,command:crypto.randomUUID()};
  const button=event.submitter;
  button.disabled=true;
  try {
    ({reference:selected}=await api('create',pendingCreate)); pendingCreate=undefined;
    await refresh(); $('request-create').open=false; message('Request created. Preservation was refreshed.');
  } catch (error) { if (!error.stale) message(error.message); }
  finally { button.disabled=false; }
};
