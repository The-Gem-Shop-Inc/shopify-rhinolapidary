(() => {
  'use strict';
  const roots = document.querySelectorAll('[data-policy2-intake]');
  const randomKey = () => `browser-${crypto.randomUUID()}`;
  const widgetIds = new WeakMap();

  function showError(form, message) {
    const summary = form.querySelector('[data-error-summary]');
    summary.textContent = message;
    summary.hidden = false;
    summary.focus();
  }

  function clearError(form) {
    const summary = form.querySelector('[data-error-summary]');
    summary.hidden = true;
    summary.textContent = '';
  }

  function initTabs(root) {
    const tabs = [...root.querySelectorAll('[role=tab]')];
    tabs.forEach((tab, index) => {
      const select = () => tabs.forEach((candidate) => {
        const selected = candidate === tab;
        candidate.setAttribute('aria-selected', String(selected));
        candidate.tabIndex = selected ? 0 : -1;
        root.querySelector(`#${candidate.getAttribute('aria-controls')}`).hidden = !selected;
      });
      tab.addEventListener('click', select);
      tab.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const target = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        target.click(); target.focus();
      });
    });
  }

  function fillSelect(select, machines) {
    const first = select.options[0];
    select.replaceChildren(first);
    machines.forEach((machine) => select.add(new Option(machine.title, machine.machineKey)));
  }

  function machineValue(entry) {
    const value = (name) => entry.querySelector(`[name=${name}]`)?.value || '';
    return {
      machineKey: value('machineKey'), firstUseState: value('firstUseState') || 'UNKNOWN',
      ...(value('firstUseDate') ? { firstUseDate: value('firstUseDate') } : {}),
      ...(value('physicalSerial') ? { physicalSerial: value('physicalSerial') } : {}),
    };
  }

  function addMachine(root, machines) {
    const list = root.querySelector('[data-machine-list]');
    const maximum = Number(root.dataset.maxMachines || 5);
    if (list.children.length >= maximum) return;
    const fragment = root.querySelector('[data-machine-template]').content.cloneNode(true);
    const entry = fragment.querySelector('.machine-entry');
    const select = entry.querySelector('[data-machine-select]');
    fillSelect(select, machines);
    entry.querySelector('[name=firstUseState]').addEventListener('change', (event) => {
      const dated = event.target.value === 'DECLARED_DATE';
      const field = entry.querySelector('[data-date-field]');
      field.hidden = !dated; field.querySelector('input').required = dated;
      if (!dated) field.querySelector('input').value = '';
    });
    entry.querySelector('[data-remove-machine]').addEventListener('click', () => {
      entry.remove(); renumber(root);
    });
    list.append(fragment); renumber(root);
  }

  function renumber(root) {
    const entries = [...root.querySelectorAll('.machine-entry')];
    entries.forEach((entry, index) => {
      entry.querySelector('[data-machine-number]').textContent = String(index + 1);
      const button = entry.querySelector('[data-remove-machine]');
      button.hidden = entries.length === 1;
      button.setAttribute('aria-label', `Remove machine ${index + 1}`);
    });
    root.querySelector('[data-add-machine]').disabled = entries.length >= Number(root.dataset.maxMachines || 5);
  }

  function turnstileToken(root, form, kind) {
    if (root.dataset.demo === 'true') return `b08b2-test-pass:${kind === 'REGISTRATION' ? 'private_registration' : 'private_support'}:${location.hostname}:${crypto.randomUUID()}`;
    const token = form.dataset.turnstileToken;
    if (!token) throw new Error('Complete the verification challenge before sending.');
    return token;
  }

  function resetTurnstile(form) {
    delete form.dataset.turnstileToken;
    const widgetId = widgetIds.get(form);
    if (widgetId !== undefined && window.turnstile) window.turnstile.reset(widgetId);
  }

  function renderTurnstile(root) {
    if (root.dataset.demo === 'true' || !root.dataset.turnstileSiteKey || !window.turnstile) return;
    root.querySelectorAll('[data-intake-form]').forEach((form) => {
      const action = form.dataset.intakeForm === 'REGISTRATION' ? 'private_registration' : 'private_support';
      const widgetId = window.turnstile.render(form.querySelector('[data-turnstile]'), {
        sitekey: root.dataset.turnstileSiteKey, action,
        callback: (token) => { form.dataset.turnstileToken = token; },
        'expired-callback': () => resetTurnstile(form),
        'timeout-callback': () => resetTurnstile(form),
        'error-callback': () => resetTurnstile(form),
      });
      widgetIds.set(form, widgetId);
    });
  }

  function loadTurnstile(root) {
    if (root.dataset.demo === 'true' || !root.dataset.turnstileSiteKey) return;
    if (window.turnstile) { renderTurnstile(root); return; }
    let script = document.querySelector('script[data-policy2-turnstile]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true; script.defer = true; script.dataset.policy2Turnstile = 'true';
      document.head.append(script);
    }
    script.addEventListener('load', () => renderTurnstile(root), { once: true });
  }

  async function submit(root, form) {
    clearError(form);
    if (!form.reportValidity()) return;
    const kind = form.dataset.intakeForm;
    const data = new FormData(form);
    const payload = {
      schemaVersion: '1.0.0', kind,
      contact: { email: data.get('email'), ...(data.get('phone') ? { phone: data.get('phone') } : {}) },
    };
    if (kind === 'REGISTRATION') payload.machines = [...form.querySelectorAll('.machine-entry')].map(machineValue);
    else {
      payload.category = data.get('category'); payload.summary = data.get('summary');
      payload.safetyConcern = data.get('safetyConcern');
      if (data.get('machineKey')) payload.machineKey = data.get('machineKey');
    }
    const fingerprint = JSON.stringify(payload);
    if (form.dataset.submissionFingerprint !== fingerprint) {
      form.dataset.idempotencyKey = randomKey();
      form.dataset.submissionFingerprint = fingerprint;
    }
    payload.idempotencyKey = form.dataset.idempotencyKey;
    payload.turnstileToken = turnstileToken(root, form, kind);
    const button = form.querySelector('[type=submit]');
    const status = form.querySelector('[data-form-status]');
    button.disabled = true; status.textContent = 'Sending securely…';
    try {
      const response = await fetch(`${root.dataset.endpoint}/v1/intake/${kind === 'REGISTRATION' ? 'registration' : 'support'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'The request could not be sent.');
      const message = result.receipt.status === 'PROCESSING' ? 'Received securely and pending processing.'
        : result.receipt.status === 'NOT_ACCEPTED' ? 'The request was not accepted.'
          : 'Received for private review.';
      status.textContent = `${message} Receipt ${result.receipt.receiptId}.`;
      form.dataset.idempotencyKey = '';
      form.dataset.submissionFingerprint = '';
      delete form.dataset.turnstileToken;
    } catch (error) {
      status.textContent = '';
      showError(form, error.message || 'The request could not be sent. Your entries are still here.');
    } finally {
      button.disabled = false;
      resetTurnstile(form);
    }
  }

  async function init(root) {
    if (root.dataset.enabled !== 'true') return;
    initTabs(root);
    const response = await fetch(`${root.dataset.endpoint}/v1/catalog`);
    if (!response.ok) throw new Error('Machine choices are temporarily unavailable.');
    const catalog = await response.json();
    root.dataset.maxMachines = String(catalog.maxMachinesPerSubmission || root.dataset.maxMachines || 5);
    root.querySelectorAll('[data-machine-select]').forEach((select) => fillSelect(select, catalog.machines));
    addMachine(root, catalog.machines);
    root.querySelector('[data-add-machine]').addEventListener('click', () => addMachine(root, catalog.machines));
    root.querySelectorAll('[data-intake-form]').forEach((form) => form.addEventListener('submit', (event) => {
      event.preventDefault(); submit(root, form).catch((error) => showError(form, error.message));
    }));
    loadTurnstile(root);
  }
  roots.forEach((root) => init(root).catch((error) => {
    root.querySelectorAll('[data-intake-form]').forEach((form) => showError(form, error.message));
  }));
})();
