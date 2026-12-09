import { createHash } from 'node:crypto';
import persistence from './d1-administration.js';
import processing from './notification-processing.js';
import simulation from './b10c-notifications.js';
import discord from './discord-transport.js';
import audiences from './notification-audiences.js';
import decisions from '../../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };
import successor from '../../data/epic-l-policy2-b10e-discord-audiences.json' with { type: 'json' };

const { createD1StaffStore } = persistence;
const { createNotificationProcessing } = processing;
const { createB10CSimulation } = simulation;
export const ORIGIN = 'https://rhino-policy2-notifications.mayhemmojomeister.workers.dev';
const reply = (body, status) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export function createNotificationWorker({ fetcher = fetch } = {}) {
  async function scoped(env) {
    if (env.NOTIFICATION_MODE !== 'hosted-synthetic-notifications' || env.NOTIFICATION_ORIGIN !== ORIGIN
      || env.NOTIFICATION_POLICY_REVISION !== decisions.revision || !env.NOTIFICATION_DB) return null;
    const store = createD1StaffStore(env.NOTIFICATION_DB);
    const scope = await store.get(`SELECT s.* FROM b10d_processor_scope s CROSS JOIN staff_workspace_guard g
      WHERE s.singleton=1 AND s.purpose='HOSTED_SYNTHETIC_NOTIFICATIONS' AND s.policy_revision=?
        AND g.singleton=1 AND g.purpose='HOSTED_SYNTHETIC' AND g.authorization_revision='EPIC-L-POLICY2-B09C-2-STAFF-AUTHORIZATION'`,
    decisions.revision);
    if (!scope || typeof env.NOTIFICATION_ROUTING_CONFIG !== 'string'
      || createHash('sha256').update(env.NOTIFICATION_ROUTING_CONFIG).digest('hex') !== scope.config_digest) return null;
    const config = JSON.parse(env.NOTIFICATION_ROUTING_CONFIG);
    if (config.revision !== scope.config_revision || (env.NOTIFICATION_AUDIENCE_REVISION !== undefined
      && (env.NOTIFICATION_AUDIENCE_REVISION !== successor.revision || config.audienceRevision !== successor.revision))) return null;
    audiences.consolidatedRouting(config, 'HOSTED_SYNTHETIC');
    return { store, scope, config };
  }
  function services(env, current, postDiscord) {
    return createB10CSimulation({
      ...current, b10d: true, postDiscord, signingSecret: env.RESEND_WEBHOOK_SECRET,
      digestKey: env.RESEND_CORRELATION_KEY,
      providerTest: {
        sender: env.RESEND_PROOF_SENDER,
        send(options) {
          return fetcher('https://api.resend.com/emails', { ...options, redirect: 'manual',
            headers: { ...options.headers, Authorization: 'Bearer ' + env.RESEND_API_KEY } });
        },
      },
    });
  }
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.origin !== ORIGIN || url.pathname !== '/provider/resend/events' || url.search || request.method !== 'POST') {
        return reply({ error: 'NOT_FOUND' }, 404);
      }
      try {
        const current = await scoped(env);
        if (!current) return reply({ error: 'NOT_FOUND' }, 404);
        await services(env, current).ingest(request);
        return reply({ received: true }, 200);
      } catch (error) {
        const status = [401,409,413,415,422].includes(error.status) ? error.status : 503;
        return reply({ error: status === 503 ? 'EVIDENCE_UNAVAILABLE' : 'EVENT_REJECTED' }, status);
      }
    },
    async scheduled(_event, env) {
      try {
        const current = await scoped(env);
        if (!current || current.scope.suspended || current.scope.dispatch_expires <= Math.floor(Date.now() / 1000)
          || !env.RESEND_WEBHOOK_SECRET || !env.RESEND_CORRELATION_KEY) return;
        const client = env.RHINO_DISCORD_WEBHOOK_URL ? discord.createDiscordTransport({
          endpoint: env.RHINO_DISCORD_WEBHOOK_URL, channelId: current.config.channelId, guildId: current.config.guildId, fetcher,
        }) : null;
        const hostedChannels = [...(client ? ['DISCORD'] : []), ...(env.RESEND_API_KEY ? ['RESEND'] : [])];
        if (!hostedChannels.length) return;
        let preflight;
        const transport = services(env, current, async (rendered) => {
          if (!client) return { reason: 'DISCORD_DESTINATION_UNVERIFIED' };
          preflight ??= client.preflight();
          const pinned = await preflight;
          return pinned?.webhookId === current.config.webhookId ? client.deliverRouted(rendered) : { reason: 'DISCORD_DESTINATION_UNVERIFIED' };
        });
        await createNotificationProcessing(current.store, { transport, b10c: true, b10d: true, hostedChannels }).tick();
      } catch {
        throw new Error('NOTIFICATION_DISPATCH_UNAVAILABLE');
      }
    },
  };
}

export default createNotificationWorker();
