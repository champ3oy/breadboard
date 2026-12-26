import { useSyncExternalStore } from 'react';
import { defOf } from '@/model/catalog';
import { crashed } from '@/model/crash';
import { type Host, SimulationCore } from '@/model/simulation';
import { Speaker } from './speaker';
import type { Part } from '@/model/types';

export type { Look, Sketch, Status } from '@/model/simulation';

/** The screen's pixels as a picture. A real one is brightest, not whitest, so its contrast only dims it a little. */
let paper: HTMLCanvasElement | undefined;
function picture(bits: Uint8Array, light: number): string {
  paper ??= Object.assign(document.createElement('canvas'), { width: 128, height: 64 });
  const g = paper.getContext('2d')!, image = g.createImageData(128, 64), alpha = 150 + light * 105 / 255;
  for (let i = 0; i < 8192; i++) if (bits[i >> 3]! >> (7 - (i & 7)) & 1) image.data.set([143, 211, 255, alpha], i * 4);
  g.putImageData(image, 0, 0);
  return paper.toDataURL();
}

/** A colour screen's picture. Dimming is gentle, as it is to the eye. */
let glass: HTMLCanvasElement | undefined;
function panel(pixels: Uint16Array, size: number, light: number): string {
  if (!light) return '';
  glass ??= document.createElement('canvas');
  if (glass.width !== size) glass.width = glass.height = size;
  const g = glass.getContext('2d', { willReadFrequently: true })!, image = g.createImageData(size, size), out = new Uint32Array(image.data.buffer), k = 0.35 + 0.65 * light / 255;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]!;
    out[i] = 0xff000000 | (p & 31) * 255 / 31 * k << 16 | (p >> 5 & 63) * 255 / 63 * k << 8 | (p >> 11) * 255 / 31 * k;
  }
  g.putImageData(image, 0, 0);
  return glass.toDataURL();
}

const headers = { 'x-breadboard': '1', 'content-type': 'application/json' };
async function* read(body: ReadableStream<Uint8Array<ArrayBuffer>>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { void reader.cancel().catch(() => undefined); }
}
const browser: Host = {
  picture, panel,
  async run(job, signal) {
    const res = await fetch('/api/simulator/run', { method: 'POST', signal, headers, body: JSON.stringify(job) });
    if (!res.headers.get('content-type')?.includes('json')) throw new Error('Breadboard isn’t answering. Try again in a minute.');
    if (!res.ok) throw new Error(((await res.json()) as { error: string }).error);
    return here(job, signal, read(res.body!));
  },
  async send(run, lines) {
    const local = programs.get(run);
    if (local) local.postMessage(lines);
    else if (!run.startsWith('here-')) await post({ run, lines });
  },
};
const post = (body: object) => fetch('/api/simulator/input', { method: 'POST', headers, body: JSON.stringify(body) });

/** Programs running in this browser, by run. */
const programs = new Map<string, Worker>();
let count = 0;
type Web = { script: string; program: string; net?: string };
/** Passes on what the server says. If it sends a program to run here, what that says is passed on too. */
async function* here(job: { begin: string[]; hold?: boolean }, signal: AbortSignal, from: AsyncIterable<string>): AsyncGenerator<string> {
  let out = '', wake: (() => void) | undefined, open = 1, id = '';
  const say = (line: string) => { out += `${line}\n`; wake?.(); }, end = () => { open--; wake?.(); };
  const stop = () => { const w = programs.get(id); programs.delete(id); w?.terminate(); wake?.(); };
  signal.addEventListener('abort', stop);
  const begin = ({ script, program, net }: Web) => {
    if (!crossOriginIsolated) { say(JSON.stringify({ error: 'This browser can’t run code in the circuit. Try the latest Chrome, Edge, Firefox or Safari.' })); return; }
    const worker = new Worker(new URL('./sketchWorker.ts', import.meta.url), { type: 'module' });
    programs.set(id = `here-${++count}`, worker);
    open++;
    let asked: string[] = [], sending = false;
    const over = (last?: string) => { if (!programs.has(id)) return; if (last) say(last); stop(); say('{"ended":true}'); end(); };
    /** Only the server can reach other places, so it makes the connections that this run is allowed. */
    const reach = async (line: string) => {
      asked.push(line);
      if (sending) return;
      sending = true;
      try { while (asked.length) { const some = asked; asked = []; await post({ run: net, net: some }); } } catch { /* The code sees a connection that doesn't answer. */ } finally { sending = false; }
    };
    worker.onmessage = ({ data }: MessageEvent<string | null | { why: string }>) => {
      if (data && typeof data === 'object') { over(crashed(data.why)); return; }
      if (data === null) { say(JSON.stringify({ run: id })); worker.postMessage([...job.begin, ...(job.hold ? [] : ['go'])]); return; }
      if (data.startsWith('{"net":')) { if (net) void reach(data); else refuse(worker, data); return; }
      say(data);
      if (data.startsWith('{"crash":')) over();
    };
    worker.onerror = (e) => { e.preventDefault(); over(crashed(e.message)); };
    worker.postMessage({ script: new URL(script, location.origin).href, bytes: Uint8Array.from(atob(program), (c) => c.charCodeAt(0)) });
  };
  void (async () => {
    let rest = '';
    try {
      for await (const piece of from) {
        const lines = (rest + piece).split('\n');
        rest = lines.pop()!;
        for (const line of lines) {
          if (line.startsWith('{"web":')) begin((JSON.parse(line) as { web: Web }).web);
          else if (line.startsWith('{"hear":')) programs.get(id)?.postMessage([(JSON.parse(line) as { hear: string }).hear]);
          else say(line);
        }
      }
    } catch (e) { if (!signal.aborted && !programs.has(id)) say(JSON.stringify({ error: (e as Error).message })); }
    end();
  })();
  try {
    while (!signal.aborted) {
      if (out) { const now = out; out = ''; yield now; } else if (open <= 0) return;
      else await new Promise<void>((done) => { wake = done; });
    }
  } finally { signal.removeEventListener('abort', stop); stop(); }
}
/** Tells code that isn't allowed the internet why its connection failed. */
function refuse(worker: Worker, line: string) {
  const m = JSON.parse(line) as { net: number; op: string; host?: string };
  const why = `The code asked for ${m.host}, but it isn’t allowed to use the internet. Press “Let this code use the internet” to run it again with it on.`;
  if (m.op === 'open') worker.postMessage([`net ${m.net} fail ${btoa(String.fromCharCode(...new TextEncoder().encode(why)))}`]);
}

/** One of these lives as long as the circuit is open. */
export class Simulation extends SimulationCore {
  readonly speaker = new Speaker(this);
  constructor() { super(browser); }
}

export const useStatus = (sim: Simulation) => useSyncExternalStore(sim.subscribe, () => sim.status);
export const usePhase = (sim: Simulation) => useSyncExternalStore(sim.subscribe, () => sim.status.phase);
export const useLook = (sim: Simulation, part: string) => useSyncExternalStore(sim.subscribe, () => sim.look(part));
export const useSetting = (sim: Simulation, part: Part, key: string) => useSyncExternalStore(sim.subscribe, () => sim.setting(part, key));
export const isBoard = (part: Part) => !!defOf(part.type).board;
