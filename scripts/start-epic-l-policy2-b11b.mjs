import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startReview } from './start-epic-l-policy2-b11a.mjs';

const root = process.env.LOCALAPPDATA || tmpdir();
const app = await startReview({evidence:true,port:4212,directory:join(root,'RhinoLapidary','Policy2B11B')});
console.log('Rhino synthetic evidence workspace ' + app.url);
process.once('SIGINT',() => { void app.close(); });
