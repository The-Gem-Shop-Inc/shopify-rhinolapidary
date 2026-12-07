'use strict';

const $ = (selector) => document.querySelector(selector);
const filters = $('#filters');
const detail = $('#detail');
const records = $('#records');
const notice = $('#notice');
const error = $('#error');
const panel = $('#workspace');
const labels = {
  cases: 'Cases', registrations: 'Registrations', recovery: 'Recovery', identities: 'Identity registry',
  assign: 'Assign case', note: 'Add private note', evidence: 'Record evidence reference',
  acknowledge: 'Record acknowledgement', transition: 'Change case state', reopen: 'Reopen case',
  'safety-interrupt': 'Apply safety hold', 'safety-disposition': 'Record safety disposition',
  STAFF_PRIVATE_NOTE: 'Private note recorded', STAFF_EVIDENCE_REFERENCE: 'Evidence reference recorded',
  STAFF_COMMAND_RECORDED: 'Staff authorization recorded', SYNTHETIC_STAFF_FIXTURE_LOADED: 'Synthetic scenario loaded',
  AUTHORIZED_SAFETY_HOLD_EXIT: 'Private safety review completed',
};
let activeArea = 'cases';
let selected = null;
let actor = null;
let cursors = [''];
let pendingCommand = null;
let requestVersion = 0;
let sessionVersion = 0;
let detailVersion = 0;
let localSelection = true;

function permittedAreas(profile) {
  return profile ? {
    cases: profile.cases !== false, registrations: profile.registration, recovery: profile.recovery, identities: profile.registry,
  } : {};
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
function label(value) {
  return labels[value] || String(value ?? '').toLowerCase().replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
}
function date(value) { return value ? new Date(value).toLocaleString() : '—'; }
function optionList(select, items, first) {
  select.replaceChildren(new Option(first, ''), ...items.map(({ id, label: text }) => new Option(text, id)));
}
function showError(problem) {
  error.textContent = problem.message;
  error.hidden = false;
}
function clearError() { error.hidden = true; error.textContent = ''; }
async function api(url, body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  };
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) {
    const failure = new Error(result.error?.message || 'The workspace request failed.');
    failure.status = response.status;
    throw failure;
  }
  return result;
}
function focusHeading() {
  const heading = detail.querySelector('h2');
  if (heading) { heading.tabIndex = -1; heading.focus(); }
}
function facts(values) {
  const list = element('dl', '', 'facts');
  for (const [name, value] of values) {
    if (value !== null && value !== undefined) list.append(element('dt', name), element('dd', String(value)));
  }
  return list;
}
function button(text, handler, secondary = false) {
  const node = element('button', text, secondary ? 'secondary' : '');
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}
function updateSession(value) {
  actor = value;
  selected = null;
  cursors = [''];
  pendingCommand = null;
  const available = Object.entries(permittedAreas(actor)).find(([, allowed]) => allowed)?.[0];
  activeArea = available || 'cases';
  requestVersion++;
  sessionVersion++;
  detailVersion++;
  records.replaceChildren();
  const hasWorkspace = !!available;
  $('#sections').hidden = !hasWorkspace;
  $('#sign-out').hidden = !actor || !localSelection;
  panel.hidden = !hasWorkspace;
  $('#access-summary').textContent = actor
    ? `${actor.label} · ${actor.registry ? 'Identity administration' : { all: 'Workspace case access', assigned: 'Assigned cases only', safety: 'Private safety queue only' }[actor.scope] || 'No active case grant'}`
    : 'Choose a synthetic identity to open the workspace.';
  detail.replaceChildren(element('p', 'Select a record to see its details.', 'empty'));
  clearError();
  if (hasWorkspace) return loadList();
}
function updateNavigation() {
  const visible = permittedAreas(actor);
  for (const tab of document.querySelectorAll('[data-area]')) {
    tab.hidden = !visible[tab.dataset.area];
    if (tab.dataset.area === activeArea) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('#records-heading').textContent = labels[activeArea];
  filters.hidden = activeArea !== 'cases';
}
function recordRows(items) {
  records.replaceChildren();
  for (const record of items) {
    const li = element('li');
    const title = activeArea === 'cases' ? record.title : activeArea === 'registrations' ? record.machine : activeArea === 'identities' ? record.label
      : record.attention ? 'Failed receipt · Staff attention' : `${label(record.kind)} receipt`;
    const row = button('', () => openRecord(record), false);
    row.className = 'record';
    row.dataset.record = record.id;
    row.setAttribute('aria-pressed', String(selected === record.id));
    row.append(element('strong', title));
    if (record.safetyHold) row.append(element('span', 'Private safety hold', 'status safety'));
    if (record.unavailableOwner) row.append(element('span', 'Reassignment needed', 'status safety'));
    if (record.attention && !record.safetyHold && activeArea === 'cases') row.append(element('span', 'Requires attention', 'status'));
    row.append(element('span', activeArea === 'cases' ? `${label(record.state)} · ${record.owner}`
      : activeArea === 'recovery' ? `${label(record.state)} · ${record.attempts} attempts` : label(record.state), 'meta'));
    if (activeArea === 'cases') row.append(element('span', `${record.machine} · ${date(record.lastActivity)}`, 'meta'));
    li.append(row);
    records.append(li);
  }
  if (!items.length) records.append(element('li', 'No records match this view.', 'empty'));
}
async function loadList() {
  const version = ++requestVersion;
  updateNavigation();
  const query = activeArea === 'cases' ? new URLSearchParams(new FormData(filters)) : new URLSearchParams();
  query.set('after', cursors.at(-1));
  try {
    const result = await api(`/api/${activeArea}?${query}`);
    if (version !== requestVersion) return;
    recordRows(result.items);
    $('#previous').disabled = cursors.length < 2;
    $('#next').disabled = !result.next;
    $('#next').onclick = () => { if (result.next) { cursors.push(result.next); loadList(); } };
  } catch (failure) {
    if (version === requestVersion) showError(failure);
  }
}
function history(events) {
  const list = element('ol', '', 'timeline');
  for (const event of events) {
    const li = element('li');
    li.append(element('strong', label(event.type)), element('div', `${date(event.at)} · ${event.actor}`, 'meta'));
    if (event.priorState && event.state && event.priorState !== event.state) li.append(element('p', `${label(event.priorState)} → ${label(event.state)}`));
    if (event.owner) li.append(element('p', `Assigned to ${event.owner}`));
    if (event.text) li.append(element('p', event.text));
    if (event.evidence) li.append(element('p', event.evidence, 'meta'));
    list.append(li);
  }
  if (!events.length) list.append(element('li', 'No activity recorded.', 'empty'));
  return list;
}
function field(form, title, input, name) {
  const wrapper = element('label', title);
  input.name = name;
  wrapper.append(input);
  form.append(wrapper);
  return wrapper;
}
function actionForm(record) {
  const form = element('form', '', 'action-form');
  const operation = element('select');
  optionList(operation, record.allowed.map((id) => ({ id, label: label(id) })), 'Choose an action');
  operation.required = true;
  field(form, 'Action', operation, 'operation');
  const owner = element('select');
  optionList(owner, record.owners, 'Choose a staff owner');
  const ownerField = field(form, 'Assigned owner', owner, 'owner');
  const state = element('select');
  optionList(state, record.transitions.map((id) => ({ id, label: label(id) })), 'Choose a state');
  const stateField = field(form, 'Next state', state, 'toState');
  const evidence = element('select');
  optionList(evidence, record.evidence, 'Choose recorded evidence');
  const evidenceField = field(form, 'Evidence for decision', evidence, 'evidence');
  const reasonField = field(form, 'Reason', element('textarea'), 'reason');
  const observationField = field(form, 'Staff observation', element('textarea'), 'text');
  const submit = element('button', 'Save action');
  submit.type = 'submit';
  form.append(submit);
  const show = () => {
    const action = operation.value;
    const visibility = [
      [ownerField, action === 'assign'], [stateField, action === 'transition'],
      [evidenceField, ['reopen', 'safety-disposition'].includes(action) || (action === 'transition' && state.value === 'RESOLVED')],
      [reasonField, ['assign', 'reopen', 'safety-disposition'].includes(action)],
      [observationField, ['note', 'evidence', 'safety-interrupt'].includes(action)],
    ];
    for (const [wrapper, visible] of visibility) {
      wrapper.hidden = !visible;
      const input = wrapper.lastElementChild;
      input.disabled = !visible;
      input.required = visible;
    }
  };
  operation.addEventListener('change', show);
  state.addEventListener('change', show);
  show();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const payload = { ...Object.fromEntries(new FormData(form)), expectedVersion: record.version };
    const signature = JSON.stringify([record.id, payload]);
    const session = sessionVersion;
    if (pendingCommand?.signature !== signature) pendingCommand = { signature, id: crypto.randomUUID() };
    submit.disabled = true;
    try {
      const saved = await api(`/api/cases/${record.id}/commands`, { ...payload, commandId: pendingCommand.id });
      if (session !== sessionVersion || selected !== record.id || activeArea !== 'cases') return;
      pendingCommand = null;
      await loadList();
      await openRecord(record, true);
      notice.textContent = `Action saved · Version ${saved.version}`;
    } catch (failure) {
      if (session === sessionVersion && selected === record.id) {
        if (failure.status && failure.status < 500) pendingCommand = null;
        showError(failure);
      }
    } finally { submit.disabled = false; }
  });
  return form;
}
function renderCase(record) {
  const heading = element('div', '', 'detail-head');
  const title = element('div');
  title.append(element('h2', record.title), element('span', label(record.state), record.safetyHold ? 'status safety' : 'status'));
  if (record.safetyHold) title.append(element('span', 'Private safety hold', 'status safety'));
  heading.append(title, button('Reload case', () => openRecord(record, true), true));
  const context = facts([
    ['Case reference', record.id], ['Original receipt', record.receipt], ['Version', record.version],
    ['Assigned owner', record.owner], ['Category', label(record.category)], ['Machine', record.machine],
    ['Product', record.machineIdentity?.productGid], ['Variant', record.machineIdentity?.variantGid],
    ['Reported safety', label(record.reportedSafety)], ['Acknowledgement', label(record.acknowledgement)],
  ]);
  const left = element('section');
  left.append(element('h3', 'Customer reported issue'), element('p', record.issue || 'Issue narrative is unavailable in this view.'));
  if (record.originalEvidence.length) left.append(facts([['Intake evidence', record.originalEvidence.join(', ')]]));
  left.append(element('h3', 'Case activity'), history(record.events));
  if (record.older) left.append(button('Load older activity', async () => {
    const version = detailVersion;
    try {
      const older = await api(`/api/cases/${record.id}?before=${record.older}`);
      if (version === detailVersion) renderCase({ ...record, older: older.older, events: [...older.events, ...record.events] });
    } catch (failure) { if (version === detailVersion) showError(failure); }
  }, true));
  const right = element('section');
  right.append(element('h3', 'Staff actions'));
  for (const reason of record.blocked) right.append(element('p', reason, 'blocked'));
  if (record.allowed.length) right.append(actionForm(record));
  const grid = element('div', '', 'detail-grid');
  grid.append(left, right);
  detail.replaceChildren(heading, context, grid);
}
function renderRegistration(record) {
  detail.replaceChildren(element('h2', record.machine), element('span', label(record.state), 'status'), facts([
    ['Registration reference', record.id], ['Original receipt', record.receipt], ['Recorded', date(record.createdAt)],
    ['Product', record.product], ['Variant', record.variant], ['Machine version', label(record.machineVersion)], ['First use', label(record.firstUse?.state)],
    ['Declared first-use date', record.firstUse?.declaredDate], ['Historical serial', record.historicSerial?.value],
    ['Serial source', record.historicSerial ? label(record.historicSerial.source) : null], ['Ownership verification', label(record.ownership)],
  ]), element('p', 'Registration review is read-only. Warranty coverage is undetermined.', 'meta'),
  element('h3', 'Registration history'), history(record.history));
}
function renderRecovery(record) {
  const attempts = element('ol', '', 'timeline');
  for (const attempt of record.history) {
    attempts.append(element('li', `Attempt ${attempt.sequence} · ${label(attempt.state)} · ${date(attempt.startedAt)}${attempt.error ? ` · ${label(attempt.error)}` : ''}`));
  }
  if (!record.history.length) attempts.append(element('li', 'No processing attempts yet.', 'empty'));
  detail.replaceChildren(element('h2', record.attention ? 'Failed processing receipt' : 'Receipt processing'), facts([
    ['Receipt', record.id], ['Submission', label(record.kind)], ['State', label(record.state)], ['Last activity', date(record.updatedAt)], ['Attempts', record.attempts],
  ]), element('p', record.attention ? 'The processing ceiling was reached. A staff investigation is required.' : 'The intake service owns processing and recovery.', 'blocked'),
  element('h3', 'Processing attempt history'), attempts);
}
function renderIdentity(record, events) {
  const overview = facts([
    ['Binding state', label(record.state)], ['Verification', label(record.verification)], ['Principal type', label(record.type)],
    ['Binding version', record.version], ['Identity evidence', record.identityEvidence], ['Approval evidence', record.approvalEvidence],
  ]);
  const grants = element('ul', '', 'timeline');
  for (const grant of record.grants) {
    grants.append(element('li', `${label(grant.operation)} · ${label(grant.scope)} scope · ${label(grant.state)} · v${grant.version}`));
  }
  if (!record.grants.length) grants.append(element('li', 'No proposed or active grants.', 'empty'));
  detail.replaceChildren(element('h2', record.label), overview, element('h3', 'Operation grants'), grants);
  if (record.id !== actor.id && record.type === 'human' && record.state !== 'REVOKED') {
    const form = element('form', '', 'action-form');
    const action = element('select');
    const all = [{ id: 'revoke-binding', label: 'Revoke binding' }];
    if (record.state === 'PENDING' && record.verification === 'VERIFIED') all.unshift({ id: 'approve', label: 'Approve verified binding' });
    const active = record.grants.filter((item) => item.state === 'ACTIVE');
    if (active.length) all.unshift({ id: 'revoke-grant', label: 'Revoke individual grant' });
    optionList(action, all, 'Choose an identity action');
    action.required = true;
    field(form, 'Identity action', action, 'action');
    const grant = element('select');
    optionList(grant, active.map(({ operation }) => ({ id: operation, label: label(operation) })), 'Choose a grant');
    const grantField = field(form, 'Grant to revoke', grant, 'operation');
    grantField.hidden = true;
    grant.disabled = true;
    action.addEventListener('change', () => {
      grantField.hidden = action.value !== 'revoke-grant';
      grant.required = !grantField.hidden;
      grant.disabled = grantField.hidden;
    });
    const reason = element('textarea');
    reason.required = true;
    reason.maxLength = 500;
    field(form, 'Approval or revocation reason', reason, 'reason');
    const save = element('button', 'Save identity action');
    save.type = 'submit';
    form.append(save);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearError();
      const currentSession = sessionVersion;
      save.disabled = true;
      try {
        await api(`/api/identities/${record.id}/actions`, { ...Object.fromEntries(new FormData(form)), expectedVersion: record.version });
        if (sessionVersion !== currentSession || activeArea !== 'identities' || selected !== record.id) return;
        await loadList();
        const query = new URLSearchParams({ after: cursors.at(-1) });
        const updated = (await api(`/api/identities?${query}`)).items.find(({ id }) => id === record.id);
        if (updated) await openRecord(updated, true);
        notice.textContent = 'Identity action saved';
      } catch (failure) {
        if (sessionVersion === currentSession) showError(failure);
      } finally { save.disabled = false; }
    });
    detail.append(element('h3', 'Identity actions'), form);
  }
  detail.append(element('h3', 'Authorization history'), history(events.slice().reverse().map((event) => ({
    ...event, type: event.action, text: [event.reason, event.evidence].filter(Boolean).join(' · '),
  }))));
}
async function openRecord(row, refresh = false) {
  if (!refresh) pendingCommand = null;
  selected = row.id;
  const version = ++detailVersion;
  clearError();
  const area = activeArea;
  detail.replaceChildren(element('p', 'Loading record…', 'empty'));
  try {
    const record = area === 'recovery' ? row : await api(`/api/${area}/${row.id}`);
    if (version !== detailVersion) return;
    if (area === 'cases') renderCase(record);
    else if (area === 'registrations') renderRegistration(record);
    else if (area === 'identities') renderIdentity(row, record);
    else renderRecovery(record);
    for (const item of records.querySelectorAll('.record')) item.setAttribute('aria-pressed', String(item.dataset.record === row.id));
    focusHeading();
  } catch (failure) { if (version === detailVersion) showError(failure); }
}

$('#identity-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api('/api/session', { identity: $('#identity').value });
    notice.textContent = '';
    await updateSession(result.actor);
    if (result.message) showError(new Error(result.message));
  } catch (failure) { showError(failure); }
});
$('#sign-out').addEventListener('click', async () => {
  try { await api('/api/sign-out', {}); notice.textContent = ''; updateSession(null); $('#identity').focus(); }
  catch (failure) { showError(failure); }
});
$('#sections').addEventListener('click', (event) => {
  const area = event.target.dataset.area;
  if (!area || area === activeArea) return;
  activeArea = area;
  detailVersion++;
  cursors = [''];
  selected = null;
  pendingCommand = null;
  notice.textContent = '';
  clearError();
  detail.replaceChildren(element('p', 'Select a record to see its details.', 'empty'));
  loadList();
});
filters.addEventListener('submit', (event) => { event.preventDefault(); cursors = ['']; loadList(); });
$('#previous').addEventListener('click', () => { if (cursors.length > 1) { cursors.pop(); loadList(); } });
api('/api/session').then(({ actor: current, choices, states, categories, local, message }) => {
  localSelection = local !== false;
  $('#identity-form').hidden = !localSelection;
  if (!localSelection) $('.boundary').textContent = 'Isolated staff proof · Use synthetic records and observations only.';
  filters.elements.assignment.querySelector('[value=unavailable]').hidden = local === undefined;
  optionList($('#identity'), choices, 'Choose a fixture');
  optionList(filters.elements.state, states.map((id) => ({ id, label: label(id) })), 'All states');
  optionList(filters.elements.category, categories.map((id) => ({ id, label: label(id) })), 'All categories');
  const updated = updateSession(current);
  if (message) showError(new Error(message));
  return updated;
}).catch(showError);
