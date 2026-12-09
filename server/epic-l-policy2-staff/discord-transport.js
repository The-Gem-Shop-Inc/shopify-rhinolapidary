'use strict';

const policy = require('../../data/epic-l-policy2-b10b-discord-templates.json');
const support = require('../../data/epic-l-policy2-support-safety-contract.json');
const states = new Set(support.stateMachine.states);
const snowflake = /^[1-9][0-9]{16,19}$/;
const webhook = /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/([1-9][0-9]{16,19})\/[A-Za-z0-9_-]{32,128}$/;
const retiredOrigin = 'https://rhino-policy2-staff-proof.mayhemmojomeister.workers.dev';
const severityNames = { serious: 'Serious', safety_review: 'Safety review', ordinary: 'Ordinary' };
const stateNames = {
  SUBMITTED: 'Submitted', ACKNOWLEDGED: 'Acknowledged', TRIAGED: 'Triaged', SAFETY_HOLD: 'Safety hold',
  RECOVERY_REQUIRED: 'Recovery required', RESOLVED: 'Resolved', CLOSED: 'Closed',
  WAITING_CUSTOMER: 'Waiting for customer', GUIDANCE_ACTIVE: 'Guidance in progress', PARTS_SUPPORT: 'Parts support',
  MANUFACTURER_ESCALATED: 'Manufacturer review',
  CARRIER_CLAIM_ASSISTANCE: 'Carrier claim assistance',
};

function internalLink(origin, allowedOrigins, reference) {
  if (typeof origin !== 'string' || !allowedOrigins.includes(origin) || origin === retiredOrigin
    || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(origin)
    || /(?:^|\.)(?:localhost|invalid|local)$/.test(new URL(origin).hostname)
    || /^[\d.]+$/.test(new URL(origin).hostname)) throw new TypeError('DISCORD_CASE_ORIGIN_DENIED');
  return new URL('/?request=' + encodeURIComponent(reference), origin).href;
}

function discordTemplate(kind, { caseReference, severity, state }, { proof = false, origin, allowedOrigins = policy.activeHostedOrigins } = {}) {
  const template = Object.hasOwn(policy.templates, kind) && policy.templates[kind];
  if (!template || typeof caseReference !== 'string' || !/^case_[A-Za-z0-9_-]{8,80}$/.test(caseReference)
    || !template.severity.includes(severity) || !states.has(state) || (proof && kind !== policy.proof.template)) {
    throw new TypeError('DISCORD_ALERT_INVALID');
  }
  const embed = {
    title: proof ? 'Synthetic test — ' + template.title : template.title,
    color: template.color,
    fields: [
      { name: 'Case reference', value: caseReference, inline: false },
      { name: 'Severity', value: severityNames[severity], inline: true },
      { name: 'Case state', value: stateNames[state], inline: true },
    ],
  };
  if (origin !== undefined) {
    if (proof) throw new TypeError('DISCORD_PROOF_LINK_DISABLED');
    embed.url = internalLink(origin, allowedOrigins, caseReference);
  }
  return { embeds: [embed], allowed_mentions: { parse: [], users: [], roles: [], replied_user: false } };
}

async function safeJson(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      size += value.byteLength;
      if (size > 16384) return null;
      body += decoder.decode(value, { stream: true });
    }
  } catch { return null; }
  finally { await reader.cancel().catch(() => {}); }
}

function retryDelay(header, body) {
  const seconds = [typeof header === 'string' && /^\d+(?:\.\d+)?$/.test(header) ? Number(header) : null, body?.retry_after]
    .filter((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER / 1000);
  return seconds.length ? Math.ceil(Math.max(...seconds) * 1000) : null;
}

function matchesDiscordMessage(data, payload, channelId, webhookId, expectedId) {
  const expected = payload.embeds[0];
  const embed = data?.embeds?.[0];
  const fields = embed?.fields;
  return typeof data?.id === 'string' && snowflake.test(data.id) && (!expectedId || data.id === expectedId)
    && data.channel_id === channelId && data.webhook_id === webhookId && Array.isArray(data.embeds) && data.embeds.length === 1
    && (data.content || '') === (payload.content || '') && !data.attachments?.length && !data.components?.length
    && !data.mention_everyone && !data.mentions?.length
    && (payload.content ? (Array.isArray(data.mention_roles) && data.mention_roles.length === 1
      && data.mention_roles[0] === payload.allowed_mentions.roles[0]) : !data.mention_roles?.length)
    && !embed?.url && !embed?.description && !embed?.image && !embed?.thumbnail && !embed?.author && !embed?.footer
    && embed?.title === expected.title && embed.color === expected.color
    && Array.isArray(fields) && fields.length === expected.fields.length
    && fields.every((field, index) => field?.name === expected.fields[index].name && field?.value === expected.fields[index].value);
}

function createDiscordTransport({ endpoint, channelId, guildId, fetcher = fetch, timeoutMs = 5000 }) {
  const id = typeof endpoint === 'string' && webhook.exec(endpoint)?.[1];
  if (!id || typeof channelId !== 'string' || !snowflake.test(channelId)
    || (guildId !== undefined && (typeof guildId !== 'string' || !snowflake.test(guildId)))) throw new TypeError('DISCORD_CONFIGURATION_DENIED');
  const path = new URL(endpoint);
  path.pathname = path.pathname.replace('/api/webhooks/', '/api/v10/webhooks/');
  let verified = false;

  async function exchange(url, method, body) {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetcher(url, {
        method, signal, redirect: 'manual',
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      const data = response.ok || response.status === 429 ? await safeJson(response) : null;
      if (!response.ok && response.status !== 429) await response.body?.cancel().catch(() => {});
      if (signal.aborted) return { reason: 'DISCORD_TIMEOUT' };
      return { status: response.status, data, delayMs: response.status === 429 ? retryDelay(response.headers.get('Retry-After'), data) : null };
    } catch {
      return { reason: signal.aborted ? 'DISCORD_TIMEOUT' : 'DISCORD_RESPONSE_LOST' };
    }
  }

  function messageEvidence(data, payload, expectedId) {
    if (!matchesDiscordMessage(data, payload, channelId, id, expectedId)) return null;
    return { messageId: data.id, channelId };
  }
  return {
    async preflight() {
      const { status, data } = await exchange(path, 'GET');
      verified = status === 200 && data?.type === 1 && data.id === id && data.channel_id === channelId
        && (guildId === undefined || data.guild_id === guildId)
        && ['HRDE', 'HRDE — Helping Rhino Do Everything'].includes(data.name);
      return verified ? { channelId, webhookId: id } : null;
    },
    async deliver(projection) {
      if (!verified) return { reason: 'DISCORD_DESTINATION_UNVERIFIED' };
      const payload = discordTemplate('safety', projection, { proof: true });
      return send(payload);
    },
    async deliverRouted({ route, payload }) {
      if (!verified || route.channelId !== channelId || route.webhookId !== id || !snowflake.test(route.roleId)
        || payload.content !== '<@&' + route.roleId + '>' || payload.allowed_mentions.roles.length !== 1
        || payload.allowed_mentions.roles[0] !== route.roleId || payload.allowed_mentions.parse.length
        || payload.allowed_mentions.users.length || payload.allowed_mentions.replied_user !== false) {
        return { reason: 'DISCORD_DESTINATION_UNVERIFIED' };
      }
      return send(payload);
    },
    async lookup(messageId, projection) {
      if (!verified || typeof messageId !== 'string' || !snowflake.test(messageId)) return null;
      const url = new URL(path);
      url.pathname += '/messages/' + messageId;
      const { status, data } = await exchange(url, 'GET');
      return status === 200 ? messageEvidence(data, discordTemplate('safety', projection, { proof: true }), messageId) : null;
    },
  };

  async function send(payload) {
      const url = new URL(path);
      url.searchParams.set('wait', 'true');
      const result = await exchange(url, 'POST', payload);
      if (result.reason) return result;
      if (result.status === 429) return { reason: 'DISCORD_RATE_LIMITED', delayMs: result.delayMs };
      if ([400, 401, 403, 404, 405, 413, 415, 422].includes(result.status)) return { reason: 'DISCORD_REJECTED' };
      if (result.status >= 300 && result.status < 400) return { reason: 'DISCORD_REDIRECT_DENIED' };
      if (result.status >= 500) return { reason: 'DISCORD_SERVER_OUTCOME_UNKNOWN' };
      const evidence = result.status === 200 ? messageEvidence(result.data, payload) : null;
      return evidence ? { reason: 'DISCORD_MESSAGE_CREATED', evidence } : { reason: 'DISCORD_RESPONSE_INVALID' };
  }
}

module.exports = { createDiscordTransport, discordTemplate, matchesDiscordMessage, safeJson };
