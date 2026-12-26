import { describe, expect, it } from 'vitest';
import { parseCircuit, rewire, withParts } from './circuits';
import { bendAt, routeWires, settleBends } from './route';
import type { Circuit } from './types';

const base: Circuit = {
  parts: [{ id: 'e', type: 'esp32-devkit', x: 0, y: 0, rot: 0 }, { id: 'o', type: 'oled', x: 500, y: 0, rot: 0 }],
  wires: [{ id: 'w', from: { part: 'e', pin: '21' }, to: { part: 'o', pin: 'SDA' }, color: 'blue' }, { id: 'v', from: { part: 'e', pin: '3V3' }, to: { part: 'o', pin: 'VCC' }, color: 'red' }],
};
const bent = (...via: { x: number; y: number }[]): Circuit => ({ ...base, wires: base.wires.map((w) => (w.id === 'w' ? { ...w, via } : w)) });
const passes = (points: { x: number; y: number }[], p: { x: number; y: number }) => points.some((a, i) => {
  const b = points[i + 1];
  return b && Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
});

describe('moving wires', () => {
  it('goes through its bends in order, even outside the parts', () => {
    const via = [{ x: 300, y: 700 }, { x: 420, y: -400 }];
    const { points } = routeWires(bent(...via)).get('w')!;
    for (const p of via) expect(passes(points, p)).toBe(true);
    expect(bendAt(points, via, { x: 301, y: 702 })).toEqual({ index: 0, fresh: false });
    expect(bendAt(points, via, points[0]!)).toEqual({ index: 0, fresh: true });
    expect(bendAt(points, via, points.at(-1)!)).toEqual({ index: 2, fresh: true });
  });
  it('takes a small pull without looping back over itself', () => {
    const { points } = routeWires(base).get('w')!, mid = points[Math.floor(points.length / 2)]!;
    for (const [dx, dy] of [[30, 0], [-30, 0], [0, 30], [0, -30], [40, 40], [-40, 40]] as const) {
      const via = { x: Math.round((mid.x + dx) / 10) * 10, y: Math.round((mid.y + dy) / 10) * 10 }, p = routeWires(bent(via)).get('w')!.points;
      const spots = p.slice(1).flatMap((b, i) => { const a = p[i]!, n = Math.round((Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / 5); return Array.from({ length: n }, (_, k) => `${Math.round(a.x + ((b.x - a.x) * k) / n)},${Math.round(a.y + ((b.y - a.y) * k) / n)}`); });
      expect(new Set(spots).size).toBe(spots.length);
    }
  });
  it('leaves the other wires where they are', () => {
    const before = routeWires(base), after = routeWires(bent({ x: 300, y: 700 }), before);
    expect(after.get('v')).toBe(before.get('v'));
  });
  it('drops a bend the wire passes through anyway, and keeps one it needs', () => {
    const plain = routeWires(base), p = plain.get('w')!.points, mid = p.slice(1, -1).find((q) => q.x % 10 === 0 && q.y % 10 === 0)!;
    expect(settleBends(bent(mid), 'w', plain).wires[0]!.via).toBeUndefined();
    const far = bent({ x: 300, y: 700 });
    expect(settleBends(far, 'w', routeWires(far)).wires[0]!.via).toEqual([{ x: 300, y: 700 }]);
  });
  it('moves an end to another pin, and refuses a wire that is already there', () => {
    expect(rewire(base, 'w', 'from', { part: 'e', pin: '22' }).wires[0]).toMatchObject({ from: { pin: '22' }, to: { pin: 'SDA' }, color: 'blue' });
    expect(rewire(base, 'v', 'to', { part: 'o', pin: 'SDA' }).wires).toHaveLength(2);
    expect(rewire(base, 'w', 'from', { part: 'o', pin: 'SDA' })).toBe(base);
    expect(rewire({ ...base, wires: [...base.wires, { ...base.wires[0]!, id: 'x', from: { part: 'e', pin: '22' } }] }, 'x', 'from', { part: 'e', pin: '21' }).wires[2]!.from.pin).toBe('22');
  });
  it('keeps its shape when both ends move, and in the file', () => {
    const c = bent({ x: 300, y: 700 });
    expect(withParts(c, c.parts.map((p) => ({ ...p, x: p.x + 40 }))).wires[0]!.via).toEqual([{ x: 340, y: 700 }]);
    expect(withParts(c, c.parts.map((p) => (p.id === 'e' ? { ...p, x: 40 } : p))).wires[0]!.via).toEqual([{ x: 300, y: 700 }]);
    expect(parseCircuit(JSON.stringify(c)).wires[0]!.via).toEqual([{ x: 300, y: 700 }]);
  });
});
