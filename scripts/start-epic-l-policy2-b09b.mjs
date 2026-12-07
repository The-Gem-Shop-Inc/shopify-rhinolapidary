import os from 'node:os';
import path from 'node:path';
import { startB09B, seedDemo } from './lib/epic-l-policy2/b09b-local.mjs';

const args = process.argv.slice(2);
if (!args.includes('--synthetic') || process.env.NODE_ENV === 'production') throw new Error('Use --synthetic in local development.');
const option = (flag, fallback) => {
  if (!args.includes(flag)) return fallback;
  const value = args[args.indexOf(flag) + 1];
  if (!value || value.startsWith('--')) throw new Error(`A value is required for ${flag}.`);
  return value;
};
const port = Number(option('--port', '4185'));
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid loopback port.');
const directory = option('--data-dir', path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'RhinoLapidary', 'Policy2StaffB09B'));
const runtime = await startB09B({ port, directory });
try {
  await seedDemo(runtime);
  console.log(`B09B local D1 staff workspace at ${runtime.url}`);
} catch (error) {
  await runtime.close();
  throw error;
}
process.once('SIGINT', () => runtime.close());
process.once('SIGTERM', () => runtime.close());
