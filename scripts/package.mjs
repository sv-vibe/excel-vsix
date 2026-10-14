import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createVSIX } = require('@vscode/vsce');
await mkdir('artifacts', { recursive: true });
const pkg = require('../package.json');
await createVSIX({ cwd: process.cwd(), packagePath: `artifacts/${pkg.name}-${pkg.version}.vsix`, dependencies: false, allowMissingRepository: true, rewriteRelativeLinks: false, skipLicense: true });
