module.exports = {
  forbidden: [
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'application-is-pure', severity: 'error', from: { path: '^src/application/' }, to: { pathNot: '^src/application/' } },
    { name: 'adapters-do-not-import-composition', severity: 'error', from: { path: '^src/adapters/' }, to: { path: '^src/extension\\.ts$' } },
    { name: 'adapters-are-independent', severity: 'error', from: { path: '^src/adapters/([^/]+)\\.ts$' }, to: { path: '^src/adapters/', pathNot: '^src/adapters/$1\\.ts$' } },
    { name: 'vscode-owned-by-input-and-source', severity: 'error', from: { path: '^src/adapters/(copies|excel)\\.ts$' }, to: { path: '^vscode$' } },
    { name: 'only-excel-spawns', severity: 'error', from: { path: '^src/', pathNot: '^src/adapters/excel\\.ts$' }, to: { path: '^(node:)?child_process$' } },
    { name: 'filesystem-owned-by-local-adapters', severity: 'error', from: { path: '^src/', pathNot: '^src/adapters/(copies|excel)\\.ts$' }, to: { path: '^(node:)?fs(/|$)' } },
  ],
  options: { tsPreCompilationDeps: true, tsConfig: { fileName: 'tsconfig.json' }, doNotFollow: { path: 'node_modules' }, enhancedResolveOptions: { extensions: ['.ts', '.js', '.json'] } },
};
