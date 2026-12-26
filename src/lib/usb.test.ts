import { describe, expect, it } from 'vitest';
import { type Port, readHex, sendToAvr } from './usb';

const hexLine = (at: number, data: number[], type = 0) => { const b = [data.length, at >> 8, at & 255, type, ...data]; return `:${[...b, -b.reduce((a, x) => a + x, 0) & 255].map((x) => x.toString(16).padStart(2, '0')).join('')}`; };

/** An Uno's own starting program, as far as the uploader can tell. */
function uno(baud: number, forgets = false) {
  const flash = new Uint8Array(32 << 10).fill(255), log: string[] = [];
  let at = 0, open = 0, out: ReadableStreamDefaultController<Uint8Array>;
  const port: Port = {
    readable: null, writable: null,
    async open({ baudRate }) {
      open = baudRate;
      port.readable = new ReadableStream({ start(c) { out = c; } });
      port.writable = new WritableStream({ write(b) {
        if (open !== baud) return;
        const say = (...d: number[]) => out.enqueue(new Uint8Array([0x14, ...d, 0x10]));
        log.push(b[0]!.toString(16));
        if (b[0] === 0x55) at = (b[1]! | b[2]! << 8) * 2;
        if (b[0] === 0x64) { flash.set(b.slice(4, 4 + b[2]!), at); if (forgets) flash[at] = 0; }
        if (b[0] === 0x74) { const d = flash.slice(at, at + b[2]!); out.enqueue(new Uint8Array([0x14, ...d.slice(0, 50)])); out.enqueue(new Uint8Array([...d.slice(50), 0x10])); } else say();
      } });
    },
    async close() { open = 0; }, async setSignals() { /* No wires here. */ },
  };
  return { port, flash, log };
}
const quick = (ms: number) => new Promise((r) => setTimeout(r, ms / 40)), never = new AbortController().signal;

describe('uploading from the browser', () => {
  it('reads a .hex file, and refuses a damaged one', () => {
    expect([...readHex(`${hexLine(0, [1, 2])}\n${hexLine(4, [5])}\n:00000001FF\n`)]).toEqual([1, 2, 255, 255, 5]);
    expect(() => readHex(':0200000001020A')).toThrow('damaged');
    expect(() => readHex(hexLine(0xfff0, [1]))).toThrow('too big');
  });
  it.each([115_200, 57_600])('sends code to an Uno or Nano at %i baud', async (baud) => {
    const { port, flash, log } = uno(baud), code = Uint8Array.from({ length: 300 }, (_, i) => i * 7 & 255);
    await sendToAvr(port, code, never, () => undefined, quick);
    expect([...flash.slice(0, 300)]).toEqual([...code]);
    expect(log.at(-1)).toBe('51');
  });
  it('notices when the board didn’t keep the code', async () => {
    await expect(sendToAvr(uno(115_200, true).port, new Uint8Array(10).fill(9), never, () => undefined, quick)).rejects.toThrow('keep the code');
    await expect(sendToAvr(uno(1).port, new Uint8Array(10), never, () => undefined, quick)).rejects.toThrow('didn’t answer');
  });
});
