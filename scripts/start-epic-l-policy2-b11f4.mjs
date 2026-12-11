import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
const app=await startCustomerJourney({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11F4'),port:4215,extendedRegistration:true,extendedSupport:true,customerEvidence:true});
console.log('Rhino customer evidence preview: '+app.url+'/pages/support');
console.log('Generated examples only; quarantined, not accepted or inspected.');
process.once('SIGINT',()=>void app.close());