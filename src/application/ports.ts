export interface Workbook {
  readonly basename: string;
  readonly bytes: Uint8Array;
}

export interface SourceReader {
  read(source: string, signal: AbortSignal): Promise<Workbook>;
}

export interface CopyStore {
  create(input: Workbook & { readonly source: string }, signal: AbortSignal): Promise<string>;
}

export interface ExcelLauncher {
  launch(localPath: string, signal: AbortSignal): Promise<void>;
}

export interface OpenResult {
  readonly localPath: string;
}

export type ErrorCode = 'input' | 'unsupported' | 'cancelled' | 'source' | 'copy' | 'excel';

export class OpenError extends Error {
  constructor(readonly code: ErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OpenError';
  }
}

export function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new OpenError('cancelled', 'Opening the workbook was cancelled.');
}

export function isWorkbook(name: string): boolean {
  return /\.(xlsx|xls|xlsm|xlsb)$/i.test(name) && !name.startsWith('~$');
}
