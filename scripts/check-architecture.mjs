import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = process.cwd();
const config = await readFile('.dependency-cruiser.cjs', 'utf8');
const cases = [
  ['application-to-adapter', { 'application/bad.ts': "import '../adapters/bad';", 'adapters/bad.ts': 'export const value = 1;' }],
  ['type-only application-to-adapter', { 'application/bad.ts': "import type { Value } from '../adapters/bad'; export type X = Value;", 'adapters/bad.ts': 'export interface Value { value: string }' }],
  ['adapter-to-adapter', { 'adapters/a.ts': "import './b';", 'adapters/b.ts': 'export const b = 1;' }],
  ['forbidden filesystem effect', { 'adapters/source.ts': "import { readFile } from 'node:fs/promises'; export { readFile };" }],
  ['forbidden dynamic process effect', { 'adapters/input.ts': "export const bad = () => import('node:child_process');" }],
  ['cycle', { 'application/a.ts': "import './b';", 'application/b.ts': "import './a';" }],
];
for (const [name, files] of cases) {
  const fixture = await mkdtemp(path.join(tmpdir(), 'remote-excel-contract-'));
  try {
    await writeFile(path.join(fixture, '.dependency-cruiser.cjs'), config);
    await writeFile(path.join(fixture, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'es2022', module: 'node16', moduleResolution: 'node16' }, include: ['src'] }));
    for (const [file, content] of Object.entries(files)) { const full = path.join(fixture, 'src', file); await mkdir(path.dirname(full), { recursive: true }); await writeFile(full, content); }
    const result = spawnSync(process.execPath, [path.join(root, 'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs'), 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'err'], { cwd: fixture, encoding: 'utf8' });
    assert.equal(result.status, 1, `${name} must reject: ${result.stderr}\n${result.stdout}`);
    assert.match(result.stdout + result.stderr, /dependency violations|error (application-is-pure|adapters-are-independent|filesystem-owned-by-local-adapters|only-excel-spawns|no-cycles)/, `${name} must report a dependency violation`);
    console.log(`Rejected forbidden dependency: ${name}`);
  } finally { await rm(fixture, { recursive: true, force: true }); }
}
