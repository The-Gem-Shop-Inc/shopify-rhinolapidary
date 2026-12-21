// Shared by the two intake forms and the optional receipt attachment panel.
// Loopback is the legacy SF05 fixture. The Trade gateway owns its own envelope.
const rhinoIntakeRequest = location.hostname === '127.0.0.1'
  ? (path, {method = 'GET', body} = {}) => fetch(path, {
      method, body, cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(path === '/v1/catalog' ? 10000 : 15000),
      headers: method === 'GET' ? {} : {'Content-Type': method === 'PUT' ? 'application/octet-stream' : 'application/json'}
    })
  : typeof rhinoCustomerGateway !== 'undefined' && rhinoCustomerGateway;

async function rhinoIntake(task, setup) {
  'use strict';
  const request = await rhinoIntakeRequest;
  const root = document.querySelector('[data-' + task + '-preview]');
  if (!request || !root) return;
  const $ = selector => root.querySelector(selector);
  const form = $('form'), review = $('[data-confirmation]'), receipt = $('[data-receipt]');
  const send = $('[data-send]'), edit = $('[data-edit]'), reviewButton = $('[data-review]');
  const sendLabel = send.textContent, error = $('[data-submission-error]'), status = $('[data-submission-status]');
  const retry = $('[data-catalog-retry]'), message = $('[data-catalog-status]');
  const registration = task === 'registration';
  const kind = task.toUpperCase();
  let snapshot, busy = false, uncertain = false, done = false;
  const text = (node, value) => { node.hidden = !value; node.textContent = value; };
  const fail = (node, value) => { text(node, value); node.focus(); };
  const panel = setup($, form, text, fail);

  async function loadCatalog() {
    retry.hidden = true;
    panel.control.disabled = reviewButton.disabled = true;
    message.textContent = 'Loading machine choices.';
    try {
      const response = await request('/v1/catalog');
      if (!response.ok) throw Error();
      const {machines, maxMachinesPerSubmission: max} = await response.json();
      if (!Array.isArray(machines) || !machines.length ||
          machines.some(m => typeof m.title !== 'string' || typeof m.machineKey !== 'string') ||
          new Set(machines.map(m => m.machineKey)).size !== machines.length ||
          (registration && (!Number.isInteger(max) || max < 1 || max > 25))) throw Error();
      panel.populate(machines, max);
      reviewButton.disabled = false;
      message.textContent = registration ? 'Choose your machine model.' : 'Select a model if you know it.';
    } catch {
      retry.hidden = false;
      reviewButton.disabled = registration;
      message.textContent = registration ? 'Machine choices could not load. No request was sent.'
        : 'Machine choices are unavailable. You can continue without identifying the machine.';
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || uncertain || done || reviewButton.disabled || !form.reportValidity()) return;
    const fields = panel.capture();
    if (!fields) return;
    snapshot = {schemaVersion: registration ? '1.1.0' : '1.0.0', kind,
      contact: {email: 'synthetic@example.invalid'}, ...fields, idempotencyKey: 'browser-' + crypto.randomUUID()};
    form.hidden = true;
    review.hidden = edit.disabled = send.disabled = false;
    send.textContent = sendLabel;
    text(error, '');
    status.textContent = '';
    review.querySelector('h2').focus();

    // Load only the fixed Liquid assets, once, when the customer reaches review.
    const assets = document.querySelector('template[data-evidence-assets]');
    if (assets) {
      const fragment = document.importNode(assets.content, true);
      fragment.querySelector('script').onerror = () => {
        $('[data-evidence-status]').textContent = $('[data-customer-evidence]').dataset.unavailable;
      };
      assets.replaceWith(fragment);
    }
  });

  edit.addEventListener('click', () => {
    if (busy || uncertain || done) return;
    review.hidden = true;
    form.hidden = false;
    snapshot = null;
    reviewButton.focus();
  });

  send.addEventListener('click', async () => {
    if (busy || done || !snapshot) return;
    const locked = uncertain;
    busy = uncertain = send.disabled = edit.disabled = true;
    text(error, '');
    status.textContent = 'Sending your request.';
    try {
      const turnstileToken = 'b08b2-test-pass:private_' + task + ':127.0.0.1:' + crypto.randomUUID();
      const response = await request('/v1/intake/' + task, {method:'POST', body:JSON.stringify({...snapshot, turnstileToken})});
      const {receipt: r} = await response.json();
      if (!response.ok) {
        // Only the first definitive validation rejection permits correction.
        if (![400, 422].includes(response.status) || locked) throw Error();
        uncertain = edit.disabled = false;
        status.textContent = '';
        fail(error, registration ? 'Review the information and try again.' : 'Review your information before trying again.');
        return;
      }
      if (!r || r.kind !== kind || !/^rcpt_[a-f0-9]{32}$/.test(r.receiptId) ||
          r.customerActivationPermitted !== false || r.productionAuthority !== false) throw Error();
      if (r.status === 'PROCESSING') {
        send.textContent = 'Check submission again';
        status.textContent = 'Your request is pending. Check again using the same submission.';
        return;
      }
      status.textContent = '';
      if (r.status === 'NOT_ACCEPTED') {
        done = true;
        fail(error, 'The request was not accepted. Return to support for assistance.');
        return;
      }
      if (r.status !== 'RECEIVED_FOR_PRIVATE_REVIEW' || r.targetCount !== (registration ? snapshot.machines.length : 1)) throw Error();
      $('[data-receipt-message]').textContent = panel.message(snapshot);
      $('[data-receipt-id]').textContent = r.receiptId;
      done = review.hidden = true;
      receipt.hidden = false;
      receipt.dispatchEvent(new Event('rhino:receipt'));
      receipt.querySelector('h2').focus();
    } catch {
      send.textContent = 'Retry same submission';
      status.textContent = 'The submitted information is retained on this page.';
      fail(error, 'We could not confirm receipt. Retry the same submission to avoid creating another request.');
    } finally {
      busy = false;
      send.disabled = done;
    }
  });

  $('[data-new]')?.addEventListener('click', () => {
    if (busy || !done) return;
    done = uncertain = false;
    snapshot = null;
    receipt.hidden = true;
    form.hidden = false;
    panel.restart();
  });
  retry.addEventListener('click', loadCatalog);
  await loadCatalog();
}
