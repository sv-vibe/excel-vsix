import * as assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import * as vscode from 'vscode';

interface TestApi { configureForTests(options: { platform: NodeJS.Platform; launcher: { launch(path: string): Promise<void> } }): void }

export async function run(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([runChecks(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Integration timed out; inspect the Remote Excel output log for a blocked command.')), 45_000); })]);
  } finally { if (timer) clearTimeout(timer); }
}

async function runChecks(): Promise<void> {
  const extension = vscode.extensions.getExtension<TestApi>('BuckanovNikita.remote-excel-opener');
  assert.ok(extension, 'Extension must be discoverable');
  const api = await extension.activate();
  assert.ok(api?.configureForTests, 'Test-only adapter seam must be available in extension test mode');
  const launched: string[] = [];
  api.configureForTests({ platform: 'win32', launcher: { async launch(p) { launched.push(p); } } });
  const sources = new Map([['/a/report.xlsx', new Uint8Array([1, 2])], ['/b/report.xlsx', new Uint8Array([3, 4])]]);
  const events = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  let writes = 0;
  const provider: vscode.FileSystemProvider = {
    onDidChangeFile: events.event,
    watch: () => new vscode.Disposable(() => undefined),
    stat: uri => { if (!sources.has(uri.path)) throw vscode.FileSystemError.FileNotFound(uri); return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: 2 }; },
    readFile: uri => { const bytes = sources.get(uri.path); if (!bytes) throw vscode.FileSystemError.FileNotFound(uri); return bytes; },
    readDirectory: () => [],
    createDirectory: () => { writes++; throw new Error('Remote mutation'); },
    writeFile: () => { writes++; throw new Error('Remote mutation'); },
    delete: () => { writes++; throw new Error('Remote mutation'); },
    rename: () => { writes++; throw new Error('Remote mutation'); },
  };
  const registration = vscode.workspace.registerFileSystemProvider('excel-test', provider, { isReadonly: true, isCaseSensitive: true });
  try {
    await vscode.commands.executeCommand('remoteExcel.open', vscode.Uri.parse('excel-test://remote/a/report.xlsx'));
    await vscode.commands.executeCommand('remoteExcel.open', vscode.Uri.parse('excel-test://remote/b/report.xlsx'));
    assert.equal(launched.length, 2);
    assert.notEqual(launched[0], launched[1]);
    assert.deepEqual([...await readFile(launched[0]!)], [1, 2]);
    assert.deepEqual([...await readFile(launched[1]!)], [3, 4]);
    await writeFile(launched[0]!, 'saved in Excel');
    assert.deepEqual([...sources.get('/a/report.xlsx')!], [1, 2]);
    if (vscode.env.remoteName) {
      const folder = vscode.workspace.workspaceFolders?.find(candidate => candidate.uri.scheme === 'vscode-remote');
      assert.ok(folder, 'A real remote test workspace must expose its remote repository root');
      const fixture = vscode.Uri.joinPath(folder.uri, 'tests/fixtures/a/report.xlsx');
      const original = await vscode.workspace.fs.readFile(fixture);
      await vscode.commands.executeCommand('remoteExcel.open', fixture.path);
      await vscode.commands.executeCommand('remoteExcel.open', vscode.Uri.from({ scheme: 'file', path: fixture.path }).toString());
      assert.equal(launched.length, 4, 'Both string forms must address the real remote workbook');
      assert.deepEqual([...await readFile(launched[2]!)], [...original]);
      assert.deepEqual([...await readFile(launched[3]!)], [...original]);
      assert.notEqual(launched[2], launched[3], 'Each remote string command receives an independent local copy');
      await writeFile(launched[2]!, 'edited local copy');
      assert.deepEqual([...await vscode.workspace.fs.readFile(fixture)], [...original], 'Editing the local copy must leave the real remote source unchanged');
    } else {
      await vscode.commands.executeCommand('remoteExcel.open', launched[1]);
      await vscode.commands.executeCommand('remoteExcel.open', vscode.Uri.file(launched[1]!).toString());
      assert.deepEqual([...await readFile(launched[2]!)], [3, 4]);
      assert.deepEqual([...await readFile(launched[3]!)], [3, 4]);
    }
    assert.equal(launched.length, 4, 'Plain path and file URI command arguments must open copies');
    // Exercise actual default editor selection, not only a direct provider call.
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.parse('excel-test://remote/a/report.xlsx'));
    for (let i = 0; i < 100 && launched.length < 5; i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(launched.length, 5, 'Opening the file should route through the contributed custom editor');
    for (let i = 0; i < 100 && vscode.window.tabGroups.all.some(g => g.tabs.some(t => t.input instanceof vscode.TabInputCustom)); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(!vscode.window.tabGroups.all.some(g => g.tabs.some(t => t.input instanceof vscode.TabInputCustom)), 'Temporary launch editor must close');
    assert.equal(writes, 0, 'No operation may mutate a remote source');
    console.log(`Integration passed (${vscode.env.remoteName ?? 'local window; fake remote provider'}): remote URI provider, same-name copies, immutable source, path/file URI commands, default editor and owned-tab disposal.`);
  } finally { registration.dispose(); events.dispose(); }
}
