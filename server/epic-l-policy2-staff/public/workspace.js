'use strict';

const $ = (selector) => document.querySelector(selector);
const { display: copy } = staffCopy;
const filters = $('#filters');
const detail = $('#detail');
const records = $('#records');
const notice = $('#notice');
const panel = $('#workspace');
const drafts = new Map();
const deliveryDrafts = new Map();
let views = {};
let actor = null;
let area = 'cases';
let localSelection = true;
let sessionVersion = 0;
let listRequest = 0;
let detailRequest = 0;

function el(tag, text = '', className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, handler, className = '') {
  const control = el('button', text, className);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}
function date(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable';
}
function facts(entries, kind = 'facts') {
  const list = el('dl', '', kind);
  for (const [name, value] of entries) {
    if (value === null || value === undefined) continue;
    const pair = el('div');
    pair.append(el('dt', name), el('dd', String(value)));
    list.append(pair);
  }
  return list;
}
function technical(entries, name = 'Administrative details') {
  const disclosure = el('details', '', 'tech');
  disclosure.append(el('summary', name), facts(entries));
  return disclosure;
}
function options(select, items, placeholder) {
  select.replaceChildren(new Option(placeholder, ''), ...items.map(({ id, label }) => new Option(label, id)));
}
function focus(node) {
  if (!node) return;
  if (!node.matches('a, button, input, textarea, select, [tabindex]')) node.tabIndex = -1;
  node.focus();
}
function setError(node, issue, moveFocus = true) {
  node.replaceChildren();
  node.className = issue ? 'alert' : '';
  node.hidden = !issue;
  if (!issue) return;
  const [title, guidance] = staffCopy.failure(issue.code, issue.status);
  node.append(el('strong', title), el('p', guidance));
  if (/^[A-Z][A-Z0-9_]{1,63}$/.test(issue.code || '')) {
    const diagnostics = el('details');
    diagnostics.append(el('summary', 'Technical details'), el('code', issue.code));
    node.append(diagnostics);
  }
  if (moveFocus) focus(node);
}
async function api(url, body) {
  try {
    const response = await fetch(url, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw { code: error?.error?.code, status: response.status };
    }
    return await response.json();
  } catch (issue) {
    if (issue?.status) throw issue;
    throw { code: 'CONNECTION_UNAVAILABLE', status: 0 };
  }
}

function permissions() {
  return actor ? {
    cases: actor.cases !== false, registrations: actor.registration, recovery: actor.recovery, identities: actor.registry,
  } : {};
}
function newView() {
  return { cursors: [''], section: 'overview', work: '', selected: null, record: null, open: false };
}
function view() { return views[area]; }
function draftKey(record) { return area + '/' + record.id; }
function draftFor(record) { return drafts.get(draftKey(record)); }
function session(profile) {
  actor = profile;
  drafts.clear();
  deliveryDrafts.clear();
  views = Object.fromEntries(Object.keys(staffCopy.areas).map((key) => [key, newView()]));
  filters.reset();
  $('#filter-options').open = false;
  sessionVersion++;
  listRequest++;
  detailRequest++;
  area = Object.entries(permissions()).find(([, allowed]) => allowed)?.[0];
  if (area === 'cases' && actor.scope === 'assigned') view().work = actor.responsibilityWork ? 'responsibility'
    : actor.departments?.length ? 'department' : 'mine';
  if (area === 'cases' && actor.scope === 'safety') view().work = 'safety';
  if (area === 'identities') view().work = 'PENDING';
  $('#sections').hidden = !area;
  $('#sign-out').hidden = !actor || !localSelection;
  panel.hidden = !area;
  $('#page-title').textContent = area ? staffCopy.areas[area][0] : 'Staff workspace';
  $('#access-summary').textContent = actor
    ? actor.label + (localSelection ? ' · Synthetic demo' : '') : 'Choose a synthetic identity to begin.';
  $('#demo-controls').open = localSelection && !actor;
  notice.textContent = '';
  setError($('#error'));
  detail.replaceChildren();
  records.replaceChildren();
  const linkedRequest = new URLSearchParams(location.search).get('request');
  if (area === 'cases' && /^case_[A-Za-z0-9_-]{8,80}$/.test(linkedRequest || '')) {
    view().selected = { id: linkedRequest };
    view().open = true;
  }
  if (area) updateArea();
}
function ordinaryWorkViews() {
  if (area === 'identities') return [['', 'All employees'], ['PENDING', 'Awaiting approval'], ['ACTIVE', 'Active access'], ['REVOKED', 'Access removed']];
  if (area !== 'cases') return [];
  if (actor.scope === 'safety') return [['safety', 'Safety reviews']];
  if (actor.responsibilityWork) return [['responsibility', 'Technical and review requests'], ['mine', 'My assigned requests'],
    ['safety', 'Safety reviews']];
  if (actor.departments?.length) return [['department', 'Department requests'], ['mine', 'My assigned requests'],
    ['attention', 'Needs attention'], ['safety', 'Safety reviews']];
  if (actor.responsibilities && actor.scope === 'all') return [['', 'All requests'], ['mine', 'My assigned requests'],
    ['awaiting', 'Awaiting assignment'], ['department', 'Department requests'], ['attention', 'Needs attention'], ['safety', 'Safety reviews']];
  if (actor.scope === 'assigned') return [['mine', 'My requests'], ['attention', 'Needs attention'], ['safety', 'Safety reviews']];
  return [['', 'All requests'], ['mine', 'My requests'], ['unassigned', 'Unassigned'], ['attention', 'Needs attention'], ['safety', 'Safety reviews']];
}
function workViews() {
  const choices = ordinaryWorkViews();
  if (area === 'cases' && actor.notificationRecovery) choices.push(['notification-recovery', 'Delivery needs attention']);
  return choices;
}
function updateNavigation() {
  const allowed = permissions();
  for (const item of document.querySelectorAll('[data-area]')) {
    item.hidden = !allowed[item.dataset.area];
    if (item.dataset.area === area) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  $('#page-title').textContent = staffCopy.areas[area][0];
  $('#records-heading').textContent = staffCopy.areas[area][1];
  filters.hidden = area !== 'cases';
  $('#assignee-filter').hidden = actor.scope !== 'all' || ['unassigned', 'mine'].includes(view().work);
  const navigation = $('#work-views');
  const choices = workViews();
  navigation.hidden = !choices.length;
  navigation.replaceChildren(...choices.map(([key, title]) => {
    const item = button(title, () => {
      if (view().work === key) return;
      view().work = key;
      view().cursors = [''];
      updateNavigation();
      focus([...navigation.children].find((control) => control.dataset.work === key));
      loadList();
    });
    item.dataset.work = key;
    item.setAttribute('aria-pressed', String(view().work === key));
    return item;
  }));
}
function updateArea() {
  updateNavigation();
  if (view().selected && view().open && area !== 'recovery') {
    openRecord(view().selected, true);
  } else {
    renderDetail();
  }
  loadList();
}
function titleOf(record) {
  if (area === 'cases') return record.subject || copy(staffCopy.category, record.category, 'Support request');
  if (area === 'identities') return record.label;
  if (area === 'registrations') return record.machine;
  return copy(staffCopy.processing, record.kind, 'Customer submission');
}
function statusOf(record) {
  if (area === 'cases') return copy(staffCopy.status, record.state, 'Status unavailable');
  if (area === 'identities') return record.type === 'service' ? 'Employee access unavailable'
    : copy(staffCopy.access, record.state, 'Access status unavailable');
  if (area === 'registrations') return copy(staffCopy.registration, record.state, 'Registration status unavailable');
  return record.attention ? 'Investigation needed' : copy(staffCopy.processing, record.state, 'Processing status unavailable');
}
function chip(text, warning) { return el('span', text, warning ? 'status safety' : 'status'); }
function recordRows(items) {
  records.replaceChildren();
  for (const record of items) {
    const li = el('li');
    const row = button('', () => openRecord(record), 'record');
    row.dataset.record = record.id;
    row.setAttribute('aria-pressed', String(view().selected?.id === record.id));
    row.append(el('strong', titleOf(record)));
    if (area === 'cases') row.append(el('span', record.machine, 'meta'));
    if (area === 'identities' && record.type === 'service') row.append(el('span', 'Service account', 'meta'));
    const meta = el('span', '', 'row-meta');
    meta.append(chip(statusOf(record), record.safetyHold || (area === 'recovery' && record.attention)));
    if (area === 'cases') {
      meta.append(el('span', record.owner, 'meta'));
      if (record.department) meta.append(el('span', record.department + ' department', 'meta'));
      if (record.unavailableOwner) meta.append(el('span', 'Reassign', 'meta'));
      else if (record.attention && !record.safetyHold) meta.append(el('span', 'Needs attention', 'meta'));
    }
    if (area === 'recovery') meta.append(el('span', String(record.attempts) + (record.attempts === 1 ? ' attempt' : ' attempts'), 'meta'));
    if (area === 'registrations') meta.append(el('span', date(record.createdAt), 'meta'));
    row.append(meta);
    li.append(row);
    records.append(li);
  }
  if (!items.length) records.append(el('li', area === 'cases' ? 'No requests match this view. Try another view or clear your search.'
    : area === 'recovery' ? 'No submissions currently need processing attention.' : 'No entries in this view.', 'empty'));
}
function activeListQuery() {
  const current = view();
  const query = new URLSearchParams({ after: current.cursors.at(-1) });
  if (area === 'identities' && current.work) query.set('state', current.work);
  if (area !== 'cases') return query;
  const fields = new FormData(filters);
  for (const name of ['search', 'state', 'category']) if (fields.get(name)) query.set(name, fields.get(name));
  const search = fields.get('search').trim().toLowerCase();
  if (search) {
    for (const [key, name] of Object.entries(staffCopy.category)) {
      if (name.toLowerCase().includes(search)) query.append('searchCategory', key);
    }
  }
  if (current.work === 'mine' || current.work === 'unassigned') query.set('assignment', current.work);
  else if (!$('#assignee-filter').hidden && fields.get('assignment')) query.set('assignment', fields.get('assignment'));
  if (current.work === 'attention') query.set('attention', 'true');
  if (current.work === 'safety') query.set('safety', 'true');
  if (['department', 'awaiting', 'responsibility', 'notification-recovery'].includes(current.work)) query.set('work', current.work);
  return query;
}
async function loadList() {
  const request = ++listRequest;
  const current = view();
  records.setAttribute('aria-busy', 'true');
  try {
    const result = await api('/api/' + area + '?' + activeListQuery());
    if (request !== listRequest) return;
    recordRows(result.items);
    $('#list-status').textContent = result.items.length ? 'List updated.' : 'No results in this view.';
    $('.pages').hidden = !result.next && current.cursors.length === 1;
    $('#previous').disabled = current.cursors.length < 2;
    $('#next').disabled = !result.next;
    $('#next').onclick = () => { if (result.next) { current.cursors.push(result.next); loadList(); } };
  } catch (issue) {
    if (request === listRequest) {
      records.replaceChildren();
      $('.pages').hidden = true;
      setError($('#error'), issue);
    }
  } finally {
    if (request === listRequest) records.removeAttribute('aria-busy');
  }
}
function setSelection() {
  for (const row of records.querySelectorAll('.record')) row.setAttribute('aria-pressed', String(row.dataset.record === view().selected?.id));
}
function readRecord(from, record) {
  if (from === 'recovery') return Promise.resolve(record);
  return api('/api/' + from + '/' + record.id + (from === 'identities' ? '?view=details' : ''));
}
async function openRecord(row, keepSection = false) {
  const request = ++detailRequest;
  const current = view();
  current.selected = row;
  current.record = null;
  if (!keepSection) current.section = 'overview';
  current.open = true;
  detail.replaceChildren(el('p', 'Opening record…', 'empty'));
  panel.classList.add('show-detail');
  setSelection();
  setError($('#error'));
  try {
    const record = await readRecord(area, row);
    if (request !== detailRequest) return;
    current.record = record;
    renderDetail();
    focus(detail.querySelector('h2'));
  } catch (issue) {
    if (request !== detailRequest) return;
    detail.replaceChildren(button('Back to list', returnToList, 'secondary'));
    setError($('#error'), issue);
  }
}
function returnToList() {
  const current = view();
  current.open = false;
  panel.classList.remove('show-detail');
  const selected = [...records.querySelectorAll('.record')].find((row) => row.dataset.record === current.selected?.id);
  focus(selected || $('#records-heading'));
}
function sectionLinks(entries) {
  const nav = el('nav', '', 'detail-nav');
  nav.setAttribute('aria-label', 'Record sections');
  for (const [key, name] of entries) {
    const link = button(name, () => {
      view().section = key;
      renderDetail();
      focus(detail.querySelector('#record-section') || detail.querySelector('h2'));
    });
    link.setAttribute('aria-pressed', String(view().section === key));
    nav.append(link);
  }
  return nav;
}
function sectionContent(title) {
  const part = el('section', '', 'section-flow');
  const heading = el('h3', title);
  heading.id = 'record-section';
  part.setAttribute('aria-labelledby', heading.id);
  part.append(heading);
  return part;
}
function history(events, isAccess = false) {
  const list = el('ol', '', 'timeline');
  for (const item of events) {
    if (item.type === 'RECORD_ACCESSED' || (item.type === 'STAFF_COMMAND_RECORDED' && !item.text && !item.decision)) continue;
    const event = el('li');
    event.append(el('strong', copy(staffCopy.event, item.type || item.action, 'Record activity')),
      el('div', date(item.at) + ' · ' + (item.actorLabel || item.actor), 'meta'));
    if (item.priorState && item.state && item.priorState !== item.state) {
      event.append(el('p', 'From ' + copy(staffCopy.status, item.priorState, 'previous status')
        + ' to ' + copy(staffCopy.status, item.state, 'updated status')));
    }
    if (item.owner) event.append(el('p', 'Assigned to ' + item.owner));
    if (item.text || item.reason) event.append(el('p', item.text || item.reason));
    if (isAccess && item.operation) event.append(el('p', copy(staffCopy.permission, item.operation, ['Permission'])[0], 'meta'));
    list.append(event);
  }
  if (!list.children.length) list.append(el('li', 'No staff activity to show yet.', 'empty'));
  return list;
}


const evidenceField = (record) => ({
  name: 'evidence', label: 'Supporting evidence', choices: record.evidence.map((item) => ({ id: item.id, label: item.label })),
});
function caseActions(record) {
  const actions = [];
  for (const operation of record.allowed) {
    if (operation === 'transition') {
      for (const toState of record.transitions) {
        const description = copy(staffCopy.transition, toState, null);
        if (description && (toState !== 'RESOLVED' || record.evidence.length)) actions.push({
          key: toState, operation, toState, description,
          fields: toState === 'RESOLVED' ? [evidenceField(record)] : [],
        });
      }
    } else if (Object.hasOwn(staffCopy.action, operation)) {
      if (['reopen', 'safety-disposition'].includes(operation) && !record.evidence.length) continue;
      const fields = {
        assign: [{ name: 'owner', label: 'Assigned employee', choices: record.owners }, { name: 'reason', label: 'Reason for assignment' }],
        note: [{ name: 'text', label: 'Private note' }],
        evidence: [{ name: 'text', label: 'Evidence description' }],
        reopen: [{ name: 'reason', label: 'Reason to reopen' }, evidenceField(record)],
        'safety-disposition': [{ name: 'reason', label: 'Review outcome and reason' }, evidenceField(record)],
        'request-reopening-review': [{ name: 'reason', label: 'Reason for reopening review' }],
        'safety-interrupt': [{ name: 'text', label: 'Safety concern' }],
      };
      if (operation === 'assign' && !record.owners.length) continue;
      actions.push({ key: operation, operation, description: staffCopy.action[operation], fields: fields[operation] || [] });
    }
  }
  const order = ['acknowledge', 'TRIAGED', 'assign', 'safety-disposition', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED', 'reopen', 'note', 'evidence', 'safety-interrupt'];
  const position = (key) => order.includes(key) ? order.indexOf(key) : order.indexOf('note');
  return actions.sort((a, b) => position(a.key) - position(b.key));
}
function accessActions(record) {
  if (record.id === actor.id || record.type !== 'human' || record.state === 'REVOKED') return [];
  const active = record.grants.filter(({ state }) => state === 'ACTIVE');
  const actions = [];
  const reason = { name: 'reason', label: 'Reason for access change', maxLength: 500 };
  function add(key, fields) { actions.push({ key, description: staffCopy.action[key], fields }); }
  if (record.state === 'PENDING' && record.verification === 'VERIFIED') add('approve', [reason]);
  if (actor.offboarding === false) return actions;
  if (active.length) add('revoke-grant', [{
    name: 'operation', label: 'Permission to remove', choices: active.map(({ operation }) => ({
      id: operation, label: copy(staffCopy.permission, operation, ['Permission'])[0],
    })),
  }, reason]);
  add('revoke-binding', [reason]);
  return actions;
}
function specs(record) { return area === 'identities' ? accessActions(record) : caseActions(record); }
function begin(record, spec) {
  drafts.set(draftKey(record), { spec, values: {}, version: record.version });
  view().section = 'overview';
  renderDetail();
  focus($('#action-title'));
}
function nextActions(record) {
  const section = el('section');
  section.append(el('h3', 'Available actions'));
  const current = draftFor(record);
  const actions = specs(record);
  if (current) {
    section.append(editor(record, current, actions.find((item) => item.key === current.spec.key)));
    return section;
  }
  if (!actions.length) {
    section.append(el('p', 'No actions are available for this record.', 'muted'));
    return section;
  }
  const controls = el('div', '', 'task-actions');
  for (const [index, item] of actions.entries()) {
    controls.append(button(item.description[0], () => begin(record, item), index === 0 ? '' : 'secondary'));
  }
  section.append(controls);
  return section;
}
function editor(record, draft, updated) {
  const [name, guidance, consequential] = draft.spec.description;
  const section = el('div', '', 'action-box');
  const heading = el('h4', name);
  heading.id = 'action-title';
  section.append(heading, el('p', guidance));
  const alert = el('div');
  alert.tabIndex = -1;
  alert.setAttribute('role', 'alert');
  section.append(alert);
  setError(alert, draft.issue, false);
  const form = el('form', '', 'action-form');
  form.setAttribute('aria-labelledby', heading.id);
  const frozen = !!draft.uncertain || draft.saving || !updated;
  if (!updated && !draft.uncertain) form.append(el('p', 'This action is unavailable on the latest record. Your draft is shown below.', 'muted'));
  for (const { name: key, label, choices, maxLength } of updated?.fields || draft.spec.fields) {
    const wrapper = el('label', label);
    const input = el(choices ? 'select' : 'textarea');
    input.name = key;
    input.required = true;
    input.disabled = frozen;
    if (choices) {
      options(input, choices, 'Choose ' + label.toLowerCase());
      if (draft.values[key] && !choices.some(({ id }) => id === draft.values[key])) {
        input.firstElementChild.textContent = 'Previous selection unavailable — choose again';
      }
    } else input.maxLength = maxLength || 800;
    input.value = choices && !choices.some(({ id }) => id === draft.values[key]) ? '' : draft.values[key] || '';
    input.addEventListener('input', () => { draft.values[key] = input.value; });
    wrapper.append(input);
    form.append(wrapper);
  }
  if (draft.reviewed) {
    form.append(el('p', area === 'cases'
      ? 'Latest request: ' + statusOf(record) + ' · ' + record.owner + '. Review your draft before saving.'
      : 'Latest access: ' + statusOf(record) + '. Review current permissions before saving.', 'muted'));
  }
  const controls = el('div', '', 'form-controls');
  const submitNames = { assign: 'Save assignment', note: 'Save private note', evidence: 'Save supporting evidence', acknowledge: 'Save acknowledgement' };
  const confirmations = {
    RESOLVED: 'Confirm resolution', CLOSED: 'Confirm closure', reopen: 'Confirm reopening',
    'safety-disposition': 'Confirm safety review outcome', 'safety-interrupt': 'Confirm safety hold',
    'request-reopening-review': 'Confirm review request',
    approve: 'Confirm employee access', 'revoke-grant': 'Confirm permission removal', 'revoke-binding': 'Confirm workspace access removal',
  };
  const finish = el('button', draft.saving ? 'Saving…' : draft.uncertain === 'command' ? 'Retry same save'
    : consequential ? confirmations[draft.spec.key] : submitNames[draft.spec.key] || name);
  finish.type = 'submit';
  finish.disabled = draft.saving || draft.refreshRequired || (!updated && draft.uncertain !== 'command');
  controls.append(finish);
  if (draft.refreshRequired) {
    controls.append(button(area === 'identities' ? 'Review latest access' : 'Review latest request', () => refreshDraft(record, draft), 'secondary'));
  }
  if (!draft.uncertain && !draft.saving) controls.append(button('Cancel', () => {
    drafts.delete(draftKey(record));
    renderDetail();
    focus([...detail.querySelectorAll('.task-actions button')].find((item) => item.textContent === name) || detail.querySelector('h2'));
  }, 'secondary'));
  form.append(controls);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveDraft(record, draft, new FormData(form));
  });
  section.append(form);
  return section;
}
async function refreshDraft(record, draft) {
  const session = sessionVersion;
  const current = view();
  const from = area;
  const request = detailRequest;
  try {
    const latest = await readRecord(from, record);
    if (session !== sessionVersion || request !== detailRequest) return;
    current.record = latest;
    draft.version = latest.version;
    draft.sent = null;
    draft.issue = null;
    draft.refreshRequired = false;
    draft.uncertain = null;
    draft.reviewed = true;
    renderDetail();
    focus($('#action-title'));
    notice.textContent = 'Latest information loaded. Your draft is still here.';
    loadList();
  } catch (issue) {
    if (session !== sessionVersion || request !== detailRequest) return;
    draft.issue = issue;
    renderDetail();
    focus(detail.querySelector('.action-box [role=alert]'));
  }
}
async function saveDraft(record, draft, formData) {
  if (draft.saving || draft.refreshRequired) return;
  const session = sessionVersion;
  const current = view();
  const from = area;
  const key = draftKey(record);
  const request = detailRequest;
  const isCase = from === 'cases';
  if (!draft.sent) {
    const values = Object.fromEntries(draft.spec.fields.map(({ name }) => [name, String(formData.get(name) || '').trim()]));
    if (Object.values(values).some((value) => !value)) {
      draft.issue = { code: isCase ? 'INVALID_STAFF_INPUT' : 'AUTHORIZATION_INPUT_INVALID' };
      renderDetail();
      focus(detail.querySelector('.action-box [role=alert]'));
      return;
    }
    draft.sent = isCase ? { ...values, operation: draft.spec.operation, expectedVersion: draft.version, commandId: crypto.randomUUID() }
      : { ...values, action: draft.spec.key, expectedVersion: draft.version };
    if (draft.spec.toState) draft.sent.toState = draft.spec.toState;
  }
  draft.saving = true;
  draft.issue = null;
  renderDetail();
  focus($('#action-title'));
  const stillSelected = () => session === sessionVersion && request === detailRequest && current.open;
  try {
    await api('/api/' + from + '/' + record.id + (isCase ? '/commands' : '/actions'), draft.sent);
  } catch (issue) {
    if (session !== sessionVersion) return;
    draft.saving = false;
    if (!issue.status || issue.status >= 500) {
      draft.uncertain = isCase ? 'command' : 'access';
      draft.refreshRequired = !isCase;
      draft.issue = { code: isCase ? 'SAVE_UNCERTAIN' : 'ACCESS_SAVE_UNCERTAIN' };
    } else {
      draft.sent = null;
      draft.uncertain = null;
      draft.issue = issue;
      draft.refreshRequired = ['RECORD_VERSION_CONFLICT', 'BINDING_CHANGED', 'ASSIGNEE_UNAVAILABLE', 'INVALID_ASSIGNEE',
        'STAFF_COMMAND_REUSE', 'STAFF_ACTION_ALREADY_RECORDED'].includes(issue.code);
    }
    if (stillSelected()) {
      renderDetail();
      focus(detail.querySelector('.action-box [role=alert]'));
    } else if (area === from && current.open && current.selected?.id === record.id) renderDetail();
    return;
  }
  if (session !== sessionVersion) return;
  drafts.delete(key);
  if (!stillSelected()) {
    if (current.selected?.id === record.id) {
      if (area === from && current.open) openRecord(record, true);
      else current.record = null;
    }
    if (area === from) loadList();
    return;
  }
  notice.textContent = isCase ? 'Request updated.' : 'Employee access updated.';
  try {
    const latest = await readRecord(from, record);
    if (!stillSelected()) return;
    current.record = latest;
    renderDetail();
    focus(detail.querySelector('h2'));
    loadList();
  } catch (issue) {
    if (!stillSelected()) return;
    current.record = null;
    renderDetail();
    setError($('#error'), issue);
  }
}


const notificationNames = {
  SYNTHETIC_SUPPORT_ACKNOWLEDGEMENT_NO_POLICY_PROMISES: 'Request acknowledgement',
  STATIC_APPROVED_STOP_USE_WARNING_REQUIRED: 'Customer safety warning',
  ASSIGNMENT_ALERT: 'Employee assignment alert', INCIDENT_ALERT: 'Internal incident alert',
  REVIEW_ALERT: 'New request review', RECOVERY_ALERT: 'Delivery recovery alert',
  EMERGENCY_FALLBACK: 'Warehouse emergency email',
};
const notificationUpdates = {
  RESERVED: 'Delivery attempt started', CONFIRMED: 'Delivery evidence recorded', ACCEPTED: 'Service accepted the alert',
  ACCEPTED_AWAITING_DELIVERY: 'Service accepted the message. Delivery is still unconfirmed.',
  RATE_LIMITED: 'Service asked us to slow down', TEMPORARY_REJECTION: 'Service was temporarily unavailable',
  DESTINATION_UNAVAILABLE: 'Destination unavailable', PERMANENT_REJECTION: 'Service declined the message',
  TIMEOUT: 'Service response timed out', LOST_RESPONSE: 'Delivery response was incomplete',
  LEASE_EXPIRED: 'Delivery was interrupted', MALFORMED_RESPONSE: 'Service returned an unexpected response',
  SYNTHETIC_EVIDENCE_RECONCILED: 'Delivery evidence reviewed', OPTIONAL_ALERT_DISPOSITION: 'Optional alert closed out',
  DISCORD_PROOF_RESERVED: 'One-message Discord proof reserved', DISCORD_MESSAGE_CREATED: 'Channel message created',
  DISCORD_EVIDENCE_RECONCILED: 'Channel message verified from Discord evidence', DISCORD_RATE_LIMITED: 'Discord asked us to wait',
  DISCORD_REJECTED: 'Discord declined the message', DISCORD_REDIRECT_DENIED: 'Discord returned an unexpected redirect',
  DISCORD_RESPONSE_INVALID: 'Discord returned an unexpected response', DISCORD_RESPONSE_LOST: 'Discord response was lost',
  DISCORD_TIMEOUT: 'Discord response timed out', DISCORD_SERVER_OUTCOME_UNKNOWN: 'Discord reported a server error',
  EMAIL_SENT: 'Email accepted for sending', EMAIL_DELAYED: 'Recipient mail server delayed delivery',
  EMAIL_DELIVERED: 'Delivered to recipient mail server', EMAIL_BOUNCED: 'Recipient address rejected',
  EMAIL_SUPPRESSED: 'Email suppressed', EMAIL_FAILED: 'Email could not be sent', EMAIL_COMPLAINED: 'Recipient reported the email',
  EMAIL_IDEMPOTENCY_EXPIRED: 'The safe retry window expired', EMAIL_REQUEST_CHANGED: 'The email request changed',
  EMAIL_THROTTLE_REVIEW: 'The provider asked us to wait', EMAIL_MESSAGE_ID_CONFLICT: 'Provider evidence needs investigation',
  WARNING_CONTACT_INVALID: 'Review the warning contact details',
};
const deliveryStatus = {
  PENDING: 'Waiting to send', DELIVERY_ATTEMPTED: 'Sending', DELIVERY_CONFIRMED: 'Delivery confirmed',
  DELIVERY_FAILED: 'Delivery failed', RECOVERY_REQUIRED: 'Delivery uncertain', TERMINAL_DISPOSITION: 'Optional alert closed out',
};

function notificationPanel(record) {
  const section = sectionContent('Notification delivery');
  const { items, responsibility, next } = record.notifications;
  section.append(el('p', responsibility + ' · Synthetic delivery exercise', 'muted'));
  if (!items.length) section.append(el('p', 'No notifications are recorded for this request.'));
  const list = el('ul', '', 'timeline');
  for (const item of items) {
    const entry = el('li');
    const title = notificationNames[item.type] || 'Request notification';
    const email = item.emailStatus;
    const emailStatus = email?.conflict ? 'Delivery needs investigation' : email?.adverse ? notificationUpdates['EMAIL_' + email.adverse]
      : email?.delivered ? 'Delivered to recipient mail server'
        : email?.delayed ? 'Waiting for delivery confirmation'
          : email?.accepted ? 'Email accepted for sending' : null;
    const status = (item.warning?.satisfied ? 'Warning evidence recorded' : emailStatus)
      || (item.routing && item.state === 'DELIVERY_CONFIRMED' ? item.type === 'EMERGENCY_FALLBACK' ? 'Fallback accepted for sending' : 'Staff alert posted'
      : item.discordProof && item.state === 'DELIVERY_CONFIRMED' ? 'Channel message created'
      : item.discordProof && item.state === 'RECOVERY_REQUIRED' ? 'Outcome needs investigation'
      : item.state === 'DELIVERY_CONFIRMED' && item.events.at(-1)?.evidence === 'ACCEPTED'
      ? 'Accepted by service' : item.state === 'PENDING' && item.attempts ? 'Waiting for a retry'
        : deliveryStatus[item.state] || 'Delivery status unavailable');
    if (item.email) entry.append(el('p', 'Customer email', 'meta'));
    if (item.routing) {
      const staff = { kevin: 'Technical support', warehouse: 'Warehouse', sarah: 'Parts backup', avery: 'Warranty',
        veronica: 'Warranty backup', stephanie: 'Shipping and failed-delivery oversight', coordination: 'Staff coordination',
        inspector: 'Rhino Inspector', service: 'Rhino Service Representative', delegator: 'Rhino Delegator' };
      const responsibility = staff[item.routing.responsibility];
      entry.append(el('p', 'Internal staff alert' + (responsibility ? ' · ' + responsibility : '')
        + (item.routing.used_fallback ? ' · Backup responsibility' : ''), 'meta'));
    }
    entry.prepend(el('h4', title));
    const outcome = el('p', status + ' · ' + item.attempts + (item.attempts === 1 ? ' attempt' : ' attempts'),
      item.required && ['RECOVERY_REQUIRED','DELIVERY_FAILED'].includes(item.state) ? 'safety-note' : '');
    entry.append(outcome);
    if (item.completedReview && ['RESOLVED','CLOSED'].includes(record.state)) {
      entry.append(el('p', 'Delivery changed after this case was completed. Review the evidence and request an authorized reopening review if needed.', 'safety-note'));
    }
    if (item.eligibleAt && item.state === 'PENDING' && Date.parse(item.eligibleAt) > Date.now()) {
      entry.append(el('p', 'Scheduled for ' + date(item.eligibleAt), 'meta'));
    }
    if (item.events.length) entry.append(el('p', 'Last activity ' + date(item.events.at(-1).observedAt || item.events.at(-1).at), 'meta'));
    if (item.required && item.state !== 'DELIVERY_CONFIRMED') {
      entry.append(el('p', item.email && email?.delivered && !email?.adverse
        ? 'The safety warning still requires separate customer acknowledgement.'
        : 'Delivery must be confirmed before this request can be resolved or closed.'));
    }
    if (item.state === 'RECOVERY_REQUIRED' && !item.action) {
      entry.append(el('p', item.email && email?.accepted && !email.delivered && !email.adverse
        ? 'Wait for delivery confirmation before taking further action.' : item.discordProof
        ? 'Check the restricted Discord channel for this proof message. This exercise does not send another message.'
        : 'Wait for matching delivery evidence. Automatic retries are paused to avoid a duplicate message.'));
    }
    if (item.state === 'DELIVERY_FAILED' && !item.action) entry.append(el('p', 'Ask the failed-delivery coordinator to review the destination and next steps.'));
    if (item.warning && record.warningContactRevision && !item.warning.satisfied) {
      const contact = el('details');
      contact.append(el('summary', 'Record staff contact'));
      const form = el('form');
      const error = el('p');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      function input(label, control) {
        const wrapper = el('label', label);
        wrapper.append(control);
        form.append(wrapper);
        return control;
      }
      const method = input('Contact method', el('select'));
      options(method, [{ id: 'PHONE', label: 'Phone' }, { id: 'IN_PERSON', label: 'In person' },
        { id: 'DIRECT_REPLY', label: 'Direct reply' }], 'Choose a method');
      const result = input('Contact result', el('select'));
      options(result, [{ id: 'COMMUNICATED', label: 'Warning communicated' }, { id: 'UNSUCCESSFUL', label: 'Contact unsuccessful' }], 'Choose a result');
      const occurred = input('Local date and time', el('input'));
      occurred.type = 'datetime-local';
      const evidence = input('Supporting case evidence', el('select'));
      options(evidence, record.evidence.map(({ id, label }) => ({ id, label })), 'Choose a case evidence entry');
      for (const control of [method,result,occurred,evidence]) control.required = true;
      const submit = el('button', 'Save contact record');
      submit.type = 'submit';
      let pendingContact;
      form.append(error, submit);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = { revision: record.warningContactRevision, method: method.value, outcome: result.value,
          occurredAt: new Date(occurred.value).toISOString(), supporting: evidence.value };
        if (!pendingContact || ['revision','method','outcome','occurredAt','supporting'].some((key) => pendingContact[key] !== values[key])) {
          pendingContact = { ...values, commandId: crypto.randomUUID() };
        }
        submit.disabled = true;
        try {
          await api('/api/cases/' + record.id + '/warning-contact', pendingContact);
          await refresh('Contact recorded. The safety hold stays active.');
        } catch (issue) {
          submit.disabled = false;
          setError(error, issue);
        }
      });
      contact.append(form);
      entry.append(contact);
    }
    if (item.events.length) {
      const activity = el('details');
      activity.append(el('summary', 'Delivery activity'));
      const history = el('ol');
      for (const event of item.events) {
        const step = el('li', (notificationUpdates[event.reason] || 'Delivery status recorded') + ' · ' + date(event.at));
        if (event.delayed) step.append(el('p', 'Provider evidence recorded ' + date(event.observedAt), 'meta'));
        if (event.messageId) step.append(technical([['Message ID', event.messageId], ['Channel ID', event.channelId]], 'Discord diagnostics'));
        if (event.evidence === 'CHANNEL_CREATED') step.append(el('p',
          event.source === 'DISCORD_ACTUAL' ? 'Verified against Discord' : 'Verified against the local Discord fixture', 'meta'));
        history.append(step);
      }
      activity.append(history);
      entry.append(activity);
    }
    let draft = deliveryDrafts.get(item.id);
    if (item.action || draft?.uncertain) {
      const alert = el('div');
      alert.setAttribute('role', 'alert');
      setError(alert, draft?.issue, false);
      const actionControl = button(draft?.uncertain ? 'Retry the same save' : 'Review ' + title.toLowerCase(), () => {
        draft ||= { input: { id: item.id, version: item.version, action: item.action, commandId: crypto.randomUUID() } };
        deliveryDrafts.set(item.id, draft);
        if (!draft.uncertain) {
          actionControl.hidden = true;
          confirmation.hidden = false;
          focus(confirmation.querySelector('button'));
        } else save();
      }, 'secondary');
      const confirmation = el('div');
      confirmation.hidden = true;
      confirmation.append(el('p', item.action === 'dispose' ? 'Close out this optional alert using the recorded rejection.'
        : item.discordProof ? 'Record the outcome using the matching Discord message evidence. The safety hold stays active.'
          : 'Record the outcome using the matching synthetic delivery evidence. This does not resolve the request or release a safety hold.'));
      confirmation.append(button('Confirm outcome', save), button('Cancel', () => {
        deliveryDrafts.delete(item.id);
        confirmation.hidden = true;
        actionControl.hidden = false;
        draft = null;
        focus(actionControl);
      }, 'secondary'));
      async function save() {
        const sessionAtSave = sessionVersion;
        const requestAtSave = detailRequest;
        for (const control of [actionControl, ...confirmation.querySelectorAll('button')]) control.disabled = true;
        try {
          await api('/api/cases/' + record.id + '/notifications', draft.input);
          deliveryDrafts.delete(item.id);
          if (sessionAtSave !== sessionVersion || requestAtSave !== detailRequest) return;
          await refresh('Notification outcome recorded.');
        } catch (issue) {
          if (sessionAtSave !== sessionVersion || requestAtSave !== detailRequest) return;
          draft.uncertain = !issue.status || issue.status >= 500;
          draft.issue = draft.uncertain ? { code: 'SAVE_UNCERTAIN' } : issue;
          if (draft.uncertain) {
            renderDetail();
            focus(detail.querySelector('[role=alert]:not([hidden])'));
          } else {
            deliveryDrafts.delete(item.id);
            setError(alert, issue);
            confirmation.replaceChildren(button('Review latest delivery information', () => refresh()));
            confirmation.hidden = false;
          }
        }
      }
      entry.append(alert, actionControl, confirmation);
    }
    list.append(entry);
  }
  async function refresh(message) {
    try {
      const request = detailRequest;
      const latest = await api('/api/cases/' + record.id);
      if (request !== detailRequest) return;
      view().record = latest;
      if (message) notice.textContent = message;
      renderDetail();
      focus($('#record-section'));
    } catch (issue) { setError($('#error'), issue); }
  }
  section.append(list);
  if (next) section.append(button('Show more notifications', async () => {
    try {
      const request = detailRequest;
      const latest = await api('/api/cases/' + record.id + '?notificationAfter=' + encodeURIComponent(next));
      if (request !== detailRequest) return;
      view().record = { ...record, notifications: { ...latest.notifications, items: [...items, ...latest.notifications.items] } };
      renderDetail();
      focus($('#record-section'));
    } catch (issue) { setError($('#error'), issue); }
  }, 'secondary'));
  detail.append(section);
}

function caseContent(record) {
  const maySeeTechnical = record.version !== null || !!record.receipt;
  const tabs = [['overview', 'Overview'], ['activity', 'Activity']];
  if (record.notifications) tabs.push(['notifications', 'Notifications']);
  if (record.mayViewEvidence) tabs.push(['evidence', 'Evidence']);
  if (maySeeTechnical) tabs.push(['administrative', 'Administrative details']);
  detail.append(sectionLinks(tabs));
  if (record.notifications && view().section === 'notifications') {
    notificationPanel(record);
    return;
  }
  if (view().section === 'activity') {
    const part = sectionContent('Request activity');
    part.append(facts([['Last updated', date(record.lastActivity)],
      ['Acknowledgement', copy(staffCopy.safety, record.acknowledgement, 'Acknowledgement status unavailable')]], 'fact-strip'),
    history(record.events));
    if (record.older) part.append(button('Load earlier activity', async () => {
      const request = detailRequest;
      const current = view();
      try {
        const older = await api('/api/cases/' + record.id + '?before=' + record.older);
        if (request !== detailRequest) return;
        current.record = { ...record, older: older.older, events: [...older.events, ...record.events] };
        renderDetail();
        focus($('#record-section'));
      } catch (issue) { if (request === detailRequest) setError($('#error'), issue); }
    }, 'secondary'));
    detail.append(part);
    return;
  }
  if (view().section === 'evidence' && record.mayViewEvidence) {
    const part = sectionContent('Supporting evidence');
    const list = el('ul', '', 'timeline');
    for (const item of record.evidence) {
      const row = el('li');
      row.append(el('strong', item.label), el('p', date(item.at), 'meta'));
      const decisions = record.events.filter((event) => event.evidence === item.id && event.decision);
      if (decisions.length) row.append(el('p', 'Used in ' + decisions.map(({ decision }) => ({
        transition: 'a status decision', reopen: 'a reopening decision', 'safety-disposition': 'a safety review',
      })[decision] || 'a recorded decision').join(', ') + '.'));
      row.append(technical([['Evidence reference', item.id]], 'Evidence reference'));
      list.append(row);
    }
    if (record.originalEvidence.length) list.append(el('li', 'Customer-provided evidence references are preserved with the original request.'));
    if (!list.children.length) list.append(el('li', 'No evidence has been recorded yet.', 'empty'));
    part.append(list);
    if (record.originalEvidence.length) part.append(technical([['Original evidence references', record.originalEvidence.join(', ')]]));
    detail.append(part);
    return;
  }
  if (view().section === 'administrative' && maySeeTechnical) {
    const part = sectionContent('Administrative details');
    part.append(facts([
      ['Request reference', record.id], ['Original receipt', record.receipt], ['Record version', record.version],
      ['Product GID', record.machineIdentity?.productGid], ['Variant GID', record.machineIdentity?.variantGid],
      ['Routing policy', record.routing?.policy], ['Routing responsibility', record.routing?.route],
    ]));
    detail.append(part);
    return;
  }
  const overview = el('div', '', 'overview');
  const report = el('section', '', 'report');
  report.append(el('h3', 'What the customer reported'),
    el('p', record.issue || 'The customer’s report is restricted in this view.'));
  overview.append(report, facts([
    ['Assigned employee', record.owner], ['Machine', record.machine], ['Department queue', record.department],
    ['Primary responsibility', record.routing?.primary], ['Backup responsibility', record.routing?.fallback],
  ], 'fact-strip'));
  const restrictions = el('div', '', 'restrictions');
  for (const code of record.blocked) {
    if (code === 'READ_ONLY' && record.blocked.length > 1) continue;
    restrictions.append(el('p', copy(staffCopy.availability, code, 'An action is restricted for this request.'), code === 'SAFETY_HOLD' ? 'safety-note' : 'muted'));
  }
  if (!record.safetyHold && record.reportedSafety === 'AMBIGUOUS_REVIEW_REQUIRED') {
    restrictions.append(el('p', 'The customer’s safety information needs review.', 'safety-note'));
  }
  if ((record.transitions.includes('RESOLVED') || record.allowed.includes('reopen') || record.allowed.includes('safety-disposition'))
    && !record.evidence.length) {
    restrictions.append(el('p', record.mayViewEvidence && record.allowed.includes('evidence')
      ? 'Add supporting evidence before you record a decision.' : 'An authorized reviewer needs to record supporting evidence before this decision.', 'muted'));
  }
  if (restrictions.children.length) overview.append(restrictions);
  overview.append(nextActions(record));
  detail.append(overview);
}
function registrationContent(record) {
  detail.append(facts([
    ['Machine model and configuration', record.machine],
    ['Machine version', record.machineVersion === null || record.machineVersion === undefined || record.machineVersion === 'UNKNOWN'
      ? 'Version still to be confirmed' : 'A machine version is on file'],
    ['First use (customer report)', copy(staffCopy.registration, record.firstUse?.state, 'Not available')],
    ['Reported first-use date', record.firstUse?.declaredDate],
    ['Historical serial evidence', record.historicSerial?.value],
    ['Serial evidence source', record.historicSerial ? copy(staffCopy.registration, record.historicSerial.source, 'Historical record') : null],
    ['Ownership verification', copy(staffCopy.registration, record.ownership, 'Ownership verification unavailable')],
    ['Registered on', date(record.createdAt)],
  ], 'fact-strip'), el('p', 'Registration review is read-only. Warranty eligibility has not been determined.', 'muted'),
  el('h3', 'Registration activity'), history(record.history), technical([
    ['Registration reference', record.id], ['Original receipt', record.receipt], ['Record version', record.version],
    ['Recorded machine version', record.machineVersion],
    ['Product GID', record.product], ['Variant GID', record.variant],
  ]));
}
function recoveryContent(record) {
  const attempts = el('ol', '', 'timeline');
  for (const item of record.history) {
    const attempt = el('li');
    attempt.append(el('strong', 'Attempt ' + item.sequence + ' · ' + copy(staffCopy.processing, item.state, 'Outcome unavailable')),
      el('div', date(item.startedAt), 'meta'));
    if (item.error) attempt.append(el('p', copy(staffCopy.processing, item.error, 'This attempt needs technical review.')));
    attempts.append(attempt);
  }
  if (!attempts.children.length) attempts.append(el('li', 'No processing attempts yet.', 'empty'));
  detail.append(el('p', record.attention
    ? 'Automatic attempts ended. Review the attempt history and share the request reference with the person responsible for investigating processing failures.'
    : record.state === 'RETRY_REQUIRED' ? 'The processing service will make the next attempt. Staff can review the history here.'
      : 'The processing service is handling this submission. Staff can review progress here.', 'muted'),
  facts([['Last updated', date(record.updatedAt)], ['Attempts', record.attempts]], 'fact-strip'),
  el('h3', 'Processing attempts'), attempts, technical([['Original receipt', record.id], ['Processing error code', record.error]]));
}
function identityContent(record) {
  detail.append(sectionLinks([['overview', 'Permissions'], ['activity', 'Access history']]));
  if (view().section === 'activity') {
    const part = sectionContent('Access change history');
    part.append(history(record.events.slice().reverse(), true));
    detail.append(part);
    return;
  }
  detail.append(facts([
    ['Access status', statusOf(record)], ['Sign-in verification', copy(staffCopy.access, record.verification)], ['Account type', copy(staffCopy.access, record.type)],
  ], 'fact-strip'));
  const part = sectionContent('Employee permissions');
  if (actor.offboarding === false) part.append(el('p', 'Veronica handles permission removal and employee offboarding.', 'muted'));
  const list = el('ul', '', 'permission-list');
  for (const grant of record.grants) {
    const [name, description] = copy(staffCopy.permission, grant.operation, ['Permission details unavailable', 'Ask an administrator for its description.']);
    const li = el('li');
    li.append(el('strong', name), el('p', description),
      el('div', copy(staffCopy.access, grant.scope) + ' · ' + copy(staffCopy.access, grant.state), 'meta'));
    list.append(li);
  }
  if (!list.children.length) list.append(el('li', 'No employee permissions are listed.', 'empty'));
  part.append(list);
  if (actor.id === record.id) part.append(el('p', 'A different administrator must review changes to your own access.', 'muted'));
  if (record.state === 'PENDING' && record.verification !== 'VERIFIED' && record.type === 'human') {
    part.append(el('p', 'The employee needs to complete a verified sign-in before a workspace administrator can approve access.', 'muted'));
  }
  part.append(nextActions(record), technical([
    ['Employee reference', record.id], ['Access record version', record.version],
    ['Identity evidence', record.identityEvidence], ['Approval evidence', record.approvalEvidence],
    ['Responsibility reference', record.roleReference], ['Individual account evidence', record.individualAccountEvidence],
  ]));
  detail.append(part);
}
function renderDetail() {
  const current = view();
  const record = current.record;
  panel.classList.toggle('show-detail', current.open);
  detail.replaceChildren();
  if (!record) {
    detail.append(el('p', 'Select a record from the list to review it.', 'empty'));
    if (current.open) detail.prepend(button('Back to list', returnToList, 'secondary return-list'));
    return;
  }
  const heading = el('header', '', 'detail-head');
  heading.append(el('h2', titleOf(record)), chip(statusOf(record), record.safetyHold || (area === 'recovery' && record.attention)));
  if (draftFor(record) && current.section !== 'overview') {
    heading.append(button('Return to unsaved action', () => {
      current.section = 'overview';
      renderDetail();
      focus($('#action-title'));
    }, 'secondary'));
  }
  detail.append(button(area === 'cases' ? 'Back to requests' : 'Back to list', returnToList, 'secondary return-list'), heading);
  if (area === 'cases') caseContent(record);
  else if (area === 'registrations') registrationContent(record);
  else if (area === 'recovery') recoveryContent(record);
  else identityContent(record);
}

$('#identity-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api('/api/session', { identity: $('#identity').value });
    session(result.actor);
    if (result.error) setError($('#error'), result.error);
    else if (result.actor) focus($('#page-title'));
  } catch (issue) { setError($('#error'), issue); }
});
$('#sign-out').addEventListener('click', async () => {
  try { await api('/api/sign-out', {}); session(null); focus($('#identity')); }
  catch (issue) { setError($('#error'), issue); }
});
$('#sections').addEventListener('click', (event) => {
  const requested = event.target.dataset.area;
  if (!requested || requested === area || !permissions()[requested]) return;
  area = requested;
  detailRequest++;
  notice.textContent = '';
  setError($('#error'));
  updateArea();
});
filters.addEventListener('submit', (event) => { event.preventDefault(); view().cursors = ['']; loadList(); });
$('#previous').addEventListener('click', () => { if (view().cursors.length > 1) { view().cursors.pop(); loadList(); } });
api('/api/session').then((result) => {
  localSelection = result.local !== false;
  $('#demo-controls').hidden = !localSelection;
  filters.elements.assignment.querySelector('[value=unavailable]').hidden = result.local === undefined;
  options($('#identity'), result.choices, 'Choose a synthetic employee');
  options(filters.elements.state, result.states.map((id) => ({ id, label: copy(staffCopy.status, id, 'Other status') })), 'All statuses');
  options(filters.elements.category, result.categories.map((id) => ({ id, label: copy(staffCopy.category, id, 'Other category') })), 'All categories');
  session(result.actor);
  if (result.error) setError($('#error'), result.error);
}).catch((issue) => setError($('#error'), issue));
