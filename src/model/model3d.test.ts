import Module, { type ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { isClosed } from './case';
import { blankCircuit } from './circuits';
import { editCircuit } from './edit';
import { EXAMPLES } from './examples';
import { buildModel, type Model, parseModel, type Piece, readModel, type Step } from './model3d';
import { blankPcb, syncPcb } from './pcb';

let engine: ManifoldToplevel;
beforeAll(async () => { engine = await Module(); engine.setup(); });
const model = (pieces: unknown[], things: unknown[] = []): Model => readModel({ pieces, things });
const one = (steps: unknown[], more: Partial<Piece> = {}) => buildModel(engine, model([{ id: 'p', steps, ...more }])).pieces[0]!;

describe('3D models', () => {
  const shapes: [string, Partial<Step>, [number, number, number]][] = [
    ['box', { kind: 'box', size: [20, 10, 5] }, [20, 10, 5]], ['round box', { kind: 'box', size: [20, 10, 5], round: 3 }, [20, 10, 5]], ['soft box', { kind: 'box', size: [20, 12, 8], soft: 2, round: 4 }, [20, 12, 8]],
    ['cylinder', { kind: 'cylinder', d: 10, h: 7 }, [10, 10, 7]], ['cone', { kind: 'cylinder', d: 10, d2: 0, h: 7 }, [10, 10, 7]], ['ball', { kind: 'ball', d: 12 }, [12, 12, 12]],
    ['outline with a hole', { kind: 'outline', h: 3, outlines: [[[0, 0], [20, 0], [20, 10], [0, 10]], [[5, 3], [15, 3], [15, 7], [5, 7]]] }, [20, 10, 3]], ['lathe', { kind: 'lathe', outlines: [[[4, 0], [10, 0], [10, 3], [4, 3]]] }, [20, 20, 3]],
    ['bar', { kind: 'bar', d: 4, points: [[0, 0, 0], [20, 0, 0], [20, 0, 10]] }, [24, 4, 14]], ['gear', { kind: 'gear', teeth: 20, module: 1, h: 5 }, [22, 22, 5]], ['text', { kind: 'text', text: 'L', d: 10, h: 2, line: 1 }, [8, 11, 2]],
    ['hull', { kind: 'hull', of: [{ kind: 'cylinder', d: 6, h: 2 }, { kind: 'cylinder', d: 6, h: 2, at: [20, 0, 0] }] }, [26, 6, 2]],
  ];
  it.each(shapes)('makes a %s', (_, step, size) => {
    const p = one([step]);
    p.size.forEach((v, i) => expect(Math.abs(v - size[i]!)).toBeLessThan(0.6 + (step.kind === 'text' ? 2 : 0)));
    expect(isClosed(p.solid) && isClosed(p.flat)).toBe(true);
  });
  it('adds, cuts, repeats, goes around and mirrors', () => {
    const plate = { kind: 'box', size: [60, 40, 3] }, full = one([plate]).cm3;
    expect(full).toBeCloseTo(7.2);
    const hole = Math.PI * 1.7 ** 2 * 3 / 1000;
    const cut = (more: object) => one([{ kind: 'box', size: [600, 400, 3] }, { kind: 'screw_hole', h: 9, at: [100, 50, 5], ...more }]).cm3 - 720;
    expect(cut({ mirror: 'both' })).toBeCloseTo(-4 * hole, 0);
    expect(one([{ ...plate, do: 'add' }, { kind: 'cylinder', d: 10, h: 10, do: 'keep' }]).size).toEqual([10, 10, 3]);
    expect(one([{ kind: 'box', size: [40, 4, 4] }, { kind: 'cylinder', d: 5, h: 4, at: [20, 0, 0], around: 4 }, { kind: 'box', size: [4, 40, 4] }]).size).toEqual([45, 45, 4]);
    expect(one([{ kind: 'box', size: [30, 4, 4] }, { kind: 'cylinder', d: 3, h: 9, repeat: { count: [3, 1, 1], step: [10, 0, 0] } }]).size[2]).toBe(9);
  });
  it('counts copies, and says what overlaps, falls apart or has nothing to stand on', () => {
    const cube = { kind: 'box', size: [10, 10, 10] }, made = buildModel(engine, model([{ id: 'a', steps: [cube], copies: [{ at: [30, 0, 0] }, { at: [-30, 0, 0], mirror: true }] }, { id: 'b', at: [5, 0, 0], steps: [cube] }, { id: 'c', at: [0, 90, 0], steps: [cube, { ...cube, at: [20, 0, 0] }] }, { id: 'd', at: [0, 200, 0], steps: [{ kind: 'ball', d: 20 }] }]));
    expect(made.pieces[0]).toMatchObject({ count: 3, mirrored: 1 });
    expect(made.notes.join(' ')).toMatch(/a and b are in the same place.*c is 2 separate lumps|c is 2 separate lumps.*a and b are in the same place/);
    expect(made.notes.join(' ')).toContain('d has almost nothing to stand on');
    expect(made.box.max[1]).toBeGreaterThan(200);
  });
  it('holds the PCB and the parts on wires, and lists what’s missing', () => {
    const c = editCircuit(EXAMPLES.weather(), [{ op: 'add_part', id: 'neck', type: 'servo' }, { op: 'add_part', id: 'eye', type: 'hc-sr04', options: { package: 'wires' } }]), pcb = syncPcb(blankPcb('c'), c);
    const made = buildModel(engine, model([], [{ id: 'board', pcb: true }, { id: 'servo', part: 'neck', at: [0, 200, 0] }, { id: 's', stock: 'standoff', length: 20, copies: [{ at: [9, 200, 0] }] }]), pcb, c);
    expect(made.things).toHaveLength(3);
    expect(made.missing.map((m) => m.id)).toEqual(['eye']);
    expect(made.notes).toEqual([]);
    expect(buildModel(engine, model([], [{ id: 'x', part: 'gone' }]), pcb, blankCircuit()).notes[0]).toContain('isn’t in the circuit');
  });
  it('draws every part of the catalogue', () => {
    for (const type of ['servo', 'hc-sr04', 'aa', 'psu-5v', 'dc-motor', 'esp32-devkit', 'esp32c3-supermini', 'oled', 'led', 'button']) {
      const c = editCircuit(blankCircuit(), [{ op: 'add_part', id: 'x', type }]);
      expect(buildModel(engine, model([], [{ id: 'x', part: 'x' }]), undefined, c).things[0]!.looks.length, type).toBeGreaterThan(0);
    }
  });
  it('explains what’s wrong', () => {
    const bad = (steps: unknown[]) => () => model([{ id: 'p', name: 'Arm', steps }]);
    expect(bad([{ kind: 'blob' }])).toThrow('has to be one of');
    expect(bad([{ kind: 'box', size: [1, 2] }])).toThrow('needs three numbers');
    expect(bad([{ kind: 'box', size: [1, 2, 3], repeat: { count: [100, 100, 1], step: [1, 1, 1] } }])).toThrow('more than 400');
    expect(() => model([{ id: 'a', steps: [] }, { id: 'a', steps: [] }])).toThrow('Two things have the id');
    expect(() => parseModel('[]')).toThrow('isn’t a 3D model');
    expect(buildModel(engine, model([{ id: 'p', steps: [{ kind: 'box', size: [5, 5, 5] }, { kind: 'box', size: [9, 9, 9], do: 'cut', at: [0, 0, -1] }] }])).notes[0]).toContain('Nothing is left');
  });
});
