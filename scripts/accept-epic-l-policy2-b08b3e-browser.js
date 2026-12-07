(() => {
  'use strict';

  const PROOF = 'https://rhino-policy2-intake-proof.mayhemmojomeister.workers.dev';
  const EXPECTED_ASSET_SHA256 = '64310c2f5e26506e0694e33699373da8dda812cc2356dd35c636687f02f71cd3';
  const OTHER_PROOF_RECEIPT = 'rcpt_fb500024c1444183996a351edccdec7a';
  const REPORTABLE_CODES = new Set([
    'TURNSTILE_REJECTED', 'TURNSTILE_EXPIRED_OR_REPLAYED', 'TURNSTILE_ACTION_MISMATCH',
    'TURNSTILE_HOSTNAME_MISMATCH', 'TURNSTILE_UNAVAILABLE', 'TURNSTILE_CONFIGURATION_INVALID',
    'TURNSTILE_TOKEN_REPLAYED', 'TURNSTILE_TOKEN_REQUIRED', 'RECEIPT_NOT_FOUND', 'IDEMPOTENCY_CONFLICT', 'RATE_LIMITED',
  ]);

  // This runs as a local snippet in an ordinary authenticated browser.
  function installHarness(proof, onResult = () => {}) {
    if (location.origin !== proof) throw new Error('Proof origin required');
    const originalFetch = window.fetch;
    const original = originalFetch.bind(window);
    const registration = '/v1/intake/registration';
    const support = '/v1/intake/support';
    const form = (kind) => document.querySelector(`form[data-intake-form="${kind}"]`);
    const safeId = (id) => /^rcpt_[a-z0-9_]{16,80}$/.test(id || '') ? id : null;
    let phase = 'invalid';
    let expired;
    let first;
    let result;
    let submitted = false;

    async function summarize(response) {
      const body = await response.clone().json().catch(() => ({}));
      return {
        body,
        summary: {
          status: response.status,
          code: REPORTABLE_CODES.has(body.error?.code) ? body.error.code : null,
          receipt: safeId(body.receipt?.receiptId),
          pending: body.receipt?.status === 'PROCESSING',
          at: new Date().toISOString(),
        },
      };
    }

    async function post(path, payload) {
      return (await summarize(await original(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      }))).summary;
    }

    window.fetch = async (url, init) => {
      const target = new URL(url, proof);
      if (target.origin !== proof || ![registration, support].includes(target.pathname) || init?.method !== 'POST') {
        return original(url, init);
      }
      const payload = JSON.parse(init.body);
      if (payload.contact?.email !== 'synthetic@example.invalid') throw new Error('Synthetic contact required');
      const current = phase;
      const expectedPath = current === 'wrong-action' ? support : registration;
      if (submitted || target.pathname !== expectedPath) throw new Error('Use the form named in the terminal');
      submitted = true;
      if (current === 'invalid' && target.pathname === registration) {
        expired = { payload, capturedAt: Date.now() };
      }
      let outgoing = payload;
      if (current === 'invalid' && target.pathname === registration) {
        outgoing = { ...payload, turnstileToken: 'invalid-b08b3e-proof-token' };
      }
      const wrongAction = current === 'wrong-action' && target.pathname === support;
      if (wrongAction) {
        outgoing = { ...first.payload, turnstileToken: payload.turnstileToken };
      }
      const response = await original(wrongAction ? registration : url, { ...init, body: JSON.stringify(outgoing) });
      const { body, summary } = await summarize(response);
      if (target.pathname === registration && current === 'fresh' && response.ok) first = { payload, capability: body.receiptToken, id: summary.receipt };
      const retry = current === 'fresh' ? expired : current === 'durable-retry' ? first : null;
      result = {
        ...summary, phase: current,
        ...(retry ? {
          stableIdentity: payload.idempotencyKey === retry.payload.idempotencyKey,
          replacedToken: payload.turnstileToken !== retry.payload.turnstileToken,
        } : {}),
      };
      onResult(result);
      // Model an ambiguous response after a real durable acknowledgement. This lets the
      // unchanged form exercise its native retry without inventing an idempotency key.
      if (current === 'fresh' && first) return new Response('{}', { status: 503 });
      return response;
    };

    return {
      setPhase(next) { phase = next; result = null; submitted = false; },
      result() { return result; },
      resetObserved() { return form('REGISTRATION').dataset.turnstileToken !== expired.payload.turnstileToken; },
      async replay() { return post(registration, first.payload); },
      async expire() {
        if (!expired || Date.now() - expired.capturedAt < 305_000) return null;
        return post(registration, expired.payload);
      },
      remainingSeconds() { return Math.max(0, Math.ceil((expired.capturedAt + 305_000 - Date.now()) / 1000)); },
      async receiptChecks() {
        async function read(id, capability) {
          const response = await original(`/v1/receipts/${id}`, {
            headers: capability ? { Authorization: `Receipt ${capability}` } : {},
          });
          return (await summarize(response)).summary;
        }
        return {
          missing: await read(first.id),
          correct: await read(first.id, first.capability),
          foreign: await read(OTHER_PROOF_RECEIPT, first.capability),
        };
      },
      dispose() { window.fetch = originalFetch; expired = first = result = null; },
    };
  }

  async function showChecklist() {
    if (location.origin !== PROOF || location.pathname !== '/' || !document.querySelector('.machine-entry')) {
      throw new Error('Open the initialized proof form after signing in through Access');
    }
    if (document.getElementById('b08b3e-checklist')) return;
    const panel = document.createElement('section');
    panel.id = 'b08b3e-checklist';
    const title = document.createElement('h2');
    title.textContent = 'B08B-3E verification checks';
    const instruction = document.createElement('p');
    instruction.setAttribute('role', 'status');
    const next = document.createElement('button');
    next.type = 'button';
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = 'Close checklist';
    const output = document.createElement('pre');
    panel.append(title, instruction, next, stop, output);
    document.querySelector('[data-policy2-intake]').prepend(panel);

    next.hidden = true;
    stop.hidden = true;
    instruction.textContent = 'Checking the deployed verification script…';
    let deployedAsset;
    try {
      const response = await fetch('/intake.js', { cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error('Asset unavailable');
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      deployedAsset = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      instruction.textContent = 'The protected verification script could not be read. Open a fresh proof tab after signing in and run the checklist again.';
      return;
    }
    if (deployedAsset !== EXPECTED_ASSET_SHA256) {
      instruction.textContent = 'The verification script did not match the approved deployment. Stop here and report an asset mismatch.';
      return;
    }
    stop.hidden = false;
    const report = { deployedAssetSha256: deployedAsset };
    let advance;
    const prompt = (message, label, action) => {
      instruction.textContent = message;
      next.hidden = !action;
      next.textContent = label || '';
      advance = action;
    };
    const record = () => { output.textContent = JSON.stringify(report, null, 2); };
    const finish = (message) => {
      harness.dispose();
      prompt(message);
      record();
    };
    const step = (phase, message) => {
      harness.setPhase(phase);
      prompt(message);
    };
    const expire = async () => {
      const seconds = harness.remainingSeconds();
      if (seconds) {
        prompt(`Keep this tab open. Wait ${seconds} seconds so the unused token expires.`, 'Check expiry', expire);
        return;
      }
      report.expired = await harness.expire();
      finish('Checks finished. Share only the sanitized results shown here, then close the tab.');
    };
    const harness = installHarness(PROOF, (result) => {
      report[result.phase] = result;
      record();
      switch (result.phase) {
        case 'invalid':
          if (result.status !== 403 || result.code !== 'TURNSTILE_REJECTED') break;
          prompt('After the form shows an error, continue to the unchanged retry.', 'Continue to retry', () => {
            report.widgetReset = harness.resetObserved();
            step('fresh', 'Keep the same fields. Complete verification and send again. The checklist simulates a lost response, so the form will show an error.');
          });
          return;
        case 'fresh':
          if (result.status !== 202 || !result.receipt) break;
          prompt('After the form shows the simulated error, continue to recover the same receipt.', 'Continue to recovery', () => {
            step('durable-retry', 'Keep the same fields. Complete the new verification and send the form again.');
          });
          return;
        case 'durable-retry':
          if (result.status !== 202 || result.receipt !== report.fresh.receipt) break;
          prompt('After the form shows the receipt, continue to check receipt access and a used response.', 'Check receipt and replay', async () => {
            report.replay = await harness.replay();
            report.receiptAccess = await harness.receiptChecks();
            record();
            step('wrong-action', 'Choose Ask for support. Use synthetic@example.invalid, select the troubleshooting topic, enter SYNTHETIC: verification action check, and select No for safety. Verify and click Send support request. The expected result is a verification error.');
          });
          return;
        case 'wrong-action':
          prompt('Continue to test the unused response after its expiry.', 'Check expiry', expire);
          return;
      }
      finish('An unexpected result stopped the checklist. Share only the sanitized results shown here.');
    });
    stop.addEventListener('click', () => { harness.dispose(); panel.remove(); });
    next.addEventListener('click', async () => {
      next.hidden = true;
      try {
        await advance();
      } catch {
        finish('The check was interrupted. Share only the sanitized results shown here.');
      }
    });
    prompt('Choose one machine model using the prefilled synthetic email. Complete registration verification and click Send registration. The checklist sends a deliberately invalid response for this first check, so the form will show an error.');
  }

  if (typeof module === 'object' && module.exports) module.exports = { installHarness, showChecklist, PROOF };
  else showChecklist();
})();
