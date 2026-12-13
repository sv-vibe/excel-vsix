import { InFlightOpens } from './in-flight';
import { checkCancelled, isWorkbook, OpenError } from './ports';
import type { CopyStore, ExcelLauncher, OpenResult, SourceReader } from './ports';

export class OpenWorkbookService {
  private readonly opens = new InFlightOpens();

  constructor(
    private readonly reader: SourceReader,
    private readonly copies: CopyStore,
    private readonly excel: ExcelLauncher,
  ) {}

  open(source: string, signal = new AbortController().signal): Promise<OpenResult> {
    return this.opens.join(source, signal, shared => this.perform(source, shared));
  }

  private async perform(source: string, signal: AbortSignal): Promise<OpenResult> {
    const workbook = await this.reader.read(source, signal);
    checkCancelled(signal);
    if (!isWorkbook(workbook.basename)) {
      throw new OpenError('unsupported', 'Choose an .xlsx, .xls, .xlsm, or .xlsb workbook, excluding Office lock files.');
    }
    const localPath = await this.copies.create({ ...workbook, source }, signal);
    checkCancelled(signal);
    await this.excel.launch(localPath, signal);
    return { localPath };
  }
}
