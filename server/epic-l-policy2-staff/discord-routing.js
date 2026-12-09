'use strict';

const policy = require('../../data/epic-l-policy2-b10c-notification-channels.json');
const { discordTemplate, matchesDiscordMessage, safeJson } = require('./discord-transport');
const snowflake = /^[1-9][0-9]{16,19}$/;
const roleRefs = new Set(Object.values(policy.routes).flat());
const isSnowflake = (id) => typeof id === 'string' && snowflake.test(id);

function createDiscordRouting(config) {
  if (!config || config.mode !== 'LOCAL_SYNTHETIC' || !isSnowflake(config.guildId)) throw new Error('DISCORD_ROUTING_DISABLED');
  const approved = new Map();
  for (const [reference, binding] of Object.entries(config.responsibilities || {})) {
    if (!roleRefs.has(reference) || !binding || binding.verified !== true || typeof binding.mentionable !== 'boolean'
      || !isSnowflake(binding.roleId) || !isSnowflake(binding.channelId) || !isSnowflake(binding.webhookId)
      || binding.roleId === config.guildId || binding.guildId !== config.guildId) throw new Error('DISCORD_ROUTE_INVALID');
    if (binding.mentionable) approved.set(reference, Object.freeze({ reference, roleId: binding.roleId, channelId: binding.channelId, webhookId: binding.webhookId }));
  }
  return {
    resolve(key) {
      const roles = Object.hasOwn(policy.routes, key) ? policy.routes[key] : [];
      for (const [index, reference] of roles.entries()) {
        const route = approved.get(reference);
        if (route) return { ...route, routeKey: key, fallback: index > 0 };
      }
      return null;
    },
    payload(key, template, projection) {
      const route = this.resolve(key);
      if (!route) return null;
      const payload = discordTemplate(template, projection);
      payload.content = '<@&' + route.roleId + '>';
      payload.allowed_mentions.roles = [route.roleId];
      return { payload, route };
    },
  };
}

async function postStaffFixture(binding, rendered) {
  if (!binding || !rendered) return { reason: 'DISCORD_DESTINATION_UNVERIFIED' };
  const { payload, route } = rendered;
  try {
    const response = await binding.fetch('http://b10c-provider.invalid/discord?wait=true', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', 'X-Synthetic-Channel': route.channelId, 'X-Synthetic-Webhook': route.webhookId },
      body: JSON.stringify(payload),
    });
    const data = await safeJson(response);
    if (response.status === 200 && matchesDiscordMessage(data, payload, route.channelId, route.webhookId)) return { evidence: { messageId: data.id } };
    return { reason: [400,401,403,404,410].includes(response.status) ? 'DISCORD_REJECTED' : 'DISCORD_RESPONSE_INVALID' };
  } catch { return { reason: 'DISCORD_RESPONSE_LOST' }; }
}

module.exports = { createDiscordRouting, postStaffFixture };
