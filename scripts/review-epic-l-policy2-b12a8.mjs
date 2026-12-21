// Off by default. A reviewer can pipe exact JSON bytes on stdin. No file paths,
// hostnames, module names, transport options or credentials are accepted.
import {prepareSuccessor} from './lib/epic-l-policy2/b12a7-successor.mjs';

async function review(args) {
  if (!args.length) return prepareSuccessor();
  if (args.length !== 3 || process.stdin.isTTY) throw Error();
  const [storefrontRevision, backendRevision, sha256] = args;
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > 1024 * 1024) throw Error();
    chunks.push(chunk);
  }
  return prepareSuccessor({storefrontRevision, backendRevision, sha256, bytes:Buffer.concat(chunks)});
}

try {
  console.log(JSON.stringify(await review(process.argv.slice(2)), null, 2));
} catch {
  console.error('Offline review refused. Check revision pins, digest, bytes and synthetic profile.');
  process.exitCode = 1;
}
