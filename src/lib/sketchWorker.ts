/** Runs one sketch away from the page. The script comes from this app's own server, and the program can only do what that lets it. */
type Program = { ccall(name: string, returns: null, types: string[], values: unknown[]): void };
let program: Program | undefined, said = '';
// The code runs in a thread of this worker, and the browser doesn't pass on why that stopped. The script says it here.
self.addEventListener('error', (e) => { if (!said) return; e.preventDefault(); self.postMessage({ why: said }); });
const hear = (lines: string[]) => { for (const l of lines) program!.ccall('bb_hear', null, ['string'], [l]); };
self.onmessage = async ({ data }: MessageEvent<{ script: string; bytes: Uint8Array } | string[]>) => {
  if (Array.isArray(data)) { hear(data); return; }
  try {
    const { default: make } = (await import(/* @vite-ignore */ data.script)) as { default: (o: object) => Promise<Program> };
    program = await make({ wasmBinary: data.bytes, bbSay: (line: string) => self.postMessage(line), print() { /* Said another way. */ }, printErr: (line: string) => { said = line; } });
    self.postMessage(null);
  } catch (e) { setTimeout(() => { throw e; }); } // Where the page hears it.
};
