'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const wrangler = path.join(root, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js');
const config = 'server/epic-l-policy2-intake/wrangler.jsonc';
const args = process.argv.slice(2);

function option(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const port = Number(option('--port', '8792'));
const defaultData = process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'RhinoLapidary', 'Policy2IntakeDemo', 'wrangler')
  : path.join(os.homedir(), '.local', 'share', 'RhinoLapidary', 'Policy2IntakeDemo', 'wrangler');
const persistPath = path.resolve(option('--persist', defaultData));
fs.mkdirSync(persistPath, { recursive: true });

const common = ['--local', '--env', 'local', '--config', config, '--persist-to', persistPath];
const migration = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'rhino-policy2-intake-local', ...common], {
  cwd: root, stdio: 'inherit', windowsHide: true,
});
if (migration.status !== 0) process.exit(migration.status || 1);

console.log(`B08B-2 isolated demo data: ${persistPath}`);
console.log(`B08B-2 isolated demo: http://127.0.0.1:${port}`);
console.log('Production authority, customer activation, notifications, and attachments remain disabled.');

const child = spawn(process.execPath, [wrangler, 'dev', ...common, '--port', String(port), '--ip', '127.0.0.1',
  '--var', `ALLOWED_ORIGINS:http://127.0.0.1:${port},http://localhost:${port}`], {
  cwd: root, stdio: 'inherit', windowsHide: true,
});

function stop(signal) {
  if (child.exitCode === null) child.kill(signal);
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
child.on('exit', (code) => { process.exitCode = code || 0; });
child.on('error', (error) => { console.error(error); process.exitCode = 1; });
