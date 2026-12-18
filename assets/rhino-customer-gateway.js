// B12A6 local synthetic client. No configurable host or production authority.
// Only a limited request function is shared with the deferred Trade form scripts.
const rhinoCustomerGateway = (() => {
  'use strict';
  const root = document.querySelector('[data-guest-session]');
  if (!root || location.origin !== 'https://shop.rhino.test:4443' || window.top !== window) return null;

  const api = 'https://api.rhino.test:4443';
  const bootstrap = '/v1/customer-session/bootstrap';
  const revoke = '/v1/customer-session/revoke';
  const verify = '/v1/customer-status/verify';
  const routes = new Map([
    ['/v1/catalog', 'GET'],
    ['/v1/intake/registration', 'POST'],
    ['/v1/intake/support', 'POST'],
    ['/v1/customer-status/read', 'POST'],
    ['/v1/customer-status/begin', 'POST'],
    [verify, 'POST'],
    ['/v1/customer-evidence/options', 'POST'],
    ['/v1/customer-evidence/reserve', 'POST']
  ]);
  const sample = /^\/v1\/customer-evidence\/sample\/(machine-photo|detail-photo|purchase-document)$/;
  const group = /^b11f4_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const panel = document.querySelector('[data-service-content]');
  const start = root.querySelector('[data-guest-start]');
  const consent = start.querySelector('input');
  const open = start.querySelector('button');
  const end = root.querySelector('[data-guest-end]');
  const notice = root.querySelector('[data-guest-notice]');
  const copy = root.dataset;
  const lifetime = new AbortController();
  // Send only an invalidation hint. The gateway remains authoritative even if
  // a suspended tab or a browser without BroadcastChannel misses the event.
  const tabs = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rhino-guest-v1') : null;
  let session, timer, rotating = false;
  tabs?.addEventListener('message', event => {
    if (session && event.data === 'invalidate') clear(copy.expired);
  });
  const requireValid = condition => {
    if (!condition) throw new Error('Unavailable');
  };
  const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
    && Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
  const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');

  function clear(message) {
    clearTimeout(timer);
    session = null;
    lifetime.abort();
    consent.checked = false;
    start.hidden = end.hidden = panel.hidden = true;
    panel.replaceChildren();
    notice.textContent = message;
    if (message) notice.focus();
  }

  function active() {
    if (session && Date.now() >= session.expiresAt) clear(copy.expired);
    requireValid(session && !lifetime.signal.aborted);
  }

  // Construct the entire transport envelope here. Callers cannot supply headers,
  // override credentials or redirect a request to a different host.
  async function wire(path, method, body, authority) {
    const headers = {'X-Rhino-Gateway': '1.0.0'};
    if (authority) {
      headers['X-Rhino-CSRF'] = authority.csrf;
      headers['X-Rhino-Time'] = String(Date.now());
      headers['X-Rhino-Nonce'] = nonce();
    }
    if (method !== 'GET') headers['Content-Type'] = method === 'PUT' ? 'application/octet-stream' : 'application/json';
    const timeout = AbortSignal.timeout(15000);
    const response = await fetch(api + path, {
      method, headers, body, mode: 'cors', credentials: 'include', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error',
      signal: path === revoke ? timeout : AbortSignal.any([timeout, lifetime.signal])
    });
    if (path !== revoke) requireValid(!lifetime.signal.aborted);
    return response;
  }

  async function establish(previous) {
    const response = await wire(bootstrap, 'POST', '{}');
    requireValid(response.status === 200);
    const next = await response.json();
    requireValid(exact(next, ['csrf', 'expiresAt']) && typeof next.csrf === 'string'
      && /^[a-f0-9]{64}$/.test(next.csrf) && Number.isSafeInteger(next.expiresAt)
      && next.expiresAt > Date.now() && next.expiresAt <= Date.now() + 1800000);
    if (previous) {
      requireValid(next.expiresAt === previous.expiresAt && next.csrf !== previous.csrf);
      tabs?.postMessage('invalidate');
    }
    requireValid(!lifetime.signal.aborted);
    session = next;
    clearTimeout(timer);
    timer = setTimeout(() => clear(copy.expired), next.expiresAt - Date.now());
  }

  function validate(path, data, body) {
    if (path === '/v1/catalog') {
      requireValid(exact(data, ['machines', 'maxMachinesPerSubmission']) && Array.isArray(data.machines)
        && data.machines.every(m => exact(m, ['title', 'machineKey'])));
    } else if (path.endsWith('/options')) {
      requireValid(exact(data, ['targets']) && Array.isArray(data.targets)
        && data.targets.every((t, i) => exact(t, ['index', 'purposes']) && t.index === i
          && Array.isArray(t.purposes) && t.purposes.every(p => ['PURCHASE','MACHINE_PHOTO','CARRIER','SAFETY','WARRANTY'].includes(p))));
    } else if (path.endsWith('/reserve')) {
      requireValid(exact(data, ['group', 'slots']) && group.test(data.group) && data.slots === body.samples.length);
    } else if (path.includes('/upload/')) {
      requireValid(exact(data, ['state', 'admission']) && data.state === 'QUARANTINED' && data.admission === false);
    } else if (path.endsWith('/begin')) {
      requireValid(exact(data, ['challenge', 'message']) && /^f5c_[a-f0-9]{32}$/.test(data.challenge));
    } else {
      const r = data.receipt;
      requireValid(exact(data, ['receipt']) && exact(r, ['receiptId','kind','state','status','targetCount',
        'receivedAt','updatedAt','customerActivationPermitted','productionAuthority']));
      requireValid(typeof r.receiptId === 'string' && /^rcpt_[a-f0-9]{32}$/.test(r.receiptId) && (!body.receipt || body.receipt === r.receiptId)
        && r.customerActivationPermitted === false && r.productionAuthority === false
        && ['REGISTRATION','SUPPORT'].includes(r.kind) && (!body.kind || r.kind === body.kind));
      const accepted = r.state === 'COMPLETED' && r.status === 'RECEIVED_FOR_PRIVATE_REVIEW';
      requireValid(accepted || (r.state === 'REJECTED' && r.status === 'NOT_ACCEPTED')
        || (['RECEIVED','PROCESSING','RETRY_REQUIRED'].includes(r.state) && r.status === 'PROCESSING'));
    }
  }

  async function request(path, {method = 'GET', body} = {}) {
    active();
    requireValid(!rotating && typeof path === 'string');
    const parts = path.split('/');
    const upload = parts.length === 6 && path.startsWith('/v1/customer-evidence/upload/')
      && group.test(parts[4]) && /^[0-2]$/.test(parts[5]);
    requireValid(routes.get(path) === method || (method === 'GET' && sample.test(path))
      || (method === 'PUT' && upload && body instanceof ArrayBuffer));
    const previous = session;
    const rotation = path === verify;
    if (rotation) rotating = end.disabled = true;
    try {
      const response = await wire(path, method, body, previous);
      active();
      requireValid(session === previous);
      if (response.status === 403) clear(copy.expired);
      // Never expose unknown errors, HTML or response headers to the panel.
      if (response.status === 422 || (rotation && response.status === 404)) {
        return {ok:false, status:response.status, json:async () => ({})};
      }
      const expected = path.endsWith('/begin') ? 202 : 200;
      requireValid(response.status === expected || (response.status === 202 && path.includes('/intake/')));
      if (sample.test(path)) {
        requireValid(response.headers.get('Content-Type') === 'application/octet-stream');
        const bytes = await response.arrayBuffer();
        active();
        return {ok:true, arrayBuffer:async () => bytes};
      }
      const data = await response.json();
      active();
      requireValid(session === previous);
      validate(path, data, method === 'POST' ? JSON.parse(body) : null);
      if (rotation) await establish(previous);
      if (path.endsWith('/begin')) return {ok:true, json:async () => ({challenge:data.challenge})};
      return {ok:true, json:async () => data};
    } catch {
      if (rotation && !lifetime.signal.aborted) clear(copy.expired);
      throw new Error('Unavailable');
    } finally {
      if (rotation) rotating = end.disabled = false;
    }
  }

  end.addEventListener('click', async () => {
    if (!session || rotating) return;
    const previous = session;
    clear('');
    tabs?.postMessage('invalidate');
    try {
      const response = await wire(revoke, 'POST', '{}', previous);
      requireValid(response.status === 204);
      notice.textContent = copy.ended;
    } catch {
      notice.textContent = copy.uncertain;
    }
    notice.focus();
  });
  window.addEventListener('pagehide', () => {
    tabs?.close();
    clear(copy.expired);
  }, {once:true});
  consent.checked = false;
  consent.addEventListener('change', () => { open.disabled = !consent.checked; });
  return new Promise(resolve => {
    open.addEventListener('click', async () => {
      if (!consent.checked || open.disabled || session) return;
      consent.disabled = open.disabled = true;
      notice.textContent = '';
      try {
        await establish();
        start.hidden = true;
        end.hidden = panel.hidden = false;
        resolve(request);
        panel.focus();
      } catch {
        if (lifetime.signal.aborted) return;
        consent.disabled = open.disabled = false;
        notice.textContent = copy.error;
        notice.focus();
      }
    });
  });
})();
