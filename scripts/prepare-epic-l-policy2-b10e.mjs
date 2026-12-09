import { createInterface } from 'node:readline/promises';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { callback, callbackConfiguration, channelId, exportSql, prepareSeed, routingConfiguration, schedule, webhookEvents } from './lib/epic-l-policy2/b10e-proof.mjs';
import decisions from '../data/epic-l-policy2-b10d-notification-decisions.json' with { type: 'json' };

const automated = process.argv[2] === '--metadata-stdin';
const input = automated ? null : createInterface({ input: process.stdin, output: process.stdout });
const ask = async (label) => (await input.question(label + ' ')).trim();
const confirm = async (label) => (await ask(label + ' [yes/no]')).toLowerCase() === 'yes';
try {
  const metadata = automated ? await readMetadata() : await promptForMetadata();
  const db = await callbackConfiguration(metadata.databaseId);
  const routing = routingConfiguration(metadata);
  const expiry = Math.floor(Date.now() / 1000) + 7200;
  const seed = await prepareSeed(routing, expiry);
  const folder = await mkdtemp(join(tmpdir(), 'rhino-b10e-private-'));
  const write = (file, body) => writeFile(join(folder, file), body, { flag: 'wx', mode: 0o600 });
  await Promise.all([
    write('callback.json', JSON.stringify(db, null, 2)),
    write('scheduled.json', JSON.stringify({ ...db, triggers: { crons: [schedule] } }, null, 2)),
    write('routing.json', routing.bytes),
    write('seed.sql', exportSql(seed.statements)),
    write('manifest.json', JSON.stringify({ callback, webhookEvents, proofExpiresAt: new Date(expiry * 1000).toISOString(),
      databaseId: db.d1_databases[0].database_id, routingRevision: routing.config.revision, routingDigest: routing.digest,
      permits: seed.manifest }, null, 2)),
  ]);
  if (automated) console.log(folder);
  else {
    console.log('Created the local proof package in ' + folder);
    console.log('The package contains no provider credentials. The seed begins suspended and permits four exact operations.');
  }
} catch {
  console.error('B10E package preparation stopped. Check the proof database ID, role IDs, and channel confirmations.');
  process.exitCode = 1;
} finally { input?.close(); }

async function readMetadata() {
  let content = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    content += chunk;
    if (content.length > 8192) throw new Error('Proof metadata is too large.');
  }
  return JSON.parse(content);
}

async function promptForMetadata() {
  const databaseId = await ask('Enter the UUID of the new B10E D1 database.');
  const guildId = await ask('Enter the approved Discord server ID.');
  const webhookId = await ask('Enter the current HRDE webhook ID only (the numeric ID, never its full URL).');
  const roles = { inspector: 'Rhino Inspector', service: 'Rhino Service Representative', delegator: 'Rhino Delegator' };
  const roleIds = {};
  const mentionable = {};
  for (const [role, label] of Object.entries(roles)) {
    roleIds[role] = await ask(`Enter the ${label} role ID.`);
    mentionable[role] = await confirm(`Is ${label} mentionable from the restricted HRDE channel?`);
  }
  const restrictedChannelConfirmed = await confirm(`Is channel ${channelId} still restricted to the intended staff audience?`);
  const assignmentAudiences = { ...decisions.assignmentAudienceFixture };
  console.log('Proposed assignment audiences:');
  const employees = { kevin: 'Kevin', avery: 'Avery', warehouse_employee: 'Warehouse employee', veronica: 'Veronica',
    stephanie: 'Stephanie', sarah: 'Sarah' };
  for (const [employee, audience] of Object.entries(assignmentAudiences)) console.log(`  ${employees[employee]} — ${roles[audience]}`);
  if (!await confirm('Approve these assignment audiences?')) {
    for (const employee of Object.keys(assignmentAudiences)) {
      const proposed = assignmentAudiences[employee];
      assignmentAudiences[employee] = await ask(`Audience for ${employees[employee]} (inspector, service, delegator, or Enter to keep ${proposed}).`) || proposed;
    }
  }
  return { databaseId, guildId, webhookId, roleIds, mentionable, assignmentAudiences, restrictedChannelConfirmed };
}
