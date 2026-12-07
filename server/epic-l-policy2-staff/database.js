'use strict';

const { DatabaseSync } = require('node:sqlite');
const { existsSync, lstatSync, mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { D1IntakeStore } = require('../epic-l-policy2-intake/d1-store');
const { listActiveMachineOptions, processGovernedSubmission } = require('../epic-l-policy2-intake/domain-adapter');
const { createStaffAuthorization, ISOLATION, STAFF, StaffError } = require('./authorization');

const APPLICATION_ID = 1380727050;
const repository = path.resolve(__dirname, '../..');
const migrations = [
  'epic-l-policy2-intake/0001_private_intake.sql',
  'epic-l-policy2-intake/0002_hosted_recovery.sql',
  'epic-l-policy2-intake/0003_queue_recovery.sql',
  'epic-l-policy2-staff/0004_staff_administration.sql',
];

function transaction(sql, operation) {
  const nested = sql.isTransaction;
  sql.exec(nested ? 'SAVEPOINT staff_transaction' : 'BEGIN IMMEDIATE');
  try {
    const result = operation();
    sql.exec(nested ? 'RELEASE staff_transaction' : 'COMMIT');
    return result;
  } catch (error) {
    sql.exec(nested ? 'ROLLBACK TO staff_transaction; RELEASE staff_transaction;' : 'ROLLBACK');
    throw error;
  }
}

function createSQLiteStaffStore(sql, beforeCommit = () => {}) {
  return {
    get: (query, ...params) => sql.prepare(query).get(...params),
    all: (query, ...params) => sql.prepare(query).all(...params),
    commit({ command, updates }) {
      return transaction(sql, () => {
        sql.prepare('INSERT INTO staff_commands VALUES (?,?,?,?,?,?,?,?)').run(...command);
        for (const [index, [query, ...params]] of updates.entries()) {
          const { changes } = sql.prepare(query).run(...params);
          if (index === 0 && changes !== 1) throw new StaffError(409, 'RECORD_VERSION_CONFLICT', 'This case changed before the action could be saved.');
        }
        beforeCommit();
      });
    },
  };
}

function migration(sql) {
  if (sql.prepare('PRAGMA user_version').get().user_version === migrations.length) return;
  transaction(sql, () => {
    const current = sql.prepare('PRAGMA user_version').get().user_version;
    if (current > migrations.length) throw new Error('Unsupported staff database version');
    for (const file of migrations.slice(current)) sql.exec(readFileSync(path.join(repository, 'migrations', file), 'utf8'));
    sql.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${migrations.length};`);
  });
}

// Local fixture seeding exercises the same parameterized intake port used by B08.
function sqliteIntakeBinding(sql) {
  const bind = (query, args = []) => ({
    bind: (...params) => bind(query, params),
    first: () => sql.prepare(query).get(...args) ?? null,
    all: () => ({ results: sql.prepare(query).all(...args) }),
    run() {
      const statement = sql.prepare(query);
      if (statement.columns().length) {
        const results = statement.all(...args);
        return { results, meta: { changes: results.length } };
      }
      return { results: [], meta: statement.run(...args) };
    },
  });
  return {
    prepare: (query) => bind(query),
    batch(statements) {
      sql.exec('SAVEPOINT intake_batch');
      try {
        const result = statements.map((statement) => statement.run());
        sql.exec('RELEASE intake_batch');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK TO intake_batch; RELEASE intake_batch;');
        throw error;
      }
    },
  };
}

async function seedFixtures(sql, clock) {
  sql.exec('BEGIN IMMEDIATE');
  try {
    if (!sql.prepare('SELECT 1 FROM intake_receipts LIMIT 1').get()) await writeFixtures(sql, clock);
    sql.exec('COMMIT');
  } catch (error) {
    sql.exec('ROLLBACK');
    throw error;
  }
}

async function writeFixtures(sql, clock) {
  // Load the workspace port after database initialization to exercise the real
  // governed acknowledgement for the assigned fixture.
  const { createStaffWorkspace } = require('./workspace');
  const authorization = createStaffAuthorization(ISOLATION);
  const seedActor = authorization.authenticate(authorization.issue(STAFF.dispatch));
  const staff = createStaffWorkspace({ store: createSQLiteStaffStore(sql), authorization, clock });
  const intake = new D1IntakeStore(sqliteIntakeBinding(sql), {
    clock, tokenSecret: randomUUID() + randomUUID(),
  });
  const machines = listActiveMachineOptions();
  const contact = { email: 'staff-demo@example.invalid' };
  const newReceipt = (name, payload) => intake.createOrRecoverReceipt({
    ...payload, contact, schemaVersion: '1.0.0', idempotencyKey: `b09a-fixture-${name}`,
  });
  async function completed(name, payload) {
    const opened = await newReceipt(name, payload);
    const claim = await intake.claim(opened.receipt.receiptId, 30000, opened.row);
    const result = processGovernedSubmission({ ...opened, clock });
    await intake.finalize(opened.receipt, claim.attemptId, result);
    return { ...opened, item: result.results[0] };
  }
  const model = (index, extra = {}) => ({ machineKey: machines[index].machineKey, firstUseState: 'UNKNOWN', ...extra });
  await completed('registration', { kind: 'REGISTRATION', machines: [model(0, { firstUseState: 'NOT_STARTED', physicalSerial: 'SYN-DEMO-117' })] });
  await completed('multi-machine', { kind: 'REGISTRATION', machines: [model(1), model(2)] });
  const scenarios = [
    ['unassigned', 'Unassigned intake', 'SUBMITTED', null, false],
    ['assigned', 'Assigned bench vibration', 'SUBMITTED', STAFF.owner, false],
    ['other', 'Second owner inspection', 'TRIAGED', STAFF.second, false],
    ['waiting', 'Waiting for machine details', 'WAITING_CUSTOMER', STAFF.owner, false],
    ['safety', 'Private safety hold', 'SAFETY_HOLD', STAFF.owner, true],
    ['safety-exercise', 'Safety review with synthetic warning evidence', 'SAFETY_HOLD', null, true],
    ['resolved', 'Resolved fitment question', 'RESOLVED', STAFF.owner, false],
    ['closed', 'Closed setup question', 'CLOSED', STAFF.owner, false],
    ['delivery', 'Unresolved notification obligation', 'GUIDANCE_ACTIVE', STAFF.owner, false],
    ['resolution', 'Owner resolution exercise', 'GUIDANCE_ACTIVE', STAFF.owner, false],
  ];
  for (const [name, summary, state, owner, hazard] of scenarios) {
    const result = await completed(name, {
      kind: 'SUPPORT', summary: `SYNTHETIC: ${summary}`, machineKey: machines[0].machineKey,
      category: 'TECHNICAL_GUIDANCE', safetyConcern: hazard ? 'YES' : 'NO',
    });
    const record = structuredClone(result.item.record);
    record.state = state;
    record.version++;
    record.modifiedAt = clock();
    record.data.workspaceFixtureLabel = summary;
    record.data.assignedOwnerReference = owner;
    record.data.assignmentEvidenceReference = owner ? `fixture_assignment_${name}` : null;
    if (name === 'delivery') record.data.unresolvedNotificationIds = ['fixture_delivery_not_confirmed'];
    if (name === 'safety-exercise') {
      record.data.unresolvedNotificationIds = [];
      record.data.safetyInterruption.stopUseWarning.deliveryStatus = 'DELIVERY_CONFIRMED';
      record.data.safetyInterruption.stopUseWarning.deliveryEvidence = { fixture: true, reference: 'fixture_warning_confirmation' };
      record.data.syntheticFacts.supportIntake.recoveryObligations = [];
    }
    sql.prepare('UPDATE private_support_cases SET state = ?, record_json = ? WHERE case_reference = ?')
      .run(state, JSON.stringify(record), result.item.targetReference);
    sql.prepare(`INSERT INTO private_events (event_id,receipt_id,domain_reference,event_type,occurred_at,details_json)
      VALUES (?,?,?,'SYNTHETIC_STAFF_FIXTURE_LOADED',?,?)`)
      .run(`evt_${randomUUID()}`, result.receipt.receiptId, result.item.targetReference, clock(),
        JSON.stringify({ fixture: true, state, ownerReference: owner, simulatedWarningConfirmation: name === 'safety-exercise' }));
    if (name === 'assigned') await staff.mutate(seedActor, result.item.targetReference, {
      operation: 'acknowledge', expectedVersion: record.version, commandId: randomUUID(),
    });
  }
  for (const name of ['pending', 'retry', 'failed']) {
    const opened = await newReceipt(name, { kind: 'REGISTRATION', machines: [model(0)] });
    const attempts = name === 'pending' ? 0 : name === 'retry' ? 1 : 5;
    for (let sequence = 1; sequence <= attempts; sequence++) {
      const claim = await intake.claim(opened.receipt.receiptId);
      await intake.markRetry(opened.receipt.receiptId, claim.attemptId, 'SYNTHETIC_FIXTURE_FAILURE');
    }
  }
}

async function openStaffDatabase({ mode, directory, clock = () => new Date().toISOString() }) {
  if (mode !== ISOLATION || process.env.NODE_ENV === 'production') throw new StaffError(403, 'SYNTHETIC_ISOLATION_REQUIRED', 'A local synthetic workspace is required.');
  const dbPath = directory ? path.join(path.resolve(directory), 'b09a-staff.sqlite') : ':memory:';
  const exists = dbPath !== ':memory:' && existsSync(dbPath);
  if (exists && !lstatSync(dbPath).isFile()) throw new Error('The staff database must be a regular file.');
  if (directory) mkdirSync(path.resolve(directory), { recursive: true });
  const sql = new DatabaseSync(dbPath);
  try {
    if (exists && sql.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID) {
      throw new Error('Refused a database outside the B09A workspace.');
    }
    sql.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migration(sql);
    await seedFixtures(sql, clock);
    return sql;
  } catch (error) {
    sql.close();
    throw error;
  }
}

module.exports = { openStaffDatabase, createSQLiteStaffStore };
