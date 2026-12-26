import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { PassThrough, type Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { BOARDS, simDefines } from '../src/model/boards.ts';
import { Refusal } from './accounts.ts';
import { buildsBy, cli, readBody } from './arduino.ts';
import { askBuilder, BUILDER } from './hosted.ts';
import { Network, type NetMessage, type Reply } from './network.ts';
import { signedIn } from './session.ts';
import { includesOf, toCpp } from './sketch.ts';
import { currentRunner, ISOLATED, runner, wants, WEB_COMPILE, WEB_LINK, web, EMXX } from './web.ts';
import { runWeb, type WebRun } from './webrun.ts';

const RUNTIME = fileURLToPath(new URL('./sim', import.meta.url)), CACHE = join(tmpdir(), 'breadboard-sim');

export type SimJob = {
  id: string; board: string; main: string; files: { name: string; text: string }[]; begin: string[];
  /** Built, but not begun until it's told to, so that several boards start together. */
  hold?: boolean;
  /** The person has let this run use the internet. */
  internet?: boolean;
};
type Problem = { severity: string; message: string; file: string; line: number; column: number };
const NUMBER = '-?\\d{1,9}(?:\\.\\d{1,9})?';
const LINE = new RegExp(`^(?:pin \\d{1,2} ${NUMBER} ${NUMBER}|set \\d{1,3} [a-z]{1,15} ${NUMBER}|dev \\d{1,3} [a-z\\d]{1,15}(?: -?\\d{1,3}){1,12}|serial (?:[\\da-f]{2}){0,2000}|go|uart \\d{1,2} \\d{1,8} (?:[\\da-f]{2}){0,4000}|peer \\d{1,2} \\d{1,2} \\d{1,3}|wire \\d{1,12} \\d{1,3} (?:[\\da-f]{2}){0,1024}|wired \\d{1,12} [01] (?:[\\da-f]{2}){0,1024}|visit \\d{1,9} [A-Za-z\\d+/=]{0,40000}|radio (?:join|leave|(?:read|hear|unhear) [\\da-f-]{4,36}|write [\\da-f-]{4,36} (?:[\\da-f]{2}){0,512}))$`);
const areLines = (l: unknown): l is string[] => Array.isArray(l) && l.length <= 500 && l.every((x) => typeof x === 'string' && LINE.test(x));
export const isJob = (j: SimJob) => /^[\w-]{1,40}$/.test(j?.id) && Object.hasOwn(BOARDS, j.board) && typeof j.main === 'string' && Array.isArray(j.files)
  && j.files.every((f) => /^[\w-][\w. -]{0,80}\.(h|hpp|c|cpp)$/.test(f?.name) && typeof f.text === 'string') && areLines(j.begin) && [undefined, true, false].includes(j.hold) && [undefined, true, false].includes(j.internet);

const exists = (path: string) => access(path).then(() => true, () => false);
const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 24);
type Ran = { ok: boolean; out: string; missing: boolean };
const command = (name: string, args: string[], signal: AbortSignal, cwd?: string) => new Promise<Ran>((done) => {
  execFile(name, args, { signal, cwd, timeout: 180_000, maxBuffer: 16 << 20 }, (error, out, err) => done({ ok: !error, out: out + err, missing: (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' }));
});

/** Every file under a folder that a compiler might want. */
async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.isDirectory()) { if (!/^(web|examples|extras|test|tests|docs|\..*)$/i.test(e.name)) found.push(...await sources(join(dir, e.name))); }
    else if (/\.(h|hpp|c|cpp|cc)$/i.test(e.name)) found.push(join(dir, e.name));
  }
  return found;
}

type Library = { name: string; dir: string; files: string[] };
let libraryFolder: Promise<string> | undefined;
/** The installed libraries that some code includes, and the ones those need in turn. */
async function librariesFor(code: string[], own: Set<string>): Promise<Library[]> {
  libraryFolder ??= cli(['config', 'get', 'directories.user'], 10_000).then((r) => join(r.code === 0 && r.out.trim() || join(homedir(), 'Documents', 'Arduino'), 'libraries'));
  const root = await libraryFolder;
  const folders = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
  const chosen = new Map<string, Library>(), seen = new Set<string>(), todo = code.flatMap(includesOf);
  while (todo.length) {
    const header = todo.pop()!;
    if (seen.has(header) || own.has(header)) continue;
    seen.add(header);
    if (await exists(join(RUNTIME, header))) continue;
    const having: Library[] = [];
    for (const name of folders) {
      const src = join(root, name, 'src'), dir = (await exists(src)) ? src : join(root, name);
      if (await exists(join(dir, header))) having.push({ name, dir, files: [] });
    }
    // The library named after the header wins, as in the Arduino tools.
    const pick = having.find((l) => l.name.replaceAll('_', ' ') === basename(header, extname(header)).replaceAll('_', ' ')) ?? having[0];
    if (!pick || chosen.has(pick.name)) continue;
    pick.files = await sources(pick.dir);
    chosen.set(pick.name, pick);
    for (const f of pick.files) if ((await stat(f)).size < 2 << 20) todo.push(...includesOf(await readFile(f, 'utf8')));
  }
  return [...chosen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Libraries that aren't named after what code includes. */
const NAMES: Record<string, string> = { 'Arduino_GFX_Library.h': 'GFX Library for Arduino', 'TouchDrvCSTXXX.hpp': 'SensorLib', 'TouchDrvCST.hpp': 'SensorLib', 'SensorQMI8658.hpp': 'SensorLib', 'SensorPCF85063.hpp': 'SensorLib',
  'LiquidCrystal_I2C.h': 'LiquidCrystal I2C', 'TM1637Display.h': 'TM1637', 'LedControl.h': 'LedControl', 'MD_MAX72xx.h': 'MD_MAX72XX', 'MFRC522.h': 'MFRC522', 'RTClib.h': 'RTClib', 'Keypad.h': 'Keypad',
  'Adafruit_ST7789.h': 'Adafruit ST7735 and ST7789 Library', 'DallasTemperature.h': 'DallasTemperature' };
const notInstalled = (header: string) => (process.env.BREADBOARD_ONLINE ? `The library with ${header} isn’t available here yet. You can add its files to your project instead.` : NAMES[header] ? `${header} isn’t installed. In a terminal, run: arduino-cli lib install "${NAMES[header]}"` : `${header} isn’t installed. Find its library with: arduino-cli lib search ${header}`);

type Built = { ok: boolean; problems: Problem[]; program?: string; /** The script that runs it, for a program made for the web. */ script?: { id: string; script: string } };

export async function build(job: SimJob, signal: AbortSignal, say: (line: string) => void): Promise<Built> {
  const compiler = EMXX || 'clang++', dir = join(CACHE, 'sketches', web() ? randomUUID() : job.id), problems: Problem[] = [];
  await rm(dir, { recursive: true, force: true });
  await Promise.all([mkdir(dir, { recursive: true }), mkdir(join(CACHE, 'objects'), { recursive: true })]);
  await Promise.all([writeFile(join(dir, 'sketch.ino.cpp'), toCpp(job.main)), ...job.files.map((f) => writeFile(join(dir, f.name), f.text))]);
  const libraries = await librariesFor([job.main, ...job.files.map((f) => f.text)], new Set(job.files.map((f) => f.name)));
  const headers = [`-I${RUNTIME}`, ...(libraries.some((l) => l.files.some((f) => basename(f) === 'Arduino_GFX_Library.h')) ? [`-I${RUNTIME}/gfx`] : []), ...libraries.map((l) => `-I${l.dir}`)];
  const base = ['-O1', '-fno-delete-null-pointer-checks', '-fwrapv', ...(web() ? WEB_COMPILE : []), '-fno-color-diagnostics', '-DARDUINO=10819', ...simDefines(job.board).map((d) => `-D${d}`)];
  const language = (file: string) => (file.endsWith('.c') ? ['-std=gnu11'] : ['-std=gnu++17', '-Wno-c++11-narrowing', '-Wno-deprecated-declarations']);
  const short = (text: string) => text.replaceAll(`${dir}/`, '').replaceAll(homedir(), '~');
  const runtime = await sources(RUNTIME), stamp = hash(...await Promise.all(runtime.map((f) => readFile(f, 'utf8'))));

  /** Compiles a file that rarely changes, or finds the one from last time. */
  const kept = async (file: string, failures: string[]): Promise<string | undefined> => {
    const s = await stat(file), out = join(CACHE, 'objects', `${hash(file, String(Math.floor(s.mtimeMs / 1000)), String(s.size), stamp, compiler, ...base, ...headers)}.o`);
    if (await exists(out)) return out;
    // Font tables run to tens of megabytes, with nothing in them to make faster.
    const part = `${out}.${randomUUID()}`, r = await command(compiler, [...(file.endsWith('.c') ? ['-x', 'c'] : []), ...base, ...(s.size > 1 << 20 ? ['-O0'] : []), ...language(file), '-w', ...headers, `-I${dirname(file)}`, '-c', file, '-o', part], signal, dir);
    if (r.missing) throw new Error('no compiler');
    if (!r.ok) { failures.push(r.out); await rm(part, { force: true }); return undefined; }
    await rename(part, out);
    return out;
  };
  const all = async <T, R>(items: T[], work: (item: T) => Promise<R>) => {
    const results: R[] = [], queue = [...items.entries()];
    await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => { for (let next; !signal.aborted && (next = queue.shift());) results[next[0]] = await work(next[1]); }));
    return results;
  };

  // Your own files first: a mistake there is the likely one, and it shows within a second.
  const mine = ['sketch.ino.cpp', ...job.files.map((f) => f.name).filter((n) => /\.(c|cpp)$/.test(n))];
  say(`$ clang++ -D${BOARDS[job.board]!.define} ${mine.map((m) => m.replace('.ino.cpp', '.ino')).join(' ')}`);
  const compiled = await all(mine, async (file) => {
    const r = await command(compiler, [...(file.endsWith('.c') ? ['-x', 'c'] : []), ...base, ...language(file), ...headers, '-c', file, '-o', `${file}.o`], signal, dir);
    if (r.missing) throw new Error('no compiler');
    for (const line of r.out.split('\n').filter(Boolean)) {
      say(short(line));
      const m = /^(.+?):(\d+):(\d+): (fatal error|error|warning): (.*)$/.exec(line);
      const own = m && (m[1] === 'sketch.ino' || job.files.some((f) => m[1] === f.name || m[1] === `./${f.name}`));
      if (own) problems.push({ file: m[1]!.replace(/^\.\//, ''), line: Number(m[2]), column: Number(m[3]), severity: m[4]!, message: m[5]!.replace(/^'([^']+)' file not found$/, (_, header: string) => notInstalled(header)) });
    }
    return r.ok;
  });
  if (signal.aborted || compiled.some((ok) => !ok)) return { ok: false, problems };

  const failures: string[] = [];
  const core = (await all(runtime.filter((f) => f.endsWith('.cpp')), (f) => kept(f, failures))).filter((o) => o !== undefined);
  const archives: string[] = [];
  for (const l of libraries) {
    const code = l.files.filter((f) => /\.(c|cpp|cc)$/i.test(f));
    if (!code.length) continue;
    say(`$ clang++ ${l.name} (${code.length} ${code.length === 1 ? 'file' : 'files'})`);
    const objects = (await all(code, (f) => kept(f, failures))).filter((o) => o !== undefined);
    if (signal.aborted) return { ok: false, problems };
    const archive = join(CACHE, 'objects', `${hash(...objects)}.a`);
    if (objects.length && !(await exists(archive))) {
      const part = `${archive}.${randomUUID()}`;
      await command(compiler.replace(/em\+\+$/, 'emar').replace(/^clang\+\+$/, 'ar'), ['rcs', part, ...objects], signal);
      await rename(part, archive);
    }
    if (objects.length) archives.push(archive);
  }
  const program = join(dir, `run-${randomUUID().slice(0, 8)}`);
  say('$ clang++ -o sketch');
  if (web()) return linkForWeb();
  // Twice over, because libraries can lean on each other. The runtime comes first, so that it's ready when the sketch's own objects are made.
  const linked = await command('clang++', [...core, ...mine.map((m) => `${m}.o`), ...archives, ...archives, '-Wl,-dead_strip', '-Wl,-w', '-o', program], signal, dir);
  if (!linked.ok) blame(linked.out);
  function blame(out: string) {
    for (const line of [...failures, out].flatMap((t) => t.split('\n').filter(Boolean).slice(0, 30))) say(short(line));
    if (/_setup\b|"setup\(\)"|"loop\(\)"|undefined symbol: (setup|loop)\b/.test(out)) problems.push({ file: 'sketch.ino', line: 1, column: 1, severity: 'error', message: 'A sketch needs both a setup() and a loop() function.' });
    else if (failures.length) problems.push({ file: 'sketch.ino', line: 1, column: 1, severity: 'error', message: 'A library this code uses can’t run in the circuit yet. It may still work on a real board.' });
  }
  return linked.ok ? { ok: true, problems, program } : { ok: false, problems };

  async function linkForWeb(): Promise<Built> {
    const made = await runner(core, [...base, ...language('x.cpp'), '-w', ...headers.slice(0, 1)]);
    const out = join(dir, 'sketch.wasm'), r = await command(compiler, [...WEB_LINK, ...core, ...mine.map((m) => `${m}.o`), ...archives, ...archives, '-o', join(dir, 'sketch.mjs')], signal, dir);
    if (r.ok) {
      const odd = await wants(new Uint8Array(await readFile(out)), made.imports);
      if (!odd.length) return { ok: true, problems, program: out, script: made };
      problems.push({ file: 'sketch.ino', line: 1, column: 1, severity: 'error', message: `This code uses something that can’t run in the circuit: ${odd.slice(0, 3).join(', ')}. It may still work on a real board.` });
      return { ok: false, problems };
    }
    blame(r.out);
    return { ok: false, problems };
  }
}

/** Code from a project someone sent you shouldn't reach your files, the network or other programs. */
const cage = (program: string) => `(version 1)(allow default)(deny network*)(deny file-write*)(deny process-fork)(deny process-exec*)(allow process-exec* (literal ${JSON.stringify(program)}))
(deny mach-lookup)(deny signal)(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/var/folders") (subpath "/private/tmp"))(allow file-read-data (literal ${JSON.stringify(program)}))`;

const running = new Map<string, ChildProcessWithoutNullStreams | WebRun>();

/** Has the builder make a program. What comes back is checked here, and run with this app's own script. */
async function runFromBuilder(job: SimJob, signal: AbortSignal, res: Writable, send: (o: object) => void, replies?: Reply[]): Promise<void> {
  let program: Uint8Array<ArrayBuffer> | undefined;
  try {
    for await (const m of askBuilder<{ line?: string; built?: { ok: boolean; problems: Problem[] }; program?: string; error?: string }>('/sketch', { ...job, begin: [] }, signal)) {
      if (m.program) program = new Uint8Array(Buffer.from(m.program, 'base64')); else send(m);
    }
    const made = program && !signal.aborted && await runner();
    if (!program || !made) return void res.end();
    if ((await wants(program, made.imports)).length) { send({ error: 'This code uses something that can’t run in the circuit.' }); return void res.end(); }
    return await runOnWeb(job, signal, res, send, program, made, replies);
  } catch { if (!signal.aborted) send({ error: 'The code could not be built. Try again in a minute.' }); res.end(); }
}

/** Builds a sketch, runs it, and writes what happens as JSON lines until it ends or is stopped. */
async function runJob(job: SimJob, signal: AbortSignal, res: Writable, replies?: Reply[]): Promise<void> {
  const send = (body: object) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(body)}\n`); };
  if (BUILDER) return runFromBuilder(job, signal, res, send, replies);
  let built: Built;
  try { built = await build(job, signal, (line) => send({ line })); } catch (e) {
    if (!signal.aborted) send({ error: (e as Error).message === 'no compiler' ? 'Running code here uses Apple’s compiler, which isn’t installed. In a terminal, run: xcode-select --install' : 'The code could not be built.' });
    return void res.end();
  }
  if (signal.aborted) return;
  send({ built: { ok: built.ok, problems: built.problems } });
  if (!built.program) return void res.end();
  if (built.script) return runOnWeb(job, signal, res, send, new Uint8Array(await readFile(built.program)), built.script, replies, dirname(built.program));
  const program = await realpath(built.program);
  const run = randomUUID(), child = spawn('/usr/bin/sandbox-exec', ['-p', cage(program), program], { stdio: 'pipe', env: {}, cwd: '/' });
  running.set(run, child);
  // The sketch has no network. It asks for connections, and they're made here if that's allowed.
  const network = new Network((line) => { if (child.stdin.writable) child.stdin.write(`${line}\n`); }, (note) => send({ note }), { internet: job.internet === true && !replies, replies });
  const finish = () => { network.close(); child.kill('SIGKILL'); running.delete(run); void rm(program, { force: true }); };
  if (signal.aborted) return finish();
  signal.addEventListener('abort', finish);
  child.stdin.on('error', () => undefined);
  let rest = '', errors = '', wait = false;
  child.stderr.setEncoding('utf8').on('data', (t: string) => { errors = (errors + t).slice(-2000); });
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    const at = (rest + chunk).lastIndexOf('\n') + 1;
    let whole = (rest + chunk).slice(0, at);
    rest = (rest + chunk).slice(at);
    if (whole.includes('{"net":')) whole = whole.split('\n').filter((line) => {
      if (!line.startsWith('{"net":')) return true;
      try { network.hear(JSON.parse(line) as NetMessage); } catch { /* Not one of ours. */ }
      return false;
    }).join('\n');
    if (whole && !res.write(whole) && !wait) { wait = true; child.stdout.pause(); res.once('drain', () => { wait = false; child.stdout.resume(); }); }
  });
  child.on('error', () => { send({ error: 'The code could not be started.' }); res.end(); });
  child.on('close', () => { network.close(); running.delete(run); void rm(program, { force: true }); if (errors) send({ line: errors.trim() }); send({ ended: true }); res.end(); });
  send({ run });
  child.stdin.write(`${[...job.begin, ...(job.hold ? [] : ['go'])].join('\n')}\n`);
}

/** A program for the web runs in the person's own browser. Only an AI's run stays here. */
async function runOnWeb(job: SimJob, signal: AbortSignal, res: Writable, send: (o: object) => void, program: Uint8Array<ArrayBuffer>, made: { id: string; script: string }, replies?: Reply[], dir?: string) {
  if (dir) await rm(dir, { recursive: true, force: true });
  if (signal.aborted) return void res.end();
  const run = randomUUID(), over = () => { running.delete(run); send({ ended: true }); res.end(); };
  let web: WebRun;
  if (replies) web = runWeb(made.script, program, (line) => { if (!res.destroyed) res.write(`${line}\n`); }, over, replies);
  else {
    // The browser takes it from here, and only comes back to reach the internet, if that's allowed.
    const network = job.internet ? new Network((line) => send({ hear: line }), (note) => send({ note }), { internet: true }) : undefined;
    send({ web: { script: `/api/simulator/runner/${made.id}/sketch.mjs`, program: Buffer.from(program).toString('base64'), ...(network && { net: run }) } });
    if (!network) return void res.end();
    web = { write: (lines) => { for (const l of lines) try { network.hear(JSON.parse(l) as NetMessage); } catch { /* Not one of ours. */ } }, stop: () => network.close() };
  }
  running.set(run, web);
  signal.addEventListener('abort', () => { web.stop(); running.delete(run); res.end(); });
  if (!replies) return;
  send({ run });
  web.write([...job.begin, ...(job.hold ? [] : ['go'])]);
}

/** What's wrong with a request to run something, if anything is. */
function refusal(job: SimJob): string | undefined {
  if (!isJob(job)) return 'That run request isn’t valid.';
  return web() || BUILDER || process.platform === 'darwin' ? undefined : 'Running code in the circuit only works on a Mac for now.';
}
export function sendLines(run: string, lines: string[]): boolean {
  const child = running.get(run);
  if (!child || !areLines(lines)) return false;
  if ('write' in child) child.write(lines); else child.stdin.write(`${lines.join('\n')}\n`);
  return true;
}
/** For an AI. It never gets the internet: only the replies that came with the request. What the run says comes out of the stream. */
export function runHere(job: SimJob, signal: AbortSignal, replies: Reply[] = []): AsyncIterable<string> {
  const problem = refusal(job);
  if (problem) throw new Error(problem);
  const out = new PassThrough({ encoding: 'utf8' });
  runJob(job, signal, out, replies).catch(() => { out.end(`${JSON.stringify({ error: 'The code could not be started.', ended: true })}\n`); });
  return out;
}

export async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const path = req.url?.split('?')[0];
  if (!path?.startsWith('/api/simulator')) return next();
  const wanted = /^\/api\/simulator\/runner\/([\da-f]{24})\/sketch\.mjs$/.exec(path)?.[1];
  if (wanted) { // Not secret: it's the same for everyone, and only a script the page asks for.
    const made = await (BUILDER ? runner() : currentRunner())?.catch(() => undefined);
    if (made?.id !== wanted) { res.writeHead(404); return void res.end(); }
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'private, max-age=31536000, immutable', ...ISOLATED });
    return void res.end(made.script);
  }
  const reply = (code: number, body: unknown) => { if (!res.writableEnded) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
  if (req.headers['x-breadboard'] !== '1') return reply(403, { error: 'Not allowed' });
  const user = signedIn(req);
  if (!user) return reply(401, { error: 'Sign in first.' });
  try {
    if (path === '/api/simulator/input' && req.method === 'POST') {
      const body = (await readBody(req)) as { run: string; lines: string[]; net?: string[] };
      if (body?.net) { const r = running.get(body.run); if (!r || !('write' in r) || !Array.isArray(body.net) || !body.net.every((l) => typeof l === 'string')) return reply(400, { error: 'That run has ended.' }); r.write(body.net); return reply(200, {}); }
      if (!sendLines(body?.run, body?.lines)) return reply(400, { error: 'That run has ended.' });
      return reply(200, {});
    }
    if (path !== '/api/simulator/run' || req.method !== 'POST') return reply(404, { error: 'Not found' });
    const job = (await readBody(req)) as SimJob;
    const problem = refusal(job);
    if (problem) return reply(400, { error: problem });
    buildsBy(user.id);
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    await runJob(job, stop.signal, res);
  } catch (e) {
    return e instanceof Refusal ? reply(e.status, { error: e.message }) : reply(500, { error: 'The code could not be started.' });
  }
}

/** Runs a sketch on this computer in place of the board, while the app runs here. */
export const simulator = (): Plugin => ({
  name: 'breadboard-simulator',
  configureServer: (server) => { server.middlewares.use((req, res, next) => void handle(req, res, next)); },
  configurePreviewServer: (server) => { server.middlewares.use((req, res, next) => void handle(req, res, next)); },
});
