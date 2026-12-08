import discord from '../../server/epic-l-policy2-staff/discord-transport.js';

export const channel = '123456789012345678';
export const hook = '123456789012345679';
export const message = '123456789012345680';
const syntheticKey = 'fixture_'.repeat(5);

export function discordFixture(outcome = 'created', onPost = async () => {}) {
  let posted;
  let posts = 0;
  let lookups = 0;
  const transport = discord.createDiscordTransport({
    endpoint: 'https://discord.com/api/webhooks/' + hook + '/' + syntheticKey,
    channelId: channel,
    async fetcher(url, request) {
      if (url.origin !== 'https://discord.com' || request.redirect !== 'manual') throw new Error('fixture refused unexpected transport');
      if (request.method === 'GET' && !url.pathname.includes('/messages/')) {
        return Response.json({ id: hook, channel_id: outcome === 'wrong-channel' ? message : channel, name: 'HRDE', type: 1 });
      }
      if (request.method === 'GET') {
        lookups++;
        if (!posted || !url.pathname.endsWith('/' + message)) return new Response(null, { status: 404 });
        return Response.json(posted);
      }
      posts++;
      if (url.searchParams.get('wait') !== 'true') throw new Error('proof did not require a message receipt');
      const payload = JSON.parse(request.body);
      await onPost(payload);
      posted = { id: message, channel_id: channel, webhook_id: hook, embeds: payload.embeds, unrelated: syntheticKey };
      if (outcome === 'lost') throw new Error(syntheticKey);
      if (outcome === 'server-error') return new Response(null, { status: 503 });
      if (outcome === 'rejected') return new Response(null, { status: 404 });
      if (outcome === 'redirect') return new Response(null, { status: 302, headers: { Location: 'https://example.invalid/' } });
      if (outcome === 'wrong-message') return Response.json({ ...posted, id: 'invalid' });
      if (outcome === 'rate') return Response.json({ retry_after: 1200.75 }, { status: 429, headers: { 'Retry-After': '1.24' } });
      if (outcome === 'timeout') {
        await new Promise((_resolve, reject) => {
          const keepAlive = setInterval(() => {}, 1000);
          request.signal.addEventListener('abort', () => { clearInterval(keepAlive); reject(new Error(syntheticKey)); }, { once: true });
        });
      }
      return Response.json(posted);
    },
    timeoutMs: 200,
  });
  return { transport, counts: () => ({ posts, lookups }) };
}
