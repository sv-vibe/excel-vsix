import * as vscode from 'vscode';
import { OpenWorkbookService } from './application/open';
import { OpenError } from './application/ports';
import type { ExcelLauncher } from './application/ports';
import { LocalCopyStore } from './adapters/copies';
import { WindowsExcelLauncher } from './adapters/excel';
import { resolveInput } from './adapters/input';
import { WorkspaceSourceReader } from './adapters/source';

interface RuntimeOptions { platform?: NodeJS.Platform; launcher?: ExcelLauncher }
export interface TestApi { configureForTests(options: RuntimeOptions): void }

export function activate(context: vscode.ExtensionContext): TestApi | undefined {
  const options: RuntimeOptions = {};
  // Desktop VS Code may expose its host-local profile using vscode-userdata.
  const storage = context.globalStorageUri.with({ scheme: 'file' });
  const copies = new LocalCopyStore(vscode.Uri.joinPath(storage, 'copies').fsPath);
  const output = vscode.window.createOutputChannel('Remote Excel');
  const controllers = new Set<AbortController>();
  const launcher: ExcelLauncher = {
    launch: (localPath, signal) => (options.launcher ?? new WindowsExcelLauncher({
      executablePath: vscode.workspace.getConfiguration('remoteExcel').get<string>('executablePath', ''),
    })).launch(localPath, signal),
  };
  const service = new OpenWorkbookService(new WorkspaceSourceReader(), copies, launcher);

  function requireSupported(): void {
    if (!vscode.workspace.isTrusted) throw new OpenError('unsupported', 'Trust the workspace before opening workbooks in Excel.');
    if ((options.platform ?? process.platform) !== 'win32') throw new OpenError('unsupported', 'Install Remote Excel on the local Windows side of desktop VS Code. Windows Excel is required.');
    if (!['file', 'vscode-userdata'].includes(context.globalStorageUri.scheme)) throw new OpenError('unsupported', 'Local Windows extension storage is unavailable. Install this extension on the local side.');
  }

  async function showError(error: unknown): Promise<void> {
    if (error instanceof OpenError && error.code === 'cancelled') return;
    const message = error instanceof Error ? error.message : String(error);
    output.appendLine(error instanceof Error ? error.stack ?? message : message);
    const action = await vscode.window.showErrorMessage(`Remote Excel: ${message}`, 'Open Settings', 'Open Copies Folder');
    if (action === 'Open Settings') await vscode.commands.executeCommand('workbench.action.openSettings', 'remoteExcel.executablePath');
    if (action === 'Open Copies Folder') await vscode.commands.executeCommand('remoteExcel.openCopiesFolder');
  }

  async function open(uri: vscode.Uri, externalSignal?: AbortSignal): Promise<void> {
    requireSupported();
    const controller = new AbortController(); controllers.add(controller);
    const abort = () => controller.abort();
    externalSignal?.addEventListener('abort', abort, { once: true });
    if (externalSignal?.aborted) controller.abort();
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Opening ${uri.path.slice(uri.path.lastIndexOf('/') + 1)} in Excel`, cancellable: true }, async (_progress, token) => {
        const subscription = token.onCancellationRequested(abort);
        if (token.isCancellationRequested) controller.abort();
        try {
          const result = await service.open(uri.toString(), controller.signal);
          output.appendLine(`Sent local copy to Excel: ${result.localPath}\nSource: ${uri.toString()}\nExcel saves stay local; the source is unchanged.`);
        } finally { subscription.dispose(); }
      });
    } finally { externalSignal?.removeEventListener('abort', abort); controllers.delete(controller); }
  }

  context.subscriptions.push(output, new vscode.Disposable(() => { for (const controller of controllers) controller.abort(); }));
  context.subscriptions.push(vscode.commands.registerCommand('remoteExcel.open', async (argument: unknown) => {
    try {
      requireSupported();
      const uri = await resolveInput(argument);
      if (uri) await open(uri);
    } catch (error) { await showError(error); }
  }));
  context.subscriptions.push(vscode.commands.registerCommand('remoteExcel.openCopiesFolder', async () => {
    try {
      requireSupported();
      await copies.ensureRoot();
      if (!await vscode.env.openExternal(vscode.Uri.file(copies.root))) throw new OpenError('copy', `Could not open the copies folder: ${copies.root}`);
    } catch (error) {
      // Avoid recursively offering the same failed command.
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(message);
      await vscode.window.showErrorMessage(`Remote Excel: ${message}`);
    }
  }));

  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument: uri => ({ uri, dispose() {} }),
    resolveCustomEditor: (document, panel, token) => {
      panel.webview.options = { enableScripts: false };
      panel.webview.html = page('Opening workbook in Excel…', 'Excel receives a local copy. Your remote file stays unchanged.');
      const controller = new AbortController();
      let disposed = false;
      let started = false;
      let closeTimer: ReturnType<typeof setTimeout> | undefined;
      const cancelled = token.onCancellationRequested(() => controller.abort());
      if (token.isCancellationRequested) controller.abort();
      const start = async () => {
        if (started || disposed || !panel.visible) return;
        started = true;
        try {
          await open(document.uri, controller.signal);
          // Let resolveCustomEditor finish before the workbench closes its webview.
          if (!disposed) closeTimer = setTimeout(() => { if (!disposed) panel.dispose(); }, 0);
        } catch (error) {
          if (!disposed) {
            panel.webview.html = page('Workbook was not opened', error instanceof Error ? error.message : String(error));
            await showError(error);
          }
        }
      };
      const visibility = panel.onDidChangeViewState(() => { void start(); });
      panel.onDidDispose(() => { disposed = true; if (closeTimer) clearTimeout(closeTimer); controller.abort(); cancelled.dispose(); visibility.dispose(); });
      return start();
    },
  };
  context.subscriptions.push(vscode.window.registerCustomEditorProvider('remoteExcel.external', provider, { supportsMultipleEditorsPerDocument: false }));
  // Adapter replacement is exposed only by the VS Code extension test host.
  if (context.extensionMode === vscode.ExtensionMode.Test) return { configureForTests: values => Object.assign(options, values) };
  return undefined;
}

function page(title: string, message: string): string {
  const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><h2>${escape(title)}</h2><p>${escape(message)}</p><p>Use Remote Excel: Open Excel to retry, or Open Copies Folder to find previous copies.</p></body></html>`;
}
