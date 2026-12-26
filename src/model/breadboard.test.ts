import { describe, expect, it } from 'vitest';
import { alignToHoles, rotateParts, seats, withRiders } from './breadboard';
import { defOf } from './catalog';
import { checkCircuit } from './checks';
import { addWire } from './circuits';
import { buildNets, netName } from './nets';
import { blankPcb, edgeLine, insideEdge, syncPcb } from './pcb';
import { liftsOf } from '@/three/board';
import { routeWires } from './route';
import type { Circuit, Part } from './types';

const part = (id: string, type: string, x: number, y: number, rot: Part['rot'] = 0, options?: Record<string, string>): Part => ({ id, type, x, y, rot, options });
const wire = (c: Circuit, a: string, b: string) => { const ref = (s: string) => ({ part: s.split(':')[0]!, pin: s.split(':')[1]! }); return addWire(c, ref(a), ref(b)); };
/** A Pico across the groove in columns 1–20, an LED in 23 and 24, and a resistor from its plus leg. */
const bench = (): Circuit => ({ wires: [], parts: [part('bb', 'breadboard-half', 0, 0), part('pico', 'pico', 0, 180, 3), part('led', 'led', 440, 0), part('r', 'resistor', 460, 20)] });

describe('breadboard', () => {
  it('has the holes it says it has', () => {
    expect([defOf('breadboard-half').pins.length, defOf('breadboard-full').pins.length]).toEqual([400, 830]);
  });
  it('holds a board across the groove, with every pin in its own strip', () => {
    const s = seats(bench().parts).filter((x) => x.part.id === 'pico');
    expect(s).toHaveLength(40);
    expect(new Set(s.map((x) => x.hole.join)).size).toBe(40);
    expect(checkCircuit(bench()).filter((i) => i.severity === 'error').map((i) => i.id)).toEqual([]);
  });
  it('joins what shares a strip, and only counts pins that lead somewhere as wired', () => {
    const nets = buildNets(bench());
    expect(nets.of('led', 'A')).toBe(nets.of('r', '1'));
    expect(nets.of('led', 'A').nodes.map((n) => n.part.id)).not.toContain('bb');
    expect([nets.wired.has('led:A'), nets.wired.has('led:K'), nets.wired.has('pico:GP0')]).toEqual([true, false, false]);
  });
  it('works as a whole circuit through jumpers and rails', () => {
    let c = bench();
    const hole = (id: string, pin: string) => seats(c.parts).find((s) => s.part.id === id && s.pin.id === pin)!.hole;
    const near = (id: string, pin: string) => { const h = hole(id, pin); return `bb:${h.y < 6 ? 'a' : 'j'}${h.id.slice(1)}`; };
    c = wire(c, near('pico', 'GND'), 'bb:–t1');
    c = wire(c, 'bb:–t20', 'bb:e23');
    c = wire(c, near('pico', 'GP15'), 'bb:e28');
    expect(c.wires.map((w) => w.color).slice(0, 2)).toEqual(['black', 'black']);
    expect(checkCircuit(c)).toEqual([]);
    expect(netName(buildNets(c).of('led', 'K'))).toBe('GND');
    expect(routeWires(c).size).toBe(3);
    const pcb = syncPcb(blankPcb('c'), c);
    expect(pcb.parts.map((p) => p.id).sort()).toEqual(['led', 'pico', 'r']);
    expect(syncPcb(pcb, c)).toBe(pcb);
  });
  it('says when a part is bypassed by its own strip', () => {
    const c: Circuit = { wires: [], parts: [part('bb', 'breadboard-half', 0, 0), part('led', 'led', 100, 0, 1)] };
    expect(checkCircuit(c).map((i) => i.id)).toEqual(['strip:led']);
  });
  it('lets a button bend its legs across the groove', () => {
    const c = alignToHoles([part('bb', 'breadboard-half', 0, 0), part('b', 'button', 100, 80, 1)], new Set(['b']));
    expect(seats(c)).toHaveLength(4);
  });
  it('carries what is plugged in when it moves or turns', () => {
    const c = bench(), before = seats(c.parts).map((s) => `${s.part.id}${s.pin.id}${s.hole.id}`);
    expect([...withRiders(c.parts, new Set(['bb']))].sort()).toEqual(['bb', 'led', 'pico', 'r']);
    expect(seats(rotateParts(c.parts, new Set(['bb']))).map((s) => `${s.part.id}${s.pin.id}${s.hole.id}`)).toEqual(before);
  });
  it('nudges a part dropped between holes onto them', () => {
    const c = alignToHoles([part('bb', 'breadboard-half', 0, 0), part('led', 'led', 110, 30)], new Set(['led']));
    expect(seats(c)).toHaveLength(2);
  });
});

describe('new board', () => {
  it('leaves room for names printed above small parts', () => {
    const c: Circuit = { wires: [], parts: [part('a', 'capacitor', 0, 0), part('b', 'button', 0, 0), part('c', 'lipo', 0, 0)] };
    const at = syncPcb(blankPcb('c'), c).parts;
    // Beside each other there's room for the longer name; below each other, for a line of text.
    for (const p of at) for (const q of at) if (p !== q) expect(Math.abs(p.x - q.x) > 90 || Math.abs(p.y - q.y) > 60).toBe(true);
  });
});

describe('board edge', () => {
  const o = { x: 0, y: 0, w: 200, h: 100 };
  it('has rounded corners that copper has to stay inside', () => {
    expect(edgeLine(o).every((p) => insideEdge(o, p, 0))).toBe(true);
    expect([insideEdge(o, { x: 1, y: 1 }, 0), insideEdge(o, { x: 1, y: 50 }, 0), insideEdge(o, { x: 1, y: 50 }, 2)]).toEqual([false, true, false]);
  });
});

describe('stacked modules', () => {
  it('stands a screen above the board it covers, and leaves neighbours alone', () => {
    const lifts = liftsOf([part('oled', 'oled', 80, 0), part('esp', 'esp32-devkit', 0, 0), part('bme', 'bme280', 900, 0)]);
    expect([lifts.get('esp'), lifts.get('bme')]).toEqual([0, 0]);
    expect(lifts.get('oled')).toBeGreaterThan(5);
  });
});
