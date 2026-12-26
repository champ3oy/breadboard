import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasm from 'manifold-3d/manifold.wasm?url';
import { buildCase, type Case } from '@/model/case';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';

// Makes cases away from the page. The geometry library writes some of its own code as it starts, which the page's
// security rules forbid: online, only this worker is let off that one (server/main.ts), and it can't touch the page.
let engine: Promise<ManifoldToplevel> | undefined;
const load = () => (engine ??= Module({ locateFile: () => wasm }).then((m) => { m.setup(); return m; }));
export type Ask = { id: number; c: Case; pcb: Pcb; circuit: Circuit };
self.onmessage = async ({ data: { id, c, pcb, circuit } }: MessageEvent<Ask>) => {
  try { self.postMessage({ id, made: buildCase(await load(), c, pcb, circuit) }); } catch (e) { self.postMessage({ id, why: e instanceof Error ? e.message : String(e) }); }
};
