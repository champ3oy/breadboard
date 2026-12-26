import { describe, expect, it } from 'vitest';
import { autoroute } from './autoroute';
import { circleAround, edgeLine, insideEdge, polygon, resizeEdge, shapeProblem } from './edge';
import { editPcb } from './edit';
import { EXAMPLES } from './examples';
import { fabricationFiles } from './gerber';
import { blankPcb, EDGE, HOLE, mountingHoles, type Pcb, parsePcb, readBoard, setShape, syncPcb, TRACK_R } from './pcb';
import { type Circuit, MM } from './types';

const errors = (p: Pcb, c: Circuit) => readBoard(p, c).issues.filter((i) => i.severity === 'error').map((i) => i.id);
const mm = (...pairs: [number, number][]) => pairs.map(([x, y]) => ({ x: x * MM, y: y * MM }));
const L = mm([0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60]);

describe('board shapes', () => {
  for (const [name, make] of Object.entries(EXAMPLES)) for (const shape of ['round', 'hexagon'] as const) it(`${name}, ${shape}: everything fits and routes`, () => {
    const c = make(), cut = setShape(syncPcb(blankPcb('c'), c), c, shape), { pcb, left } = autoroute(cut, c);
    expect(left).toBe(0);
    expect(errors(pcb, c)).toEqual([]);
    expect(mountingHoles(pcb)).toHaveLength(4);
    expect(mountingHoles(pcb).every((h) => insideEdge(pcb.outline, h, HOLE.r + MM))).toBe(true);
    expect(parsePcb(JSON.stringify(pcb))).toEqual(pcb);
    expect(setShape(pcb, c, 'rectangle').outline.points).toBeUndefined();
  }, 20000);

  it('makes a round board for a round part, a border wider than it', () => {
    const c: Circuit = { parts: [{ id: 'b', type: 'waveshare-s3-amoled-175', x: 0, y: 0, rot: 0 }], wires: [] };
    const p = setShape(syncPcb(blankPcb('c'), c), c, 'round');
    expect(p.outline.w / MM).toBeCloseTo(63, 5);
    expect(errors(p, c)).toEqual([]);
  });

  it('turns a circle into corners that round back to the same circle', () => {
    const c = EXAMPLES[Object.keys(EXAMPLES)[0] as keyof typeof EXAMPLES](), round = setShape(syncPcb(blankPcb('c'), c), c, 'round'), own = setShape(round, c, 'custom');
    const r = round.outline.w / 2, m = { x: round.outline.x + r, y: round.outline.y + r };
    for (const p of edgeLine(own.outline)) expect(Math.hypot(p.x - m.x, p.y - m.y)).toBeCloseTo(r, 3);
  });

  it('knows an inside corner: a track can’t cut across it', () => {
    const o = polygon('custom', L, 0), [a, b] = mm([19, 40], [40, 19]) as [{ x: number; y: number }, { x: number; y: number }];
    expect([insideEdge(o, a, 1), insideEdge(o, b, 1), insideEdge(o, a, 1, b)]).toEqual([true, true, false]);
    expect(insideEdge(o, mm([40, 40])[0]!, 0)).toBe(false);
  });

  it('routes around an inside corner', () => {
    const c: Circuit = { parts: [{ id: 'a', type: 'resistor', x: 0, y: 0, rot: 0 }, { id: 'b', type: 'resistor', x: 0, y: 0, rot: 0 }], wires: [{ id: 'w', from: { part: 'a', pin: '2' }, to: { part: 'b', pin: '2' }, color: 'red' }] };
    const start: Pcb = { ...blankPcb('c'), holes: false, outline: polygon('custom', L), parts: [{ id: 'a', x: 40 * MM, y: 10 * MM, rot: 0 }, { id: 'b', x: 5 * MM, y: 50 * MM, rot: 0 }] };
    const { pcb, left } = autoroute(start, c);
    expect([left, errors(pcb, c)]).toEqual([0, []]);
    for (const t of pcb.tracks) t.points.slice(1).forEach((q, i) => expect(insideEdge(pcb.outline, t.points[i]!, TRACK_R + EDGE, q)).toBe(true));
  });

  it('resizes to the size asked for, and refuses shapes that can’t be cut', () => {
    const o = resizeEdge(polygon('custom', L), 80 * MM, 45 * MM);
    expect([o.w / MM, o.h / MM].map((v) => Math.round(v * 100) / 100)).toEqual([80, 45]);
    expect(shapeProblem(L)).toBeNull();
    expect(shapeProblem(mm([0, 0], [40, 40], [40, 0], [0, 40]))).toMatch(/crosses/);
    expect(shapeProblem(mm([0, 0], [5, 0], [5, 5]))).toMatch(/10 to 400/);
    expect(circleAround(mm([0, 0], [10, 0], [5, 1], [10, 10], [0, 10])).r / MM).toBeCloseTo(Math.SQRT2 * 5, 5);
  });

  it('lets an AI draw one, and sends its real edge to the factory', () => {
    const c: Circuit = { parts: [], wires: [] }, { pcb } = editPcb(blankPcb('c'), c, [{ op: 'set_shape', shape: 'custom', corners: L.map((p) => ({ x: p.x / MM, y: p.y / MM })), corner_radius: 0 }]);
    expect([pcb.outline.w / MM, pcb.outline.h / MM]).toEqual([60, 60]);
    const cuts = fabricationFiles(pcb, c, 'x').find((f) => f.name.includes('Edge_Cuts'))!.text;
    expect(cuts.match(/D0[12]\*/g)).toHaveLength(7);
    expect(cuts).toContain('X20000000Y40000000D01*');
    expect(() => editPcb(pcb, c, [{ op: 'set_shape', shape: 'round', corners: [] }])).toThrow(/custom/);
  });
});
