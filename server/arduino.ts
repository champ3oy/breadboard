import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { BOARDS } from '../src/model/boards.ts';
import { Refusal } from './accounts.ts';
import { askBuilder, BUILDER } from './hosted.ts';
import { limiter } from './limit.ts';
import { signedIn } from './session.ts';

type Ran = { code: number; out: string; err: string; missing: boolean };
export const cli = (args: string[], timeout: number) => new Promise<Ran>((done) => {
  execFile('arduino-cli', args, { timeout, maxBuffer: 32 << 20 }, (error, out, err) => done({ code: error ? 1 : 0, out, err, missing: (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' }));
});
export const json = (text: string) => { try { return JSON.parse(text); } catch { return undefined; } };

type Status = { installed: boolean; boards: Record<string, { ready: boolean; install: string }>; ports: { address: string; name: string }[]; /** Boards are plugged into the person's computer, not this one. */ remote?: boolean };
export async function status(): Promise<Status> {
  if (BUILDER) return { ...(await (await fetch(`${BUILDER}/status`, { signal: AbortSignal.timeout(30_000) })).json()) as Status, ports: [], remote: true };
  const [cores, ports] = await Promise.all([cli(['core', 'list', '--json'], 20_000), cli(['board', 'list', '--json'], 20_000)]);
  if (cores.missing) return { installed: false, boards: {}, ports: [] };
  const installed = new Set<string>((json(cores.out)?.platforms ?? []).map((p: { id: string }) => p.id));
  type Found = { port: { address: string; protocol: string; properties?: { vid?: string } }; matching_boards?: { name: string }[] };
  return {
    installed: true,
    boards: Object.fromEntries(Object.entries(BOARDS).map(([type, b]) => [type, { ready: installed.has(b.core), install: `arduino-cli core install ${b.core}${b.url ? ` --additional-urls ${b.url}` : ''}` }])),
    // USB devices only: every Mac also lists Bluetooth headphones and the like.
    ports: ((json(ports.out)?.detected_ports ?? []) as Found[]).filter((p) => p.port.protocol === 'serial' && p.port.properties?.vid).map((p) => ({ address: p.port.address, name: p.matching_boards?.[0]?.name ?? '' })),
  };
}

type Job = { id: string; board: string; main: string; files: { name: string; text: string }[]; port?: string };
export const isJob = (j: Job) => /^[\w-]{1,40}$/.test(j?.id) && Object.hasOwn(BOARDS, j.board) && typeof j.main === 'string' && Array.isArray(j.files)
  && j.files.every((f) => /^[\w-][\w. -]{0,80}\.(h|hpp|c|cpp)$/.test(f?.name) && typeof f.text === 'string') && (j.port === undefined || typeof j.port === 'string');

type Problem = { severity: string; message: string; file: string; line: number; column: number };
export type Result = { ok: boolean; step: 'compile' | 'upload'; problems: Problem[]; sizes: { name: string; size: number; max: number }[]; /** What goes onto the board, and where, for a browser to send. */ firmware?: Piece[] };
export type Piece = { name: string; at: number; data: string };

/** Finds what a build made for the board: pieces for an ESP32, a .hex for an Uno or Nano, or a .uf2 for a Pico. */
async function firmwareIn(dir: string, core: string, chip: string): Promise<Piece[]> {
  const names = await readdir(dir), read = async (path: string) => (await readFile(path)).toString('base64');
  const piece = async (end: string, at: number) => { const name = names.find((n) => n === `sketch.ino${end}`); return name ? [{ name, at, data: await read(join(dir, name)) }] : []; };
  if (core !== 'esp32:esp32') return [...await piece('.uf2', 0), ...(names.includes('sketch.ino.uf2') ? [] : await piece('.hex', 0))];
  const versions = join(process.env.ARDUINO_DIRECTORIES_DATA ?? join(homedir(), process.platform === 'darwin' ? 'Library/Arduino15' : '.arduino15'), 'packages/esp32/hardware/esp32'), version = (await readdir(versions)).sort().at(-1)!;
  const boot = { name: 'boot_app0.bin', at: 0xe000, data: await read(join(versions, version, 'tools/partitions/boot_app0.bin')) };
  return [...await piece('.bootloader.bin', chip === 'esp32' ? 0x1000 : 0), ...await piece('.partitions.bin', 0x8000), boot, ...await piece('.bin', 0x10000)];
}

/** Runs arduino-cli and hands over what it prints, a line at a time, as it prints it. */
const follow = (args: string[], timeout: number, signal: AbortSignal, onLine: (line: string) => void) => new Promise<boolean>((done) => {
  const child = spawn('arduino-cli', args, { timeout, signal, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      const lines = (rest + chunk).split(/\r\n|\n|\r/); // Upload progress redraws its line with \r.
      rest = lines.pop()!;
      lines.forEach(onLine);
    });
    stream.on('end', () => { if (rest) onLine(rest); });
  }
  child.on('error', (e) => { if (!signal.aborted) onLine(`Error: ${e.message}`); done(false); });
  child.on('close', (code) => done(code === 0));
});

/** Builds one sketch, then sends it to the board if a port is given. */
async function build(job: Job, signal: AbortSignal, say: (line: string) => void, forBrowser: boolean): Promise<Result> {
  // The same folder each time, so arduino-cli can reuse what it built before.
  const dir = join(tmpdir(), 'breadboard-sketches', job.id, 'sketch');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await Promise.all([writeFile(join(dir, 'sketch.ino'), job.main), ...job.files.map((f) => writeFile(join(dir, f.name), f.text))]);
  const { fqbn, core } = BOARDS[job.board]!, out = join(dir, '..', 'out');
  if (forBrowser) await rm(out, { recursive: true, force: true });
  const short = (text: string) => text.replaceAll(`/private${dir}/`, '').replaceAll(`${dir}/`, '').replaceAll(homedir(), '~');
  const problems: Problem[] = [], sizes: Result['sizes'] = [];
  const read = (line: string) => {
    say(short(line));
    const found = /^(.+?):(\d+):(\d+): (fatal error|error|warning): (.*)$/.exec(line);
    // Only the person's own files: warnings from inside libraries aren't theirs to fix.
    if (found && found[1]!.includes(`${dir}/`)) {
      const p = { file: short(found[1]!), line: Number(found[2]), column: Number(found[3]), severity: found[4]!, message: found[5]! };
      if (!problems.some((q) => q.file === p.file && q.line === p.line && q.message === p.message)) problems.push(p);
    }
    const size = /^Sketch uses (\d+) bytes.*Maximum is (\d+)/.exec(line);
    if (size) sizes.push({ name: 'text', size: Number(size[1]), max: Number(size[2]) });
  };
  say(`$ arduino-cli compile --fqbn ${fqbn} --verbose sketch.ino`);
  if (!(await follow(['compile', '--fqbn', fqbn, '--verbose', '--no-color', ...(forBrowser ? ['--output-dir', out] : []), dir], 600_000, signal, read))) return { ok: false, step: 'compile', problems, sizes };
  if (forBrowser) return { ok: true, step: 'compile', problems, sizes, firmware: await firmwareIn(out, core, fqbn.split(':')[2]!) };
  if (!job.port) return { ok: true, step: 'compile', problems, sizes };
  say('');
  say(`$ arduino-cli upload --fqbn ${fqbn} --port ${job.port} sketch.ino`);
  const sent = await follow(['upload', '--fqbn', fqbn, '--port', job.port, '--no-color', dir], 180_000, signal, (line) => say(short(line)));
  return { ok: sent, step: 'upload', problems, sizes };
}

export async function readText(req: IncomingMessage): Promise<string> {
  let text = '';
  req.setEncoding('utf8'); // So that a letter split between two pieces survives.
  for await (const chunk of req) { text += chunk; if (text.length > 4 << 20) throw new Error('too big'); }
  return text;
}
export const readBody = async (req: IncomingMessage): Promise<unknown> => json(await readText(req));

let queue: Promise<unknown> = Promise.resolve();
/** One build at a time: each uses all of the computer it can get. */
export function buildInTurn(job: Job, signal: AbortSignal, say: (line: string) => void, forBrowser = false): Promise<Result | undefined> {
  if (BUILDER) return askForBuild(job, signal, say);
  const mine = queue.then(() => (signal.aborted ? undefined : build(job, signal, say, forBrowser)));
  queue = mine.catch(() => undefined);
  return mine;
}
async function askForBuild(job: Job, signal: AbortSignal, say: (line: string) => void): Promise<Result | undefined> {
  for await (const m of askBuilder<{ line?: string; result?: Result; error?: string }>('/arduino', job, signal)) {
    if (m.line !== undefined) say(m.line);
    if (m.error) throw new Refusal(503, m.error);
    if (m.result) return m.result;
  }
  return undefined;
}
/** Online, one person can't keep the builder to themselves. */
export const buildsBy = limiter(BUILDER ? 60 : 100_000, 10, 'That’s a lot of building. Wait a few minutes, then try again.');
/** Compiles for a real board, without sending it there. Throws a message worth showing. */
export async function compileHere(job: Omit<Job, 'port'>, signal: AbortSignal, say: (line: string) => void): Promise<Result> {
  if (!isJob(job)) throw new Error('That build request isn’t valid.');
  const s = await status(), board = (s.boards as Record<string, { ready: boolean; install: string }>)[job.board];
  if (!s.installed) throw new Error('Building uses arduino-cli, which isn’t on this computer. Install it with: brew install arduino-cli');
  if (!board?.ready) throw new Error(`Support for this board isn’t installed yet. The person can add it with: ${board?.install}`);
  const result = await buildInTurn(job, signal, say);
  if (!result) throw new Error('Stopped.');
  return result;
}

export async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const path = req.url?.split('?')[0];
  if (!path?.startsWith('/api/arduino')) return next();
  const reply = (code: number, body: unknown) => { if (!res.writableEnded) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
  // Other websites open in the same browser can't send this header, so they can't build or upload anything.
  if (req.headers['x-breadboard'] !== '1') return reply(403, { error: 'Not allowed' });
  const user = signedIn(req);
  if (!user) return reply(401, { error: 'Sign in first.' });
  try {
    if (path === '/api/arduino/status' && req.method === 'GET') return reply(200, await status());
    if (path === '/api/arduino/build' && req.method === 'POST') {
      const job = (await readBody(req)) as Job;
      if (!isJob(job)) return reply(400, { error: 'That build request isn’t valid.' });
      if (job.port && !(await status()).ports.some((p) => p.address === job.port)) return reply(400, { error: 'That board is no longer connected.' });
      buildsBy(user.id);
      if (BUILDER) job.id = createHash('sha256').update(`${user.id} ${job.id}`).digest('hex').slice(0, 40); // So that nobody can build over someone else's.
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      // One JSON value per line: what's printed as it happens, then the result.
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
      const send = (body: object) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(body)}\n`); };
      try { const result = await buildInTurn(job, stop.signal, (line) => send({ line })); if (result) send({ result }); } catch (e) { send({ error: e instanceof Refusal ? e.message : 'The build could not be started.' }); }
      res.end();
      return;
    }
    return reply(404, { error: 'Not found' });
  } catch (e) {
    return e instanceof Refusal ? reply(e.status, { error: e.message }) : reply(500, { error: 'The build could not be started.' });
  }
}

/** Lets the code editor use the arduino-cli on this computer, while the app runs here. */
export const arduino = (): Plugin => ({
  name: 'breadboard-arduino',
  configureServer: (server) => { server.middlewares.use((req, res, next) => void handle(req, res, next)); },
  configurePreviewServer: (server) => { server.middlewares.use((req, res, next) => void handle(req, res, next)); },
});
