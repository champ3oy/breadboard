import type { Box, Point } from './geometry.ts';
import { MM } from './types.ts';

/**
 * The board's edge. The box is always the size of what's cut out. A plain one is a rectangle; `round` is a circle; the
 * others follow `points`, whose corners are rounded by `r`.
 */
export type Shape = 'round' | 'hexagon' | 'custom';
export type Edge = Box & { r?: number; shape?: Shape; points?: Point[] };

export const CORNER = 3 * MM, SMALLEST = 10 * MM, LARGEST = 400 * MM, MOST_CORNERS = 60;
const STEPS = 10;

const nearest = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
/** How far apart two straight lines are at their closest. */
export function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(nearest(a, c, d), nearest(b, c, d), nearest(c, a, b), nearest(d, a, b));
}

export const cornerOf = (o: Edge) => (o.shape ? o.r ?? CORNER : Math.min(o.r ?? CORNER, o.w / 2, o.h / 2));
const boxOf = (points: Point[]): Box => {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** A closed line through the points, each corner rounded as far as its sides have room for. */
function rounded(points: Point[], r: number): Point[] {
  const line = points.flatMap((p, i) => {
    const a = points[(i + points.length - 1) % points.length]!, b = points[(i + 1) % points.length]!;
    const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const u = { x: (a.x - p.x) / la, y: (a.y - p.y) / la }, v = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const half = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) / 2;
    const cut = Math.min(r / Math.tan(half), la / 2, lb / 2);
    if (!(cut > 0.01) || half < 0.01 || half > Math.PI / 2 - 0.01) return [p];
    const reach = cut / Math.cos(half), radius = cut * Math.tan(half), m = Math.hypot(u.x + v.x, u.y + v.y);
    const c = { x: p.x + ((u.x + v.x) / m) * reach, y: p.y + ((u.y + v.y) / m) * reach };
    const from = Math.atan2(p.y + u.y * cut - c.y, p.x + u.x * cut - c.x);
    let turn = Math.atan2(p.y + v.y * cut - c.y, p.x + v.x * cut - c.x) - from;
    if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
    return Array.from({ length: STEPS + 1 }, (_, k) => ({ x: c.x + radius * Math.cos(from + (turn * k) / STEPS), y: c.y + radius * Math.sin(from + (turn * k) / STEPS) }));
  });
  return [...line, line[0]!];
}

const drawn = new WeakMap<Edge, Point[]>();
/** The board's edge as a closed line. */
export function edgeLine(o: Edge): Point[] {
  let line = drawn.get(o);
  if (!line) {
    if (o.shape === 'round') {
      const r = o.w / 2, N = 128;
      line = Array.from({ length: N + 1 }, (_, i) => { const a = ((i % N) / N) * 2 * Math.PI; return { x: o.x + r + r * Math.cos(a), y: o.y + r + r * Math.sin(a) }; });
    } else line = rounded(cornersOf(o), cornerOf(o));
    drawn.set(o, line);
  }
  return line;
}
/** The corners before rounding. A circle's are those of the octagon around it, which rounds back to the same circle. */
export function cornersOf(o: Edge): Point[] {
  if (o.points) return o.points;
  if (o.shape !== 'round') return [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }];
  const r = o.w / 2, far = r / Math.cos(Math.PI / 8);
  return Array.from({ length: 8 }, (_, i) => { const a = ((i + 0.5) * Math.PI) / 4; return { x: o.x + r + far * Math.cos(a), y: o.y + r + far * Math.sin(a) }; });
}

export const circle = (c: Point, r: number): Edge => ({ shape: 'round', x: c.x - r, y: c.y - r, w: 2 * r, h: 2 * r });
export const polygon = (shape: 'hexagon' | 'custom', points: Point[], r = CORNER): Edge => ({ ...boxOf(rounded(points, r)), shape, points, r });
export const hexagon = (c: Point, reach: number): Point[] => Array.from({ length: 6 }, (_, i) => ({ x: c.x + reach * Math.cos((i * Math.PI) / 3), y: c.y + reach * Math.sin((i * Math.PI) / 3) }));

/** Whether a circle, or one drawn along from p to q, lies within the edge. */
export function insideEdge(o: Edge, p: Point, r: number, q: Point = p): boolean {
  if (o.points) {
    const line = edgeLine(o);
    let within = false;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!;
      if (segmentDistance(p, q, a, b) < r - 0.01) return false;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) within = !within;
    }
    return within;
  }
  if (p !== q && !insideEdge(o, q, r)) return false;
  if (o.shape === 'round') return Math.hypot(p.x - o.x - o.w / 2, p.y - o.y - o.w / 2) + r <= o.w / 2 + 0.01;
  const c = cornerOf(o), left = Math.min(p.x - o.x, o.x + o.w - p.x), top = Math.min(p.y - o.y, o.y + o.h - p.y); // To the nearest sides.
  return left >= r - 0.01 && top >= r - 0.01 && (left >= c || top >= c || Math.hypot(c - left, c - top) + r <= c + 0.01);
}

/** What's wrong with a shape someone drew, if anything. */
export function shapeProblem(points: Point[], r = CORNER): string | null {
  const n = points.length;
  if (n < 3 || n > MOST_CORNERS) return `A board needs 3 to ${MOST_CORNERS} corners.`;
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[(i + 1) % n]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) < MM) return 'Corners need at least 1 mm between them.';
    for (let j = i + 1; j < n; j++) {
      if ((j + 1) % n === i || j === i + 1) continue;
      if (segmentDistance(a, b, points[j]!, points[(j + 1) % n]!) < MM) return 'The edge crosses or touches itself.';
    }
  }
  const box = boxOf(rounded(points, r));
  return Math.min(box.w, box.h) < SMALLEST - 0.01 || Math.max(box.w, box.h) > LARGEST + 0.01 ? 'A board can be 10 to 400 mm on each side.' : null;
}

/** The same shape at another size. A circle stays one, and grows from its middle. */
export function resizeEdge(o: Edge, w: number, h: number): Edge {
  if (o.shape === 'round') { const d = w !== o.w ? w : h; return circle({ x: o.x + o.w / 2, y: o.y + o.w / 2 }, d / 2); }
  if (!o.points || !o.shape) return { ...o, w, h };
  let next = o;
  // Corners are rounded by the same amount at any size, so it takes a few goes to land on the size asked for.
  for (let i = 0; i < 8; i++) next = polygon(o.shape as 'custom', next.points!.map((p) => ({ x: o.x + ((p.x - next.x) * w) / next.w, y: o.y + ((p.y - next.y) * h) / next.h })), o.r);
  return next;
}

/** The smallest circle around some points. */
export function circleAround(points: Point[]): { c: Point; r: number } {
  type C = { c: Point; r: number };
  const holds = (k: C, p: Point) => Math.hypot(p.x - k.c.x, p.y - k.c.y) <= k.r + 1e-6;
  const two = (a: Point, b: Point): C => ({ c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, r: Math.hypot(a.x - b.x, a.y - b.y) / 2 });
  const three = (a: Point, b: Point, c: Point): C => {
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y, d = 2 * (bx * cy - by * cx);
    if (Math.abs(d) < 1e-9) return [two(a, b), two(a, c), two(b, c)].sort((p, q) => q.r - p.r)[0]!;
    const x = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, y = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
    return { c: { x: a.x + x, y: a.y + y }, r: Math.hypot(x, y) };
  };
  let k: C = { c: points[0]!, r: 0 };
  points.forEach((p, i) => {
    if (holds(k, p)) return;
    k = { c: p, r: 0 };
    points.slice(0, i).forEach((q, j) => {
      if (holds(k, q)) return;
      k = two(p, q);
      points.slice(0, j).forEach((s) => { if (!holds(k, s)) k = three(p, q, s); });
    });
  });
  return k;
}

/** Scales a shape, and moves it, to be the smallest that holds all the points with some space around them. */
export function fitShape(o: Edge, points: Point[], margin: number): Edge {
  const middle = circleAround(points).c, own = cornersOf(o), shape = o.shape === 'hexagon' ? 'hexagon' : 'custom';
  const at = (anchor: Point, s: number) => polygon(shape, own.map((p) => ({ x: middle.x + (p.x - anchor.x) * s, y: middle.y + (p.y - anchor.y) * s })), o.r);
  const fits = (e: Edge) => points.every((p) => insideEdge(e, p, margin));
  const N = shape === 'hexagon' ? 1 : 7; // An uneven shape may hold them best somewhere other than its middle.
  let best: Edge | undefined, size = 20;
  for (let i = 1; i <= N; i++) for (let j = 1; j <= N; j++) {
    const anchor = { x: o.x + (o.w * i) / (N + 1), y: o.y + (o.h * j) / (N + 1) };
    if (!insideEdge(o, anchor, 0) || !fits(at(anchor, size))) continue;
    let low = 0.05, high = size;
    for (let k = 0; k < 16; k++) { const mid = (low + high) / 2; if (fits(at(anchor, mid))) high = mid; else low = mid; }
    size = high;
    best = at(anchor, high);
  }
  return best && !shapeProblem(best.points!, best.r) ? best : o;
}
