'use strict';

const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CHILD = process.argv.includes('--child');
const ITERATIONS = Number(process.env.B08B3C_PROFILE_ITERATIONS || 600);
const BATCHES = Number(process.env.B08B3C_PROFILE_BATCHES || 7);
const OBSERVE_STAGES = process.env.B08B3C_PROFILE_STAGES === 'true';
const FIXED_NOW = '2026-12-02T12:00:00.000Z';

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

function summary(values) {
  return {
    samples: values.length,
    median: Number(percentile(values, 0.5).toFixed(4)),
    maximum: Number(Math.max(...values).toFixed(4)),
  };
}

function patchStageObservers(stageTotals) {
  function add(name, started) {
    const current = stageTotals.get(name) || { calls: 0, synchronousWallMs: 0 };
    current.calls += 1;
    current.synchronousWallMs += performance.now() - started;
    stageTotals.set(name, current);
  }
  function observeMethod(modulePath, exportName, methodName, stageName) {
    const module = require(modulePath);
    const original = module[exportName].prototype[methodName];
    module[exportName].prototype[methodName] = function observedMethod(...args) {
      const started = performance.now();
      try {
        return original.apply(this, args);
      } finally {
        add(stageName, started);
      }
    };
  }
  function observeConstructor(modulePath, exportName, stageName) {
    const module = require(modulePath);
    const Original = module[exportName];
    module[exportName] = class ObservedConstructor extends Original {
      constructor(...args) {
        const started = performance.now();
        super(...args);
        add(stageName, started);
      }
    };
  }
  observeConstructor('../scripts/lib/epic-l-policy2/common', 'ExactProductVariantCatalog', 'catalogConstruction');
  observeConstructor('../scripts/lib/epic-l-policy2/private-records', 'InMemoryPrivateRecordStore', 'privateStoreInitialization');
  observeConstructor('../scripts/lib/epic-l-policy2/notifications', 'InMemoryNotificationOutbox', 'notificationOutboxInitialization');
  observeConstructor('../scripts/lib/epic-l-policy2/support-safety', 'SupportSafetyService', 'safetyServiceInitialization');
  observeConstructor('../scripts/lib/epic-l-policy2/registration', 'MachineRegistrationService', 'registrationServiceInitialization');
  observeConstructor('../scripts/lib/epic-l-policy2/support-intake', 'GovernedSupportIntakeService', 'supportServiceInitialization');
  observeMethod('../scripts/lib/epic-l-policy2/submission-ingestion', 'SubmissionIngestionService', 'normalize', 'requestNormalization');
  observeMethod('../scripts/lib/epic-l-policy2/registration', 'MachineRegistrationService', 'validateCreateInput', 'registrationValidation');
  observeMethod('../scripts/lib/epic-l-policy2/support-intake', 'GovernedSupportIntakeService', 'validateInput', 'supportValidation');
  observeMethod('../scripts/lib/epic-l-policy2/registration', 'MachineRegistrationService', 'createRegistration', 'registrationProcessing');
  observeMethod('../scripts/lib/epic-l-policy2/support-intake', 'GovernedSupportIntakeService', 'createCase', 'supportProcessing');
  observeMethod('../scripts/lib/epic-l-policy2/private-records', 'InMemoryPrivateRecordStore', 'appendAudit', 'auditEventGeneration');
  observeMethod('../scripts/lib/epic-l-policy2/private-records', 'InMemoryPrivateRecordStore', 'auditTrail', 'auditEventReadback');
}

function receipt(sequence) {
  const suffix = String(sequence).padStart(20, '0');
  return {
    receiptId: `rcpt_profile_${suffix}`,
    commandId: `cmd_profile_${suffix}`,
    customerReference: `cus_profile_${suffix}`,
    notificationDestinationReference: `dst_profile_${suffix}`,
  };
}

function payloadFor(name, machineKeys) {
  if (name === 'registrationOne') {
    return { kind: 'REGISTRATION', machines: [{ machineKey: machineKeys[0], firstUseState: 'UNKNOWN' }] };
  }
  if (name === 'registrationMaximum') {
    return {
      kind: 'REGISTRATION',
      machines: machineKeys.slice(0, 5).map((machineKey) => ({ machineKey, firstUseState: 'UNKNOWN' })),
    };
  }
  return {
    kind: 'SUPPORT',
    machineKey: machineKeys[0],
    category: 'TECHNICAL_GUIDANCE',
    summary: 'SYNTHETIC: CPU profile fixture',
    safetyConcern: name === 'supportSafety' ? 'YES' : 'NO',
  };
}

class PreparedStatement {
  constructor(sql) { this.sql = sql; }
  bind() { return this; }
}

class ProfileDatabase {
  constructor(recoverableRow = null) { this.recoverableRow = recoverableRow; }
  prepare(sql) { return new PreparedStatement(sql); }
  async batch(statements) {
    const recoveryIndex = statements.findIndex((statement) => statement.sql.includes('FROM intake_receipts AS receipts'));
    if (recoveryIndex >= 0) {
      return statements.map((statement, index) => index === recoveryIndex
        ? { success: true, results: this.recoverableRow ? [this.recoverableRow] : [] }
        : { success: true, results: [] });
    }
    return statements.map((statement) => ({
      success: true,
      results: statement.sql.includes('UPDATE intake_receipts') ? [{ state: 'COMPLETED' }] : [],
    }));
  }
}

async function measure(operation, iterations) {
  const startedWall = performance.now();
  const startedCpu = process.cpuUsage();
  for (let index = 0; index < iterations; index += 1) await operation(index);
  const cpu = process.cpuUsage(startedCpu);
  return {
    meanCpuMs: (cpu.user + cpu.system) / 1000 / iterations,
    meanWallMs: (performance.now() - startedWall) / iterations,
  };
}

async function childMain() {
  const stageTotals = new Map();
  if (OBSERVE_STAGES) patchStageObservers(stageTotals);
  const loadStarted = performance.now();
  const domain = require('../server/epic-l-policy2-intake/domain-adapter');
  const { D1IntakeStore } = require('../server/epic-l-policy2-intake/d1-store');
  const moduleLoadWallMs = performance.now() - loadStarted;
  const machineKeys = domain.ACTIVE_MACHINE_ENTRIES.map((entry) => entry.machineKey);
  const scenarioName = process.env.B08B3C_PROFILE_SCENARIO || 'supportSafety';
  const payload = payloadFor(scenarioName, machineKeys);
  const clock = () => FIXED_NOW;
  let sequence = 0;
  const domainOperation = () => domain.processGovernedSubmission({ receipt: receipt(sequence += 1), payload, clock });
  for (let index = 0; index < 50; index += 1) domainOperation();
  const domainMeasurement = await measure(domainOperation, ITERATIONS);

  const sampleReceipt = receipt(sequence += 1);
  const sampleResult = domain.processGovernedSubmission({ receipt: sampleReceipt, payload, clock });
  const durablePayload = JSON.stringify({ schemaVersion: '1.0.0', ...payload });
  const recoverableRow = {
    receipt_id: sampleReceipt.receiptId,
    submission_kind: payload.kind,
    state: 'RECEIVED',
    version: 1,
    command_id: sampleReceipt.commandId,
    customer_reference: sampleReceipt.customerReference,
    notification_destination_reference: sampleReceipt.notificationDestinationReference,
    attempt_count: 0,
    current_attempt_id: null,
    lease_expires_at: 0,
    attention_required: 0,
    received_at: FIXED_NOW,
    updated_at: FIXED_NOW,
    payload_json: durablePayload,
  };
  const discoveryStore = new D1IntakeStore(new ProfileDatabase(recoverableRow), { epoch: () => 1 });
  const persistenceStore = new D1IntakeStore(new ProfileDatabase(), { clock, epoch: () => 1 });
  const componentIterations = Math.max(10000, ITERATIONS * 10);
  const discovery = await measure(() => discoveryStore.listRecoverable(1), componentIterations);
  const deserialization = await measure(() => JSON.parse(durablePayload), componentIterations);
  const finalization = await measure((index) => persistenceStore.finalize(
    sampleReceipt,
    `attempt_profile_${String(index).padStart(16, '0')}`,
    sampleResult,
  ), Math.max(2000, ITERATIONS * 2));

  console.log(JSON.stringify({
    scenarioName,
    moduleLoadWallMs,
    domain: domainMeasurement,
    recovery: {
      recoverableDiscoveryAndMapping: discovery,
      payloadDeserialization: deserialization,
      finalizationPreparationAndBinding: finalization,
      componentIterations,
      databaseWaitIncluded: false,
    },
    stages: [...stageTotals].map(([name, value]) => ({
      name,
      calls: value.calls,
      totalSynchronousWallMs: value.synchronousWallMs,
      meanSynchronousWallMs: value.synchronousWallMs / value.calls,
    })).sort((left, right) => right.totalSynchronousWallMs - left.totalSynchronousWallMs),
  }));
}

function parentMain() {
  const scenarios = ['registrationOne', 'supportOrdinary', 'supportSafety', 'registrationMaximum'];
  const raw = Object.fromEntries(scenarios.map((scenario) => [scenario, []]));
  const stageProfiles = {};
  for (const scenario of scenarios) {
    for (let batch = 0; batch < BATCHES; batch += 1) {
      const child = spawnSync(process.execPath, [__filename, '--child'], {
        cwd: ROOT,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, B08B3C_PROFILE_SCENARIO: scenario },
      });
      if (child.status !== 0) throw new Error(child.stderr || child.stdout || `Profiler child failed for ${scenario}`);
      raw[scenario].push(JSON.parse(child.stdout));
    }
    const stageChild = spawnSync(process.execPath, [__filename, '--child'], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, B08B3C_PROFILE_SCENARIO: scenario, B08B3C_PROFILE_STAGES: 'true' },
    });
    if (stageChild.status !== 0) throw new Error(stageChild.stderr || stageChild.stdout || `Stage profiler child failed for ${scenario}`);
    stageProfiles[scenario] = JSON.parse(stageChild.stdout).stages;
  }
  const results = Object.fromEntries(Object.entries(raw).map(([scenario, samples]) => [scenario, {
    batches: samples.length,
    operationsPerBatch: ITERATIONS,
    domainCpuMsPerOperation: summary(samples.map((sample) => sample.domain.meanCpuMs)),
    domainWallMsPerOperation: summary(samples.map((sample) => sample.domain.meanWallMs)),
    moduleLoadWallMs: summary(samples.map((sample) => sample.moduleLoadWallMs)),
    recoveryCpuMsPerOperation: {
      recoverableDiscoveryAndMapping: summary(samples.map((sample) => sample.recovery.recoverableDiscoveryAndMapping.meanCpuMs)),
      payloadDeserialization: summary(samples.map((sample) => sample.recovery.payloadDeserialization.meanCpuMs)),
      finalizationPreparationAndBinding: summary(samples.map((sample) => sample.recovery.finalizationPreparationAndBinding.meanCpuMs)),
    },
    representativeSynchronousStageWallMs: stageProfiles[scenario],
  }]));
  console.log(JSON.stringify({
    suite: 'EPIC-L-POLICY2-B08B-3C-LOCAL-PROFILE',
    methodology: {
      cpu: 'process.cpuUsage over batches; values are per-operation local Node CPU and are not Workers billing measurements',
      wall: 'performance.now for synchronous code only; D1 wait is intentionally excluded from component CPU attribution',
      database: 'D1 statement preparation/binding and result mapping are measured with an in-process binding double; hosted invocation logs remain authoritative for Workers CPU',
    },
    results,
  }, null, 2));
}

if (CHILD) childMain().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
else parentMain();
