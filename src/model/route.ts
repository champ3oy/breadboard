import { isBreadboard } from './breadboard.ts';
import { defOf } from './catalog.ts';
import { bodyBox, boundsOf, findPin, type Box, type Point, SNAP, pinAt } from './geometry.ts';
import { Heap } from './heap.ts';
import type { Circuit, Side } from './types.ts';

/** Wires run along a half-pitch grid, around the parts and beside each other. */
const CELL = SNAP;
const MARGIN = 10;
const TURN = 5, THROUGH_PART = 40, ALONG_WIRE = 14, CROSS_WIRE = 2, OVER_HOLE = 3;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const DIR_OF: Record<Side, number> = { right: 0, bottom: 1, left: 2, top: 3 };

export type Routes = Map<string, { key: string; points: Point[] }>;

const inside = (b: Box, p: Point) => p.x > b.x - 1 && p.x < b.x + b.w + 1 && p.y > b.y - 1 && p.y < b.y + b.h + 1;

/** The first grid point past the body, straight out from the pin. Wires leave a breadboard's holes upwards, so nothing is in the way. */
function exitOf(at: Point & { side: Side }, body?: Box): Point {
  const [dx, dy] = DIRS[DIR_OF[at.side]]!;
  const p = { x: Math.round(at.x / CELL) * CELL, y: Math.round(at.y / CELL) * CELL };
  do { p.x += dx * CELL; p.y += dy * CELL; } while (body && inside(body, p));
  return p;
}

/**
 * Finds a path for every wire. A wire keeps its previous path unless one of its ends moved or a part is now in the
 * way, so the rest of the drawing stays still while you work.
 */
export function routeWires(circuit: Circuit, previous: Routes = new Map()): Routes {
  const routes: Routes = new Map();
  const around = boundsOf(circuit.parts);
  if (!around) return routes;
  const bends = circuit.wires.flatMap((w) => w.via ?? []);
  const left = Math.min(around.x, ...bends.map((p) => p.x)), top = Math.min(around.y, ...bends.map((p) => p.y));
  const bounds = { x: left, y: top, w: Math.max(around.x + around.w, ...bends.map((p) => p.x)) - left, h: Math.max(around.y + around.h, ...bends.map((p) => p.y)) - top };
  const bodies = new Map(circuit.parts.filter((p) => !isBreadboard(p.type)).map((p) => [p.id, bodyBox(p)]));
  const jobs = circuit.wires.flatMap((wire) => {
    const a = findPin(circuit.parts, wire.from), b = findPin(circuit.parts, wire.to);
    if (!a || !b) return [];
    const start = exitOf(a.at, bodies.get(a.part.id)), end = exitOf(b.at, bodies.get(b.part.id));
    return [{ wire, a: a.at, b: b.at, start, end, key: [a.at.x, a.at.y, a.at.side, b.at.x, b.at.y, b.at.side, ...(wire.via ?? []).flatMap((p) => [p.x, p.y])].join(), length: Math.abs(start.x - end.x) + Math.abs(start.y - end.y) }];
  });

  const x0 = Math.floor(bounds.x / CELL) - MARGIN, y0 = Math.floor(bounds.y / CELL) - MARGIN;
  const w = Math.ceil(bounds.w / CELL) + 2 * MARGIN + 2, h = Math.ceil(bounds.h / CELL) + 2 * MARGIN + 2;
  const cell = (p: Point) => (Math.round(p.y / CELL) - y0) * w + (Math.round(p.x / CELL) - x0);
  const solid = new Uint8Array(w * h);
  for (const b of bodies.values()) {
    for (let y = Math.ceil((b.y - 1) / CELL); y * CELL < b.y + b.h + 1; y++) {
      for (let x = Math.ceil((b.x - 1) / CELL); x * CELL < b.x + b.w + 1; x++) solid[(y - y0) * w + x - x0] = 1;
    }
  }
  // Running between the holes of a breadboard keeps them in sight.
  const hole = new Uint8Array(w * h);
  for (const p of circuit.parts) if (isBreadboard(p.type)) for (const pin of defOf(p.type).pins) hole[cell(pinAt(p, pin))] = 1;
  // Bit 1: a wire runs across here. Bit 2: a wire runs up and down here.
  const used = new Uint8Array(w * h);
  const mark = (points: Point[]) => {
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1]!, q = points[i]!;
      const steps = Math.round(Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) / CELL);
      const bit = Math.abs(q.x - p.x) > Math.abs(q.y - p.y) ? 1 : 2;
      for (let s = 0; s <= steps; s++) {
        const c = cell({ x: p.x + ((q.x - p.x) * s) / (steps || 1), y: p.y + ((q.y - p.y) * s) / (steps || 1) });
        if (c >= 0 && c < used.length) used[c]! |= bit;
      }
    }
  };
  const blocked = (points: Point[]) => points.slice(2, -1).some((q, i) => {
    const p = points[i + 1]!;
    const seg = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) };
    return [...bodies.values()].some((b) => seg.x < b.x + b.w && seg.x + seg.w > b.x && seg.y < b.y + b.h && seg.y + seg.h > b.y);
  });

  const todo = jobs.filter((job) => {
    const old = previous.get(job.wire.id);
    if (!old || old.key !== job.key || blocked(old.points)) return true;
    routes.set(job.wire.id, old);
    mark(old.points);
    return false;
  });
  todo.sort((p, q) => p.length - q.length);

  // A state is a cell, the way it was entered, and how many stops are behind it. Finding the whole wire in one go
  // lets it reach a bend from the side that suits what comes after, so it doesn't loop.
  const size = w * h * 4, most = Math.max(1, ...todo.map((job) => (job.wire.via?.length ?? 0) + 1));
  const cost = new Float64Array(size * most), from = new Int32Array(size * most);
  for (const job of todo) {
    const stops = [...(job.wire.via ?? []), job.end].map((p) => { const c = cell(p); return { c, x: c % w, y: (c / w) | 0, rest: 0 }; });
    for (let i = stops.length - 2; i >= 0; i--) stops[i]!.rest = stops[i + 1]!.rest + Math.abs(stops[i]!.x - stops[i + 1]!.x) + Math.abs(stops[i]!.y - stops[i + 1]!.y);
    const goal = stops.length - 1, endDir = (DIR_OF[job.b.side] + 2) % 4;
    cost.fill(Infinity, 0, size * stops.length);
    from.fill(-1, 0, size * stops.length);
    const heap = new Heap();
    const first = cell(job.start) * 4 + DIR_OF[job.a.side];
    cost[first] = 0;
    heap.push(0, first);
    let last = -1;
    while (heap.size) {
      const state = heap.pop(), stage = (state / size) | 0, at = (state % size) >> 2, dir = state & 3;
      if (at === stops[stage]!.c) {
        if (stage === goal) { last = state; break; }
        const next = state + size;
        if (cost[state]! < cost[next]!) {
          const to = stops[stage + 1]!;
          cost[next] = cost[state]!;
          from[next] = state;
          heap.push(cost[state]! + Math.abs(at % w - to.x) + Math.abs(((at / w) | 0) - to.y) + to.rest, next);
        }
        continue;
      }
      const x = at % w, y = (at / w) | 0, to = stops[stage]!;
      for (let d = 0; d < 4; d++) {
        if ((d + 2) % 4 === dir) continue;
        const nx = x + DIRS[d]![0], ny = y + DIRS[d]![1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx, run = d % 2 ? 2 : 1;
        let step = 1 + (d === dir ? 0 : TURN);
        if (solid[n]) step += THROUGH_PART;
        else if (hole[n]) step += OVER_HOLE;
        // Overlap matters on both ends of a step: turning onto a wire that already runs this way counts too.
        if (used[n]! & run) step += ALONG_WIRE;
        else if (used[n]) step += CROSS_WIRE;
        if (stage === goal && n === to.c && d !== endDir) step += TURN;
        const next = stage * size + n * 4 + d, total = cost[state]! + step;
        if (total >= cost[next]!) continue;
        cost[next] = total;
        from[next] = state;
        heap.push(total + Math.abs(nx - to.x) + Math.abs(ny - to.y) + to.rest, next);
      }
    }
    const cells: Point[] = [];
    for (let s = last; s !== -1; s = from[s]!) { const at = (s % size) >> 2; cells.push({ x: (at % w + x0) * CELL, y: (((at / w) | 0) + y0) * CELL }); }
    cells.reverse();
    const path = cells.length ? cells : [{ ...job.start }, { ...job.end }];
    straighten(path, job.a);
    path.reverse();
    straighten(path, job.b);
    path.reverse();
    const points = tidy([{ x: job.a.x, y: job.a.y }, ...path, { x: job.b.x, y: job.b.y }]);
    mark(points);
    routes.set(job.wire.id, { key: job.key, points });
  }
  return routes;
}

/** How far along a path the spot nearest to a point is. */
function along(points: Point[], p: Point): number {
  let best = Infinity, at = 0, done = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, length = Math.hypot(b.x - a.x, b.y - a.y);
    const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2)) : 0;
    const d = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
    if (d < best) { best = d; at = done + length * t; }
    done += length;
  }
  return at;
}

/** Which bend a wire is being pulled by: one that's already there, or a new one in its place along the wire. */
export function bendAt(points: Point[], via: Point[], grab: Point): { index: number; fresh: boolean } {
  const near = via.findIndex((p) => Math.hypot(p.x - grab.x, p.y - grab.y) <= 12);
  if (near >= 0) return { index: near, fresh: false };
  const at = along(points, grab);
  return { index: via.filter((p) => along(points, p) < at).length, fresh: true };
}

/** Drops the bends a wire would pass through anyway. */
export function settleBends(circuit: Circuit, id: string, routes: Routes): Circuit {
  const shape = (c: Circuit) => { const others = new Map(routes); others.delete(id); return JSON.stringify(routeWires(c, others).get(id)?.points); };
  const having = (via: Point[]): Circuit => ({ ...circuit, wires: circuit.wires.map((w) => (w.id === id ? { ...w, via: via.length ? via : undefined } : w)) });
  let via = circuit.wires.find((w) => w.id === id)?.via ?? [];
  const goal = shape(circuit);
  for (let i = via.length - 1; i >= 0; i--) {
    const fewer = via.filter((_, j) => j !== i);
    if (shape(having(fewer)) === goal) via = fewer;
  }
  return having(via);
}

/** Some pins (an Uno's) sit off the grid: shifts the run that leaves one so that it leaves straight. */
function straighten(path: Point[], pin: Point & { side: Side }) {
  const axis = pin.side === 'top' || pin.side === 'bottom' ? 'x' : 'y';
  const line = path[0]![axis];
  const turn = path.findIndex((p) => p[axis] !== line);
  if (turn > 0) for (let i = 0; i < turn; i++) path[i]![axis] = pin[axis];
}

/** Drops repeated points and those in the middle of a straight run. */
function tidy(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const a = out.at(-2), b = out.at(-1);
    if (b && b.x === p.x && b.y === p.y) continue;
    if (a && b && ((a.x === b.x && b.x === p.x && (b.y - a.y) * (p.y - b.y) > 0) || (a.y === b.y && b.y === p.y && (b.x - a.x) * (p.x - b.x) > 0))) out.pop();
    out.push(p);
  }
  return out;
}

/** An SVG path with rounded corners. */
export function pathOf(points: Point[], radius = 7): string {
  if (!points.length) return '';
  let d = `M${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const before = Math.hypot(b.x - a.x, b.y - a.y), after = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, before / 2, after / 2);
    d += `L${b.x + ((a.x - b.x) / before) * r} ${b.y + ((a.y - b.y) / before) * r}Q${b.x} ${b.y} ${b.x + ((c.x - b.x) / after) * r} ${b.y + ((c.y - b.y) / after) * r}`;
  }
  const end = points.at(-1)!;
  return `${d}L${end.x} ${end.y}`;
}
