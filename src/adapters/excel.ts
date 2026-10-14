import { execFile, spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { win32 } from 'node:path';
import { checkCancelled, OpenError } from '../application/ports.js';
import type { ExcelLauncher } from '../application/ports.js';

interface LauncherOptions {
  readonly executablePath?: string;
  readonly platform?: NodeJS.Platform;
}

function absoluteWindowsPath(value: string): boolean {
  return /^[a-z]:[\\/]/i.test(value) || /^\\\\[^\\]+\\[^\\]+\\/.test(value);
}

function expandEnvironment(value: string): string {
  return value.replace(/%([^%]+)%/g, (match: string, name: string) => {
    const key = Object.keys(process.env).find(key => key.toLowerCase() === name.toLowerCase());
    return key ? (process.env[key] ?? match) : match;
  });
}

// Static code only: no source path, setting, or workbook name is interpolated into PowerShell.
// .NET reports absent registry keys as null and access failures as exceptions, independently of locale.
const registryScript = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
function Find-Excel {
  foreach ($hive in @([Microsoft.Win32.RegistryHive]::CurrentUser, [Microsoft.Win32.RegistryHive]::LocalMachine)) {
    foreach ($view in @([Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32)) {
      $base = $null
      $key = $null
      try {
        $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, $view)
        $key = $base.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\App Paths\excel.exe', $false)
        if ($null -eq $key) { continue }
        $value = $key.GetValue('', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if ($null -eq $value) { continue }
        $kind = $key.GetValueKind('')
        if ($kind -ne [Microsoft.Win32.RegistryValueKind]::String -and $kind -ne [Microsoft.Win32.RegistryValueKind]::ExpandString) {
          throw 'Excel App Paths default value must be REG_SZ or REG_EXPAND_SZ.'
        }
        return [PSCustomObject]@{value = $value; expandable = ($kind -eq [Microsoft.Win32.RegistryValueKind]::ExpandString)}
      } finally {
        if ($null -ne $key) { $key.Dispose() }
        if ($null -ne $base) { $base.Dispose() }
      }
    }
  }
  return [PSCustomObject]@{value = $null; expandable = $false}
}
try {
  Find-Excel | ConvertTo-Json -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function registryValue(executable: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const encodedScript = Buffer.from(registryScript, 'utf16le').toString('base64');
    execFile(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new OpenError('excel', `Cannot query Windows Excel registration: ${stderr.trim() || error.message}`, { cause: error }));
        return;
      }
      try {
        const result: unknown = JSON.parse(stdout.trim());
        if (typeof result !== 'object' || result === null || !('value' in result) || !('expandable' in result) || typeof result.expandable !== 'boolean') {
          throw new Error('Invalid registry discovery result.');
        }
        if (result.value === null) {
          resolve(undefined);
          return;
        }
        if (typeof result.value !== 'string') throw new Error('Invalid registry executable value.');
        const value = result.value.trim().replace(/^"(.*)"$/, '$1');
        resolve(result.expandable ? expandEnvironment(value) : value);
      } catch (cause) {
        reject(new OpenError('excel', 'Windows Excel discovery returned invalid data. Set remoteExcel.executablePath.', { cause }));
      }
    });
  });
}

async function validateExecutable(value: string): Promise<string> {
  if (!absoluteWindowsPath(value) || win32.basename(value).toUpperCase() !== 'EXCEL.EXE') {
    throw new OpenError('excel', 'Set remoteExcel.executablePath to an absolute Windows path to EXCEL.EXE.');
  }
  let file;
  try {
    file = await stat(value);
  } catch (cause) {
    throw new OpenError('excel', `Cannot access Excel at ${value}. Check remoteExcel.executablePath and file permissions.`, { cause });
  }
  if (!file.isFile()) {
    throw new OpenError('excel', `Excel path is not a file: ${value}. Check remoteExcel.executablePath.`);
  }
  return value;
}

export class WindowsExcelLauncher implements ExcelLauncher {
  private readonly platform: NodeJS.Platform;
  private readonly executablePath: string;

  constructor(options: LauncherOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.executablePath = options.executablePath ?? '';
  }

  async resolveExecutable(): Promise<string> {
    if (this.platform !== 'win32') throw new OpenError('unsupported', 'Opening workbooks in Excel requires a Windows desktop host.');
    if (this.executablePath !== '') return validateExecutable(this.executablePath);
    const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (!systemRoot || !absoluteWindowsPath(systemRoot)) {
      throw new OpenError('excel', 'Windows SystemRoot is missing or invalid. Set remoteExcel.executablePath to EXCEL.EXE.');
    }
    const registryExecutable = win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const registered = await registryValue(registryExecutable);
    if (registered !== undefined) return validateExecutable(registered);
    throw new OpenError('excel', 'Excel is not registered in Windows App Paths. Install Excel or set remoteExcel.executablePath to EXCEL.EXE.');
  }

  async launch(localPath: string, signal = new AbortController().signal): Promise<void> {
    checkCancelled(signal);
    const executable = await this.resolveExecutable();
    checkCancelled(signal);
    await new Promise<void>((resolve, reject) => {
      try {
        const child = spawn(executable, [localPath], { shell: false, detached: true, stdio: 'ignore' });
        child.once('error', cause => reject(new OpenError('excel', `Cannot start Excel at ${executable}. Check permissions and remoteExcel.executablePath.`, { cause })));
        child.once('spawn', () => {
          child.unref();
          resolve();
        });
      } catch (cause) {
        reject(new OpenError('excel', `Cannot start Excel at ${executable}. Check remoteExcel.executablePath.`, { cause }));
      }
    });
  }
}
