import type { ESPLoader } from 'esptool-js';

/** Sends code to a board that's plugged into this computer, from the browser. Chrome and Edge can do it; Safari and Firefox can't. */
export type Piece = { name: string; at: number; data: string };
export type Port = {
  open(o: { baudRate: number }): Promise<void>; close(): Promise<void>; setSignals(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null; writable: WritableStream<Uint8Array> | null;
};
type Serial = { requestPort(): Promise<Port> };
const serial = () => (navigator as unknown as { serial?: Serial }).serial;
export const canUpload = () => !!serial();
/** The browser asks which board. It has to come straight from a click. */
export const choosePort = () => serial()!.requestPort().catch(() => { throw new Error('No board was chosen. Plug it in with a USB cable that carries data, not only power, then try again.'); });
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function upload(port: Port, pieces: Piece[], signal: AbortSignal, say: (line: string) => void) {
  if (!pieces.length) throw new Error('The build made nothing to send.');
  if (pieces[0]!.name.endsWith('.hex')) await sendToAvr(port, readHex(new TextDecoder().decode(bytesOf(pieces[0]!.data))), signal, say);
  else await sendToEsp(port, pieces, signal, say);
}
/** A Pico shows up as a drive. The person drops the file onto it. */
export function saveFile(piece: Piece) {
  const url = URL.createObjectURL(new Blob([bytesOf(piece.data)])), a = Object.assign(document.createElement('a'), { href: url, download: piece.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function sendToEsp(port: Port, pieces: Piece[], signal: AbortSignal, say: (line: string) => void) {
  const { ESPLoader, Transport } = await import('esptool-js');
  const transport = new Transport(port as never, false), stop = () => void transport.disconnect().catch(() => undefined);
  signal.addEventListener('abort', stop);
  try {
    let last = -1;
    const loader: ESPLoader = new ESPLoader({ transport, baudrate: 460_800, romBaudrate: 115_200, terminal: { clean() { /* Nothing to clear. */ }, writeLine: say, write: (t: string) => { if (t.trim()) say(t.trim()); } } });
    try { await loader.main(); } catch { throw new Error('The board didn’t answer. Hold its BOOT button while the upload starts, and check the cable carries data.'); }
    await loader.writeFlash({
      fileArray: pieces.map((p) => ({ data: bytesOf(p.data), address: p.at })), flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep', eraseAll: false, compress: true,
      reportProgress: (n, written, total) => { const percent = Math.floor(written / total * 10) * 10, key = n * 1000 + percent; if (key !== last) { last = key; say(`${pieces[n]!.name}: ${percent}%`); } },
    });
    await loader.after('hard_reset');
  } finally { signal.removeEventListener('abort', stop); await transport.disconnect().catch(() => undefined); }
}

/** The bytes in an Intel HEX file. */
export function readHex(text: string): Uint8Array {
  let out = new Uint8Array(0), base = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith(':')) continue;
    const b = Uint8Array.from(line.slice(1).match(/../g) ?? [], (h) => parseInt(h, 16));
    if (b.length < 5 || b.length !== b[0]! + 5 || b.reduce((a, x) => (a + x) & 255, 0)) throw new Error('The compiled file is damaged.');
    const at = base + (b[1]! << 8 | b[2]!), data = b.subarray(4, 4 + b[0]!);
    if (b[3] === 2) base = (data[0]! << 8 | data[1]!) * 16;
    if (b[3] === 4) base = (data[0]! << 8 | data[1]!) * 65536;
    if (b[3] !== 0) continue;
    if (at + data.length > 32 << 10) throw new Error('The code is too big for this board.');
    if (at + data.length > out.length) { const more = new Uint8Array(at + data.length).fill(255); more.set(out); out = more; }
    out.set(data, at);
  }
  return out;
}

const PAGE = 128, OK = 0x10, IN_STEP = 0x14, END = 0x20;
/** Speaks to the small program that Uno and Nano boards start with (STK500, version 1). */
export async function sendToAvr(port: Port, code: Uint8Array, signal: AbortSignal, say: (line: string) => void, pause = wait) {
  for (const baudRate of [115_200, 57_600]) { // Older Nanos talk at half the speed.
    await port.open({ baudRate });
    const reader = port.readable!.getReader(), writer = port.writable!.getWriter();
    let got: number[] = [], woken: (() => void) | undefined, ended = false;
    void (async () => { try { for (;;) { const { done, value } = await reader.read(); if (done) break; got.push(...value); woken?.(); } } catch { /* Unplugged. */ } ended = true; woken?.(); })();
    const ask = async (send: number[], back: number, ms = 1000): Promise<number[]> => {
      if (signal.aborted) throw new Error('Stopped.');
      got = [];
      await writer.write(new Uint8Array([...send, END]));
      for (const until = Date.now() + ms; got.length < back + 2 && !ended && Date.now() < until;) await Promise.race([new Promise<void>((r) => { woken = r; }), pause(50)]);
      if (got.length < back + 2 || got[0] !== IN_STEP || got[back + 1] !== OK) throw new Error('The board stopped answering while the code was being sent.');
      return got.slice(1, back + 1);
    };
    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      await pause(100);
      await port.setSignals({ dataTerminalReady: true, requestToSend: true }); // This restarts the board.
      await pause(100);
      let heard = false;
      for (let i = 0; i < 12 && !heard; i++) heard = await ask([0x30], 0, 200).then(() => true, (e: Error) => { if (signal.aborted) throw e; return false; });
      if (!heard) continue;
      say(`Connected at ${baudRate} baud.`);
      await ask([0x50], 0);
      const pages = Math.ceil(code.length / PAGE), pageOf = (n: number) => { const p = new Uint8Array(PAGE).fill(255); p.set(code.subarray(n * PAGE, (n + 1) * PAGE)); return [...p]; };
      const go = (n: number) => { const word = n * PAGE / 2; return ask([0x55, word & 255, word >> 8], 0); };
      for (let n = 0; n < pages; n++) { await go(n); await ask([0x64, 0, PAGE, 0x46, ...pageOf(n)], 0); if (n % 32 === 31 || n === pages - 1) say(`Sent ${Math.min(code.length, (n + 1) * PAGE)} of ${code.length} bytes`); }
      for (let n = 0; n < pages; n++) { await go(n); const back = await ask([0x74, 0, PAGE, 0x46], PAGE); if (back.some((b, i) => b !== pageOf(n)[i])) throw new Error('The board didn’t keep the code correctly. Try again.'); }
      await ask([0x51], 0);
      say('Checked: the board has the code.');
      return;
    } finally {
      await reader.cancel().catch(() => undefined); reader.releaseLock();
      await writer.close().catch(() => undefined); writer.releaseLock();
      await port.close().catch(() => undefined);
    }
  }
  throw new Error('The board didn’t answer. Check that it’s the board you chose here, and that nothing else is using it.');
}
