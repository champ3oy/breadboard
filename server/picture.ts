import Module, { type ManifoldToplevel } from 'manifold-3d';
import { buildCase, type Built, type Case, type Solid } from '../src/model/case.ts';
import { buildModel, type Copy, type MadeModel, type Model } from '../src/model/model3d.ts';
import { type Angles, carried, type Joint, jointOf, type Mat, moved } from '../src/model/joints.ts';
import { PLASTIC } from '../src/model/design.ts';
import type { Pcb } from '../src/model/pcb.ts';
import type { Circuit } from '../src/model/types.ts';
import { pack } from './run.ts';

let engine: Promise<ManifoldToplevel> | undefined;
const load = () => (engine ??= Module().then((m) => { m.setup(); return m; }));
export const makeCase = async (c: Case, pcb: Pcb, circuit: Circuit): Promise<Built> => buildCase(await load(), c, pcb, circuit);
export const makeModel = async (m: Model, pcb?: Pcb, circuit?: Circuit): Promise<MadeModel> => buildModel(await load(), m, pcb, circuit);

type V3 = [number, number, number];
type Item = { solid: Solid; color: V3 };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rgb = (hex: string): V3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as V3;

/** Where it's seen from: x is right, y is to the back, z is up. */
const FROM = { front_corner: [-0.6, -1, 0.85], back_corner: [0.6, 1, 0.85], below_corner: [-0.6, -1, -0.85], top: [0, -0.0001, 1], bottom: [0, 0.0001, -1], front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0] } satisfies Record<string, V3>;
export type View = keyof typeof FROM | 'open';
export const VIEWS = ['open', ...(Object.keys(FROM) as View[])] as [View, ...View[]];

/** Draws solids without perspective: each pixel gets the nearest face, lit from the viewer's upper left, with dark lines where faces meet. */
function draw(items: Item[], from: V3, W: number, H: number): Uint8Array {
  const S = 2, w = W * S, h = H * S, out = unit(from), right = unit(cross([0, 0, 1], out)), up = cross(out, right), light = unit([out[0] - right[0] * 0.5 + up[0] * 0.7, out[1] - right[1] * 0.5 + up[1] * 0.7, out[2] - right[2] * 0.5 + up[2] * 0.7]);
  const flat = items.map(({ solid: { positions: p } }) => { const q = new Float32Array(p.length); for (let i = 0; i < p.length; i += 3) { const v: V3 = [p[i]!, p[i + 1]!, p[i + 2]!]; q[i] = dot(v, right); q[i + 1] = dot(v, up); q[i + 2] = dot(v, out); } return q; });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of flat) for (let i = 0; i < q.length; i += 3) { x0 = Math.min(x0, q[i]!); x1 = Math.max(x1, q[i]!); y0 = Math.min(y0, q[i + 1]!); y1 = Math.max(y1, q[i + 1]!); }
  const zoom = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.88, ox = w / 2 - ((x0 + x1) / 2) * zoom, oy = h / 2 + ((y0 + y1) / 2) * zoom;
  const deep = new Float32Array(w * h).fill(-Infinity), lit = new Float32Array(w * h), face = new Float32Array(w * h * 3), what = new Int16Array(w * h).fill(-1);
  items.forEach(({ solid: { triangles: t } }, n) => {
    const q = flat[n]!;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3] as const;
      const ax = q[a]! * zoom + ox, ay = oy - q[a + 1]! * zoom, bx = q[b]! * zoom + ox, by = oy - q[b + 1]! * zoom, cx = q[c]! * zoom + ox, cy = oy - q[c + 1]! * zoom, area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (area >= -1e-6) continue; // Faces away.
      const N = unit(cross([q[b]! - q[a]!, q[b + 1]! - q[a + 1]!, q[b + 2]! - q[a + 2]!], [q[c]! - q[a]!, q[c + 1]! - q[a + 1]!, q[c + 2]! - q[a + 2]!]));
      const shade = 0.42 + 0.6 * Math.max(0, N[0] * dot(light, right) + N[1] * dot(light, up) + N[2] * dot(light, out));
      const fromY = Math.max(0, Math.floor(Math.min(ay, by, cy))), toY = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))), fromX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), toX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      for (let y = fromY; y <= toY; y++) for (let x = fromX; x <= toX; x++) {
        const px = x + 0.5, py = y + 0.5, u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area, s = 1 - u - v;
        if (u < 0 || v < 0 || s < 0) continue;
        const z = u * q[a + 2]! + v * q[b + 2]! + s * q[c + 2]!, j = y * w + x;
        if (z > deep[j]!) { deep[j] = z; lit[j] = shade; what[j] = n; face.set(N, j * 3); }
      }
    }
  });
  const edge = (j: number, o: number) => what[j] !== what[o] || (what[j]! >= 0 && (Math.abs(deep[j]! - deep[o]!) > 0.35 || face[j * 3]! * face[o * 3]! + face[j * 3 + 1]! * face[o * 3 + 1]! + face[j * 3 + 2]! * face[o * 3 + 2]! < 0.8));
  const image = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = [0, 0, 0];
    for (let k = 0; k < S * S; k++) {
      const X = x * S + (k % S), Y = y * S + Math.floor(k / S), j = Y * w + X, line = (X + 1 < w && edge(j, j + 1)) || (Y + 1 < h && edge(j, j + w)), color = what[j]! < 0 ? [255, 255, 255] : items[what[j]!]!.color, m = (what[j]! < 0 ? 1 : lit[j]!) * (line ? 0.45 : 1);
      for (let i = 0; i < 3; i++) sum[i]! += Math.min(255, color[i]! * m);
    }
    for (let i = 0; i < 3; i++) image[(y * W + x) * 3 + i] = sum[i]! / (S * S);
  }
  return image;
}

const block = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({
  positions: new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]),
  triangles: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]),
});

/** One view, or four together: from the front corner, from the back corner, from straight above, and with the lid off. */
export function pictureOf(c: Case, built: Built, view?: View): Buffer {
  const color = rgb(c.design?.color ?? PLASTIC).map((v) => 30 + v * 0.88) as V3, [cx, cy] = built.guide.middle;
  const inside: Item[] = built.guide.parts.filter((p) => p.reaches > 0.1).map((p) => ({ solid: block(cx + p.x - p.width / 2, cy + p.y - p.height / 2, 0, cx + p.x + p.width / 2, cy + p.y + p.height / 2, p.reaches), color: [70, 110, 190] }));
  for (const e of built.extras) inside.push({ solid: e.solid, color: rgb(e.color).map((v) => 30 + v * 0.88) as V3 });
  const base = { solid: built.base, color }, lid = { solid: built.lid, color };
  const shot = (v: View, W: number, H: number) => draw(v === 'open' ? [base, ...inside] : [base, lid, ...inside], v === 'open' ? FROM.front_corner : FROM[v], W, H);
  return sheet(view ? [view] : ['front_corner', 'back_corner', 'top', 'open'], shot);
}
function sheet<T>(views: T[], shot: (v: T, W: number, H: number) => Uint8Array): Buffer {
  const across = views.length > 1 ? 2 : 1, W = across === 1 ? 900 : 520, H = across === 1 ? 700 : 420, tiles = views.map((v) => shot(v, W, H));
  const rows = Buffer.alloc((W * across * 3 + 1) * H * across);
  tiles.forEach((t, n) => { for (let y = 0; y < H; y++) rows.set(t.subarray(y * W * 3, (y + 1) * W * 3), (Math.floor(n / across) * H + y) * (W * across * 3 + 1) + 1 + (n % across) * W * 3); });
  return pack(W * across, H * across, 2, rows);
}

export type ModelView = keyof typeof FROM;
export const MODEL_VIEWS = Object.keys(FROM) as [ModelView, ...ModelView[]];
/** Where a copy stands: mirrored, turned about x, then y, then z, and moved. */
function stand({ positions, triangles }: Solid, { at = [0, 0, 0], turn = [0, 0, 0], mirror }: Copy): Solid {
  const [a, b, c] = turn.map((d) => (d * Math.PI) / 180) as V3, p = new Float32Array(positions.length), t = triangles.slice();
  for (let i = 0; i < p.length; i += 3) {
    let x = mirror ? -positions[i]! : positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    [x, z] = [x * Math.cos(b) + z * Math.sin(b), z * Math.cos(b) - x * Math.sin(b)];
    [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
    p[i] = x + at[0]; p[i + 1] = y + at[1]; p[i + 2] = z + at[2];
  }
  if (mirror) for (let i = 0; i < t.length; i += 3) { t[i] = triangles[i + 1]!; t[i + 1] = triangles[i]!; }
  return { positions: p, triangles: t };
}
const carry = (s: Solid, m?: Mat): Solid => { if (!m) return s; const p = new Float32Array(s.positions.length); for (let i = 0; i < p.length; i += 3) p.set(moved(m, [s.positions[i]!, s.positions[i + 1]!, s.positions[i + 2]!]), i); return { positions: p, triangles: s.triangles }; };
/** A model from four sides, or from one. With `only`, just those pieces and things. With a pose, its joints are turned to it. */
export function pictureOfModel(made: MadeModel, view?: ModelView, only?: string[], joints: Joint[] = [], pose?: Angles): Buffer | undefined {
  const loads = pose && carried(joints, pose), load = (id: string, n: number) => { const j = loads && jointOf(joints, id, n); return j && loads.get(j.id); };
  const shown = <T extends { id: string }>(list: T[]) => (only ? list.filter((x) => only.includes(x.id)) : list), tint = (hex: string) => rgb(hex).map((v) => 30 + v * 0.88) as V3;
  const items: Item[] = [...shown(made.pieces).flatMap((p) => p.places.map((c, n) => ({ solid: carry(stand(p.solid, c), load(p.id, n)), color: tint(p.color) }))), ...shown(made.things).flatMap((t) => t.places.flatMap((c, n) => t.looks.map((l) => ({ solid: carry(stand(l.solid, c), load(t.id, n)), color: tint(l.color) }))))];
  return items.length ? sheet<ModelView>(view ? [view] : ['front_corner', 'back_corner', 'right', 'below_corner'], (v, W, H) => draw(items, FROM[v], W, H)) : undefined;
}
