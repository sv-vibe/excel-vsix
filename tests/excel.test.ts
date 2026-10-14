import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowsExcelLauncher } from '../src/adapters/excel.js';

const boundary = vi.hoisted(() => ({ execFile: vi.fn(), spawn: vi.fn(), stat: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: boundary.execFile, spawn: boundary.spawn }));
vi.mock('node:fs/promises', () => ({ stat: boundary.stat }));
type RegistryCallback = (error: (Error & { code?: number | string }) | null, stdout: string, stderr: string) => void;
const excel = 'C:\\Program Files\\Microsoft Office\\root\\Office16\\EXCEL.EXE';

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('SystemRoot', 'C:\\Windows');
  boundary.stat.mockResolvedValue({ isFile: () => true });
  boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => {
    callback(null, '{"value":null,"expandable":false}', '');
  });
  boundary.spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn(), kill: vi.fn() });
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
});

describe('Windows Excel launcher', () => {
  it('does not start discovery for an already cancelled request', async () => {
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).launch('copy.xlsx', AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' });
    expect(boundary.execFile).not.toHaveBeenCalled();
    expect(boundary.spawn).not.toHaveBeenCalled();
  });

  it('does not spawn if cancelled while registry discovery is pending', async () => {
    let complete!: RegistryCallback;
    boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => { complete = callback; });
    const controller = new AbortController();
    const pending = new WindowsExcelLauncher({ platform: 'win32' }).launch('copy.xlsx', controller.signal);
    const cancelled = expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    controller.abort();
    complete(null, JSON.stringify({ value: excel, expandable: false }), '');
    await cancelled;
    expect(boundary.spawn).not.toHaveBeenCalled();
  });

  it('does not spawn if cancelled during configured executable validation', async () => {
    let complete!: (value: { isFile(): boolean }) => void;
    boundary.stat.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const controller = new AbortController();
    const pending = new WindowsExcelLauncher({ platform: 'win32', executablePath: excel }).launch('copy.xlsx', controller.signal);
    const cancelled = expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    controller.abort();
    complete({ isFile: () => true });
    await cancelled;
    expect(boundary.spawn).not.toHaveBeenCalled();
  });

  it('uses an explicit path and preserves Unicode, spaces and shell metacharacters as one argument', async () => {
    const workbook = 'C:\\Copies\\отчёт & $(run) ^ %name%.xlsx';
    const controller = new AbortController();
    await new WindowsExcelLauncher({ platform: 'win32', executablePath: excel }).launch(workbook, controller.signal);
    controller.abort();
    expect(boundary.execFile).not.toHaveBeenCalled();
    expect(boundary.spawn).toHaveBeenCalledWith(excel, [workbook], { shell: false, detached: true, stdio: 'ignore' });
    const child = boundary.spawn.mock.results[0]?.value as { kill: ReturnType<typeof vi.fn>; unref: ReturnType<typeof vi.fn> };
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it('reads a Unicode registry value through absolute PowerShell with UTF-8 structured output', async () => {
    const unicodeExecutable = 'C:\\Программы & офис\\EXCEL.EXE';
    boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => {
      callback(null, JSON.stringify({ value: `"${unicodeExecutable}"`, expandable: false }), '');
    });
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).resolveExecutable()).resolves.toBe(unicodeExecutable);
    expect(boundary.execFile).toHaveBeenCalledWith(
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', expect.any(String)],
      { encoding: 'utf8', windowsHide: true, timeout: 10_000 }, expect.any(Function),
    );
  });

  it.each(['not JSON', '{}', '{"value":1,"expandable":false}', '{"value":"C:\\\\EXCEL.EXE"}'])('rejects malformed discovery output: %s', async stdout => {
    boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => callback(null, stdout, ''));
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).resolveExecutable()).rejects.toMatchObject({ code: 'excel' });
  });

  it('expands registry variables case insensitively while retaining spaces', async () => {
    vi.stubEnv('ProgramFiles', 'C:\\Program Files');
    boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => {
      callback(null, JSON.stringify({ value: '"%PROGRAMFILES%\\Office\\EXCEL.EXE"', expandable: true }), '');
    });
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).resolveExecutable()).resolves.toBe('C:\\Program Files\\Office\\EXCEL.EXE');
  });

  it.each(['EXCEL.EXE', 'C:EXCEL.EXE', 'C:\\Office\\other.exe', '\\Office\\EXCEL.EXE'])('rejects an invalid override without falling back: %s', async executablePath => {
    await expect(new WindowsExcelLauncher({ platform: 'win32', executablePath }).resolveExecutable()).rejects.toMatchObject({ code: 'excel' });
    expect(boundary.execFile).not.toHaveBeenCalled();
    expect(boundary.spawn).not.toHaveBeenCalled();
  });

  it('reports a missing configured executable with the setting to fix', async () => {
    boundary.stat.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));
    await expect(new WindowsExcelLauncher({ platform: 'win32', executablePath: excel }).resolveExecutable()).rejects.toThrow(/remoteExcel.executablePath/);
    expect(boundary.execFile).not.toHaveBeenCalled();
  });

  it('reports no installation only after all registry entries are missing', async () => {
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).resolveExecutable()).rejects.toThrow(/install|installed/i);
    expect(boundary.execFile).toHaveBeenCalledOnce();
  });

  it.each(['EACCES', 'ENOENT', 1])('does not mask registry execution failures: %s', async code => {
    const cause = Object.assign(new Error('registry failed'), { code });
    boundary.execFile.mockImplementation((_exe: string, _args: string[], _options: unknown, callback: RegistryCallback) => callback(cause, '', 'Отказано в доступе.'));
    await expect(new WindowsExcelLauncher({ platform: 'win32' }).resolveExecutable()).rejects.toMatchObject({ code: 'excel', cause });
    expect(boundary.execFile).toHaveBeenCalledOnce();
  });

  it('preserves unexpected filesystem errors', async () => {
    const cause = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    boundary.stat.mockRejectedValue(cause);
    await expect(new WindowsExcelLauncher({ platform: 'win32', executablePath: excel }).resolveExecutable()).rejects.toMatchObject({ code: 'excel', cause });
  });

  it('rejects non-Windows hosts before doing IO', async () => {
    await expect(new WindowsExcelLauncher({ platform: 'linux', executablePath: excel }).launch('copy.xlsx')).rejects.toMatchObject({ code: 'unsupported' });
    expect(boundary.stat).not.toHaveBeenCalled();
    expect(boundary.execFile).not.toHaveBeenCalled();
  });

  it('propagates process creation failure without waiting for Excel exit', async () => {
    const cause = Object.assign(new Error('spawn failed'), { code: 'EACCES' });
    boundary.spawn.mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('error', cause));
      return child;
    });
    await expect(new WindowsExcelLauncher({ platform: 'win32', executablePath: excel }).launch('copy.xlsx')).rejects.toMatchObject({ code: 'excel', cause });
  });
});
