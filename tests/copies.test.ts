import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalCopyStore } from '../src/adapters/copies';

const roots: string[] = [];
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'remote-excel-test-')); roots.push(root);
  return { root, store: new LocalCopyStore(root) };
}
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
const signal = new AbortController().signal;

describe('local workbook storage', () => {
  it('preserves bytes while assigning unique Excel filenames across folders and repeats', async () => {
    const { store } = await setup();
    const inputs = ['host/a/report.xlsx', 'host/b/report.xlsx', 'other/a/report.xlsx', 'host/a/report.xlsx'];
    const paths = await Promise.all(inputs.map((source, i) => store.create({ source, basename: 'report.xlsx', bytes: new Uint8Array([i, 42]) }, signal)));
    expect(new Set(paths.map(p => path.basename(p).toLowerCase())).size).toBe(4);
    for (const [i, p] of paths.entries()) expect([...await readFile(p)]).toEqual([i, 42]);
    expect(paths.every(p => path.basename(p).startsWith('report--') && p.endsWith('.xlsx'))).toBe(true);
  });
  it('never overwrites Excel edits in an existing copy', async () => {
    const { store } = await setup();
    const input = { source: 'uri', basename: 'report.xlsx', bytes: new Uint8Array([1]) };
    const first = await store.create(input, signal); await writeFile(first, 'edited');
    const second = await store.create(input, signal);
    expect(await readFile(first, 'utf8')).toBe('edited'); expect(second).not.toBe(first);
  });
  it('sanitizes Windows and Excel-invalid filenames and preserves Unicode/extensions', async () => {
    const { store } = await setup();
    for (const basename of ['../CON.xlsx', 'a:[b]?*<>|".XLSM', 'отчёт %.xlsb', 'x'.repeat(250) + '.xlsx']) {
      const p = await store.create({ source: basename, basename, bytes: new Uint8Array([1]) }, signal);
      expect(Array.from(path.basename(p)).some(char => char.charCodeAt(0) < 32 || '<>:"/\\|?*[]'.includes(char))).toBe(false);
      expect(p.length).toBeLessThanOrEqual(218);
      expect(p.startsWith(store.root + path.sep)).toBe(true);
      expect(await readFile(p)).toEqual(Buffer.from([1]));
    }
  });
  it.each([
    ['CON.sales.xlsx', 'CON_sales--'],
    ['lPt1.export.xlsm', 'lPt1_export--'],
    ['report.sales.xlsx', 'report.sales--'],
  ])('handles the first component of %s', async (basename, expectedPrefix) => {
    const { store } = await setup();
    const copy = await store.create({ source: basename, basename, bytes: new Uint8Array([1]) }, signal);
    expect(path.basename(copy).startsWith(expectedPrefix)).toBe(true);
    expect(path.extname(copy)).toBe(path.extname(basename));
  });
  it('does not create a copy after cancellation', async () => {
    const { root, store } = await setup();
    await expect(store.create({ source: 'uri', basename: 'x.xlsx', bytes: new Uint8Array() }, AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' });
    expect(await readdir(root)).toEqual([]);
  });
  it('rejects storage paths too long for Excel with an actionable error', async () => {
    const store = new LocalCopyStore('/' + 'x'.repeat(210));
    await expect(store.create({ source: 'uri', basename: 'x.xlsx', bytes: new Uint8Array() }, signal)).rejects.toThrow(/path|shorter/i);
  });
});
