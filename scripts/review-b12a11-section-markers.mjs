// Stage *unapproved* marker proposals only in an isolated temporary copy.
// Return the unmodified validator's actual exit code. No registry entries are added.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'b12a11-markers-'));
for (const dir of ['data', 'scripts', 'sections']) mkdirSync(join(root, dir));
const validator = 'scripts/validate-rhino-section-patterns.js';
for (const file of [validator, 'data/rhino-section-patterns.json']) copyFileSync(file, join(root, file));
for (const [file, pattern] of [
  ['rhino-g-catalog-navigation', 'catalog-navigation'],
  ['rhino-g-catalog-directory', 'catalog-directory'],
  ['rhino-policy2-private-intake', 'private-intake'],
]) {
  const path = 'sections/' + file + '.liquid';
  const source = readFileSync(path, 'utf8');
  if (source.includes('Rhino section pattern:')) throw Error('Review existing marker in ' + file);
  const marker = '{%- comment -%} Rhino section pattern: ' + pattern + ' {%- endcomment -%}';
  writeFileSync(join(root, path), marker + source);
}
console.log('Three isolated proposals only. Review directory', root);
const check = spawnSync(process.execPath, [validator], { cwd: root, stdio: 'inherit' });
if (check.error) throw check.error;
process.exitCode = check.status ?? 1;
