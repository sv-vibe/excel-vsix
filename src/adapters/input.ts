import * as vscode from 'vscode';
import { OpenError } from '../application/ports';

/** Resolve user-entered paths without reading files or changing the source URI. */
export async function resolveInput(argument: unknown): Promise<vscode.Uri | undefined> {
  if (argument instanceof vscode.Uri) return argument;
  let input = argument;
  if (input === undefined) {
    const active = vscode.window.activeTextEditor?.document.uri;
    input = await vscode.window.showInputBox({
      prompt: 'Workbook path or file:// URI (remote paths in a remote window)',
      placeHolder: '/path/to/workbook.xlsx',
      ...(active && (active.scheme === 'file' || active.scheme === 'vscode-remote') ? { value: active.path } : {}),
    });
    if (input === undefined) return undefined;
  }
  if (typeof input !== 'string' || input.trim().length === 0 || input.includes('\0')) {
    throw new OpenError('input', 'Enter a workbook path or file:// URI, or select a file in Explorer.');
  }

  const path = parsePath(input);
  const isDrivePath = /^[a-z]:[\\/]/i.test(path);
  const absolute = path.startsWith('/') || isDrivePath || path.startsWith('\\\\');
  if (!absolute) {
    const folder = await selectRoot();
    if (!folder) return undefined;
    if (vscode.env.remoteName && !hasRemoteAuthority(folder.uri)) {
      throw new OpenError('input', 'Open a remote workspace folder so the remote filesystem authority can be determined.');
    }
    return vscode.Uri.joinPath(folder.uri, vscode.env.remoteName ? path : path.replaceAll('\\', '/'));
  }

  if (vscode.env.remoteName) {
    const context = remoteContext();
    // A drive prefix is a path component in a remote URI, never a URI scheme.
    const uriPath = isDrivePath ? `/${path.replaceAll('\\', '/')}` : path;
    return context.with({ path: uriPath, query: '', fragment: '' });
  }
  return vscode.Uri.file(path.replaceAll('\\', '/'));
}

function parsePath(input: string): string {
  if (/^file:/i.test(input)) {
    if (/[?#]/.test(input)) {
      throw new OpenError('input', 'File URI queries and fragments are unsupported. Encode literal ? or # characters in the path.');
    }
    const match = /^file:(?:\/\/([^/]*))?(\/.*)$/i.exec(input);
    if (!match || (match[1] && match[1].toLowerCase() !== 'localhost')) {
      throw new OpenError('input', 'Use a file:// URI with an absolute path and an empty or localhost authority.');
    }
    try {
      const decoded = decodeURIComponent(match[2]!);
      if (decoded.includes('\0')) throw new URIError('A path cannot contain NUL.');
      return decoded;
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      throw new OpenError('input', 'The file URI contains malformed percent escapes. Encode the path correctly or enter a plain path.', { cause: error });
    }
  }
  if (/^[a-z]:(?![\\/])/i.test(input) || /^[a-z][a-z\d+.-]*:\/\//i.test(input)) {
    throw new OpenError('input', 'Enter a plain path or file:// URI. Use Explorer to open another filesystem URI.');
  }
  return input;
}

async function selectRoot(): Promise<vscode.WorkspaceFolder | undefined> {
  const active = vscode.window.activeTextEditor?.document.uri;
  const activeRoot = active ? vscode.workspace.getWorkspaceFolder(active) : undefined;
  if (activeRoot) return activeRoot;
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) {
    throw new OpenError('input', 'Open a workspace folder before entering a relative workbook path, or enter an absolute path.');
  }
  if (folders.length === 1) return folders[0];
  const selected = await vscode.window.showQuickPick(
    folders.map(folder => ({ label: folder.name, description: folder.uri.path, folder })),
    { placeHolder: 'Select the workspace folder for the relative workbook path' },
  );
  return selected?.folder;
}

function remoteContext(): vscode.Uri {
  const active = vscode.window.activeTextEditor?.document.uri;
  const folders = vscode.workspace.workspaceFolders ?? [];
  const activeRoot = active ? vscode.workspace.getWorkspaceFolder(active) : undefined;
  const context = [activeRoot?.uri, ...folders.map(folder => folder.uri), active]
    .find(uri => uri && hasRemoteAuthority(uri));
  if (!context) {
    throw new OpenError('input', 'Open a remote workspace folder so the remote filesystem authority can be determined.');
  }
  return context;
}

function hasRemoteAuthority(uri: vscode.Uri): boolean {
  return uri.scheme !== 'file' && uri.scheme !== 'untitled' && uri.authority.length > 0;
}
