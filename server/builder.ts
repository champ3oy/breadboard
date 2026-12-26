import { createServer } from 'node:http';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildInTurn, isJob, readBody, status } from './arduino.ts';
import { build, isJob as isSketch } from './simulator.ts';

/**
 * Compiles code, and nothing else. Code can pull any file the compiler can read into what it builds, so this runs by
 * itself: no accounts, no projects, no secrets and no way out to the internet. Only the app can reach it.
 */
const PORT = Number(process.env.PORT ?? 8080), AT_ONCE = 3, WAITING = 40;
let busy = 0;
const line: (() => void)[] = [];
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (busy >= AT_ONCE) { if (line.length >= WAITING) throw new Error('busy'); await new Promise<void>((go) => line.push(go)); } else busy++;
  try { return await work(); } finally { const next = line.shift(); if (next) next(); else busy--; }
}

createServer((req, res) => void (async () => {
  if (req.url === '/health') { res.end('ok'); return; }
  if (req.url === '/status') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(await status())); return; }
  const body = req.method === 'POST' ? await readBody(req) : undefined, stop = new AbortController();
  res.on('close', () => stop.abort());
  const send = (o: object) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
  try {
    if (req.url === '/sketch' && isSketch(body as never)) {
      await turn(async () => {
        const built = await build(body as never, stop.signal, (l) => send({ line: l }));
        if (stop.signal.aborted) return;
        send({ built: { ok: built.ok, problems: built.problems } });
        if (built.program) { send({ program: (await readFile(built.program)).toString('base64') }); await rm(dirname(built.program), { recursive: true, force: true }); }
      });
    } else if (req.url === '/arduino' && isJob(body as never) && !(body as { port?: string }).port) {
      const result = await buildInTurn(body as never, stop.signal, (l) => send({ line: l }), true);
      if (result) send({ result });
    } else res.statusCode = 400;
  } catch (e) { send({ error: (e as Error).message === 'busy' ? 'A lot of code is being built right now. Try again in a minute.' : 'The build could not be started.' }); }
  res.end();
})().catch(() => { res.statusCode = 500; res.end(); })).listen(PORT, () => console.log(`[builder] ready on ${PORT}`));

/** Clears away what builds left behind a day ago. */
async function tidy() {
  for (const kind of ['breadboard-sketches', 'breadboard-sim/sketches']) {
    const dir = join(tmpdir(), kind);
    for (const name of await readdir(dir).catch(() => [])) { const path = join(dir, name), s = await stat(path).catch(() => undefined); if (s && Date.now() - s.mtimeMs > 86_400_000) await rm(path, { recursive: true, force: true }); }
  }
}
setInterval(() => void tidy().catch(() => undefined), 3_600_000);
