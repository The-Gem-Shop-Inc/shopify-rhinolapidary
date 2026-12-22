// Fixture-only v1.2 profile. Neither this source nor its output is a Shopify asset.
// The Trade forms receive a restricted request function, never private authority.
const rhinoCustomerGateway = (() => {
  'use strict';
  const root = document.querySelector('[data-guest-session]');
  if (!root || location.origin !== 'https://shop.rhino.test:4443' || window.top !== window ||
      window.__rhinoDisposableTradeProfile !== '1.2.0') return null;

  const api = 'https://api.rhino.test:4443';
  const bootstrap = '/v1/customer-session/bootstrap';
  const revoke = '/v1/customer-session/revoke';
  const verify = '/v1/customer-status/verify';
  const paths = new Map([
    ['/v1/catalog','GET'], ['/v1/intake/registration','POST'], ['/v1/intake/support','POST'],
    ['/v1/customer-status/read','POST'], ['/v1/customer-status/begin','POST'], [verify,'POST'],
    ['/v1/customer-evidence/options','POST'], ['/v1/customer-evidence/reserve','POST']
  ]);
  const sample = /^\/v1\/customer-evidence\/sample\/(machine-photo|detail-photo|purchase-document)$/;
  const group = /^b11f4_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const reference = /^rcpt_[a-f0-9]{32}$/;
  const examples = new Map([
    ['machine-photo',[2068,'c1e8002f27b8364341ba8f4a842a36fc82b420695dd1c3a25d7ca01a5dceeff1']],
    ['detail-photo',[5835,'cba0f623e00aa7cacf0bcf9fb207d3bdb3fda8195fb3475f71093cb7f5b0ef73']],
    ['purchase-document',[465,'556eb7d01e509f6e7e497d9ba719fbd2a6530e69a5a2fd46ffe5753b7456ba6d']]
  ]);
  const panel = document.querySelector('[data-service-content]');
  const start = root.querySelector('[data-guest-start]');
  const consent = start.querySelector('input');
  const open = start.querySelector('button');
  const end = root.querySelector('[data-guest-end]');
  const notice = root.querySelector('[data-guest-notice]');
  const copy = root.dataset;
  const lifetime = new AbortController();
  const demand = ok => { if (!ok) throw Error('Unavailable'); };
  const exact = (obj,...keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const bounded = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const distinct = (a, max) => Array.isArray(a) && bounded(a.length,1,max) && new Set(a).size === a.length;
  const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
    && new Date(value).toISOString() === value;
  let session, revokeOnly, revoking, timer, recovery, options, reservation, starting = false, rotating = false;

  // The fallback storage event carries a disposable, non-authoritative notification only.
  const signalKey = 'rhino-guest-v12-invalidate';
  let tabs;
  try { tabs = new BroadcastChannel(signalKey); } catch {}
  function invalidatePeers() {
    try { tabs?.postMessage('invalidate'); } catch { /* Channel closed on pagehide. */ }
    try {
      localStorage.setItem(signalKey,'invalidate');
      localStorage.removeItem(signalKey);
    } catch { /* No shared storage. The server must reject stale authority. */ }
  }
  function clear(message, exit) {
    clearTimeout(timer);
    session = recovery = options = reservation = null;
    revoking = false;
    revokeOnly = exit;
    lifetime.abort();
    consent.checked = false;
    start.hidden = panel.hidden = true;
    panel.replaceChildren();
    end.hidden = !exit;
    end.disabled = false;
    notice.textContent = message;
    if (message) notice.focus();
    if (exit) timer = setTimeout(() => clear(copy.expired), exit.expiresAt - Date.now());
  }
  function invalidate() {
    if (starting || session || revokeOnly || revoking) clear(copy.expired);
  }
  tabs?.addEventListener('message', event => { if (event.data === 'invalidate') invalidate(); });
  window.addEventListener('storage', event => {
    if (event.key === signalKey && event.newValue === 'invalidate') invalidate();
  });
  document.addEventListener('freeze', invalidate);
  window.addEventListener('pageshow', event => { if (event.persisted) invalidate(); });
  window.addEventListener('pagehide', () => { clear(''); tabs?.close(); }, {once:true});
  function active(previous) {
    if (session && Date.now() >= session.expiresAt) clear(copy.expired);
    demand(session && previous === session && !lifetime.signal.aborted);
  }

  // Only bootstrap omits CSRF. Each invocation, including confirmation, has its own nonce.
  async function wire(path, method, body, csrf, requestNonce, version) {
    const headers = {'X-Rhino-Gateway':'1.2.0','X-Rhino-Nonce':requestNonce,'X-Rhino-Time':String(Date.now())};
    if (path !== bootstrap) headers['X-Rhino-CSRF'] = csrf;
    if (method !== 'GET') headers['Content-Type'] = method === 'PUT' ? 'application/octet-stream' : 'application/json';
    if (method === 'PUT') headers['X-Rhino-Reservation-Version'] = String(version);
    const timeout = AbortSignal.timeout(15000);
    return fetch(api + path, {method,body,headers,credentials:'include',mode:'cors',cache:'no-store',
      referrerPolicy:'no-referrer',redirect:'error',
      signal:path === revoke ? timeout : AbortSignal.any([timeout,lifetime.signal])});
  }
  async function json(response) {
    demand(response.headers.get('Content-Type') === 'application/json' && !response.headers.has('Content-Encoding'));
    const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await response.arrayBuffer());
    const value = JSON.parse(text);
    demand(text === JSON.stringify(value));
    return value;
  }
  async function establish(body, previous) {
    const fresh = nonce();
    demand(fresh !== body.verificationNonce);
    const response = await wire(bootstrap,'POST',JSON.stringify(body),null,fresh);
    demand(response.status === 200);
    const next = await json(response);
    demand(!lifetime.signal.aborted && exact(next,'csrf','expiresAt') &&
      typeof next.csrf === 'string' && /^[a-f0-9]{64}$/.test(next.csrf) &&
      bounded(next.expiresAt,Date.now()+1,Date.now()+1800000));
    if (previous) {
      active(previous);
      demand(next.csrf !== previous.csrf && next.expiresAt === previous.expiresAt);
      invalidatePeers();
    }
    session = next;
    clearTimeout(timer);
    timer = setTimeout(() => clear(copy.expired), next.expiresAt - Date.now());
  }

  async function checkBytes(bytes, name) {
    const pin = examples.get(name);
    demand(pin && bytes.byteLength === pin[0]);
    demand(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))) === pin[1]);
  }
  function checkReceipt(data, path, status, input) {
    demand(exact(data,'receipt'));
    const r = data.receipt;
    demand(exact(r,'receiptId','kind','state','status','targetCount','receivedAt','updatedAt',
      'productionAuthority','customerActivationPermitted') && r.productionAuthority === false &&
      r.customerActivationPermitted === false && typeof r.receiptId === 'string' && reference.test(r.receiptId) &&
      ['SUPPORT','REGISTRATION'].includes(r.kind) && (r.targetCount === null || bounded(r.targetCount,0,5)) &&
      timestamp(r.receivedAt) && timestamp(r.updatedAt) && r.receivedAt <= r.updatedAt);
    if (path.includes('/intake/')) {
      demand(r.kind === input.kind);
      if (r.state === 'REJECTED') return demand(status === 200 && r.status === 'NOT_ACCEPTED');
      if (r.state !== 'COMPLETED') return demand(status === 202 && r.status === 'PROCESSING' &&
        ['PROCESSING','RECEIVED','RETRY_REQUIRED'].includes(r.state));
      demand(r.targetCount === (r.kind === 'SUPPORT' ? 1 : input.machines.length));
    } else {
      demand(r.receiptId === (path === verify ? recovery.receipt : input.receipt));
    }
    demand(status === 200 && r.state === 'COMPLETED' && r.status === 'RECEIVED_FOR_PRIVATE_REVIEW' &&
      bounded(r.targetCount,1,r.kind === 'SUPPORT' ? 1 : 5));
  }
  function validate(path, data, status, input) {
    if (path === '/v1/catalog') {
      demand(exact(data,'maxMachinesPerSubmission','machines') && data.maxMachinesPerSubmission === 5 &&
        Array.isArray(data.machines) && distinct(data.machines.map(m => m.machineKey),500) &&
        data.machines.every(m => exact(m,'title','machineKey') && typeof m.title === 'string' &&
          bounded([...m.title].length,1,512) && typeof m.machineKey === 'string' && /^[a-z0-9-]+:[0-9]{1,24}$/.test(m.machineKey)));
    } else if (path.endsWith('/begin')) {
      demand(exact(data,'challenge','message') && typeof data.challenge === 'string' &&
        /^f5c_[a-f0-9]{32}$/.test(data.challenge) &&
        data.message === 'If recovery is available, use the verification code supplied by the separate local fixture.');
      recovery = {challenge:data.challenge,receipt:input.receipt};
    } else if (path.endsWith('/options')) {
      demand(exact(data,'targets') && Array.isArray(data.targets) && bounded(data.targets.length,1,5) &&
        data.targets.every((t,i) => exact(t,'index','purposes') && t.index === i && distinct(t.purposes,5) &&
          t.purposes.every(p => ['PURCHASE','MACHINE_PHOTO','SAFETY','CARRIER','WARRANTY'].includes(p))));
      options = {receipt:input.receipt,targets:structuredClone(data.targets)};
      reservation = null;
    } else if (path.endsWith('/reserve')) {
      demand(exact(data,'group','slots','version') && typeof data.group === 'string' && group.test(data.group) &&
        data.slots === input.samples.length && bounded(data.version,0,2));
      if (reservation) demand(data.group === reservation.group && data.version >= reservation.version);
      reservation = {...data,input};
    } else if (path.includes('/upload/')) {
      demand(exact(data,'state','admission') && data.state === 'QUARANTINED' && data.admission === false);
    } else checkReceipt(data,path,status,input);
  }

  async function request(path, {method='GET',body,version}={}) {
    const previous = session;
    active(previous);
    demand(!rotating && typeof path === 'string');
    const name = sample.exec(path)?.[1];
    const upload = /^\/v1\/customer-evidence\/upload\/([^/]+)\/([0-2])$/.exec(path);
    demand((paths.has(path) && paths.get(path) === method) || (name && method === 'GET') ||
      (upload && method === 'PUT' && body instanceof ArrayBuffer));
    const input = method === 'POST' ? JSON.parse(body) : null;
    if (method === 'GET') demand(body === undefined);
    if (path.endsWith('/reserve')) {
      demand(options && input.receipt === options.receipt && bounded(input.targetIndex,0,4) &&
        options.targets[input.targetIndex]?.purposes.includes(input.purpose) &&
        distinct(input.samples,3) && input.samples.every(s => examples.has(s)) &&
        !(input.purpose === 'MACHINE_PHOTO' && input.samples.includes('purchase-document')));
      if (reservation) demand(body === JSON.stringify(reservation.input));
    }
    if (upload) {
      const acknowledged = reservation;
      demand(acknowledged && upload[1] === acknowledged.group && version === acknowledged.version);
      body = body.slice(0);
      await checkBytes(body, acknowledged.input.samples[Number(upload[2])]);
      active(previous);
      demand(!rotating && reservation === acknowledged);
    }
    const rotation = path === verify;
    if (rotation) rotating = end.disabled = true;
    try {
      if (rotation) demand(recovery && input.challenge === recovery.challenge);
      const attempt = nonce();
      const response = await wire(path,method,body,previous.csrf,attempt,version);
      active(previous);
      if (!response.ok) {
        if (rotation) throw Error('Unavailable');
        if (response.status === 403) {
          // No data access after ordinary denial. Retain only an explicit exit.
          clear(copy.expired,{csrf:previous.csrf,expiresAt:previous.expiresAt});
          invalidatePeers();
          throw Error('Unavailable');
        }
        const error = await json(response);
        active(previous);
        demand(response.status === 422 && exact(error,'code') && error.code === 'UNAVAILABLE');
        return {ok:false,status:422,json:async () => ({})};
      }
      const expected = path.endsWith('/begin') ? 202 : 200;
      demand(response.status === expected || (path.includes('/intake/') && response.status === 202));
      if (name) {
        demand(response.headers.get('Content-Type') === 'application/octet-stream' && !response.headers.has('Content-Encoding'));
        const bytes = await response.arrayBuffer();
        await checkBytes(bytes,name);
        active(previous);
        return {ok:true,arrayBuffer:async () => bytes};
      }
      const data = await json(response);
      active(previous);
      demand(rotation || !rotating);
      validate(path,data,response.status,input);
      if (rotation) {
        recovery = null;
        await establish({mode:'ROTATION_CONFIRM',challenge:input.challenge,verificationNonce:attempt},previous);
        active(session);
      }
      return {ok:true,json:async () => data};
    } catch {
      if (rotation) {
        if (!lifetime.signal.aborted) clear(copy.expired);
        invalidatePeers();
      }
      throw Error('Unavailable');
    } finally {
      if (rotation) rotating = end.disabled = false;
    }
  }

  end.addEventListener('click',async () => {
    const exit = session || revokeOnly;
    if (!exit || rotating) return;
    clear(copy.uncertain);
    revoking = true;
    invalidatePeers();
    try {
      demand(Date.now() < exit.expiresAt);
      const response = await wire(revoke,'POST','{}',exit.csrf,nonce());
      demand(response.status === 204 && !response.headers.has('Content-Type') && !response.body);
      if (revoking) {
        notice.textContent = copy.ended;
        notice.focus();
      }
    } catch { /* The unconfirmed notice stays in place. */ }
    finally { revoking = false; }
  });
  consent.checked = false;
  consent.addEventListener('change', () => { open.disabled = !consent.checked; });
  return new Promise(resolve => {
    open.addEventListener('click',async () => {
      if (!consent.checked || open.disabled || starting || session || lifetime.signal.aborted) return;
      starting = consent.disabled = open.disabled = true;
      notice.textContent = '';
      try {
        await establish({mode:'START_OR_RESUME'});
        active(session);
        start.hidden = true;
        end.hidden = panel.hidden = false;
        resolve(request);
        panel.focus();
      } catch {
        if (lifetime.signal.aborted) return;
        consent.checked = consent.disabled = false;
        open.disabled = true;
        notice.textContent = copy.error;
        notice.focus();
      } finally { starting = false; }
    });
  });
})();
