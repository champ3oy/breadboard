import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasm from 'manifold-3d/manifold.wasm?url';
import { buildCase, type Case } from '@/model/case';
import { buildModel, type Model } from '@/model/model3d';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';

// Makes cases and 3D models away from the page. The geometry library writes some of its own code as it starts, which the page's
// security rules forbid: online, only this worker is let off that one (server/main.ts), and it can't touch the page.
let engine: Promise<ManifoldToplevel> | undefined;
const load = () => (engine ??= Module({ locateFile: () => wasm }).then((m) => { m.setup(); return m; }));
export type Ask = { id: number } & ({ c: Case; pcb: Pcb; circuit: Circuit } | { m: Model; pcb?: Pcb; circuit?: Circuit });
self.onmessage = async ({ data: ask }: MessageEvent<Ask>) => {
  const { id } = ask;
  try { const e = await load(); self.postMessage({ id, made: 'c' in ask ? buildCase(e, ask.c, ask.pcb, ask.circuit) : buildModel(e, ask.m, ask.pcb, ask.circuit) }); } catch (e) { self.postMessage({ id, why: e instanceof Error ? e.message : String(e) }); }
};
