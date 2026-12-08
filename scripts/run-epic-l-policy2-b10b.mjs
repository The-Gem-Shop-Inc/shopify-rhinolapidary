import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import discord from '../server/epic-l-policy2-staff/discord-transport.js';
import { startDiscordProof, runDiscordProof, discordProofStatus } from './lib/epic-l-policy2/b10b-proof.mjs';

async function readSecret() {
  if (process.stdin.isTTY) throw new Error('DISCORD_SECURE_INPUT_REQUIRED');
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk.toString();
    if (input.length > 256) throw new Error('DISCORD_SECURE_INPUT_INVALID');
  }
  return input.replace(/\r?\n$/, '');
}

async function run() {
  const [action, channelId, confirmation, messageId, ...extra] = process.argv.slice(2);
  if (action === '--preview' && !channelId) {
    const templates = ['safety', 'attention', 'assignment', 'recovery'];
    const messages = templates.map((kind) => ({ _id: 'b10b-' + kind, data: discord.discordTemplate(kind, {
      caseReference: 'case_SYNTHETIC_EXAMPLE', severity: kind === 'safety' ? 'serious' : 'ordinary',
      state: kind === 'safety' ? 'SAFETY_HOLD' : 'SUBMITTED',
    }) }));
    console.log(JSON.stringify({ version: 'd2', messages, targets: [] }, null, 2));
    return;
  }
  const needsCredential = ['--send', '--reconcile'].includes(action);
  if (!['--send', '--reconcile', '--view', '--status'].includes(action) || extra.length || (action === '--reconcile') !== !!messageId
    || needsCredential !== !!channelId || (needsCredential ? confirmation !== '--restricted-channel-confirmed' : !!confirmation)) {
    throw new Error('DISCORD_COMMAND_INVALID');
  }
  const directory = join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'RhinoLapidary', 'Policy2StaffB10B');
  if (action === '--status' && !existsSync(join(directory, '.b10b-local'))) {
    console.log('DISCORD_PROOF_NOT_STARTED');
    return;
  }
  const transport = needsCredential ? discord.createDiscordTransport({
    endpoint: await readSecret(), channelId,
  }) : null;
  const runtime = await startDiscordProof({ port: 4197, directory });
  if (action === '--view') {
    console.log('Local HRDE proof workspace ' + runtime.url);
    process.once('SIGINT', () => runtime.close());
    process.once('SIGTERM', () => runtime.close());
    return;
  }
  try {
    const result = action === '--status' ? await discordProofStatus(runtime)
      : await runDiscordProof(runtime, transport, { source: 'DISCORD_ACTUAL', messageId });
    console.log(JSON.stringify(result));
  }
  finally { await runtime.close(); }
}

run().catch((error) => {
  const safe = /^DISCORD_[A-Z_]+$/.test(error?.message || '') ? error.message : 'DISCORD_PROOF_STOPPED_REVIEW_LOCAL_RECORD';
  console.error(safe);
  process.exitCode = 1;
});
