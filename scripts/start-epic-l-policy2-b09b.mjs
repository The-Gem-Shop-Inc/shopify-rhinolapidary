import os from 'node:os';
import path from 'node:path';
import { startB09B, seedDemo, submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';
import { prepareProofAdministrators } from './lib/epic-l-policy2/b09c1-local.mjs';

const args = process.argv.slice(2);
const responsibilities = args.includes('--responsibilities');
const scopedProof = args.includes('--scoped-proof');
const notifications = args.includes('--notifications');
if (!args.includes('--synthetic') || process.env.NODE_ENV === 'production') throw new Error('Use --synthetic in local development.');
const option = (flag, fallback) => {
  if (!args.includes(flag)) return fallback;
  const value = args[args.indexOf(flag) + 1];
  if (!value || value.startsWith('--')) throw new Error(`A value is required for ${flag}.`);
  return value;
};
const port = Number(option('--port', notifications ? '4193' : scopedProof ? '4189' : responsibilities ? '4187' : '4185'));
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid loopback port.');
const workspace = notifications ? 'Policy2StaffB10A' : scopedProof ? 'Policy2StaffB09C2' : responsibilities ? 'Policy2StaffB09C1' : 'Policy2StaffB09B';
const directory = option('--data-dir', path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'RhinoLapidary', workspace));
const runtime = await startB09B({ port, directory, responsibilities, scopedProof, notifications, demo: true });
let deliveryTimer;
try {
  if (responsibilities) {
    await prepareProofAdministrators(runtime);
    const scenarios = [
      ['TECHNICAL_GUIDANCE', 'Guidance for a new machine', 'NO'],
      ['PARTS_QUESTION', 'Replacement parts for Warehouse review', 'NO'],
      ['WARRANTY_DECISION', 'Warranty question for coordination', 'NO'],
      ['SHIPPING_CLAIM', 'Carrier claim for Stephanie', 'NO'],
      ['MANUFACTURER_REFERRAL', 'Manufacturer assistance for delegation', 'NO'],
      ['TECHNICAL_GUIDANCE', 'Serious incident for private safety review', 'YES'],
    ];
    for (const [category, summary, safety] of scenarios) {
      await submitB09B(runtime.url, { category, summary, safety, submissionKey: `c1-${category}-${safety}` });
    }
    if (notifications) {
      for (let batch = 0; batch < 3; batch++) await runtime.tick();
      let running = false;
      deliveryTimer = setInterval(async () => {
        if (running) return;
        running = true;
        try { await runtime.tick(); }
        catch { console.error('Synthetic notification processing is unavailable. The next scheduled check will try again.'); }
        finally { running = false; }
      }, 5000);
      deliveryTimer.unref();
    }
    await runtime.db.prepare("INSERT OR IGNORE INTO b09b_local_migrations VALUES ('c1-demonstration-ready')").run();
  } else {
    await seedDemo(runtime);
  }
  console.log(`${notifications ? 'B10A' : scopedProof ? 'B09C-2' : responsibilities ? 'B09C-1' : 'B09B'} local D1 staff workspace at ${runtime.url}`);
} catch (error) {
  await runtime.close();
  throw error;
}
function stop() {
  clearInterval(deliveryTimer);
  return runtime.close();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
