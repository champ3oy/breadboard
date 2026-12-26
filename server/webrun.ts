import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { crashed } from '../src/model/crash.ts';
import { Network, type NetMessage, type Reply } from './network.ts';

export type WebRun = { write(lines: string[]): void; stop(): void };

/** Plain JavaScript, so that it runs the same from source and once built. */
const HOST = `import { parentPort, workerData } from 'node:worker_threads';
const { default: make } = await import(workerData.script);
const program = await make({ wasmBinary: workerData.program, bbSay: (line) => parentPort.postMessage(line), print() {}, printErr() {} });
const hear = (line) => program.ccall('bb_hear', null, ['string'], [line]);
parentPort.on('message', (lines) => lines.forEach(hear));
parentPort.postMessage(null);`;

/** Runs a web program here, for an AI. It can reach nothing but what the page's script gives it. */
export function runWeb(script: string, program: Uint8Array, say: (line: string) => void, over: () => void, replies: Reply[]): WebRun {
  const dir = join(tmpdir(), 'breadboard-sim', `runner-${createHash('sha256').update(script + HOST).digest('hex').slice(0, 24)}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sketch.mjs'), script);
  writeFileSync(join(dir, 'host.mjs'), HOST);
  const worker = new Worker(pathToFileURL(join(dir, 'host.mjs')), { workerData: { script: pathToFileURL(join(dir, 'sketch.mjs')).href, program }, env: {}, stdout: true, stderr: true });
  let waiting: string[] | undefined = [], done = false;
  const write = (lines: string[]) => { if (waiting) waiting.push(...lines); else if (!done) worker.postMessage(lines); };
  const network = new Network((line) => write([line]), (note) => say(JSON.stringify({ note })), { internet: false, replies });
  const end = (last?: string) => { if (done) return; done = true; network.close(); void worker.terminate(); if (last) say(last); over(); };
  worker.on('message', (line: string | null) => {
    if (done) return;
    if (line === null) { const first = waiting!; waiting = undefined; worker.postMessage(first); return; }
    if (line.startsWith('{"net":')) { try { network.hear(JSON.parse(line) as NetMessage); } catch { /* Not one of ours. */ } return; }
    say(line);
    if (line.startsWith('{"crash":')) end();
  });
  worker.on('error', (e) => end(crashed(String((e as Error)?.message ?? e))));
  worker.on('exit', () => end());
  return { write, stop: () => { done = true; network.close(); void worker.terminate(); } };
}
