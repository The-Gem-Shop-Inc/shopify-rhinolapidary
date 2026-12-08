import { writeFile } from 'node:fs/promises';
import { startB09B, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';

const output = process.argv[2];
if (process.argv.length !== 3 || !output?.endsWith('.sql')) throw new Error('Supply a new .sql output path for the synthetic seed.');

const tables = [
  'staff_responsibility_policy', 'staff_departments', 'staff_individual_roles', 'staff_role_permissions',
  'staff_role_responsibility_scopes', 'intake_receipts', 'private_contact_values', 'private_submission_payloads',
  'processing_attempts', 'domain_commands', 'private_registrations', 'private_support_cases', 'private_events',
  'staff_case_routing_intents',
];
const scenarios = [
  { category: 'WARRANTY_DECISION', summary: 'Warranty inquiry for an individually assigned employee' },
  { category: 'SHIPPING_CLAIM', summary: 'Separate carrier claim for delegation' },
  { category: 'PARTS_QUESTION', summary: 'Replacement parts request in the Warehouse queue' },
  { category: 'TECHNICAL_GUIDANCE', summary: 'Serious concern requiring a private safety hold', safety: 'YES' },
  { kind: 'registration', machineCount: 2 },
];

function sqlValue(value) {
  if (value === null) return 'NULL';
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (typeof value === 'string' && !value.includes('\0')) return "'" + value.replaceAll("'", "''") + "'";
  throw new Error('Unexpected synthetic database value.');
}

const runtime = await startB09B({ responsibilities: true, scopedProof: true, seedStaff: false });
try {
  for (const scenario of scenarios) await submitB09B(runtime.url, scenario);
  const statements = ['-- B09C-2 synthetic seed. Apply only to the exact empty, migrated proof database.'];
  for (const table of tables) {
    const { results } = await runtime.db.prepare('SELECT * FROM ' + table).all();
    for (const row of results) {
      const columns = Object.keys(row).join(',');
      const values = Object.values(row).map(sqlValue).join(',');
      statements.push(`INSERT INTO ${table} (${columns}) VALUES (${values});`);
    }
  }
  const guard = await runtime.db.prepare('SELECT policy_revision,authorization_revision FROM staff_workspace_guard').first();
  statements.push('INSERT INTO staff_workspace_guard (singleton,purpose,policy_revision,authorization_revision) VALUES (1,'
    + [sqlValue('HOSTED_SYNTHETIC'), sqlValue(guard.policy_revision), sqlValue(guard.authorization_revision)].join(',') + ');');
  await writeFile(output, statements.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
} finally {
  await runtime.close();
}
