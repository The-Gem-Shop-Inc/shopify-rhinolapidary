import { homedir } from 'node:os';
import { join } from 'node:path';
import { startB10C } from './lib/epic-l-policy2/b10c-local.mjs';
import { submitB09B } from './lib/epic-l-policy2/b09b-local.mjs';

const directory = join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'RhinoLapidary', 'Policy2StaffB10C');
const runtime = await startB10C({ port: 4199, directory });
try {
  await submitB09B(runtime.url, { submissionKey: 'b10c-ordinary', summary: 'Ordinary notification workflow' });
  await submitB09B(runtime.url, { submissionKey: 'b10c-safety', summary: 'Safety notification workflow', safety: 'YES' });
  await runtime.tick();
  for (const record of runtime.emailCalls) {
    const kind = record.payload.subject.includes('safety') ? 'bounced' : 'delivered';
    const result = await runtime.event(record, kind);
    if (!result.ok) throw new Error('B10C simulated evidence could not be recorded.');
  }
  await runtime.tick();
  await runtime.tick();
  console.log('B10C synthetic customer notification workspace ' + runtime.url);
} catch (error) {
  await runtime.close();
  throw error;
}
process.once('SIGINT', () => runtime.close());
process.once('SIGTERM', () => runtime.close());
