import Module, { type ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Design, readDesign } from './design';
import { blankCase, buildCase, isClosed, parseCase, planCase, type Solid, stl } from './case';
import { defOf } from './catalog';
import { checkCircuit } from './checks';
import { blankCircuit, parseCircuit } from './circuits';
import { insideEdge } from './edge';
import { describePcb, editCircuit, editPcb } from './edit';
import { EXAMPLES } from './examples';
import { fabricationFiles } from './gerber';
import { blankPcb, type Pcb, parsePcb, readBoard, setShape, silkscreen, syncPcb } from './pcb';
import { type Circuit, MM } from './types';

const add = (id: string, type: string, options?: Record<string, string>) => ({ op: 'add_part' as const, id, type, ...(options && { options }) });
const join = (from: string, to: string) => ({ op: 'connect' as const, from, to });
const place = (part: string, x: number, y: number) => ({ op: 'move_part' as const, part, x, y });
const flat = { package: 'flat' };

describe('boards with bare chips', () => {
  const c = editCircuit(blankCircuit(), [
    add('usb', 'usb-c-socket'), add('reg', 'ams1117-chip'), add('r1', 'resistor', { ...flat, ohms: '330' }), add('led', 'led', flat),
    join('usb.VBUS', 'reg.VIN'), join('usb.GND', 'reg.GND'), join('reg.VOUT', 'r1.1'), join('r1.2', 'led.A'), join('led.K', 'usb.GND'),
  ]);
  const start = editPcb(syncPcb(blankPcb('c'), c), c, [{ op: 'set_holes', on: false }, { op: 'resize', width: 30, height: 30 }, { op: 'turn_part', part: 'usb', turns: 0 }, place('usb', 10, 22), place('reg', 11, 11), place('r1', 4, 5), place('led', 12, 4)]).pcb;
  for (const on of [false, true]) it(`routes ${on ? 'with' : 'without'} a ground fill`, () => {
    const { pcb } = editPcb(start, c, [{ op: 'set_ground_fill', on }, { op: 'route' }]), d = describePcb(pcb, c), files = fabricationFiles(pcb, c, 'b');
    expect(d.connections.missing).toEqual([]);
    expect(readBoard(pcb, c).issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(files.some((f) => f.name.endsWith('.gtp'))).toBe(true); // Flat pads need solder paste.
    expect(files.find((f) => f.name.includes('F_Cu'))!.text.includes('G36')).toBe(on);
    expect(parsePcb(JSON.stringify(pcb))).toEqual(pcb);
  }, 20000);
  it('prints nothing outside the board', () => {
    for (const p of silkscreen(start, c).flat()) expect(insideEdge(start.outline, p, 0)).toBe(true);
  });
});

describe('stacked parts', () => {
  const c = EXAMPLES.weather(), [esp, oled] = ['esp32-devkit', 'oled'].map((t) => c.parts.find((p) => p.type === t)!.id) as [string, string];
  const pcb = syncPcb(blankPcb('c'), c), a = pcb.parts.find((p) => p.id === esp)!, over = { ...pcb, parts: pcb.parts.map((p) => (p.id === oled ? { ...p, x: a.x + 40, y: a.y - 70 } : p)) };
  it('warns until they’re said to be stacked', () => {
    const found = readBoard(over, c).issues.filter((i) => i.stack);
    expect(found.length).toBeGreaterThan(0);
    const { pcb: said } = editPcb(over, c, [{ op: 'set_stacked', parts: [esp, oled] }]);
    expect(readBoard(said, c).issues.filter((i) => i.stack && i.parts?.includes(esp) && i.parts.includes(oled))).toEqual([]);
    const { pcb: undone } = editPcb(said, c, [{ op: 'set_stacked', parts: [oled, esp], on: false }]);
    expect(readBoard(undone, c).issues.filter((i) => i.stack)).toHaveLength(found.length);
  });
});

describe('cases', () => {
  let engine: ManifoldToplevel;
  beforeAll(async () => { engine = await Module(); engine.setup(); });
  const boards: [string, Pcb, Circuit][] = Object.entries(EXAMPLES).flatMap(([name, make]) => { const c = make(), p = syncPcb(blankPcb('c'), c); return [[name, p, c], [`${name}, tight`, { ...p, tight: true, holes: false }, c], [`${name}, round`, setShape(p, c, 'round'), c]] as [string, Pcb, Circuit][]; });
  it.each(boards)('%s: two solid parts that hold everything', (_, pcb, c) => {
    const { base, lid, plan } = buildCase(engine, { ...blankCase('p'), vents: true }, pcb, c);
    for (const s of [base, lid]) {
      expect(isClosed(s)).toBe(true);
      const file = new DataView(stl(s).buffer);
      expect(file.byteLength).toBe(84 + file.getUint32(80, true) * 50);
    }
    const xs = base.positions.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(plan.size.w + 0.1); // Clips stay inside the walls.
  });
  it('opens for a screen, unless told not to, and never sits on the parts', () => {
    const c = EXAMPLES.weather(), pcb = syncPcb(blankPcb('c'), c), plan = planCase({ ...blankCase('p'), above: 2 }, pcb, c), screen = plan.openings.find((o) => o.what === 'Screen')!;
    expect(screen.on).toBe(true);
    expect(plan.openings.some((o) => o.what === 'USB')).toBe(true);
    expect(plan.ceiling).toBe(plan.least);
    const shut = planCase({ ...blankCase('p'), off: [screen.key] }, pcb, c);
    expect(shut.openings.find((o) => o.key === screen.key)!.on).toBe(false);
    expect(shut.least).toBeGreaterThanOrEqual(plan.least);
  });
  const DESIGNS: Record<string, Design> = {
    'round edges and corners': { corners: 10, edges: { style: 'round', size: 1.5 }, lid: 3 },
    'round, with a grille': { outline: { shape: 'round' }, shapes: [{ id: 'g', do: 'cut', on: 'left', x: 0, y: 0, kind: 'circle', width: 2, repeat: { across: 4, down: 2, step_x: 4, step_y: 4, stagger: true } }] },
    'room at one side, feet and text': { room: { right: 20 }, edges: { style: 'angled', size: 1 }, shapes: [{ id: 'f', do: 'add', on: 'bottom', x: 0, y: 0, kind: 'circle', width: 6, end: 0.8, repeat: { across: 2, down: 2, step_x: 30, step_y: 20 } }, { id: 't', do: 'cut', on: 'top', x: 0, y: 0, kind: 'text', text: 'Hi 5', height: 5 }] },
    'ears and a logo': { shapes: [{ id: 'e', do: 'add', on: 'left', x: 0, y: -4, kind: 'rectangle', width: 12, height: 3, depth: 10 }, { id: 'l', do: 'cut', on: 'front', x: 0, y: 0, depth: 0.8, kind: 'polygon', outlines: [[[-4, -3], [4, -3], [0, 4]], [[-1, -1], [1, -1], [0, 1]]] }] },
  };
  it.each(Object.entries(DESIGNS))('can be redesigned: %s', (_, design) => {
    const c = EXAMPLES.weather(), pcb = syncPcb(blankPcb('c'), c), plain = buildCase(engine, blankCase('p'), pcb, c), file = { ...blankCase('p'), design };
    const made = buildCase(engine, parseCase(JSON.stringify(file)), pcb, c);
    for (const s of [made.base, made.lid]) expect(isClosed(s)).toBe(true);
    expect(made.volume).not.toBeCloseTo(plain.volume, 2);
    // A shape is as large as it says, both ways.
    const cut = (kind: 'rectangle' | 'circle') => made.volume - buildCase(engine, { ...file, design: { ...design, shapes: [...(design.shapes ?? []), { id: 'z', do: 'cut', on: 'bottom', x: 0, y: 0, kind, width: 4, height: 3, depth: 1 }] } }, pcb, c).volume;
    if (!design.outline) expect(cut('rectangle') * 1000).toBeCloseTo(12, 0);
    expect(made.plan.notes.filter((n) => /doesn’t|loose/.test(n))).toEqual([]);
  });
  it('says why a design can’t be made', () => {
    expect(() => readDesign({ shapes: [{ id: 'a', do: 'cut', on: 'top', kind: 'circle' }] })).toThrow('width of “a”');
    expect(() => readDesign({ shapes: [{ id: 'a', do: 'cut', on: 'lid', kind: 'circle', width: 3 }] })).toThrow('has to be on one of');
  });
  it('leaves the wall open above a socket that sticks out', () => {
    const c = editCircuit(blankCircuit(), [add('usb', 'usb-c-socket')]), make = (y: number) => {
      const { pcb } = editPcb(syncPcb(blankPcb('c'), c), c, [{ op: 'set_holes', on: false }, { op: 'resize', width: 30, height: 30 }, place('usb', 10, y)]), { base, plan } = buildCase(engine, { ...blankCase('p'), above: 12 }, pcb, c);
      const port = plan.openings[0]!.port!, x = port.at.x - (pcb.outline.x + pcb.outline.w / 2) / MM, front = -15 - 0.5 - 1; // Halfway through the front wall, just under the lid.
      const { positions: v, triangles: t } = base;
      return Array.from({ length: t.length / 3 }, (_, i) => [0, 1, 2].map((n) => t[i * 3 + n]! * 3)).some((f) => f.every((j) => v[j + 1]! < front + 1.2 && Math.abs(v[j + 2]! - plan.ceiling) < 0.01) && Math.min(...f.map((j) => v[j]!)) < x && Math.max(...f.map((j) => v[j]!)) > x);
    };
    expect(make(20)).toBe(true); // Inside the edge: the rim runs on above it.
    expect(make(23.5)).toBe(false);
  });
  it('reads a file with odd values safely', () => {
    expect(parseCase('{"pcb":4,"wall":900,"gap":"x","off":[1,"a"]}')).toEqual({ ...blankCase(null), wall: 5, off: ['a'] });
  });
});

describe('own parts, from before they were taken out', () => {
  it('still open, are checked, and can be removed', () => {
    const type = `own:${JSON.stringify({ id: 'p1', name: 'Flame sensor', summary: '', color: '#2d62b8', width: 20, height: 15, tall: 4, min: 3, max: 3.6, pins: [{ label: 'VCC', does: 'power', side: 'bottom' }, { label: 'GND', does: 'ground', side: 'bottom' }, { label: 'OUT', does: 'out', side: 'bottom' }] })}`;
    const c = editCircuit(blankCircuit(), [add('uno', 'arduino-uno'), add('f', type), join('f.VCC', 'uno.5V'), join('f.GND', 'uno.GND'), join('f.OUT', 'uno.2')]);
    expect(checkCircuit(c).some((i) => i.severity === 'error' && i.parts?.includes('f'))).toBe(true); // 5 V is too much for it.
    expect(parseCircuit(JSON.stringify(c)).parts).toEqual(c.parts);
    expect(readBoard(syncPcb(blankPcb('c'), c), c).pads.length).toBeGreaterThan(3);
    expect(editCircuit(c, [{ op: 'remove_part', part: 'f' }]).parts).toHaveLength(1);
  });
});

describe('parts that connect by wires', () => {
  it('leaves only holes for a motor, and for a sensor that’s set to be somewhere else', () => {
    const board = (options?: Record<string, string>) => {
      const c = editCircuit(blankCircuit(), [add('m', 'dc-motor'), add('s', 'hc-sr04', options)]);
      return describePcb(syncPcb(blankPcb('c'), c), c).parts;
    };
    const wide = (id: string, options?: Record<string, string>) => board(options).find((p) => p.id === id)!.width;
    expect(wide('m')).toBeLessThan(6);
    expect(wide('s')).toBeGreaterThan(40);
    expect(wide('s', { package: 'wires' })).toBeLessThan(12);
  });
});

describe('wheels on a case', () => {
  let engine: ManifoldToplevel;
  beforeAll(async () => { engine = await Module(); engine.setup(); });
  const pcb = { ...blankPcb('c'), outline: { ...blankPcb('c').outline, w: 84 * MM, h: 60 * MM } };
  const car = (wheels: unknown, more: Partial<ReturnType<typeof blankCase>> = {}) => buildCase(engine, { ...blankCase('p'), wall: 3, under: 16, above: 14, design: readDesign({ room: { front: 82, left: 5, right: 5 }, wheels }), ...more }, pcb, blankCircuit());
  it('makes wheels to print, with room for the motors and a way through the walls', () => {
    const plain = car(undefined), made = car([{ id: 'front', forward: 44, up: -4, motor: 'back' }, { id: 'back', forward: -44, up: -4 }]);
    expect(made.pieces.map((p) => [p.id, p.count])).toEqual([['front', 2], ['back', 2]]);
    for (const s of [made.base, made.lid, ...made.pieces.map((p) => p.solid)]) expect(isClosed(s)).toBe(true);
    expect(made.extras.filter((e) => e.where === 'outside')).toHaveLength(4);
    expect(made.extras.filter((e) => e.where === 'inside')).toHaveLength(4);
    expect(made.plan.notes.filter((n) => /motor|ground|runs into/.test(n))).toEqual([]);
    expect(made.whole.clear).toBeGreaterThan(10);
    expect(made.whole.w).toBeGreaterThan(made.plan.size.w + 30);
    expect(plain.pieces).toEqual([]);
  });
  it('says when a motor or a wheel won’t work', () => {
    const notes = (wheels: unknown, more = {}) => car(wheels, more).plan.notes.join(' ');
    expect(notes([{ id: 'w', forward: -44, up: -4, motor: 'back' }])).toContain('runs into the case');
    expect(notes([{ id: 'w', size: 24, up: 5 }])).toContain('doesn’t reach the ground');
    expect(notes([{ id: 'w', forward: 44, up: -4, motor: 'back' }], { wall: 5 })).toContain('Make the walls thinner');
    expect(() => readDesign({ wheels: [{ id: 'w', size: 900 }] })).toThrow('between 24 and 200');
  });
  it('makes room for the motor’s clip without breaking through the wall', () => {
    const size = ({ positions: p, triangles: t }: Solid) => { let v = 0; for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [0, 1, 2].map((n) => { const j = t[i + n]! * 3; return [p[j]!, p[j + 1]!, p[j + 2]!]; }) as [number[], number[], number[]]; v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6; } return v; };
    const gone = size(car(undefined).base) - size(car([{ id: 'w', forward: 44, up: -4, motor: 'back' }]).base);
    expect(gone).toBeGreaterThan(2 * 29 * 23 * 2.1);
    expect(gone).toBeLessThan(2 * 29 * 24 * 2.1 + 700); // Right through would be 1250 more.
  });
});
