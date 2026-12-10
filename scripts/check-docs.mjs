import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const readme = await readFile('README.md', 'utf8');
for (const { command } of pkg.contributes.commands) assert.ok(readme.includes(command), `Missing command documentation: ${command}`);
for (const setting of Object.keys(pkg.contributes.configuration.properties)) assert.ok(readme.includes(setting), `Missing setting documentation: ${setting}`);
for (const match of readme.matchAll(/\]\(([^)]+)\)/g)) if (!/^[a-z]+:\/\//.test(match[1])) await access(match[1]);
assert.ok(readme.includes(`remote-excel-opener-${pkg.version}.vsix`));
// A source export has no Git index. In a checkout, check exactly what would ship in a commit.
if (existsSync('.git')) {
  const trackedPackages = execFileSync('git', ['ls-files', '-z', '--', ':(icase)*.vsix'], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
  assert.deepEqual(trackedPackages, [], 'Generated VSIX packages must stay outside the Git index.');
}
console.log('Documentation links, command/settings contracts and package tracking checked.');
