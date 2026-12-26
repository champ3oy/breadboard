import { describe, expect, it } from 'vitest';
import { defOf } from './catalog';
import { checkCircuit } from './checks';
import { fingerOn, localBox, turn } from './geometry';
import { buildNets } from './nets';
import { devicesOf } from './simulate';
import { type Host, SimulationCore } from './simulation';
import { starterSketch } from './sketch';
import { MM, type Part } from './types';

const type = 'waveshare-s3-amoled-175';
const board = (rot: Part['rot'] = 0): Part => ({ id: 'b', type, x: 300, y: 200, rot });
const middle = (part: Part) => { const b = localBox(defOf(type)), p = turn({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, part.rot); return { x: part.x + p.x, y: part.y + p.y }; };

describe('a board with a round screen', () => {
  it('finds the pixel under a finger, whichever way the board is turned', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const part = board(rot), c = middle(part), off = turn({ x: 10 * MM, y: 0 }, rot);
      expect(fingerOn(part, c)).toEqual({ on: true, at: { x: 233, y: 233, touched: 1 } });
      expect(fingerOn(part, { x: c.x + off.x, y: c.y + off.y })!.at).toMatchObject({ x: 339, y: 233 });
      expect(fingerOn(part, { x: c.x + 23 * MM, y: c.y })!.on).toBe(false);
    }
    expect(fingerOn({ ...board(), type: 'oled' }, { x: 0, y: 0 })).toBeUndefined();
  });
  it('brings its own chips, with nothing wired', () => {
    const circuit = { parts: [board()], wires: [] };
    expect(devicesOf(circuit, buildNets(circuit), circuit.parts[0]!).map((d) => [d.kind, d.why])).toEqual([['amoled', undefined], ['touch', undefined], ['qmi8658', undefined], ['pcf85063', undefined]]);
    expect(checkCircuit(circuit)).toEqual([]);
    expect(starterSketch(circuit)).toContain('new Arduino_ESP32QSPI(12, 38, 4, 5, 6, 7)');
  });
  it('puts each change into the picture, and passes on fingers and the BOOT button', async () => {
    let say!: (line: object) => void, picture: Uint16Array | undefined, begin: string[] = [];
    const sent: string[] = [], queue: string[] = [];
    let wake = () => {};
    say = (line) => { queue.push(`${JSON.stringify(line)}\n`); wake(); };
    const host: Host = {
      run: async (job) => { begin = job.begin; return (async function* () { for (;;) { while (queue.length) yield queue.shift()!; await new Promise<void>((r) => { wake = r; }); } })(); },
      send: async (_, lines) => { sent.push(...lines); }, picture: () => '', panel: (pixels) => { picture = pixels; return 'picture'; },
    };
    const sim = new SimulationCore(host), part = board(), rest = () => new Promise((r) => setTimeout(r, 20));
    void sim.start({ parts: [part], wires: [] }, part, { id: 's', name: 's', main: '', files: [] });
    await rest();
    expect(begin).toEqual(expect.arrayContaining(['dev 1 amoled 12 38 4', 'dev 2 touch 15 14 90', 'set 1 on 1', 'set 2 on 1', 'pin 0 3.3000 10000.0000']));
    say({ run: 'r' });
    say({ screen: 1, light: 200, at: [464, 1, 2, 2], rgb: btoa(String.fromCharCode(1, 0, 2, 0, 3, 0, 4, 1)) });
    await rest();
    expect([465 + 466 - 1, 465 + 466, 464 + 932, 465 + 932].map((i) => picture![i])).toEqual([1, 2, 3, 260]);
    expect(sim.look('b').screen).toBe('picture');
    sim.put(part, { x: 100, y: 300, touched: 1 });
    sim.set(part, 'pressed', 1);
    await rest();
    expect(sent.filter((l) => l.startsWith('set 2'))).toEqual(['set 2 x 100.0000', 'set 2 y 300.0000', 'set 2 touched 1.0000']);
    expect(sent).toContain('pin 0 0.0000 10.0000');
    sim.stop();
    expect(sim.setting(part, 'touched')).toBe(0);
  });
});
