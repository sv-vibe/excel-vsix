import * as vscode from 'vscode';
import { checkCancelled, isWorkbook, OpenError } from '../application/ports';
import type { SourceReader, Workbook } from '../application/ports';

export class WorkspaceSourceReader implements SourceReader {
  async read(source: string, signal: AbortSignal): Promise<Workbook> {
    checkCancelled(signal);
    const uri = vscode.Uri.parse(source, true);
    const basename = uri.path.slice(uri.path.lastIndexOf('/') + 1);
    if (!isWorkbook(basename)) throw new OpenError('unsupported', 'Choose an .xlsx, .xls, .xlsm, or .xlsb workbook, excluding Office lock files.');
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      checkCancelled(signal);
      if (!(stat.type & vscode.FileType.File)) throw new OpenError('source', 'The selected resource is not a workbook file.');
      const bytes = await vscode.workspace.fs.readFile(uri);
      checkCancelled(signal);
      return { basename, bytes };
    } catch (error) {
      checkCancelled(signal);
      if (error instanceof OpenError) throw error;
      throw new OpenError('source', `Could not read the workbook. Check the remote connection and file permissions: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
}
