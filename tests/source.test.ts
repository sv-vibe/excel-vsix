import { describe, expect, it, vi } from 'vitest';
import { URI } from 'vscode-uri';
const fs = vi.hoisted(() => ({ stat: vi.fn(), readFile: vi.fn() }));
vi.mock('vscode', () => ({ Uri: URI, workspace: { fs }, FileType: { File: 1, Directory: 2, SymbolicLink: 64 } }));
import { WorkspaceSourceReader } from '../src/adapters/source';

describe('remote source reader', () => {
  it('uses original remote URI and exact binary bytes, with no write API', async () => {
    fs.stat.mockResolvedValue({ type: 1 }); fs.readFile.mockResolvedValue(new Uint8Array([0, 255, 42]));
    const source = 'vscode-remote://ssh-remote+host/home/a%20b.xlsx';
    expect(await new WorkspaceSourceReader().read(source, new AbortController().signal)).toEqual({ basename: 'a b.xlsx', bytes: new Uint8Array([0, 255, 42]) });
    expect(fs.readFile.mock.calls[0]?.[0]).toEqual(URI.parse(source));
  });
  it('rejects unsupported inputs before reading bytes', async () => {
    fs.readFile.mockClear();
    await expect(new WorkspaceSourceReader().read('file:///tmp/data.csv', new AbortController().signal)).rejects.toMatchObject({ code: 'unsupported' });
    expect(fs.readFile).not.toHaveBeenCalled();
  });
  it('rejects a directory and reports disconnected providers', async () => {
    fs.stat.mockResolvedValueOnce({ type: 2 });
    await expect(new WorkspaceSourceReader().read('file:///tmp/a.xlsx', new AbortController().signal)).rejects.toThrow(/file/i);
    fs.stat.mockRejectedValueOnce(new Error('Connection lost'));
    await expect(new WorkspaceSourceReader().read('vscode-remote://host/a.xlsx', new AbortController().signal)).rejects.toThrow('Connection lost');
  });
  it('checks cancellation after a provider read finishes', async () => {
    const controller = new AbortController(); fs.stat.mockResolvedValue({ type: 1 });
    fs.readFile.mockImplementationOnce(async () => { controller.abort(); return new Uint8Array(); });
    await expect(new WorkspaceSourceReader().read('file:///tmp/a.xlsx', controller.signal)).rejects.toMatchObject({ code: 'cancelled' });
  });
});
