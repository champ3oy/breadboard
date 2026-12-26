import { describe, expect, it } from 'vitest';
import { toCpp } from '../../server/sketch';
import { addWire } from './circuits';
import { EXAMPLES } from './examples';
import { buildNets } from './nets';
import { pinNumber } from './catalog';
import { type Controls, devicesOf, glow, type PinState, servoAngle, solver } from './simulate';
import type { Circuit, PinRef } from './types';

const make = (parts: [id: string, type: string, options?: Record<string, string>][], wires: [string, string][]): Circuit => {
  let c: Circuit = { wires: [], parts: parts.map(([id, type, options], i) => ({ id, type, x: i * 1000, y: 0, rot: 0, ...(options && { options }) })) };
  const ref = (s: string): PinRef => ({ part: s.slice(0, s.indexOf(':')), pin: s.slice(s.indexOf(':') + 1) });
  for (const [a, b] of wires) c = addWire(c, ref(a), ref(b));
  return c;
};
const pins = (o: Record<number, PinState>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
const out = (duty: number, hz?: number): PinState => ({ mode: 'out', duty, hz });
const set = (o: Record<string, Record<string, number>> = {}): Controls => new Map(Object.entries(o));
const run = (c: Circuit, p: Record<number, PinState>, s?: Controls) => solver(c, c.parts[0]!)(pins(p), s ?? set());

describe('the simulated circuit', () => {
  it('lights an LED through its resistor, and dims it with a pulse', () => {
    const c = EXAMPLES.blink();
    expect(run(c, { 13: out(1) }).leds.get('led')!.mA).toBeCloseTo((5 - 1.9) / (25 + 220 + 12) * 1000, 1);
    expect(run(c, { 13: out(0) }).leds.get('led')!.mA).toBe(0);
    const half = run(c, { 13: out(0.5, 490) }).leds.get('led')!;
    expect(half.mA).toBeCloseTo(half.peak / 2, 3);
    expect(run(c, {}).leds.get('led')!.mA).toBe(0);
  });
  it('leaves an LED dark when it’s backwards, or its ground is missing', () => {
    const base: [string, string, Record<string, string>?][] = [['uno', 'arduino-uno'], ['r', 'resistor'], ['led', 'led']];
    expect(run(make(base, [['uno:13', 'r:1'], ['r:2', 'led:K'], ['led:A', 'uno:GND']]), { 13: out(1) }).leds.get('led')!.mA).toBe(0);
    expect(run(make(base, [['uno:13', 'r:1'], ['r:2', 'led:A']]), { 13: out(1) }).leds.get('led')!.mA).toBeLessThan(0.01);
  });
  it('lights an LED between two pins only when they differ', () => {
    const c = make([['uno', 'arduino-uno'], ['r', 'resistor'], ['led', 'led']], [['uno:8', 'r:1'], ['r:2', 'led:A'], ['led:K', 'uno:9']]);
    expect(run(c, { 8: out(1), 9: out(1) }).leds.get('led')!.mA).toBe(0);
    expect(run(c, { 8: out(1), 9: out(0) }).leds.get('led')!.mA).toBeGreaterThan(8);
  });
  it('pulls a pin to ground while a button is pressed', () => {
    const c = make([['esp', 'esp32-devkit'], ['b', 'button']], [['esp:18', 'b:A'], ['b:B', 'esp:GND']]);
    const up = { 18: { mode: 'up', duty: 0 } as PinState };
    expect(run(c, up).pins.get(18)!.ohms).toBe(-1); // Nothing holds it, so the board's own pull-up decides.
    const down = run(c, up, set({ b: { pressed: 1 } })).pins.get(18)!;
    expect(down.volts).toBeCloseTo(0, 3);
    expect(down.ohms).toBeLessThan(5);
  });
  it('reads a knob, and a divider', () => {
    const c = make([['esp', 'esp32-devkit'], ['p', 'potentiometer']], [['esp:GND', 'p:1'], ['esp:3V3', 'p:3'], ['p:OUT', 'esp:34']]);
    expect(run(c, {}, set({ p: { turn: 25 } })).pins.get(34)!.volts).toBeCloseTo(3.3 / 4, 2);
    const d = make([['esp', 'esp32-devkit'], ['a', 'resistor', { ohms: '1000' }], ['b', 'resistor', { ohms: '2000' }]], [['esp:5V', 'a:1'], ['a:2', 'b:1'], ['b:2', 'esp:GND'], ['a:2', 'esp:35']]);
    expect(run(d, {}).pins.get(35)!.volts).toBeCloseTo(5 * 2 / 3, 2);
  });
  it('powers modules only within their range', () => {
    const wires = (vcc: string): [string, string][] => [[vcc, 's:VCC'], ['esp:GND', 's:GND'], ['s:OUT', 'esp:27']];
    const good = make([['esp', 'esp32-devkit'], ['s', 'pir']], wires('esp:5V')), low = make([['esp', 'esp32-devkit'], ['s', 'pir']], wires('esp:3V3'));
    expect(run(good, {}, set({ s: { moving: 1 } })).pins.get(27)!.volts).toBeCloseTo(3.3, 2);
    expect(run(good, {}).pins.get(27)!.volts).toBeCloseTo(0, 2);
    expect(run(low, {}, set({ s: { moving: 1 } })).powered.get('s')).toBe(false);
  });
  it('finds what the code can talk to, and what’s in the way', () => {
    const c = EXAMPLES.weather(), found = devicesOf(c, buildNets(c), c.parts[0]!);
    expect(found.map((d) => [d.kind, d.a, d.b, d.address, d.why])).toEqual([['bme280', 21, 22, 0x76, undefined], ['screen', 21, 22, 0x3c, undefined]]);
    expect([...run(c, {}).powered.values()]).toEqual([true, true]);
    const d = EXAMPLES.distance();
    expect(devicesOf(d, buildNets(d), d.parts[0]!)[0]).toMatchObject({ kind: 'sonar', a: 18, b: 19 });
    const cut = { ...d, wires: d.wires.slice(0, 3) };
    expect(devicesOf(cut, buildNets(cut), cut.parts[0]!)[0]!.why).toMatch(/ECHO doesn’t reach/);
  });
  it('knows pin numbers, servo angles and brightness', () => {
    expect([pinNumber('pico', 'GP15'), pinNumber('arduino-uno', 'A4'), pinNumber('arduino-uno', 'SCL'), pinNumber('esp32-devkit', 'TX'), pinNumber('esp32-devkit', '3V3')]).toEqual([15, 18, 19, 1, undefined]);
    expect(servoAngle(out(1472 / 20000, 50))).toBeCloseTo(90, 0);
    expect(servoAngle(out(0.5, 1000))).toBeUndefined();
    expect(glow(0)).toBe(0);
    expect(glow(2)).toBeGreaterThan(0.3);
  });
});

describe('turning a sketch into C++', () => {
  it('declares functions ahead, and keeps line numbers', () => {
    const cpp = toCpp('// void fake() {\nint x = 1;\nvoid setup() { help(2, "}"); }\nvoid loop() { if (x) { x++; } }\nstatic int help(int a, const char *b) {\n  return a;\n}\nvoid opt(int a = 1) {}\n');
    expect(cpp).toContain('void setup();\nvoid loop();\nstatic int help(int a, const char *b);\n#line 3 "sketch.ino"\nvoid setup()');
    expect(cpp).not.toContain('fake();');
    expect(cpp).not.toMatch(/void opt\(int a = 1\);/);
  });
  it('leaves classes and tables alone', () => {
    const cpp = toCpp('struct P { int v; int get() { return v; } };\nconst int t[] = {1, 2};\nP make() { return P{1}; }\nvoid setup() {}\nvoid loop() {}');
    expect(cpp).toContain('P make();\nvoid setup();');
    expect(cpp).not.toContain('int get();');
    expect(cpp.indexOf('struct P')).toBeLessThan(cpp.indexOf('P make();'));
  });
});
