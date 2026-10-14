import { checkCancelled, isWorkbook, OpenError } from './ports';
import type { CopyStore, ExcelLauncher, OpenResult, SourceReader } from './ports';

interface Job {
  readonly controller: AbortController;
  readonly result: Promise<OpenResult>;
  subscribers: number;
}

export class OpenWorkbookService {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly reader: SourceReader,
    private readonly copies: CopyStore,
    private readonly excel: ExcelLauncher,
  ) {}

  async open(source: string, signal = new AbortController().signal): Promise<OpenResult> {
    checkCancelled(signal);
    let job = this.jobs.get(source);
    if (!job) {
      const controller = new AbortController();
      job = { controller, result: this.perform(source, controller.signal), subscribers: 0 };
      this.jobs.set(source, job);
      const current = job;
      const clear = () => { if (this.jobs.get(source) === current) this.jobs.delete(source); };
      void current.result.then(clear, clear);
    }
    const current = job;
    current.subscribers++;
    return new Promise<OpenResult>((resolve, reject) => {
      let finished = false;
      const finish = (action: () => void) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', cancel);
        current.subscribers--;
        if (current.subscribers === 0) {
          current.controller.abort();
          if (this.jobs.get(source) === current) this.jobs.delete(source);
        }
        action();
      };
      const cancel = () => finish(() => reject(new OpenError('cancelled', 'Opening the workbook was cancelled.')));
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) cancel();
      void current.result.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    });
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
