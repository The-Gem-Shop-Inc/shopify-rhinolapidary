'use strict';

const decisions = require('../../data/epic-l-policy2-b10d-notification-decisions.json');
const successor = require('../../data/epic-l-policy2-b10e-discord-audiences.json');
const { discordTemplate } = require('./discord-transport');
const snowflake = (value) => typeof value === 'string' && /^[1-9][0-9]{16,19}$/.test(value);
const sameKeys = (left, right) => Object.keys(left || {}).sort().join() === Object.keys(right).sort().join();
const revisedKeys = ['mode','policyRevision','audienceRevision','revision','verificationReference','guildId','channelId','webhookId','roles','membership'];

function approvedMembership(membership) {
  return sameKeys(membership, successor.membership) && Object.entries(successor.membership).every(([employee, approved]) => {
    const actual = membership[employee];
    return Array.isArray(actual) && actual.length === approved.length && approved.every((role) => actual.includes(role));
  });
}

function preferredAssignment(membership, responsibility, category) {
  if (!Object.hasOwn(membership, responsibility)) return undefined;
  const preferences = successor.assignmentPreferences[responsibility];
  const work = Object.hasOwn(decisions.routes, category) ? category : 'COORDINATION';
  const preference = Object.hasOwn(preferences, work) ? preferences[work] : preferences.default;
  return membership[responsibility].includes(preference) ? preference : undefined;
}

function configuredRoute(routeKey, mode, revised) {
  if (revised && routeKey === 'SERIOUS_SAFETY' && mode === 'HOSTED_SYNTHETIC') return [successor.hostedIncidentAudience];
  if (revised && Object.hasOwn(successor.routeOverrides, routeKey)) return successor.routeOverrides[routeKey];
  return Object.hasOwn(decisions.routes, routeKey) ? decisions.routes[routeKey] : [];
}

function consolidatedRouting(config, expectedMode) {
  const revised = config?.audienceRevision === successor.revision;
  const roleDefinitions = revised ? successor.roles : decisions.roles;
  const keys = Object.keys(roleDefinitions);
  if (config?.mode !== expectedMode || !['LOCAL_SYNTHETIC','HOSTED_SYNTHETIC'].includes(expectedMode)
    || config.policyRevision !== decisions.revision || !/^[a-z0-9_-]{8,80}$/i.test(config.revision || '')
    || !/^[a-z0-9_-]{8,80}$/i.test(config.verificationReference || '')
    || !snowflake(config.guildId) || !snowflake(config.channelId) || !snowflake(config.webhookId)
    || !sameKeys(config.roles, roleDefinitions) || (Object.hasOwn(config, 'audienceRevision') && !revised)
    || (revised ? Object.keys(config).length !== revisedKeys.length || !revisedKeys.every((key) => Object.hasOwn(config, key))
      || !approvedMembership(config.membership)
      : Object.hasOwn(config, 'membership'))) throw new Error('DISCORD_CONFIGURATION_DENIED');
  const ids = new Set();
  for (const key of keys) {
    const role = config.roles[key];
    if (!snowflake(role?.id) || role.id === config.guildId || ids.has(role.id) || (revised && Object.keys(role).length !== 3)
      || typeof role.approved !== 'boolean' || typeof role.mentionable !== 'boolean') throw new Error('DISCORD_ROLE_DENIED');
    ids.add(role.id);
  }
  const assignments = config.assignmentAudiences || {};
  for (const [key, value] of Object.entries(assignments)) {
    if (!Object.hasOwn(decisions.assignmentAudienceFixture, key) || !keys.includes(value)) throw new Error('DISCORD_ROLE_DENIED');
  }
  return {
    configRevision: config.revision,
    payload(routeKey, template, projection, assignedResponsibility, category) {
      const approvedRoute = configuredRoute(routeKey, expectedMode, revised);
      const assignment = revised ? preferredAssignment(config.membership, assignedResponsibility, category) : assignments[assignedResponsibility];
      const resolved = [...new Set(approvedRoute.map((name) => name === 'ASSIGNEE_AUDIENCE' ? assignment : name))];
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
