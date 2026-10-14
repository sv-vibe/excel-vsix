import { runTests } from '@vscode/test-electron';
import path from 'node:path';
import { cp, mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
const root = process.cwd();
const profile = await mkdtemp(path.join(tmpdir(), 'excel-vscode-test-'));
try {
  await mkdir(path.join(profile, 'User'), { recursive: true });
  await writeFile(path.join(profile, 'User', 'settings.json'), JSON.stringify({ 'chat.disableAIFeatures': true, 'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off' }));
  // Load the bundled extension from local test storage, including when checkout is on UNC.
  const stagedExtension = path.join(profile, 'extension');
  await mkdir(path.join(stagedExtension, 'dist'), { recursive: true });
  await mkdir(path.join(stagedExtension, 'out', 'integration'), { recursive: true });
  await cp(path.join(root, 'package.json'), path.join(stagedExtension, 'package.json'));
  await cp(path.join(root, 'dist', 'extension.js'), path.join(stagedExtension, 'dist', 'extension.js'));
  await cp(path.join(root, 'out', 'integration', 'suite.cjs'), path.join(stagedExtension, 'out', 'integration', 'suite.cjs'));
  const resolverPath = process.env.REMOTE_EXCEL_TEST_EXTENSION_PATH;
  if (resolverPath) {
    const extensionPath = path.resolve(resolverPath);
    if (!(await stat(extensionPath)).isDirectory()) throw new Error('REMOTE_EXCEL_TEST_EXTENSION_PATH must name an installed extension folder.');
    await cp(extensionPath, path.join(profile, 'extensions', path.basename(extensionPath)), { recursive: true });
  }
  const folderUri = process.env.REMOTE_EXCEL_TEST_FOLDER_URI;
  const remoteArgs = [];
  if (folderUri) {
    const folder = new URL(folderUri);
    if (folder.protocol !== 'vscode-remote:' || !folder.host || folder.search || folder.hash) {
      throw new Error('REMOTE_EXCEL_TEST_FOLDER_URI must be a vscode-remote://authority/absolute/path URI without a query or fragment.');
    }
    remoteArgs.push('--folder-uri', folderUri);
  }
  // The Windows test runner invokes cmd.exe, which cannot use a UNC cwd.
  process.chdir(profile);
  await runTests({
    cachePath: path.join(root, '.vscode-test'),
    ...((process.argv[2] || process.env.VSCODE_EXECUTABLE_PATH) ? { vscodeExecutablePath: process.argv[2] || process.env.VSCODE_EXECUTABLE_PATH } : {}),
    extensionDevelopmentPath: stagedExtension,
    extensionTestsPath: path.join(stagedExtension, 'out/integration/suite.cjs'),
    launchArgs: ['--no-sandbox', '--disable-gpu', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', `--user-data-dir=${profile}`, `--extensions-dir=${path.join(profile, 'extensions')}`, ...remoteArgs],
  });
} finally {
  process.chdir(root);
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
