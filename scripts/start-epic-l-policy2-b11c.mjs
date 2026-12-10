import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openB11C } from './lib/epic-l-policy2/b11c-local.mjs';
import { startReview } from './start-epic-l-policy2-b11a.mjs';

export async function startB11CReview({directory,port=0}={}) {
  const archive=await openB11C({directory});
  return startReview({port,evidence:true,archive});
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const base=process.env.LOCALAPPDATA||tmpdir();
  const app=await startB11CReview({port:4213,directory:join(base,'RhinoLapidary','Policy2B11C')});
  console.log('Rhino synthetic archive and recovery workspace '+app.url);
  process.once('SIGINT',()=>{void app.close();});
}
