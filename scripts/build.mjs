import { build } from 'esbuild';
await build({ entryPoints: ['src/extension.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'], outfile: 'dist/extension.js' });
await build({ entryPoints: ['tests/integration/suite.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'], outfile: 'out/integration/suite.cjs' });
await build({ entryPoints: ['src/adapters/excel.ts', 'src/adapters/copies.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node20', outdir: 'out/smoke', outExtension: { '.js': '.cjs' } });
