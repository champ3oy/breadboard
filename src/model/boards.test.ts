import { describe, expect, it } from 'vitest';
import { BOARDS, familyOf } from './boards';
import { seats } from './breadboard';
import { CATALOG, defOf, pinNumber } from './catalog';
import { checkCircuit } from './checks';
import { addWire } from './circuits';
import { starterSketch, wiredPins } from './sketch';
import type { Circuit } from './types';

const boards = CATALOG.filter((d) => d.board);
/** A screen and an LED on a board, wired by the names its Arduino support gives the I2C pins. */
function wired(type: string): { circuit: Circuit; sda: number; scl: number } {
  const def = defOf(type), names = BOARDS[type]!.names;
  // Some boards have no usual I2C pins, or don't bring them out.
  const hidden = (cap: 'sda' | 'scl') => !def.pins.some((p) => pinNumber(type, p.id) === names[cap.toUpperCase()]);
  const can = (cap: 'sda' | 'scl') => def.pins.find((p) => p.caps?.includes(cap) && (hidden(cap) || pinNumber(type, p.id) === names[cap.toUpperCase()]))!;
  const pad = (id: string) => def.pins.find((p) => def.screen && p.id === id), sda = pad('SDA') ?? can('sda'), scl = pad('SCL') ?? def.pins.find((p) => p !== sda && p.caps?.includes('scl') && (hidden('scl') || pinNumber(type, p.id) === names.SCL))!;
  const out = def.pins.find((p) => p.kind === 'io' && !p.caution && p !== sda && p !== scl)!, supply = def.pins.find((p) => p.id === '3V3')!;
  let c: Circuit = { parts: [{ id: 'b', type, x: 0, y: 0, rot: 0 }, { id: 's', type: 'oled', x: 500, y: 0, rot: 0 }, { id: 'r', type: 'resistor', x: 500, y: 300, rot: 0 }, { id: 'l', type: 'led', x: 700, y: 300, rot: 0 }], wires: [] };
  for (const [a, b, d, e] of [['s', 'VCC', 'b', supply.id], ['s', 'GND', 'b', 'GND'], ['s', 'SDA', 'b', sda.id], ['s', 'SCL', 'b', scl.id], ['b', out.id, 'r', '1'], ['r', '2', 'l', 'A'], ['l', 'K', 'b', 'GND']]) c = addWire(c, { part: a!, pin: b! }, { part: d!, pin: e! });
  return { circuit: c, sda: pinNumber(type, sda.id)!, scl: pinNumber(type, scl.id)! };
}

describe('boards', () => {
  it('knows how to build for every board in the catalog, and no others', () => expect(Object.keys(BOARDS).sort()).toEqual(boards.map((d) => d.type).sort()));
  for (const { type, pins } of boards) it(`${type} hangs together`, () => {
    // No two holes are the same pin, apart from the Uno's doubled I2C pins, and every number exists on the chip.
    const numbers = pins.filter((p) => p.kind === 'io' || p.caps).map((p) => pinNumber(type, p.id));
    for (const n of numbers) { expect(n).toBeTypeOf('number'); expect(n).toBeLessThan(BOARDS[type]!.chip.pins); }
    if (type !== 'arduino-uno') expect(new Set(numbers).size).toBe(numbers.length);
    const { circuit, sda, scl } = wired(type);
    expect(checkCircuit(circuit).filter((i) => i.severity === 'error' && !(defOf(type).chip && i.id.startsWith('unfed'))).map((i) => i.title)).toEqual([]); // A bare chip feeds nothing.
    expect(wiredPins(circuit).map((p) => p.use).sort()).toEqual(['output', 'scl', 'sda']);
    const sketch = starterSketch(circuit);
    if (familyOf(type) === 'esp32') expect(sketch).toContain(`Wire.begin(${sda}, ${scl});`);
    if (familyOf(type) === 'pico') expect(sketch).toContain(`.setSDA(${sda});`);
  });
  it('gives XIAO pins their number in code', () => {
    expect(pinNumber('xiao-esp32s3', 'D6')).toBe(43);
    expect(pinNumber('xiao-esp32c6', 'D3')).toBe(21);
    expect(pinNumber('waveshare-s3-zero', 'TX')).toBe(43);
    expect(pinNumber('arduino-nano', 'A7')).toBe(21);
  });
  it('fits small boards across the groove, and leaves edge pads out of the holes', () => {
    for (const def of boards.filter((d) => d.blocks)) {
      const parts: Circuit['parts'] = [{ id: 'bb', type: 'breadboard-half', x: 0, y: 0, rot: 0 }, { id: 'b', type: def.type, x: 400, y: 40, rot: 1 }];
      expect(seats(parts), def.type).toHaveLength(def.pins.filter((p) => !p.bare).length);
      expect(checkCircuit({ parts, wires: [] }).filter((i) => i.id.startsWith('strip')), def.type).toEqual([]);
    }
  });
});
