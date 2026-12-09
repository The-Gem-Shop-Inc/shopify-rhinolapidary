import { randomBytes, randomUUID } from 'node:crypto';
import { Webhook } from 'standardwebhooks';
import { startB09B } from './b09b-local.mjs';
import decisions from '../../../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };

export function routingFixture() {
  const guildId = '100000000000000001';
  const channelId = '100000000000000002';
  const webhookId = '100000000000000003';
  const responsibilities = Object.fromEntries(['kevin','warehouse','sarah','avery','veronica','stephanie','coordination'].map((role, i) => [
    role, { guildId, channelId, webhookId, roleId: String(100000000000000010n + BigInt(i)), verified: true, mentionable: true },
  ]));
  return { mode: 'LOCAL_SYNTHETIC', guildId, responsibilities };
}

export function consolidatedFixture() {
  return { mode: 'LOCAL_SYNTHETIC', policyRevision: decisions.revision, revision: 'b10d-fixture-config',
    verificationReference: 'fixture-only-verification', guildId: '100000000000000001',
    channelId: '100000000000000002', webhookId: '100000000000000003',
    roles: Object.fromEntries(Object.keys(decisions.roles).map((role, index) => [role, {
      id: String(100000000000000010n + BigInt(index)), approved: true, mentionable: true,
    }])), assignmentAudiences: decisions.assignmentAudienceFixture };
}

export async function startB10C({ onEmail, onDiscord, b10d = false, routing = b10d ? consolidatedFixture() : routingFixture(), ...options } = {}) {
  const signingSecret = 'whsec_' + randomBytes(32).toString('base64');
  const signer = new Webhook(signingSecret);
  const messages = new Map();
  const emailCalls = [];
  const discordCalls = [];
  const warehouseCalls = [];
  const provider = async (request) => {
    const url = new URL(request.url);
    if (url.origin !== 'http://b10c-provider.invalid' || request.method !== 'POST') return new Response(null, { status: 404 });
    const payload = await request.json();
    if (b10d && url.pathname === '/warehouse') {
      warehouseCalls.push(payload);
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/discord' && url.search === '?wait=true') {
      discordCalls.push(payload);
      const id = 100000000000000000n + randomBytes(8).readBigUInt64BE() % 900000000000000000n;
      return await onDiscord?.(payload) || Response.json({ id: String(id),
        channel_id: request.headers.get('X-Synthetic-Channel'), webhook_id: request.headers.get('X-Synthetic-Webhook'),
        content: payload.content, embeds: payload.embeds, mention_roles: payload.allowed_mentions.roles, mentions: [], mention_everyone: false });
    }
    if (url.pathname !== '/emails') return new Response(null, { status: 404 });
    const key = request.headers.get('Idempotency-Key');
    const previous = messages.get(key);
    if (previous && JSON.stringify(payload) !== JSON.stringify(previous.payload)) return new Response(null, { status: 409 });
    const record = previous || { id: randomUUID(), payload };
    messages.set(key, record);
    emailCalls.push({ key, ...record });
    return await onEmail?.(record, emailCalls.length) || Response.json({ id: record.id });
  };
  const runtime = await startB09B({ ...options, notifications: true, responsibilities: true, scopedProof: true,
    b10c: { provider, routing, signingSecret, b10d } });
  async function event(record, kind, options = {}) {
    const date = options.date || new Date();
    const id = options.id || 'msg_' + randomUUID();
    const payload = options.payload || JSON.stringify({
      type: 'email.' + kind, created_at: (options.occurred || date).toISOString(),
      data: { email_id: record.id, to: record.payload.to, from: record.payload.from,
        ...(options.omitTag ? {} : { tags: { rhino_attempt: record.payload.tags[0].value } }), ...options.data },
    });
    const timestamp = String(Math.floor(date.getTime() / 1000));
    return fetch(runtime.url + '/fixture/resend-events', { method: 'POST', body: payload, headers: {
      Origin: runtime.url, 'Content-Type': 'application/json', 'Svix-Id': id, 'Svix-Timestamp': timestamp,
      'Svix-Signature': options.signature ?? signer.sign(id, date, payload),
    } });
  }
  return { ...runtime, event, emailCalls, discordCalls, warehouseCalls };
}
