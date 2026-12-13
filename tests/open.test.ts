import { describe, expect, it, vi } from 'vitest';
import { OpenWorkbookService } from '../src/application/open';
import type { CopyStore, ExcelLauncher, SourceReader } from '../src/application/ports';

function setup() {
  const reader: SourceReader = { read: vi.fn(async () => ({ basename: 'report.xlsx', bytes: new Uint8Array([1, 2, 3]) })) };
  const copies: CopyStore = { create: vi.fn(async () => 'C:\\copies\\unique.xlsx') };
  const excel: ExcelLauncher = { launch: vi.fn(async () => undefined) };
  return { reader, copies, excel, service: new OpenWorkbookService(reader, copies, excel) };
}

describe('opening workbook copies', () => {
  it('copies exact bytes and hands only the local path to Excel', async () => {
    const { service, copies, excel } = setup();
    const result = await service.open('vscode-remote://ssh-remote+host/a/report.xlsx');
    expect(copies.create).toHaveBeenCalledWith({ source: 'vscode-remote://ssh-remote+host/a/report.xlsx', basename: 'report.xlsx', bytes: new Uint8Array([1, 2, 3]) }, expect.any(AbortSignal));
    expect(excel.launch).toHaveBeenCalledWith(result.localPath, expect.any(AbortSignal));
  });
  it('coalesces concurrent same-source requests but refreshes completed opens', async () => {
    const { service, reader } = setup();
    await Promise.all([service.open('source-a'), service.open('source-a')]);
    expect(reader.read).toHaveBeenCalledTimes(1);
    await service.open('source-a');
    expect(reader.read).toHaveBeenCalledTimes(2);
  });
  it('keeps same names in different folders and authorities independent', async () => {
    const { service, reader } = setup();
    await Promise.all(['host/a/report.xlsx', 'host/b/report.xlsx', 'other/a/report.xlsx'].map(source => service.open(source)));
    expect(reader.read).toHaveBeenCalledTimes(3);
  });
  it('rejects cancelled requests before any source reads', async () => {
    const { service, reader } = setup();
    await expect(service.open('source', AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' });
    expect(reader.read).not.toHaveBeenCalled();
  });
  it('lets another subscriber finish when one concurrent caller cancels', async () => {
    const { service, reader, excel } = setup();
    let release!: () => void;
    vi.mocked(reader.read).mockImplementation(async () => {
      await new Promise<void>(resolve => { release = resolve; });
      return { basename: 'report.xlsx', bytes: new Uint8Array([1]) };
    });
    const controller = new AbortController();
    const first = service.open('source', controller.signal);
    const rejected = expect(first).rejects.toMatchObject({ code: 'cancelled' });
    const second = service.open('source');
    controller.abort();
    release();
    await rejected;
    await second;
    expect(excel.launch).toHaveBeenCalledTimes(1);
  });
  it('does not launch after all callers cancel an in-flight read', async () => {
    const { service, reader, copies, excel } = setup();
    let release!: () => void;
    vi.mocked(reader.read).mockImplementation(async () => {
      await new Promise<void>(resolve => { release = resolve; });
      return { basename: 'report.xlsx', bytes: new Uint8Array([1]) };
    });
    const controller = new AbortController();
    const pending = service.open('source', controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    controller.abort(); release(); await rejected;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(copies.create).not.toHaveBeenCalled();
    expect(excel.launch).not.toHaveBeenCalled();
  });
  it('keeps the replacement job when an abandoned read finishes late', async () => {
    const { service, reader, excel } = setup();
    const releases: Array<() => void> = [];
    vi.mocked(reader.read).mockImplementation(async () => {
      await new Promise<void>(resolve => releases.push(resolve));
      return { basename: 'report.xlsx', bytes: new Uint8Array([1]) };
    });
    const caller = new AbortController();
    const abandoned = expect(service.open('source', caller.signal)).rejects.toMatchObject({ code: 'cancelled' });
    caller.abort();
    await abandoned;
    const retry = service.open('source');
    releases[0]!();
    await new Promise(resolve => setTimeout(resolve, 0));
    const joined = service.open('source');
    expect(reader.read).toHaveBeenCalledTimes(2);
    releases[1]!();
    await Promise.all([retry, joined]);
    expect(excel.launch).toHaveBeenCalledTimes(1);
  });
  it('reports failures without launching and allows retry', async () => {
    const { service, reader, excel } = setup();
    vi.mocked(reader.read).mockRejectedValueOnce(new Error('offline'));
    await expect(service.open('source')).rejects.toThrow('offline');
    expect(excel.launch).not.toHaveBeenCalled();
    await service.open('source');
    expect(excel.launch).toHaveBeenCalledTimes(1);
  });
  it('rejects unsupported workbooks and Office lock files', async () => {
    const { service, reader, copies } = setup();
    for (const basename of ['payload.exe', '~$report.xlsx', 'report.csv']) {
      vi.mocked(reader.read).mockResolvedValue({ basename, bytes: new Uint8Array() });
      await expect(service.open(basename)).rejects.toMatchObject({ code: 'unsupported' });
    }
    expect(copies.create).not.toHaveBeenCalled();
  });
});
