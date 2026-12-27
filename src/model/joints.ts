import type { XYZ } from './model3d.ts';

/**
 * Something that turns: a servo's horn, a hinge, a wheel. It carries pieces and things, and can sit on another joint, as a knee does on a hip.
 * Everything is placed as it is with all joints at 0°. `moves` has ids, or `id:2` for only the second of its copies, the first place being 1.
 */
export type Joint = { id: string; name?: string; at: XYZ; axis: XYZ; min: number; max: number; on?: string; moves: string[] };
export type Angles = Record<string, number>;
/** A 4 × 4 matrix, column by column, as both three.js and Manifold take it. */
export type Mat = number[] & { length: 16 };
export const SAME = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as Mat;

/** Turned about a line through `at`, by the right hand: thumb along the axis, fingers the way it turns. */
export function turned({ at, axis }: Pick<Joint, 'at' | 'axis'>, degrees: number): Mat {
  const l = Math.hypot(...axis) || 1, [x, y, z] = axis.map((v) => v / l) as XYZ, a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  const m = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1] as Mat;
  for (let i = 0; i < 3; i++) m[12 + i] = at[i]! - (m[i]! * at[0] + m[4 + i]! * at[1] + m[8 + i]! * at[2]);
  return m;
}
export const times = (a: Mat, b: Mat): Mat => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r]! * b[c]! + a[r + 4]! * b[c + 1]! + a[r + 8]! * b[c + 2]! + a[r + 12]! * b[c + 3]!; }) as Mat;
export const moved = (m: Mat, [x, y, z]: XYZ): XYZ => [0, 1, 2].map((i) => m[i]! * x + m[4 + i]! * y + m[8 + i]! * z + m[12 + i]!) as XYZ;

/** Where each joint's own load has gone to, with the joints it sits on turned too. */
export function carried(joints: Joint[], angles: Angles): Map<string, Mat> {
  const by = new Map(joints.map((j) => [j.id, j])), out = new Map<string, Mat>();
  const of = (j: Joint): Mat => { let m = out.get(j.id); if (!m) { const own = turned(j, angles[j.id] ?? 0), under = j.on ? by.get(j.on) : undefined; m = under ? times(of(under), own) : own; out.set(j.id, m); } return m; };
  joints.forEach(of);
  return out;
}
/** The joint that carries a place of a piece or thing. `n` counts from 0. */
export const jointOf = (joints: Joint[], id: string, n: number) => joints.find((j) => j.moves.includes(`${id}:${n + 1}`)) ?? joints.find((j) => j.moves.includes(id));
/** The joint, and those on it, and those on them. */
export function above(joints: Joint[], id: string): Set<string> {
  const all = new Set([id]);
  for (let before = 0; before < all.size;) { before = all.size; for (const j of joints) if (j.on && all.has(j.on)) all.add(j.id); }
  return all;
}
/** Where a point of something ends up once it's turned about x, then y, then z, and moved. As a direction, it isn't moved. */
export function settled([x, y, z]: XYZ, { at = [0, 0, 0], turn = [0, 0, 0] }: { at?: XYZ; turn?: XYZ }, direction = false): XYZ {
  const [a, b, c] = turn.map((d) => (d * Math.PI) / 180) as XYZ;
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), z * Math.cos(b) - x * Math.sin(b)];
  [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
  return [x, y, z].map((v, i) => Math.round((v + (direction ? 0 : at[i]!)) * 1000) / 1000 || 0) as XYZ;
}
/** All of them moving at once, each in its own time and never past its ends. `t` is in seconds. */
export const dancing = (joints: Joint[], t: number): Angles => Object.fromEntries(joints.map((j, i) => { const s = Math.sin(t * 1.7 + i * 0.8) * Math.min(1, t / 1.2); return [j.id, s > 0 ? s * j.max : -s * j.min]; }));
