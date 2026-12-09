'use strict';

const decisions = require('../../data/epic-l-policy2-b10d-notification-decisions.json');
const { discordTemplate } = require('./discord-transport');
const snowflake = (value) => typeof value === 'string' && /^[1-9][0-9]{16,19}$/.test(value);
const keys = Object.keys(decisions.roles);

function consolidatedRouting(config, expectedMode) {
  if (config?.mode !== expectedMode || !['LOCAL_SYNTHETIC','HOSTED_SYNTHETIC'].includes(expectedMode)
    || config.policyRevision !== decisions.revision || !/^[a-z0-9_-]{8,80}$/i.test(config.revision || '')
    || !/^[a-z0-9_-]{8,80}$/i.test(config.verificationReference || '')
    || !snowflake(config.guildId) || !snowflake(config.channelId) || !snowflake(config.webhookId)
    || !config.roles || Object.keys(config.roles).sort().join() !== [...keys].sort().join()) throw new Error('DISCORD_CONFIGURATION_DENIED');
  const ids = new Set();
  for (const key of keys) {
    const role = config.roles[key];
    if (!snowflake(role?.id) || role.id === config.guildId || ids.has(role.id)
      || typeof role.approved !== 'boolean' || typeof role.mentionable !== 'boolean') throw new Error('DISCORD_ROLE_DENIED');
    ids.add(role.id);
  }
  const assignments = config.assignmentAudiences || {};
  for (const [key, value] of Object.entries(assignments)) {
    if (!Object.hasOwn(decisions.assignmentAudienceFixture, key) || !keys.includes(value)) throw new Error('DISCORD_ROLE_DENIED');
  }
  return {
    configRevision: config.revision,
    payload(routeKey, template, projection, assignedResponsibility) {
      const approvedRoute = Object.hasOwn(decisions.routes, routeKey) ? decisions.routes[routeKey] : [];
      const resolved = approvedRoute.map((name) => name === 'ASSIGNEE_AUDIENCE' ? assignments[assignedResponsibility] : name);
      const index = resolved.findIndex((name) => config.roles[name]?.approved && config.roles[name]?.mentionable);
      if (index < 0) return null;
      const name = resolved[index];
      const roleId = config.roles[name].id;
      const payload = discordTemplate(template, projection, { proof: expectedMode === 'HOSTED_SYNTHETIC' });
      payload.content = '<@&' + roleId + '>';
      payload.allowed_mentions.roles = [roleId];
      return { payload, route: { reference: name, roleId, channelId: config.channelId, webhookId: config.webhookId, fallback: index > 0 } };
    },
  };
}

module.exports = { consolidatedRouting };
