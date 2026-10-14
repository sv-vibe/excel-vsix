import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'vscode-uri';
import { activate } from '../src/extension';

const state = vi.hoisted(() => ({
  trusted: true,
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  provider: undefined as vscode.CustomReadonlyEditorProvider | undefined,
  input: vi.fn(),
  read: vi.fn(),
  copy: vi.fn(),
  launch: vi.fn(),
  defaultLaunch: vi.fn(),
  ensureRoot: vi.fn(),
  error: vi.fn(),
  output: vi.fn(),
  execute: vi.fn(),
  external: vi.fn(),
}));

vi.mock('vscode', async () => {
  const { URI: Uri, Utils } = await import('vscode-uri');
  class Disposable {
    constructor(private readonly action: () => void) {}
    dispose() { this.action(); }
  }
  return {
    Uri: Object.assign(Uri, { joinPath: Utils.joinPath }),
    Disposable,
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
    ProgressLocation: { Notification: 15 },
    workspace: {
      get isTrusted() { return state.trusted; },
      getConfiguration: () => ({ get: () => '' }),
    },
    commands: {
      registerCommand: (name: string, command: (...args: unknown[]) => unknown) => {
        state.commands.set(name, command);
        return { dispose: () => state.commands.delete(name) };
      },
      executeCommand: state.execute,
    },
    env: { openExternal: state.external },
    window: {
      createOutputChannel: () => ({ appendLine: state.output, dispose() {} }),
      showErrorMessage: state.error,
      registerCustomEditorProvider: (_name: string, provider: vscode.CustomReadonlyEditorProvider) => {
        state.provider = provider;
        return { dispose() {} };
      },
      withProgress: async (_options: unknown, callback: (progress: unknown, token: vscode.CancellationToken) => unknown) => callback({}, {
        isCancellationRequested: false,
        onCancellationRequested: () => ({ dispose() {} }),
      } as vscode.CancellationToken),
    },
  };
});
vi.mock('../src/adapters/input', () => ({ resolveInput: state.input }));
vi.mock('../src/adapters/source', () => ({ WorkspaceSourceReader: class { read = state.read; } }));
vi.mock('../src/adapters/copies', () => ({
  LocalCopyStore: class {
    root = 'C:/storage/copies';
    create = state.copy;
    ensureRoot = state.ensureRoot;
  },
}));
vi.mock('../src/adapters/excel', () => ({ WindowsExcelLauncher: class { launch = state.defaultLaunch; } }));

function context(mode = 3, storage = URI.file('C:/storage')): vscode.ExtensionContext {
  // The extension uses only these fields; all external effects are mocked above.
  return { extensionMode: mode, globalStorageUri: storage, subscriptions: [] } as unknown as vscode.ExtensionContext;
}

function start(options: { platform?: NodeJS.Platform; storage?: URI } = {}) {
  const api = activate(context(3, options.storage));
  if (!api) throw new Error('Test host API is unavailable.');
  api.configureForTests({ platform: options.platform ?? 'win32', launcher: { launch: state.launch } });
  return api;
}

function runCommand(name = 'remoteExcel.open', ...args: unknown[]) {
  const command = state.commands.get(name);
  if (!command) throw new Error(`Missing command ${name}`);
  return command(...args);
}

function token() {
  let cancelled = false;
  const listeners = new Set<() => void>();
  return {
    token: {
      get isCancellationRequested() { return cancelled; },
      onCancellationRequested: (callback: () => void) => {
        listeners.add(callback);
        return { dispose: () => listeners.delete(callback) };
      },
    } as vscode.CancellationToken,
    cancel() { cancelled = true; for (const listener of listeners) listener(); },
  };
}

function panel(visible = true) {
  const disposals = new Set<() => void>();
  const changes = new Set<() => void>();
  const result = {
    visible,
    webview: { html: '', options: {} },
    dispose: vi.fn(() => { for (const listener of disposals) listener(); }),
    onDidDispose: (callback: () => void) => {
      disposals.add(callback);
      return { dispose: () => disposals.delete(callback) };
    },
    onDidChangeViewState: (callback: () => void) => {
      changes.add(callback);
      return { dispose: () => changes.delete(callback) };
    },
  };
  return { value: result, vscodePanel: result as unknown as vscode.WebviewPanel, show: () => { result.visible = true; for (const callback of changes) callback(); } };
}

function openPanel(owned: ReturnType<typeof panel>, cancellation = token()) {
  const provider = state.provider;
  if (!provider) throw new Error('Custom editor provider was not registered.');
  return provider.resolveCustomEditor({ uri: URI.parse('vscode-remote://wsl+Ubuntu/data/report.xlsx'), dispose() {} }, owned.vscodePanel, cancellation.token);
}

beforeEach(() => {
  state.trusted = true;
  state.commands.clear();
  state.provider = undefined;
  for (const mock of [state.input, state.read, state.copy, state.launch, state.defaultLaunch, state.ensureRoot, state.error, state.output, state.execute, state.external]) mock.mockReset();
  state.input.mockResolvedValue(URI.parse('vscode-remote://wsl+Ubuntu/data/report.xlsx'));
  state.read.mockResolvedValue({ basename: 'report.xlsx', bytes: new Uint8Array([0, 255, 42]) });
  state.copy.mockResolvedValue('C:/storage/copies/report-unique.xlsx');
  state.launch.mockResolvedValue(undefined);
  state.external.mockResolvedValue(true);
});

describe('extension UI composition', () => {
  it('blocks workbook reads and prompts until the workspace is trusted', async () => {
    start(); state.trusted = false;
    await runCommand();
    expect(state.input).not.toHaveBeenCalled();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.launch).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith(expect.stringMatching(/trust.*workspace/i), 'Open Settings', 'Open Copies Folder');
  });

  it('blocks opening on a non-Windows host with an actionable message', async () => {
    start({ platform: 'linux' });
    await runCommand();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.launch).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith(expect.stringMatching(/local Windows/i), 'Open Settings', 'Open Copies Folder');
  });

  it('accepts local vscode-userdata storage used by current VS Code', async () => {
    start({ storage: URI.file('C:/storage').with({ scheme: 'vscode-userdata' }) });
    await state.commands.get('remoteExcel.open')?.(URI.file('C:/report.xlsx'));
    expect(state.launch).toHaveBeenCalled();
  });

  it('blocks remote extension storage instead of writing a remote copy', async () => {
    start({ storage: URI.parse('vscode-remote://host/storage') });
    await runCommand();
    expect(state.copy).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith(expect.stringMatching(/local.*storage/i), 'Open Settings', 'Open Copies Folder');
  });

  it('a no-argument command resolves user input and launches the independent local copy', async () => {
    start();
    await runCommand();
    expect(state.input).toHaveBeenCalledWith(undefined);
    expect(state.launch).toHaveBeenCalledWith('C:/storage/copies/report-unique.xlsx', expect.any(AbortSignal));
    expect(state.output).toHaveBeenCalledWith(expect.stringContaining('source is unchanged'));
  });

  it('input cancellation causes no read or launch', async () => {
    start(); state.input.mockResolvedValue(undefined);
    await runCommand();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.launch).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
  });

  it('successful custom-editor opening disposes only its own launcher panel', async () => {
    start();
    const owned = panel(); const unrelated = panel();
    await openPanel(owned);
    expect(state.launch).toHaveBeenCalledWith('C:/storage/copies/report-unique.xlsx', expect.any(AbortSignal));
    expect(owned.value.dispose).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(owned.value.dispose).toHaveBeenCalledTimes(1));
    expect(unrelated.value.dispose).not.toHaveBeenCalled();
    expect(state.execute).not.toHaveBeenCalled();
  });

  it('failed opening remains visible and escapes provider error text', async () => {
    start();
    const message = '<img src=x onerror="alert(1)">&\'failure';
    state.read.mockRejectedValue(new Error(message));
    const owned = panel();
    await openPanel(owned);
    expect(owned.value.dispose).not.toHaveBeenCalled();
    expect(owned.value.webview.html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;failure');
    expect(owned.value.webview.html).not.toContain('<img');
    expect(owned.value.webview.html).toContain("default-src 'none'");
    expect(owned.value.webview.options).toEqual({ enableScripts: false });
    expect(state.error).toHaveBeenCalledWith(`Remote Excel: ${message}`, 'Open Settings', 'Open Copies Folder');
    expect(state.launch).not.toHaveBeenCalled();
  });

  it('closing the launcher panel during a read cancels before copying or launching', async () => {
    start();
    let finishRead: ((workbook: { basename: string; bytes: Uint8Array }) => void) | undefined;
    let readSignal: AbortSignal | undefined;
    state.read.mockImplementationOnce((_source: string, signal: AbortSignal) => {
      readSignal = signal;
      return new Promise(resolve => { finishRead = resolve; });
    });
    const owned = panel();
    const opening = openPanel(owned);
    owned.value.dispose();
    await opening;
    expect(readSignal?.aborted).toBe(true);
    finishRead?.({ basename: 'report.xlsx', bytes: new Uint8Array([1]) });
    await Promise.resolve(); await Promise.resolve();
    expect(state.copy).not.toHaveBeenCalled();
    expect(state.launch).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
  });

  it('a pre-cancelled custom editor token prevents reading and launch', async () => {
    start(); const cancellation = token(); cancellation.cancel();
    await openPanel(panel(), cancellation);
    expect(state.read).not.toHaveBeenCalled();
    expect(state.launch).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
  });

  it.each([1, 2])('does not expose platform or launcher overrides in extension mode %s', mode => {
    expect(activate(context(mode))).toBeUndefined();
  });

  it('copies folder command opens the local copies directory', async () => {
    start();
    await runCommand('remoteExcel.openCopiesFolder');
    expect(state.ensureRoot).toHaveBeenCalledTimes(1);
    expect(state.external.mock.calls[0]?.[0]).toEqual(URI.file('C:/storage/copies'));
  });
});
