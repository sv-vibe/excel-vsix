import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const { WindowsExcelLauncher } = require('../out/smoke/excel.cjs');
const { LocalCopyStore } = require('../out/smoke/copies.cjs');
const execute = promisify(execFile);
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
if (process.argv.slice(2).some(argument => argument !== '--workbooks')) throw new Error('Usage: node scripts/windows-smoke.mjs [--workbooks]');
if (process.platform !== 'win32') throw new Error('Run this check on Windows with Excel installed. This is not a passing skip.');
const launcher = new WindowsExcelLauncher();
const executable = await launcher.resolveExecutable();
assert.match(executable, /[\\/]EXCEL\.EXE$/i);
console.log(`Excel detection passed: ${executable}`);

if (process.argv.includes('--workbooks')) {
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const preflight = Buffer.from("$ErrorActionPreference='Stop'; @(Get-Process EXCEL -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress", 'utf16le').toString('base64');
  const { stdout } = await execute(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', preflight], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
  if (stdout.trim()) throw new Error('Workbook smoke refused: Excel is already running. Close it yourself before rerunning --workbooks.');

  const temporaryRoot = await mkdtemp(path.join(tmpdir(), 'exsm-'));
  const store = new LocalCopyStore(path.join(temporaryRoot, 'copies'));
  const signal = new globalThis.AbortController().signal;
  const cases = [];
  let launchAttempted = false;
  let cleanupComplete = false;
  let automationAttempted = false;
  const manifestPath = path.join(temporaryRoot, 'smoke.json');
  const localAutomationPath = path.join(temporaryRoot, 'automation.ps1');
  const automationArguments = ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', localAutomationPath, '-Manifest', manifestPath];
  const automation = async cleanupOnly => {
    const argumentsList = [...automationArguments];
    if (cleanupOnly) argumentsList.push('-CleanupOnly');
    let result;
    try {
      result = await execute(powershell, argumentsList, { encoding: 'utf8', timeout: 180_000, windowsHide: true });
    } catch (error) {
      result = error;
    }
    if (typeof result.stdout !== 'string' || !result.stdout.trim()) throw new Error(`Excel automation returned no cleanup report: ${result.message || result.stderr || 'unknown failure'}`);
    const report = JSON.parse(result.stdout.trim());
    cleanupComplete = report.cleanupComplete === true;
    console.log(JSON.stringify(report, null, 2));
    if (report.errors.length || !cleanupComplete) throw new Error(`Workbook smoke failed: ${report.errors.join('; ')} ${result.stderr || ''}`);
  };
  try {
    // UNC repositories can be classified as remote by RemoteSigned. Execute an exact local copy
    // and validate that the current policy permits it before creating any Excel session.
    await writeFile(localAutomationPath, await readFile(path.join(projectRoot, 'scripts', 'windows-workbooks.ps1')), { flag: 'wx' });
    for (const [folder, expected] of [['a', 'FOLDER_A'], ['b', 'FOLDER_B']]) {
      const sourcePath = path.join(projectRoot, 'tests', 'fixtures', folder, 'report.xlsx');
      const bytes = await readFile(sourcePath);
      const localPath = await store.create({ source: `vscode-remote://smoke-host/${folder}/report.xlsx`, basename: 'report.xlsx', bytes }, signal);
      assert.equal(hash(await readFile(localPath)), hash(bytes), 'Local copy must preserve every source byte.');
      cases.push({ sourcePath, sourceHash: hash(bytes), localPath, expected });
    }
    assert.notEqual(path.basename(cases[0].localPath), path.basename(cases[1].localPath));
    await writeFile(manifestPath, JSON.stringify({ executable, startedAt: new Date().toISOString(), cases }), { flag: 'wx' });
    await execute(powershell, [...automationArguments, '-Preflight'], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
    for (const workbook of cases) {
      launchAttempted = true;
      await launcher.launch(workbook.localPath, signal);
    }
    automationAttempted = true;
    await automation(false);
    for (const workbook of cases) assert.equal(hash(await readFile(workbook.sourcePath)), workbook.sourceHash, 'Saving local copies must leave source bytes unchanged.');
    console.log('Workbook smoke passed: byte-identical copies; simultaneous distinct names; exact A1 values; local edits saved; source hashes unchanged; owned Excel session closed.');
  } finally {
    try {
      if (launchAttempted && !automationAttempted) await automation(true);
    } finally {
      if (!launchAttempted || cleanupComplete) await rm(temporaryRoot, { recursive: true, force: true });
      else console.error(`Cleanup incomplete; retained task copies for recovery: ${temporaryRoot}`);
    }
  }
}
