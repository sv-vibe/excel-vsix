import { checkCancelled, OpenError } from './ports';
import type { OpenResult } from './ports';

interface Job {
  readonly controller: AbortController;
  readonly result: Promise<OpenResult>;
  subscribers: number;
}

// One shared operation per exact source, with an independent lifetime for each caller.
export class InFlightOpens {
  private readonly jobs = new Map<string, Job>();

  async join(
    source: string,
    signal: AbortSignal,
    perform: (signal: AbortSignal) => Promise<OpenResult>,
  ): Promise<OpenResult> {
    checkCancelled(signal);
    let job = this.jobs.get(source);
    if (!job) {
      const controller = new AbortController();
      job = { controller, result: perform(controller.signal), subscribers: 0 };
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
}
