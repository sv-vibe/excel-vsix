import { beforeEach, describe, expect, it, vi } from 'vitest';
import { URI, Utils } from 'vscode-uri';
import { resolveInput } from '../src/adapters/input';

const state = vi.hoisted(() => ({
  remoteName: 'wsl' as string | undefined,
  folders: [] as { name: string; index: number; uri: URI }[],
  activeUri: undefined as URI | undefined,
  activeRoot: undefined as { name: string; index: number; uri: URI } | undefined,
  input: vi.fn(),
  picker: vi.fn(),
}));
vi.mock('vscode', async () => {
  const { URI: Uri, Utils } = await import('vscode-uri');
  return {
    Uri: Object.assign(Uri, { joinPath: Utils.joinPath }),
    env: { get remoteName() { return state.remoteName; } },
    workspace: {
      get workspaceFolders() { return state.folders; },
      getWorkspaceFolder: () => state.activeRoot,
    },
    window: {
      get activeTextEditor() { return state.activeUri ? { document: { uri: state.activeUri } } : undefined; },
      showInputBox: state.input,
      showQuickPick: state.picker,
    },
  };
});

function root(path: string, name = 'workspace') {
  return { name, index: state.folders.length, uri: URI.from({ scheme: 'vscode-remote', authority: 'wsl+Ubuntu', path }) };
}

beforeEach(() => {
  state.remoteName = 'wsl';
  state.folders = [root('/home/user/project')];
  state.activeUri = undefined;
  state.activeRoot = undefined;
  state.input.mockReset();
  state.picker.mockReset();
});

describe('resolveInput', () => {
  it.each([
    ['/home/user/report.xlsx', 'file:///home/user/report.xlsx'],
    ['/home/user/space ü%#.xlsx', 'file:///home/user/space%20%C3%BC%25%23.xlsx'],
    ['/home/user/%20.xlsx', 'file:///home/user/%2520.xlsx'],
  ])('resolves raw and file URI forms to the same remote file: %s', async (raw, encoded) => {
    const expected = URI.from({ scheme: 'vscode-remote', authority: 'wsl+Ubuntu', path: raw });
    expect((await resolveInput(raw))?.toString()).toBe(expected.toString());
    expect((await resolveInput(encoded))?.toString()).toBe(expected.toString());
  });

  it('preserves exact Explorer URI identity, authority, query and fragment', async () => {
    const uri = URI.parse('custom://host/file.xlsx?revision=5#selection');
    expect(await resolveInput(uri)).toBe(uri);
  });

  it('uses the active editor workspace root for relative paths', async () => {
    const second = root('/other/root', 'second');
    state.folders.push(second);
    state.activeRoot = second;
    state.activeUri = Utils.joinPath(second.uri, 'nested/editor.ts');
    expect((await resolveInput('data/report.xlsx'))?.path).toBe('/other/root/data/report.xlsx');
    expect(state.picker).not.toHaveBeenCalled();
  });

  it('uses the single workspace root for relative paths and normalizes traversal', async () => {
    expect((await resolveInput('../data/report.xlsx'))?.path).toBe('/home/user/data/report.xlsx');
  });

  it('lets the user select a relative-path workspace root', async () => {
    const second = root('/other/root', 'second');
    state.folders.push(second);
    state.picker.mockImplementation(async (items: { folder: typeof second }[]) => items[1]);
    expect((await resolveInput('report.xlsx'))?.path).toBe('/other/root/report.xlsx');
  });

  it('returns undefined when the root picker is cancelled', async () => {
    state.folders.push(root('/other'));
    expect(await resolveInput('report.xlsx')).toBeUndefined();
  });

  it('resolves absolute remote paths without asking for an unrelated root', async () => {
    state.folders.push(root('/other'));
    expect((await resolveInput('/data/report.xlsx'))?.authority).toBe('wsl+Ubuntu');
    expect(state.picker).not.toHaveBeenCalled();
  });

  it('uses an active remote editor authority when no folder is open', async () => {
    state.folders = [];
    state.activeUri = URI.parse('vscode-remote://ssh-remote+server/home/editor.ts');
    expect((await resolveInput('/data/report.xlsx'))?.authority).toBe('ssh-remote+server');
  });

  it('explains how to obtain an unknown remote authority', async () => {
    state.folders = [];
    state.activeUri = URI.file('C:/host/editor.ts');
    await expect(resolveInput('/data/report.xlsx')).rejects.toMatchObject({ code: 'input', message: expect.stringMatching(/open.*remote.*folder/i) });
  });

  it('rejects a relative remote path when its folder has no authority', async () => {
    state.folders = [{ name: 'unknown', index: 0, uri: URI.from({ scheme: 'vscode-remote', path: '/project' }) }];
    await expect(resolveInput('report.xlsx')).rejects.toMatchObject({ code: 'input', message: expect.stringMatching(/open.*remote.*folder/i) });
  });

  it('prompts with the active editor path and resolves the answer', async () => {
    state.activeUri = Utils.joinPath(state.folders[0]!.uri, 'report.xlsx');
    state.input.mockResolvedValue('file:///data/report.xlsx');
    expect((await resolveInput(undefined))?.path).toBe('/data/report.xlsx');
    expect(state.input).toHaveBeenCalledWith(expect.objectContaining({ value: '/home/user/project/report.xlsx' }));
  });

  it('returns undefined for a cancelled prompt', async () => {
    expect(await resolveInput(undefined)).toBeUndefined();
  });

  it.each(['file:///data/bad%.xlsx', 'file:///data/bad%GG.xlsx', 'file:///data/%C3.xlsx', 'file:///data/report.xlsx?query', 'file:///data/report.xlsx#fragment', 'file://other-host/data/report.xlsx', 'https://example.com/report.xlsx', '', '   ', 'file:relative.xlsx', 'C:relative.xlsx', 'a\u0000.xlsx'])('rejects malformed or unsupported string input: %s', async (input) => {
    await expect(resolveInput(input)).rejects.toMatchObject({ code: 'input' });
  });

  it.each([null, 3, {}, ['report.xlsx']])('rejects invalid command argument: %j', async (input) => {
    await expect(resolveInput(input)).rejects.toMatchObject({ code: 'input' });
  });

  it('accepts localhost file authority', async () => {
    expect((await resolveInput('file://localhost/data/report.xlsx'))?.path).toBe('/data/report.xlsx');
  });

  it('does not expand home, shell variables, or raw escape sequences', async () => {
    expect((await resolveInput('~/$HOME/%20#.xlsx'))?.path).toBe('/home/user/project/~/$HOME/%20#.xlsx');
  });

  it('preserves colons in literal relative filenames', async () => {
    expect((await resolveInput('sales:report.xlsx'))?.path).toBe('/home/user/project/sales:report.xlsx');
  });

  it('preserves an authoritative remote workspace scheme', async () => {
    state.folders = [{ name: 'remote', index: 0, uri: URI.from({ scheme: 'remote-files', authority: 'server', path: '/project' }) }];
    expect(await resolveInput('/data/report.xlsx')).toMatchObject({ scheme: 'remote-files', authority: 'server', path: '/data/report.xlsx' });
  });

  it('normalizes absolute Windows drive strings without treating them as schemes', async () => {
    state.remoteName = undefined;
    state.folders = [];
    expect((await resolveInput('C:\\data\\report.xlsx'))?.path.toLowerCase()).toBe('/c:/data/report.xlsx');
    expect((await resolveInput('file:///C:/data/report.xlsx'))?.path.toLowerCase()).toBe('/c:/data/report.xlsx');
  });

  it('keeps remote Windows drive paths on their remote authority', async () => {
    expect(await resolveInput('C:\\data\\report.xlsx')).toMatchObject({ scheme: 'vscode-remote', authority: 'wsl+Ubuntu', path: '/C:/data/report.xlsx' });
  });

  it('requires a workspace folder for local relative input', async () => {
    state.remoteName = undefined;
    state.folders = [];
    await expect(resolveInput('report.xlsx')).rejects.toMatchObject({ code: 'input', message: expect.stringMatching(/folder/i) });
  });

  it('resolves local relative input against a Windows folder', async () => {
    state.remoteName = undefined;
    state.folders = [{ name: 'project', index: 0, uri: URI.file('C:/project') }];
    expect((await resolveInput('data\\report.xlsx'))?.path.toLowerCase()).toBe('/c:/project/data/report.xlsx');
  });
});
