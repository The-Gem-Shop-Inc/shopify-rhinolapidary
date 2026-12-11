import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startCustomerJourney} from './start-epic-l-policy2-b11f1.mjs';
const app=await startCustomerJourney({directory:join(process.env.LOCALAPPDATA||tmpdir(),'RhinoLapidary','Policy2B11F2'),port:4215,extendedRegistration:true});
console.log('Rhino customer registration preview: '+app.url+'/pages/support');
console.log('Use generated examples only. No external communications or operational authority.');
process.once('SIGINT',()=>void app.close());
