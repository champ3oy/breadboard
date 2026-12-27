import type { Built, Case } from '@/model/case';
import type { MadeModel, Model } from '@/model/model3d';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import type { Ask } from './caseWorker';

let worker: Worker | undefined, count = 0;
const waiting = new Map<number, { done: (made: never) => void; fail: (e: Error) => void }>();
function make<T>(what: Record<string, unknown>): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./caseWorker.ts', import.meta.url), { type: 'module', name: 'case' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; made?: unknown; why?: string }>) => {
      const ask = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.made) ask?.done(data.made as never); else ask?.fail(new Error(data.why));
    };
    // It never got going, or it broke: the next one starts a new one.
    worker.onerror = () => { worker?.terminate(); worker = undefined; for (const { fail } of waiting.values()) fail(new Error('That couldn’t be made. Reload the page and try again.')); waiting.clear(); };
  }
  const id = ++count;
  return new Promise<T>((done, fail) => { waiting.set(id, { done, fail }); worker!.postMessage({ id, ...what } as Ask); });
}
export const makeCase = (c: Case, pcb: Pcb, circuit: Circuit) => make<Built>({ c, pcb, circuit });
export const makeModel = (m: Model, pcb?: Pcb, circuit?: Circuit) => make<MadeModel>({ m, pcb, circuit });
