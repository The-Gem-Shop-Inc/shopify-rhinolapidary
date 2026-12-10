'use strict';
const $ = (id) => document.getElementById(id);
const status = $('status');
let reference;
let role;
const preservation = { OPEN_SUPPORT: 'Open support case', SERIOUS_SAFETY: 'Unresolved safety case', LEGAL: 'Legal preservation',
  INVESTIGATION: 'Investigation hold', WARRANTY_DISPUTE: 'Warranty dispute', PRIVACY_REQUEST: 'Privacy request', RESTORE_REVIEW: 'Restore review' };
const states = { CLOSED: 'Closed support case', OPEN: 'Open support case', SAFETY_HOLD: 'Serious safety case' };
const messages = { eligible_for_review: 'Eligible for review. Approval required.', preserved: 'Preserved. Review the active holds.',
  waiting: 'Keep this record until the eligibility date.', blocked: 'Review required before any disposition.' };
const steps = { CREATED: ['VERIFIED'], VERIFIED: ['AUTHORIZED'], AUTHORIZED: ['DISCOVERED'], DISCOVERED: ['ASSESSED'],
  ASSESSED: ['APPROVED','REJECTED'], APPROVED: ['READY'], READY: ['RECORDED'] };
const labels = { VERIFIED:'Verify synthetic identity', AUTHORIZED:'Review authorization', DISCOVERED:'Discover records',
  ASSESSED:'Evaluate holds', APPROVED:'Approve review', REJECTED:'Reject review', READY:'Check execution eligibility', RECORDED:'Record dry-run outcome' };
function element(tag, value) { const node = document.createElement(tag); if (value !== undefined) node.textContent = value; return node; }
async function api(path, data) {
  const response = await fetch('/api/' + path, data ? { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } } : {});
  const result = await response.json();
  if (!response.ok) throw new Error(result.message);
  return result;
}
function action(label, fn) {
  const button = element('button',label);
  button.type = 'button';
  button.onclick = async () => {
    button.disabled = true;
    try { status.textContent = ''; await fn(); status.focus(); }
    catch (error) { status.textContent = error.message; status.focus(); }
    finally { button.disabled = false; }
  };
  return button;
}
async function showCases() {
  const result = await api('cases');
  $('cases').replaceChildren();
  $('request-case').replaceChildren();
  for (const item of result) {
    const row = element('li');
    const heading = states[item.state];
    row.append(element('h3',heading),element('p',messages[item.status]));
    if (item.eligibilityDate) row.append(element('p','Review date ' + item.eligibilityDate.slice(0,10)));
    if (item.blockers.length) row.append(element('p',item.blockers.map((b) => preservation[b] || 'Policy confirmation needed').join(' · ')));
    const inspect = element('details'); inspect.append(element('summary','Review details'),element('p','Policy ' + item.policyRevision),element('code',item.reference));
    row.append(inspect);
    if (role === 'reviewer') {
      row.append(action('Place investigation hold',async () => { await api('hold',{ caseRef:item.reference }); await showCases(); status.textContent = 'Hold recorded.'; }));
      for (const hold of item.holds.filter(({kind}) => kind === 'INVESTIGATION')) row.append(action('Release investigation hold',async () => {
        await api('release',{ reference:hold.reference }); await showCases(); status.textContent = 'Hold released. Eligibility was reevaluated.';
      }));
    }
    $('cases').append(row);
    const option = element('option',heading); option.value = item.reference; $('request-case').append(option);
  }
}
async function showRequest(output) {
  if (!reference) return;
  const item = await api('request?reference=' + encodeURIComponent(reference));
  const panel = $('request');
  panel.replaceChildren(element('h3',item.kind + ' request'),element('p','Review status ' + item.state.toLowerCase()));
  if (output) panel.append(element('pre',JSON.stringify(output,null,2)));
  for (const state of steps[item.state] || []) {
    if ((['APPROVED','REJECTED','READY'].includes(state) && role !== 'approver') ||
      (!['APPROVED','REJECTED','READY'].includes(state) && !['reviewer','scoped'].includes(role))) continue;
    panel.append(action(labels[state],async () => { const result = await api('advance',{reference,state,version:item.version});
      await showRequest(result.discovery ? { discovery:result.discovery } : result.preservation ? { preservation:result.preservation } : null);
      status.textContent = 'Request review saved.';
    }));
  }
  if (['READY','RECORDED'].includes(item.state) && role === 'reviewer' && ['access','export'].includes(item.kind)) panel.append(action('Validate export manifest',async () => {
    const manifest = await api('export',{purpose:'portability',reference}); await showRequest({ format:manifest.format, classes:manifest.classes, digest:manifest.artifactDigest });
    status.textContent = 'Dry-run manifest validated.';
  }));
}
async function refreshRequests() {
  const rows = await api('requests');
  const field = $('existing-request');
  const placeholder = element('option','Choose a request'); placeholder.value='';
  field.replaceChildren(placeholder);
  for (const row of rows) {
    const option = element('option',row.kind + ' · ' + row.state.toLowerCase()); option.value=row.reference; field.append(option);
  }
  if (!rows.some((row) => row.reference === reference)) { reference = undefined; $('request').replaceChildren(); }
  field.value = reference || '';
}
$('existing-request').onchange = async () => {
  reference = $('existing-request').value;
  $('request').replaceChildren();
  try { await showRequest(); } catch (error) { status.textContent = error.message; }
};
$('session').onsubmit = async (e) => {
  e.preventDefault();
  try {
    role = $('actor').value;
    await api('session',{role}); await showCases(); await refreshRequests(); await showRequest(); status.textContent = 'Synthetic identity switched.';
  } catch (error) { $('cases').replaceChildren(); $('request').replaceChildren(); $('existing-request').replaceChildren(); status.textContent = error.message; }
  status.focus();
};
$('request-start').onsubmit = async (e) => {
  e.preventDefault();
  try { ({reference} = await api('create',{caseRef:$('request-case').value,kind:$('request-kind').value}));
    await refreshRequests(); await showRequest(); status.textContent = 'Request created.';
  } catch (error) { status.textContent = error.message; }
  status.focus();
};
