import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkCancelled, isWorkbook, OpenError } from '../application/ports';
import type { CopyStore, Workbook } from '../application/ports';

// Excel still imposes a more restrictive workbook path limit than NTFS.
const EXCEL_PATH_LIMIT = 218;

export class LocalCopyStore implements CopyStore {
  readonly root: string;
  constructor(root: string) { this.root = path.resolve(root); }

  async ensureRoot(): Promise<void> { await mkdir(this.root, { recursive: true }); }

  async create(input: Workbook & { readonly source: string }, signal: AbortSignal): Promise<string> {
    checkCancelled(signal);
    if (!isWorkbook(input.basename)) throw new OpenError('copy', 'Unsupported workbook filename.');
    const extension = input.basename.slice(input.basename.lastIndexOf('.'));
    const sourceId = createHash('sha256').update(input.source).digest('hex').slice(0, 12);
    const suffix = `--${sourceId}--${randomUUID()}${extension}`;
    // mkdtemp appends six characters to the prefix; reserve one stem character.
    const stemBudget = EXCEL_PATH_LIMIT - path.join(this.root, 'open-XXXXXX', suffix).length;
    if (stemBudget < 1) throw new OpenError('copy', 'The local storage path is too long for Excel. Use a shorter VS Code user-data directory.');
    let stem = Array.from(input.basename.slice(0, -extension.length), char =>
      char.charCodeAt(0) < 32 || '<>:"/\\|?*[]'.includes(char) ? '_' : char,
    ).join('').replace(/[. ]+$/g, '');
    if (!stem) stem = 'workbook';
    // Avoid cutting a UTF-16 surrogate pair when shortening a Unicode filename.
    stem = Array.from(stem).reduce((s, char) => s.length + char.length <= stemBudget ? s + char : s, '');
    // Windows checks the component before the first dot, even when more extensions follow.
    stem = stem.replace(/^((?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]) *)\./i, '$1_');
    let directory: string | undefined;
    try {
      await mkdir(this.root, { recursive: true });
      checkCancelled(signal);
      directory = await mkdtemp(path.join(this.root, 'open-'));
      const localPath = path.join(directory, stem + suffix);
      await writeFile(localPath, input.bytes, { flag: 'wx', signal });
      checkCancelled(signal);
      return localPath;
    } catch (error) {
      if (directory) {
        try { await rm(directory, { recursive: true, force: true }); }
        catch (cleanupError) {
          throw new OpenError('copy', `Could not finish or clean up the local copy at ${directory}.`, { cause: new AggregateError([error, cleanupError]) });
        }
      }
      checkCancelled(signal);
      if (error instanceof OpenError) throw error;
      throw new OpenError('copy', `Could not save the local workbook copy: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
}
