import Module, { type ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { carried, dancing, jointOf, moved, settled } from './joints';
import { buildModel, readModel, type XYZ } from './model3d';
import { TEMPLATES } from './templates';

let engine: ManifoldToplevel;
beforeAll(async () => { engine = await Module(); engine.setup(); });
const near = (a: XYZ, b: XYZ) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 5));
const box = (id: string, at: XYZ) => ({ id, at, steps: [{ kind: 'box', size: [10, 10, 10] }] });

describe('joints', () => {
  it('turns what it carries, along with the joints that sit on it', () => {
    const { joints } = readModel({ pieces: [box('a', [0, 0, 0]), box('b', [20, 0, 0])], things: [], joints: [{ id: 'hip', at: [0, 0, 0], axis: [0, 0, 1], min: -90, max: 90, moves: ['a'] }, { id: 'knee', on: 'hip', at: [10, 0, 0], axis: [0, 0, 2], min: -90, max: 90, moves: ['b'] }] });
    const at = carried(joints, { hip: 90, knee: 90 });
    near(moved(at.get('hip')!, [10, 0, 5]), [0, 10, 5]);
    near(moved(at.get('knee')!, [20, 0, 0]), [-10, 10, 0]);
    near(settled([-5.5, 0, 0], { at: [1, 2, 3], turn: [0, 90, 0] }), [1, 2, 8.5]);
    for (let t = 0; t < 9; t += 0.3) for (const v of Object.values(dancing(joints, t))) expect(Math.abs(v)).toBeLessThanOrEqual(90);
  });
  it('can carry one copy, and says what it can’t be', () => {
    const base = { pieces: [{ ...box('leg', [0, 0, 0]), copies: [{ at: [30, 0, 0] }] }], things: [] }, j = { id: 'j', at: [0, 0, 0], axis: [0, 0, 1], min: -10, max: 10, moves: ['leg:2', 'leg:3', 'gone'] };
    const { joints } = readModel({ ...base, joints: [j] });
    expect(joints[0]!.moves).toEqual(['leg:2']);
    expect(jointOf(joints, 'leg', 0)).toBeUndefined();
    expect(jointOf(joints, 'leg', 1)?.id).toBe('j');
    expect(readModel(base).joints).toEqual([]);
    expect(() => readModel({ ...base, joints: [{ ...j, axis: [0, 0, 0] }] })).toThrow('point somewhere');
    expect(() => readModel({ ...base, joints: [{ ...j, min: 5 }] })).toThrow('0 is how it’s drawn');
    expect(() => readModel({ ...base, joints: [{ ...j, on: 'k' }, { ...j, id: 'k', on: 'j' }] })).toThrow('sits on it');
  });
  it('says what gets hit on the way', () => {
    const m = readModel({ pieces: [box('arm', [20, 0, 0]), box('wall', [0, 20, 0])], things: [], joints: [{ id: 'swing', at: [0, 0, 0], axis: [0, 0, 1], min: -90, max: 90, moves: ['arm'] }] });
    expect(buildModel(engine, m).notes).toEqual(['arm hits wall when “swing” is at 90°.']);
  });
  it.each(TEMPLATES)('$label fits together, and can move all the way', ({ make }) => {
    const made = buildModel(engine, readModel(make()));
    expect(made.notes).toEqual([]);
    expect(made.box.min[2]).toBeGreaterThan(-0.05);
    for (const p of made.pieces) expect(Math.max(...p.size)).toBeLessThan(180);
  });
});
