import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Building sketches as web programs, which run in each person's own browser. Emscripten writes a script to go with each
 * program, and code in a sketch can put its own JavaScript in there. So that script is thrown away: every sketch runs
 * with one that's made from our own code only, and a program that needs anything else is turned down.
 */
export const EMXX = process.env.BREADBOARD_EMXX ?? '';
export const web = () => !!EMXX;

/** What lets a page use threads: nothing from elsewhere in it, and no hold on it from other pages. */
export const ISOLATED = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin' };

const USUAL = fileURLToPath(new URL('./sim/web/usual.cpp', import.meta.url));
const LIBRARY = fileURLToPath(new URL('./sim/web/library.js', import.meta.url));
export const WEB_COMPILE = ['-pthread', '-fwasm-exceptions'];
export const WEB_LINK = ['-pthread', '-fwasm-exceptions', '-O1', '-sPROXY_TO_PTHREAD', '-sPTHREAD_POOL_SIZE=4', '-sMODULARIZE', '-sEXPORT_ES6', '-sENVIRONMENT=worker,node', '-sINITIAL_MEMORY=67108864', '-sSTACK_SIZE=1048576', '-sDEFAULT_PTHREAD_STACK_SIZE=1048576',
  '-sDYNAMIC_EXECUTION=0', '-sFILESYSTEM=0', '-sEXPORTED_RUNTIME_METHODS=ccall', '-sINCOMING_MODULE_JS_API=wasmBinary,print,printErr', '-sEXPORTED_FUNCTIONS=_main,_free,_malloc,_bb_hear', '--js-library', LIBRARY];

const run = (args: string[], cwd: string) => new Promise<void>((done, fail) => { execFile(EMXX, args, { cwd, timeout: 120_000, maxBuffer: 16 << 20 }, (e, _, err) => (e ? fail(new Error(err || e.message)) : done())); });
let made: Promise<{ id: string; script: string; imports: Set<string> }> | undefined;
/** The one script that runs every sketch, and what it can do for them. `core` is our runtime, already compiled. */
export function runner(core: string[] = [], flags: string[] = []) {
  return made ??= (async () => {
    if (process.env.BREADBOARD_RUNNER) return understand(await readFile(process.env.BREADBOARD_RUNNER, 'utf8'));
    const dir = join(tmpdir(), 'breadboard-sim', 'runner');
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
      await run([...flags, '-c', USUAL, '-o', 'usual.o'], dir);
    await run([...WEB_LINK, ...core, 'usual.o', '-o', 'sketch.mjs'], dir);
    return understand(await readFile(join(dir, 'sketch.mjs'), 'utf8'));
  })().catch((e: unknown) => { made = undefined; throw e; });
}
function understand(script: string) {
  const table = /wasmImports ?= ?\{([\s\S]*?)\n\s*\}/.exec(script)?.[1];
  if (!table) throw new Error('The script that runs sketches looks different from what was expected.');
  const imports = new Set([...table.matchAll(/^\s*(?:\/\*\*.*?\*\/\s*)?["']?([\w$]+)["']?\s*(?::|,|$)/gm)].map((m) => m[1]!));
  return { id: createHash('sha256').update(script).digest('hex').slice(0, 24), script, imports };
}
export const currentRunner = () => made;

/** What a program needs that the page won't give it. */
export async function wants(program: Uint8Array<ArrayBuffer>, imports: Set<string>): Promise<string[]> {
  const module = await WebAssembly.compile(program);
  return WebAssembly.Module.imports(module).filter((i) => !(i.kind === 'memory' && i.name === 'memory') && !(i.kind === 'function' && imports.has(i.name))).map((i) => i.name);
}
