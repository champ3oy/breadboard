import { type Edge, edgeLine, insideEdge, segmentDistance } from './edge.ts';
import type { Box, Point } from './geometry.ts';
import { MM } from './types.ts';

/**
 * Copper that fills the empty parts of the board and joins every ground pad. Worked out on a grid that holds, at each
 * point, how much room there is to the nearest thing it must stay away from; its edge is where that reaches zero.
 */
type Layer = 'top' | 'bottom';
type Thing = { a: Point; b: Point; r: number; layer: Layer | 'both'; own: boolean; pad: boolean };
export type Spoke = { layer: Layer; a: Point; b: Point };
export type Fill = {
  /** Closed lines, the largest first: outer edges are to be filled, and the ones marked as holes cut out again. */
  loops: Record<Layer, { points: Point[]; hole: boolean }[]>;
  spokes: Spoke[];
  /** Which piece of the fill a spot is in, counted across both layers. */
  pieceAt: (layer: Layer, p: Point) => number | undefined;
  /** For each thing, the pieces that touch it. */
  joins: Map<number, number[]>;
};
export const SPOKE_R = 0.2 * MM;
const HALF_NECK = 0.12 * MM;

const edges = new WeakMap<Edge, { step: number; room: Float32Array }>();

export function pour(o: Edge, things: Thing[], keep: Box[], gap: number): Fill {
  const step = Math.max(0.25 * MM, Math.sqrt((o.w * o.h) / 160000));
  const x0 = o.x - 2 * step, y0 = o.y - 2 * step, w = Math.ceil(o.w / step) + 5, h = Math.ceil(o.h / step) + 5;
  let edge = edges.get(o);
  if (!edge) {
    const line = edgeLine(o), room = new Float32Array(w * h).fill(-1);
    for (let n = 0; n < w * h; n++) {
      const p = { x: x0 + (n % w) * step, y: y0 + ((n / w) | 0) * step };
      let d = Infinity;
      for (let i = 1; i < line.length; i++) d = Math.min(d, segmentDistance(p, p, line[i - 1]!, line[i]!));
      room[n] = (insideEdge(o, p, 0) ? d : -d) - 0.5 * MM;
    }
    edges.set(o, (edge = { step, room }));
  }
  const loops: Fill['loops'] = { top: [], bottom: [] }, spokes: Spoke[] = [], joins = new Map<number, number[]>();
  const pieces: Record<Layer, Int32Array> = { top: new Int32Array(w * h).fill(-1), bottom: new Int32Array(w * h).fill(-1) };
  const node = (p: Point) => { const x = Math.round((p.x - x0) / step), y = Math.round((p.y - y0) / step); return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x; };
  let count = 0;

  for (const layer of ['top', 'bottom'] as const) {
    const room = edge.room.slice(), here = things.map((t, i) => ({ ...t, i })).filter((t) => t.layer === 'both' || t.layer === layer);
    const stamp = (a: Point, b: Point, away: number) => {
      const reach = away + 1.5 * step;
      const l = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach - x0) / step)), r = Math.min(w - 1, Math.ceil((Math.max(a.x, b.x) + reach - x0) / step));
      const t = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach - y0) / step)), d = Math.min(h - 1, Math.ceil((Math.max(a.y, b.y) + reach - y0) / step));
      for (let y = t; y <= d; y++) for (let x = l; x <= r; x++) { const p = { x: x0 + x * step, y: y0 + y * step }, n = y * w + x; room[n] = Math.min(room[n]!, segmentDistance(p, p, a, b) - away); }
    };
    // Its own pads get a gap too, bridged by spokes: solid copper would draw off the heat that melts the solder.
    for (const t of here) if (!t.own || t.pad) stamp(t.a, t.b, t.r + (t.own ? 0.3 * MM : gap));
    for (const k of keep) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x0 + x * step, py = y0 + y * step, inside = Math.min(px - k.x, k.x + k.w - px, py - k.y, k.y + k.h - py);
      if (inside > -step * 1.5) room[y * w + x] = Math.min(room[y * w + x]!, -inside);
    }

    const label = pieces[layer], first = count;
    for (let n = 0; n < w * h; n++) {
      if (label[n] !== -1 || room[n]! < HALF_NECK) continue;
      const stack = [n];
      label[n] = count;
      while (stack.length) {
        const m = stack.pop()!;
        for (const q of [m - 1, m + 1, m - w, m + w]) if (q >= 0 && q < w * h && label[q] === -1 && room[q]! >= HALF_NECK) { label[q] = count; stack.push(q); }
      }
      count++;
    }
    const used = new Set<number>(), join = (i: number, piece: number) => { used.add(piece); joins.set(i, [...new Set([...(joins.get(i) ?? []), piece])]); };
    for (const t of here) {
      if (!t.own) continue;
      if (!t.pad) {
        const steps = Math.max(1, Math.ceil(Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y) / step));
        for (let k = 0; k <= steps; k++) { const n = node({ x: t.a.x + ((t.b.x - t.a.x) * k) / steps, y: t.a.y + ((t.b.y - t.a.y) * k) / steps }); if (n >= 0 && label[n]! >= first) join(t.i, label[n]!); }
        continue;
      }
      const reach = t.r + 0.3 * MM + SPOKE_R + step, along = Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y), m = { x: (t.a.x + t.b.x) / 2, y: (t.a.y + t.b.y) / 2 };
      const u = along > 0.01 ? { x: (t.b.x - t.a.x) / along, y: (t.b.y - t.a.y) / along } : { x: 1, y: 0 };
      for (const [d, far] of [[u, along / 2 + reach], [{ x: -u.x, y: -u.y }, along / 2 + reach], [{ x: -u.y, y: u.x }, reach], [{ x: u.y, y: -u.x }, reach]] as const) {
        const end = { x: m.x + d.x * far, y: m.y + d.y * far }, n = node(end);
        if (n < 0 || label[n]! < first || room[n]! < SPOKE_R) continue;
        if (here.some((q) => !q.own && segmentDistance(m, end, q.a, q.b) < q.r + SPOKE_R + gap * 0.66)) continue;
        spokes.push({ layer, a: m, b: end });
        join(t.i, label[n]!);
      }
    }
    // Copper that reaches no ground pad would only float, so it goes.
    const kept = new Uint8Array(w * h);
    for (let n = 0; n < w * h; n++) {
      if (label[n]! >= 0 && !used.has(label[n]!)) label[n] = -1;
      if (label[n]! < 0) continue;
      const x = n % w, y = (n / w) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) kept[n + dy * w + dx] = 1;
    }
    for (let n = 0; n < w * h; n++) if (!kept[n]) room[n] = Math.min(room[n]!, -0.05 * step);
    loops[layer] = trace(room, w, h).map((l) => l.map((p) => ({ x: x0 + p.x * step, y: y0 + p.y * step }))).map((l) => thin(l, 0.02 * MM)).filter((l) => l.length > 3)
      .map((points) => ({ points, area: area(points) })).sort((a, b) => Math.abs(b.area) - Math.abs(a.area)).map(({ points, area: s }) => ({ points, hole: s < 0 }));
  }
  return { loops, spokes, joins, pieceAt: (layer, p) => { const n = node(p), piece = n < 0 ? -1 : pieces[layer][n]!; return piece < 0 ? undefined : piece; } };
}

const area = (l: Point[]) => l.slice(1).reduce((s, b, i) => s + (l[i]!.x * b.y - b.x * l[i]!.y) / 2, 0);

/** The lines where a grid of values crosses zero, with the positive side always on the same hand. */
function trace(v: Float32Array, w: number, h: number): Point[][] {
  const next = new Map<number, number>();
  // An edge of the grid is named by the point it starts from, and whether it goes right or down.
  const spot = (e: number): Point => {
    const n = e >> 1, x = n % w, y = (n / w) | 0, a = v[n]!, b = v[e & 1 ? n + w : n + 1]!, t = a / (a - b);
    return e & 1 ? { x, y: y + t } : { x: x + t, y };
  };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const n = y * w + x, a = v[n]! > 0, b = v[n + 1]! > 0, c = v[n + w + 1]! > 0, d = v[n + w]! > 0, kind = Number(a) | (Number(b) << 1) | (Number(c) << 2) | (Number(d) << 3);
    if (kind === 0 || kind === 15) continue;
    const T = n * 2, R = (n + 1) * 2 + 1, B = (n + w) * 2, L = n * 2 + 1;
    const mid = v[n]! + v[n + 1]! + v[n + w]! + v[n + w + 1]! > 0;
    const ways: Record<number, number[]> = { 1: [T, L], 2: [R, T], 3: [R, L], 4: [B, R], 5: mid ? [T, R, B, L] : [T, L, B, R], 6: [B, T], 7: [B, L], 8: [L, B], 9: [T, B], 10: mid ? [L, T, R, B] : [R, T, L, B], 11: [R, B], 12: [L, R], 13: [T, R], 14: [L, T] };
    const way = ways[kind]!;
    for (let i = 0; i < way.length; i += 2) next.set(way[i]!, way[i + 1]!);
  }
  const loops: Point[][] = [];
  while (next.size) {
    const start = next.keys().next().value!, loop: Point[] = [];
    let e: number | undefined = start;
    while (e !== undefined && next.has(e)) { loop.push(spot(e)); const to: number = next.get(e)!; next.delete(e); e = to; }
    if (loop.length > 2) loops.push([...loop, loop[0]!]);
  }
  return loops;
}

/** The same line with fewer points, never further off than `off`. */
function thin(l: Point[], off: number): Point[] {
  const keep = new Uint8Array(l.length), half = l.length >> 1;
  keep[0] = keep[half] = keep[l.length - 1] = 1;
  const stack: [number, number][] = [[0, half], [half, l.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let far = off, at = -1;
    for (let k = i + 1; k < j; k++) { const d = segmentDistance(l[k]!, l[k]!, l[i]!, l[j]!); if (d > far) { far = d; at = k; } }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return l.filter((_, i) => keep[i]);
}
