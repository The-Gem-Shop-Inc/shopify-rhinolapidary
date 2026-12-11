import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
const app=await startCustomerJourney({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11F5'),port:4215,extendedRegistration:true,extendedSupport:true,customerEvidence:true,customerRecovery:true});
console.log('Rhino customer status preview: '+app.url+'/pages/support');
console.log('Generated examples only. Initiating-browser status enabled; external verification delivery is not configured. Run the F5 proof for synthetic recovery.');
process.once('SIGINT',()=>void app.close());
