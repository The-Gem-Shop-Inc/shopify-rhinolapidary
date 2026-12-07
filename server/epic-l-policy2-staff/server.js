'use strict';

const os = require('node:os');
const path = require('node:path');
const { ISOLATION } = require('./authorization');
const { openStaffDatabase } = require('./database');
const { createStaffServer } = require('./app');

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--synthetic') || process.env.NODE_ENV === 'production') throw new Error('Use --synthetic in local development.');
  const option = (name, fallback) => {
    const index = args.indexOf(name);
    if (index === -1) return fallback;
    if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`A value is required for ${name}.`);
    return args[index + 1];
  };
  const port = Number(option('--port', 4179));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid local port.');
  const directory = option('--data-dir', path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'RhinoLapidary', 'Policy2StaffB09A'));
  const sql = await openStaffDatabase({ mode: ISOLATION, directory });
  const server = createStaffServer({ mode: ISOLATION, sql });
  server.on('error', (error) => { sql.close(); console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`B09A synthetic staff workspace at http://127.0.0.1:${server.address().port}`));
  const close = () => server.close(() => sql.close());
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
