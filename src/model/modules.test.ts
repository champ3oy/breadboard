import { describe, expect, it } from 'vitest';
import { defOf } from './catalog';
import { checkCircuit } from './checks';
import { addWire } from './circuits';
import { MODULES } from './modules';
import { buildNets } from './nets';
import { circuitSolver, type Controls, devicesOf, type PinState, sharing, silent, solver, sounding } from './simulate';
import type { Circuit, Part, PinRef } from './types';

const make = (parts: [id: string, type: string, options?: Record<string, string>][], wires: string): Circuit => {
  let c: Circuit = { wires: [], parts: parts.map(([id, type, options], i) => ({ id, type, x: i * 3000, y: 0, rot: 0, ...(options && { options }) })) };
  const ref = (s: string): PinRef => ({ part: s.slice(0, s.indexOf(':')), pin: s.slice(s.indexOf(':') + 1) });
  for (const w of wires.trim().split(/\s+/)) { const [a, b] = w.split('='); c = addWire(c, ref(a!), ref(b!)); }
  return c;
};
const pins = (o: Record<number, PinState>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
const out = (duty: number, hz?: number): PinState => ({ mode: 'out', duty, hz });
const set = (o: Record<string, Record<string, number>>): Controls => new Map(Object.entries(o));
const solve = (c: Circuit, p: Record<number, PinState> = {}, s: Controls = new Map()) => solver(c, c.parts[0]!)(pins(p), s);
const ids = (c: Circuit, level?: string) => checkCircuit(c).filter((i) => (level ? i.severity === level : i.severity !== 'note')).map((i) => i.id);
const esp: [string, string] = ['esp', 'esp32-devkit'];

describe('the modules', () => {
  it('are drawn from a list, with pins that make sense', () => {
    for (const d of MODULES) {
      const own = new Set(d.pins.map((p) => p.id));
      expect([d.type, own.size, new Set(d.pins.map((p) => `${p.x},${p.y}`)).size]).toEqual([d.type, d.pins.length, d.pins.length]);
      expect([d.type, !!d.color, !!d.blocks?.length, (d.needs ?? []).filter((n) => !own.has(n))]).toEqual([d.type, true, true, []]);
      for (const p of d.pins) if (p.kind === 'power-in') expect(p.range).toBeDefined();
    }
  });
});

describe('wiring checks for modules', () => {
  it('wants a driver between a motor and a pin', () => {
    expect(ids(make([esp, ['m', 'dc-motor']], 'esp:18=m:1 m:2=esp:GND'))).toContain('motorpin:m');
    const l = make([esp, ['bat', '9v'], ['d', 'l298n'], ['m', 'dc-motor']], 'bat:+=d:12V bat:GND=d:GND d:GND=esp:GND esp:18=d:IN1 esp:19=d:IN2 d:OUT1=m:1 d:OUT2=m:2');
    expect(ids(l)).toEqual([]);
    const t: [string, string][] = [esp, ['r', 'resistor'], ['q', 'npn'], ['m', 'dc-motor'], ['d', 'diode']], wires = 'esp:18=r:1 r:2=q:B q:E=esp:GND q:C=m:2 m:1=esp:5V';
    expect(ids(make(t, wires))).toEqual(['flyback:m']);
    expect(ids(make(t, `${wires} d:A=m:2 d:K=m:1`))).toEqual([]);
    expect(ids(make(t, 'esp:18=q:B q:E=esp:GND q:C=m:2 m:1=esp:5V d:A=m:2 d:K=m:1'))).toEqual(['base:q']);
  });
  it('follows a battery through a charger, a switch and a converter', () => {
    const parts: [string, string, Record<string, string>?][] = [esp, ['bat', 'lipo'], ['ch', 'tp4056'], ['sw', 'slide-switch'], ['up', 'mt3608']];
    const wires = 'bat:+=ch:B+ bat:GND=ch:B– ch:OUT+=sw:1 sw:COM=up:VIN+ ch:OUT–=up:VIN– up:VOUT+=esp:5V up:VOUT–=esp:GND';
    expect(ids(make(parts, wires))).toEqual([]);
    expect(solve(make([...parts, ['s', 'hc-sr04']], `${wires} s:VCC=esp:5V s:GND=esp:GND`)).powered.get('s')).toBe(true);
    parts[4] = ['up', 'mt3608', { volts: '12' }];
    expect(ids(make(parts, wires))).toContain('over:esp:5V');
  });
  it('sees 5 V signals, and a level shifter that brings them down', () => {
    const shield = 'esp:5V=d:VCC esp:GND=d:GND esp:18=d:CLK';
    expect(ids(make([esp, ['d', 'tm1637']], `${shield} esp:19=d:DIO`))).toEqual(['level:d:esp']);
    const c = make([esp, ['d', 'tm1637'], ['s', 'level-shifter']], `esp:5V=d:VCC esp:GND=d:GND esp:18=s:LV1 s:HV1=d:CLK esp:19=s:LV2 s:HV2=d:DIO s:LV=esp:3V3 s:HV=esp:5V s:GND=esp:GND`);
    expect(ids(c)).toEqual([]);
    expect(devicesOf(c, buildNets(c), c.parts[0]!)[0]).toMatchObject({ kind: 'tm1637', a: 18, b: 19 });
    expect(ids(make([esp, ['s', 'level-shifter']], 's:LV=esp:3V3 s:GND=esp:GND esp:18=s:LV1'))).toContain('nopower:s:HV');
  });
  it('adds up what light strips draw, once each', () => {
    const c = make([esp, ['a', 'ws2812-strip'], ['b', 'ws2812-strip']], 'esp:5V=a:5V esp:GND=a:GND esp:18=a:DIN a:DOUT=b:DIN a:5V.2=b:5V a:GND.3=b:GND');
    const budget = checkCircuit(c).find((i) => i.id.startsWith('budget'));
    expect(budget?.detail).toContain('960 mA');
    expect(ids(c, 'note')).toContain('data:a');
  });
  it('wants a resistor for each colour, and notices two parts at one address', () => {
    expect(ids(make([esp, ['l', 'rgb-led']], 'esp:18=l:R l:K=esp:GND'))).toEqual(['ledr:l']);
    expect(ids(make([esp, ['c', 'ds3231'], ['m', 'mpu6050']], 'esp:3V3=c:VCC esp:GND=c:GND esp:21=c:SDA esp:22=c:SCL esp:3V3=m:VCC esp:GND=m:GND esp:21=m:SDA esp:22=m:SCL'))).toEqual(['address:c:m']);
  });
});

describe('modules while the code runs', () => {
  it('turns a motor both ways through a driver, and slower with a pulse', () => {
    for (const [type, vm] of [['l298n', '12V'], ['drv8833', 'VCC']] as const) {
      const c = make([esp, ['bat', '9v'], ['d', type], ['m', 'dc-motor']], `bat:+=d:${vm} bat:GND=d:GND d:GND=esp:GND esp:18=d:IN1 esp:19=d:IN2 d:OUT1=m:1 d:OUT2=m:2`);
      const on = solve(c, { 18: out(1), 19: out(0) }).across.get('m')!;
      expect(on).toBeGreaterThan(5);
      expect(solve(c, { 18: out(0), 19: out(1) }).across.get('m')!).toBeCloseTo(-on, 1);
      expect(Math.abs(solve(c, { 18: out(0), 19: out(0) }).across.get('m')!)).toBeLessThan(0.05);
      expect(solve(c, { 18: out(0.5, 1000), 19: out(0) }).across.get('m')!).toBeCloseTo(on / 2, 0);
    }
  });
  it('switches through a transistor, a MOSFET and a relay', () => {
    const q = make([esp, ['r', 'resistor', { ohms: '1000' }], ['q', 'npn'], ['m', 'dc-motor']], 'esp:18=r:1 r:2=q:B q:E=esp:GND q:C=m:2 m:1=esp:5V');
    expect(solve(q, { 18: out(1) }).across.get('m')!).toBeGreaterThan(4);
    expect(solve(q, { 18: out(0) }).across.get('m')!).toBeLessThan(0.1);
    const f = make([esp, ['bat', '9v'], ['q', 'mosfet'], ['m', 'dc-motor']], 'esp:18=q:PWM esp:GND=q:GND bat:+=q:VIN+ bat:GND=q:VIN– q:OUT+=m:1 q:OUT–=m:2');
    expect(solve(f, { 18: out(1) }).across.get('m')!).toBeGreaterThan(7);
    expect(solve(f, { 18: out(0) }).across.get('m')!).toBeLessThan(0.1);
    const k = (trigger: string) => make([esp, ['k', 'relay', { trigger }], ['r', 'resistor'], ['l', 'led']], 'esp:5V=k:VCC esp:GND=k:GND esp:18=k:IN esp:3V3=k:COM k:NO=r:1 r:2=l:A l:K=esp:GND');
    for (const [trigger, level] of [['high', 1], ['low', 0]] as const) {
      const lit = solve(k(trigger), { 18: out(level) }), dark = solve(k(trigger), { 18: out(1 - level) });
      expect([lit.pulled.get('k'), dark.pulled.get('k')]).toEqual([1, 0]);
      expect(lit.leds.get('l')!.mA).toBeGreaterThan(4);
      expect(dark.leds.get('l')!.mA).toBeLessThan(0.01);
      expect(solve(k(trigger)).pulled.get('k')).toBe(0);
    }
  });
  it('mixes colours, reads light and a joystick, and lets a diode through one way', () => {
    const l = make([esp, ['r', 'resistor'], ['l', 'rgb-led']], 'esp:18=r:1 r:2=l:G l:K=esp:GND');
    const leds = solve(l, { 18: out(1) }).leds;
    expect([leds.get('l:G')!.mA > 0.5, leds.get('l:R')!.mA]).toEqual([true, 0]);
    const d = make([esp, ['r', 'resistor', { ohms: '10000' }], ['s', 'ldr']], 'esp:3V3=s:1 s:2=esp:34 r:1=esp:34 r:2=esp:GND');
    const volts = (lux: number) => solve(d, {}, set({ s: { lux } })).pins.get(34)!.volts;
    expect(volts(1000)).toBeGreaterThan(2.8);
    expect(volts(0)).toBeLessThan(0.2);
    const j = make([esp, ['j', 'joystick']], 'esp:3V3=j:VCC esp:GND=j:GND esp:34=j:VRx esp:35=j:VRy esp:25=j:SW');
    const s = solve(j, { 25: { mode: 'up', duty: 0 } }, set({ j: { x: 100, y: -50, pressed: 1 } })).pins;
    expect(s.get(34)!.volts).toBeCloseTo(3.3, 1);
    expect(s.get(35)!.volts).toBeCloseTo(3.3 / 4, 1);
    expect(s.get(25)!.volts).toBeCloseTo(0, 2);
  });
  it('carries a level across a shifter, and between two boards', () => {
    const c = make([['a', 'esp32-devkit'], ['b', 'arduino-uno'], ['s', 'level-shifter']], 'a:3V3=s:LV b:5V=s:HV a:GND=s:GND b:GND=a:GND a:18=s:LV1 s:HV1=b:7');
    const run = (level: number) => circuitSolver(c, [c.parts[0]!, c.parts[1]!])(new Map([['a', pins({ 18: out(level) })], ['b', pins({ 7: { mode: 'in', duty: 0 } })]]), new Map()).pins.get('b')!.get(7)!.volts;
    expect(run(1)).toBeGreaterThan(4);
    expect(run(0)).toBeLessThan(0.5);
  });
  it('knows how modules are reached, and which light in a chain is whose', () => {
    const c = make([esp, ['a', 'ws2812-strip'], ['b', 'ws2812-ring'], ['m', 'max7219'], ['n', 'max7219'], ['z', 'buzzer'], ['s', 'st7789']],
      'esp:18=a:DIN a:DOUT=b:DIN esp:23=m:DIN esp:5=m:CS esp:19=m:CLK m:DOUT=n:DIN m:CS.2=n:CS m:CLK.2=n:CLK esp:25=z:1 z:2=esp:GND esp:19=s:CLK esp:23=s:DIN esp:15=s:CS esp:2=s:DC');
    const found = devicesOf(c, buildNets(c), c.parts[0]!).map((d) => [d.kind, d.a, d.b, d.address, ...(d.more ?? [])]);
    expect(found).toEqual([['pixels', 18, 8, 0], ['pixels', 18, 16, 8], ['max7219', 19, 23, -1, 5, 0], ['max7219', 19, 23, -1, 5, 1], ['st7789', 19, 23, -1, 15, 2, -1, -1]]);
    expect(sounding(buildNets(c), c.parts[5]!, c.parts[0]!)).toBe(25);
    expect(defOf('buzzer').category).toBe('Outputs');
  });
});

describe('several boards at once', () => {
  const part = (id: string, type: string): Part => ({ id, type, x: 0, y: 0, rot: 0 });
  const circuit = (parts: Part[], ...wires: string[]): Circuit => ({ parts, wires: wires.map((w, i) => { const [a, b] = w.split(' ').map((e) => ({ part: e.split(':')[0]!, pin: e.split(':')[1]! })); return { id: `w${i}`, from: a!, to: b!, color: 'red' }; }) });
  it('knows which pins of other boards a pin is joined to', () => {
    const c = circuit([part('a', 'arduino-uno'), part('b', 'esp32-devkit')], 'a:1 b:16', 'a:GND b:GND'), joined = sharing(buildNets(c), c.parts);
    expect(joined('a', 1)).toEqual([{ board: 'b', pin: 16 }]);
    expect(joined('b', 16)).toEqual([{ board: 'a', pin: 1 }]);
    expect(joined('a', 2)).toEqual([]);
  });
  it('lets one board’s pin be felt by the other', () => {
    const c = circuit([part('a', 'esp32-devkit'), part('b', 'esp32-devkit')], 'a:4 b:5', 'a:GND b:GND');
    const s = circuitSolver(c, c.parts)(new Map([['a', new Map([[4, { mode: 'out' as const, duty: 1 }]])]]), new Map());
    expect(s.pins.get('b')!.get(5)!.volts).toBeGreaterThan(3);
  });
  it('runs without what it can’t act out', () => {
    const own = `own:${JSON.stringify({ id: 'x', name: 'Thing', summary: '', color: '#2d62b8', width: 20, height: 15, tall: 4, min: 3, max: 5, address: 64, pins: [{ label: 'SDA', does: 'sda', side: 'bottom' }] })}`;
    const c = circuit([part('a', 'esp32-devkit'), part('o', own)], 'a:21 o:SDA');
    expect(silent(own)).toBe(true);
    expect(devicesOf(c, buildNets(c), c.parts[0]!)).toEqual([]);
  });
  it('lets a supply through a bare diode', () => {
    const c = circuit([part('p', 'psu-5v'), part('d', 'ss14'), part('a', 'esp32-devkit')], 'p:+ d:A', 'd:K a:5V', 'p:GND a:GND');
    expect(checkCircuit(c).filter((i) => /power/i.test(i.title)).map((i) => i.title)).toEqual([]);
  });
});
