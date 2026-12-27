import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { defOf } from './catalog.ts';
import { type Box, type Design, drawingOf, type Face, FACES, type Frame, frameOf, meets, type OpeningEdit, placesOf, readDesign, rounded, type Shape, standOn } from './design.ts';
import { partNames } from './checks.ts';
import { boardBody, padsOf } from './footprint.ts';
import { edgeLine, footprintBox, HOLE, mountingHoles, offBoard, type Pcb, placedParts } from './pcb.ts';
import { heights, type Port, portsOf, type Window, windowsOf } from './ports.ts';
import { liftsOf } from './stack.ts';
import { type Circuit, MM } from './types.ts';
import { fitWheels, TT, wheelShape } from './wheels.ts';

/** A box for a PCB, in two parts to print. All in mm. `off` lists the openings left out. */
export type Case = { pcb: string | null; wall: number; gap: number; under: number; above?: number; vents: boolean; off: string[]; design?: Design };
export const blankCase = (pcb: string | null): Case => ({ pcb, wall: 2, gap: 0.5, under: 4, vents: false, off: [] });
export const LIMITS = { wall: [1.2, 5], gap: [0.2, 5], under: [3, 60], above: [2, 80] } as const;

export function parseCase(text: string): Case {
  const raw = JSON.parse(text) as Partial<Case> | null, d = blankCase(null);
  if (!raw || typeof raw !== 'object') throw new Error('This isn’t a case file.');
  const num = (key: keyof typeof LIMITS, or: number) => { const v = raw[key], [low, high] = LIMITS[key]; return typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : or; };
  const design = readDesign(raw.design);
  return { ...(Object.keys(design).length && { design }), pcb: typeof raw.pcb === 'string' ? raw.pcb : null, wall: num('wall', d.wall), gap: num('gap', d.gap), under: num('under', d.under), ...(raw.above !== undefined && { above: num('above', 10) }), vents: !!raw.vents, off: Array.isArray(raw.off) ? raw.off.filter((k) => typeof k === 'string') : [] };
}

const THICK = 1.6, LIP = 4;
export type Opening = { key: string; name: string; what: string; on: boolean; port?: Port; windows?: Window[]; note?: string };
export type Plan = { openings: Opening[]; notes: string[]; screws: boolean; /** Nothing holds the board: there was no room for clips. */ loose?: boolean; /** Above the board's top: where the lid's underside is, and the lowest it can be. */ ceiling: number; least: number; size: { w: number; h: number; tall: number } };

const middle = (pcb: Pcb) => ({ x: (pcb.outline.x + pcb.outline.w / 2) / MM, y: (pcb.outline.y + pcb.outline.h / 2) / MM });
/** From a spot along a direction to where it leaves the board. Below zero if it's already outside. */
function toEdge(pcb: Pcb, at: { x: number; y: number }, out: { x: number; y: number }): number | undefined {
  const line = edgeLine(pcb.outline).map((p) => ({ x: p.x / MM, y: p.y / MM }));
  let best: number | undefined;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, dx = b.x - a.x, dy = b.y - a.y, det = out.x * dy - out.y * dx;
    if (Math.abs(det) < 1e-9) continue;
    const t = ((a.x - at.x) * dy - (a.y - at.y) * dx) / det, u = ((a.x - at.x) * out.y - (a.y - at.y) * out.x) / det;
    if (u >= 0 && u <= 1 && (best === undefined || t > best)) best = t;
  }
  return best;
}

/** Works out the openings and the height, without making the shape. */
export function planCase(c: Case, pcb: Pcb, circuit: Circuit): Plan {
  const parts = placedParts(pcb, circuit), names = partNames(circuit.parts), lifts = liftsOf(parts, footprintBox, offBoard), notes: string[] = [], away: string[] = [], openings: Opening[] = [];
  let least = 4;
  // As many motors are drawn as there are motored wheels.
  let motors = (c.design?.wheels ?? []).filter((w) => w.motor && !w.off).reduce((n, w) => n + (w.side === 'both' ? 2 : 1), 0);
  for (const part of parts) {
    const lift = lifts.get(part.id) ?? 0, name = names.get(part.id)!, off = offBoard(part);
    if (off && !(part.type === 'dc-motor' && motors-- > 0)) away.push(name);
    const ports = portsOf(part, lift);
    ports.forEach((port, i) => {
      const key = `${part.id}:port${i || ''}`, far = toEdge(pcb, port.at, port.out), on = !c.off.includes(key);
      const note = far !== undefined && far > 3 ? `It’s ${Math.round(far)} mm from the edge, so a plug may not reach. Move it to the edge of the PCB.` : undefined;
      openings.push({ key, name, what: port.what, on, port, ...(note && { note }) });
    });
    const windows = off ? [] : windowsOf(part), key = `${part.id}:top`, on = windows.length > 0 && !c.off.includes(key), { top, rest } = heights(part, lift, off);
    if (windows.length) openings.push({ key, name, what: windows[0]!.what, on, windows });
    least = Math.max(least, (on ? rest : top) + (on && rest < top ? 0 : 0.6), ...ports.map((p) => p.z + p.high / 2 - 1));
  }
  if (away.length === 1) notes.push(`${away[0]} isn’t on the board. Leave room for it, or run its wires out.`);
  if (away.length > 1) notes.push(`${away.slice(0, -1).join(', ')} and ${away.at(-1)} aren’t on the board. Leave room for them, or run their wires out.`);
  // Something taller in the way of a window's lid is worth knowing, but it's the tallest thing that decides.
  least = Math.ceil(least * 10) / 10;
  const ceiling = Math.max(c.above ?? 0, least), thick = (c.design?.lid ?? c.wall) + (c.design?.floor ?? c.wall), around = 2 * (c.wall + c.gap);
  const screws = mountingHoles(pcb).length > 0;
  return { openings, notes, screws, ceiling, least, size: { w: pcb.outline.w / MM + around, h: pcb.outline.h / MM + around, tall: thick + c.under + THICK + ceiling } };
}

export type Solid = { positions: Float32Array; triangles: Uint32Array };
/** What helps to design it further: the size of each face, and what sits where, from the middle of the top. */
export type Guide = { faces: Record<Face, { width: number; height: number }>; lid_seam_y: number; board_top_y: number; parts: { id: string; x: number; y: number; width: number; height: number; reaches: number }[]; screws: [number, number][]; /** Of the case, from the middle of the PCB. */ middle: [number, number] };
/** Other things to print, such as wheels, each lying flat and once however many it's printed. */
export type Piece = { id: string; name: string; count: number; solid: Solid };
export type Built = { base: Solid; lid: Solid; pieces: Piece[]; /** The wheels where they go, and the motors behind them. */ extras: { solid: Solid; color: string; metal?: boolean; where: 'outside' | 'inside' }[]; /** Outside, with wheels, and how far the floor is off the ground. */ whole: { w: number; h: number; tall: number; clear: number }; plan: Plan; guide: Guide; /** cm³ of plastic, if printed solid. */ volume: number };

/** Makes points less than about 0.001 mm apart one, and drops the triangles that leaves empty. An STL file can't tell them apart, and would leak there. */
function weld(points: Float32Array, step: number, corners: Uint32Array): Solid {
  const ids = new Map<string, number>(), at: number[] = [], round = (v: number) => Math.round(v * 1000) / 1000;
  const to = Array.from({ length: points.length / step }, (_, i) => {
    const p = [0, 1, 2].map((n) => round(points[i * step + n]!) + 0), key = p.join();
    if (!ids.has(key)) { ids.set(key, ids.size); at.push(...p); }
    return ids.get(key)!;
  });
  const kept = new Map<string, [number, number, number][]>();
  for (let i = 0; i < corners.length; i += 3) {
    const t = [to[corners[i]!]!, to[corners[i + 1]!]!, to[corners[i + 2]!]!] as [number, number, number], [a, b, c] = t;
    if (a === b || b === c || a === c) continue;
    const key = [...t].sort((p, q) => p - q).join(), same = kept.get(key) ?? [], turns = (q: number[]) => q[(q.indexOf(a) + 1) % 3] === b, back = same.findIndex((q) => !turns(q));
    if (back >= 0) same.splice(back, 1); else same.push(t); // Two that lie back to back enclose nothing.
    kept.set(key, same);
  }
  return { positions: Float32Array.from(at), triangles: Uint32Array.from([...kept.values()].flat(2)) };
}

/** Without slivers too thin for an STL file, which would leave leaks in it. */
export function toSolid(m: Manifold): Solid {
  let best: Solid | undefined;
  for (const finest of [0.01, 0.02, 0.03, 0.05]) {
    const thin = m.simplify(finest), g = thin.getMesh(), made = weld(g.vertProperties, g.numProp, g.triVerts);
    thin.delete(); best ??= made;
    if (isClosed(made)) return made;
  }
  return best!;
}

/** Every edge is shared by exactly two triangles, running opposite ways. */
export function isClosed({ positions, triangles: t }: Solid): boolean {
  const edges = new Set<number>(), n = positions.length;
  for (let i = 0; i < t.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) edges.add(t[i + a]! * n + t[i + b]!);
  return edges.size === t.length && [...edges].every((e) => edges.has((e % n) * n + Math.floor(e / n)));
}

/** How far an edge can be rounded or cut at an angle before the wall behind it gets thinner than 0.8 mm. */
const edgeLimit = (style: 'round' | 'angled', thin: number) => Math.max(0, style === 'round' ? (Math.SQRT2 * thin - 0.8) / (Math.SQRT2 - 1) : 2 * thin - 1.13);

/** Makes both parts as solids. x is right, y is up the board, z is away from its top face, which is at 0. */
export function buildCase(engine: ManifoldToplevel, c: Case, pcb: Pcb, circuit: Circuit): Built {
  const { Manifold: M, CrossSection: C } = engine, d = c.design ?? {}, lidThick = d.lid ?? c.wall, floorThick = d.floor ?? c.wall;
  const plan = planCase(c, pcb, circuit), parts = placedParts(pcb, circuit), mid = middle(pcb), bin: { delete: () => void }[] = [], notes = plan.notes;
  /** The library's memory has to be given back by hand. */
  const k = <T extends { delete: () => void }>(x: T): T => { bin.push(x); return x; };
  const at = (p: { x: number; y: number }): [number, number] => [p.x - mid.x, mid.y - p.y];
  try {
    const line = edgeLine(pcb.outline).slice(0, -1).map((p) => at({ x: p.x / MM, y: p.y / MM })).reverse();
    const board = k(new C([line], 'NonZero')), grown = (by: number): CrossSection => k(board.offset(by, 'Round', 2, 64));
    const floor = -THICK - c.under, top = plan.ceiling, bottom = floor - floorThick, roof = top + lidThick;
    const slab = (s: CrossSection, from: number, to: number): Manifold => k(k(s.extrude(to - from)).translate(0, 0, from));
    const cut = (a: Manifold, ...b: Manifold[]) => (b.length ? k(M.difference([a, ...b])) : a), join = (...all: Manifold[]) => (all.length === 1 ? all[0]! : k(M.union(all)));
    const both = (a: Manifold, b: Manifold) => k(M.intersection(a, b));
    const post = (x: number, y: number, r: number, from: number, to: number) => k(k(M.cylinder(to - from, r, r, 48)).translate(x, y, from));
    const bar = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => k(k(M.cube([x1 - x0, y1 - y0, z1 - z0])).translate(x0, y0, z0));
    const ringOf = (s: CrossSection) => s.toPolygons().sort((a, b) => b.length - a.length)[0]! as [number, number][];

    // ---- Its outline: the board's own, or another that has room for it.
    const snug = grown(c.gap);
    let inner = snug;
    if (d.room) { const { left = 0, right = 0, front = 0, back = 0 } = d.room; inner = k(C.hull([[-left, -front], [right, -front], [-left, back], [right, back]].map((v) => k(snug.translate(v as [number, number]))))); }
    if (d.outline?.shape === 'rectangle') { const b = inner.bounds(); inner = k(k(C.square([b.max[0] - b.min[0], b.max[1] - b.min[1]])).translate(b.min)); }
    if (d.outline?.shape === 'round') { const b = inner.bounds(), x = (b.min[0] + b.max[0]) / 2, y = (b.min[1] + b.max[1]) / 2; inner = k(k(C.circle(Math.max(...inner.toPolygons().flat().map((p) => Math.hypot(p[0] - x, p[1] - y))) + 0.05, 128)).translate(x, y)); }
    if (d.outline?.shape === 'custom') inner = k(k(new C([d.outline.points!], 'EvenOdd')).offset(-c.wall, 'Round', 2, 64));
    const lacks = (s: CrossSection) => k(snug.subtract(s)).area();
    const wanted = (d.corners ?? 0) - c.wall;
    if (wanted > 0) for (let by = 0; by <= wanted; by += 0.25) { // Rounder corners cut into the board's, so the case grows until it fits.
      const next = k(k(k(inner.offset(by, 'Miter', 4)).offset(-wanted, 'Round', 2, 96)).offset(wanted, 'Round', 2, 96));
      if (!next.isEmpty() && lacks(next) < 0.05) { inner = next; break; }
    }
    if (inner.isEmpty() || lacks(inner) > 0.5) {
      const b = snug.bounds();
      throw new Error(`The board doesn’t fit in that outline. From the middle of the PCB it needs ${b.min[0].toFixed(1)} to ${b.max[0].toFixed(1)} mm across and ${b.min[1].toFixed(1)} to ${b.max[1].toFixed(1)} mm from front to back, plus the walls.`);
    }
    if (inner.numContour() > 1) throw new Error('The outline has to be one shape without holes.');
    const roomy = inner !== snug, outer = k(inner.offset(c.wall, 'Round', 2, 64)), innerLine = ringOf(inner), outerLine = ringOf(outer);

    // ---- The two halves, cut from one solid so that rounded edges run on from lid to walls.
    let edge = 0;
    if (d.edges) {
      edge = Math.min(d.edges.size, edgeLimit(d.edges.style, Math.min(c.wall, lidThick, floorThick)), (roof - bottom) / 2 - 1);
      if (edge < d.edges.size - 0.05) notes.push(`The edges are ${edge.toFixed(1)} mm: more would leave the walls too thin. Thicker walls, lid and floor allow more.`);
    }
    const STEPS = 12, inset = (h: number) => (h >= edge ? 0 : d.edges?.style === 'round' ? edge - Math.sqrt(edge * edge - (edge - h) ** 2) : edge - h);
    const levels = [...new Set([bottom, roof, top, ...(edge > 0.1 ? Array.from({ length: STEPS + 1 }, (_, i) => (edge * i) / STEPS).flatMap((h) => [bottom + h, roof - h]) : [])])].sort((a, b) => a - b);
    // An outline without inward corners is wrapped smoothly. Others are built up in steps finer than a printed layer.
    const smooth = edge > 0.1 && k(outer.hull()).area() - outer.area() < 0.05 ? k(M.hull(levels.flatMap((z) => { const by = inset(Math.min(z - bottom, roof - z)); return (by > 0.001 ? k(outer.offset(-by, 'Round', 2, 64)) : outer).toPolygons().flat().map(([x, y]): [number, number, number] => [x, y, z]); }))) : undefined;
    const layers = (from: number, to: number) => smooth ? both(smooth, bar(-999, -999, from, 999, 999, to)) : join(...levels.slice(1).flatMap((z, i) => { const low = levels[i]!, m = (low + z) / 2, by = edge > 0.1 ? inset(Math.min(m - bottom, roof - m)) : 0; return m < from || m > to || z - low < 1e-6 ? [] : [slab(by > 0.001 ? k(outer.offset(-by, 'Round', 2, 64)) : outer, low, z)]; }));
    let base = cut(layers(bottom, top), slab(inner, floor, top + 1));

    const holes = mountingHoles(pcb).map((p) => at({ x: p.x / MM, y: p.y / MM }));
    const plugs = plan.openings.filter((o) => o.on && o.port).map((o): Port & { side: [number, number]; form?: OpeningEdit } => {
      const p = o.port!, e = d.openings?.[o.key], side: [number, number] = [p.out.y, p.out.x]; // Right, as seen from outside.
      return { ...p, side, ...(e && { form: e, wide: e.width ?? p.wide, high: e.shape === 'circle' ? (e.width ?? p.wide) : (e.height ?? p.high), z: p.z + (e.y ?? 0), at: { x: p.at.x + side[0] * (e.x ?? 0), y: p.at.y - side[1] * (e.x ?? 0) } }) };
    });
    /** Places along a wall: where, and which way it runs. */
    const wall = (along: CrossSection, count: number, blocked: (x: number, y: number) => boolean) => {
      const ring = ringOf(along);
      const spots: { x: number; y: number; angle: number }[] = [], round = ring.every((a, i) => { const b = ring[(i + 1) % ring.length]!; return Math.hypot(b[0] - a[0], b[1] - a[1]) < 11; });
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 5.5; s <= long - 5.5; s += 1) { const x = a[0] + ((b[0] - a[0]) * s) / long, y = a[1] + ((b[1] - a[1]) * s) / long; if (!blocked(x, y)) spots.push({ x, y, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) }); }
        // A round board has no straight stretch. Its short sides will do.
        if (round && i % 4 === 0 && !blocked(a[0], a[1])) spots.push({ x: a[0], y: a[1], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      });
      const chosen: typeof spots = [];
      // Far apart: first the one furthest from the middle, then each time the one furthest from those before.
      while (chosen.length < count && spots.length) {
        const far = (s: (typeof spots)[number]) => (chosen.length ? Math.min(...chosen.map((q) => Math.hypot(q.x - s.x, q.y - s.y))) : -Math.min(Math.abs(s.x), Math.abs(s.y)));
        const best = spots.reduce((a, b) => (far(b) > far(a) ? b : a));
        if (chosen.length && far(best) < 12) break;
        chosen.push(best);
      }
      return chosen;
    };
    /** A ridge on the wall, 8 mm long and sloped both ways, sticking in by some amount. */
    const ridge = (s: { x: number; y: number; angle: number }, from: number, to: number, z0: number, z1: number, long = 8) => {
      const near = k(M.cube([long, 0.1, z1 - z0])), tip = k(M.cube([long, Math.abs(to - from), 0.3]));
      const shape = k(M.hull([k(near.translate(-long / 2, Math.min(from, to) + (to > from ? 0 : Math.abs(to - from) - 0.1), z0)), k(tip.translate(-long / 2, Math.min(from, to), (z0 + z1) / 2 - 0.15))]));
      return k(k(shape.rotate(0, 0, (s.angle * 180) / Math.PI)).translate(s.x, s.y, 0));
    };
    const byPlug = (x: number, y: number, room: number) => plugs.some((p) => { const [px, py] = at(p.at); return (x - px) * p.out.x - (y - py) * p.out.y > -14 && Math.abs((x - px) * p.out.y + (y - py) * p.out.x) < p.wide / 2 + room; });

    // ---- What holds the board
    const lifts = liftsOf(parts, footprintBox, offBoard);
    const partBox = (p: (typeof parts)[number]) => { const b = footprintBox(p), [x0, y1] = at({ x: b.x / MM, y: b.y / MM }); return { x0, x1: x0 + b.w / MM, y0: y1 - b.h / MM, y1, high: heights(p, lifts.get(p.id) ?? 0, offBoard(p)).top }; };
    if (holes.length) { // Screws through the board into posts. 2.5 mm holes, which an M3 screw cuts its own thread in.
      base = join(base, ...holes.map(([x, y]) => post(x, y, 3.3, floor - 0.1, -THICK)));
      base = cut(base, ...holes.map(([x, y]) => post(x, y, 1.25, bottom + 0.8, -THICK + 1)));
    } else { // A ledge under the edge, clear of soldered legs, and clips the board snaps under.
      const pads = parts.flatMap(padsOf).filter((p) => p.layer === 'both').map((p) => { const [x, y] = at({ x: (p.a.x + p.b.x) / 2 / MM, y: (p.a.y + p.b.y) / 2 / MM }); return post(x, y, p.r / MM + 0.9, floor, 0); });
      const nest = roomy ? k(grown(c.gap + 1.6).intersect(inner)) : inner; // In a larger case the board gets a low wall of its own.
      base = join(base, cut(slab(nest, floor - 0.1, -THICK), slab(grown(-1.3), floor - 1, 0), ...pads));
      if (roomy) base = join(base, cut(slab(nest, floor - 0.1, 2.6), slab(snug, floor - 1, 3), ...parts.map(partBox).map((b) => bar(b.x0 - 0.5, b.y0 - 0.5, 0, b.x1 + 0.5, b.y1 + 0.5, 4))));
      const low = parts.filter((p) => !defOf(p.type).board && !offBoard(p)).map((p) => boardBody(p)).map((b) => { const [x0, y1] = at({ x: b.x / MM, y: b.y / MM }); return [x0 - 0.8, y1 - b.h / MM - 0.8, x0 + b.w / MM + 0.8, y1 + 0.8] as const; });
      const clips = wall(snug, 4, (x, y) => byPlug(x, y, 6) || low.some(([l, b, r, t]) => x > l - 4 && x < r + 4 && y > b - 4 && y < t + 4));
      if (clips.length) base = join(base, both(join(...clips.map((s) => ridge(s, -0.2, c.gap + 0.5, 0.2, 2.2))), slab(grown(c.gap + 0.3), 0, 3)));
      plan.loose = clips.length < 2;
      if (plan.loose) notes.push('There’s no room for clips to hold the board. Add mounting holes to the PCB, or use a drop of hot glue.');
    }

    // ---- The lid, and how it snaps on
    const lipOut = k(inner.offset(-0.15, 'Round', 2, 64)), lipIn = k(inner.offset(-1.65, 'Round', 2, 64)), depth = Math.min(LIP, top - 1.5);
    let lid = join(layers(top, roof), cut(slab(lipOut, top - depth, top + 0.1), slab(lipIn, top - depth - 1, top + 1)));
    const snaps = wall(inner, 6, (x, y) => byPlug(x, y, 5));
    if (depth > 2.5) {
      if (snaps.length) lid = join(lid, both(join(...snaps.map((s) => ridge(s, 0.3, -0.35, top - depth + 0.5, top - depth + 2.1))), slab(k(inner.offset(0.35, 'Round', 2, 64)), top - depth, top)));
      base = cut(base, ...snaps.map((s) => ridge(s, 0.3, -0.55, top - depth + 0.3, top - depth + 2.3, 8.6)));
    }
    // The lid's rim makes way for parts that come up beside it.
    const tall = parts.map(partBox).filter((b) => b.high > top - depth - 0.3).map((b) => bar(b.x0 - 0.5, b.y0 - 0.5, top - depth - 1, b.x1 + 0.5, b.y1 + 0.5, top));
    if (tall.length) lid = cut(lid, ...tall);

    /** Leaves out crumbs that cutting can leave floating, such as a clip where the lid's rim makes way. */
    const largest = (all: Manifold[]) => all.reduce((a, b) => (b.volume() > a.volume() ? b : a));
    base = largest(base.decompose().map(k)); lid = largest(lid.decompose().map(k));

    // ---- Shapes added, then the openings, then shapes cut
    const o = outer.bounds(), bounds: Box = { x0: o.min[0], x1: o.max[0], y0: o.min[1], y1: o.max[1], bottom, top: roof, floor, ceiling: top };
    const shapes = (d.shapes ?? []).filter((s) => !s.off), called = (s: Shape) => `“${s.name ?? s.id}”`, below = bar(-999, -999, -999, 999, 999, top);
    const cavity = slab(inner, floor, top), stuff = () => join(slab(board, -THICK + 0.02, 0), ...parts.map(partBox).filter((b) => b.high > 0.1).map((b) => bar(b.x0, b.y0, 0, b.x1, b.y1, b.high)));
    /** Copies of a shape's drawing, each standing on its face. `reach` gives the start and end, out from the face or into it. */
    const stand = (s: Shape, reach: (x: number, half: number) => [from: number, to: number]) => {
      const f = frameOf(s.on, bounds), drawn = drawingOf(engine, s, k), b = drawn.bounds(), half = (b.max[0] - b.min[0]) / 2;
      return placesOf(s).map(([x, y]) => { const [from, to] = reach(x, half); return k(k(drawn.extrude(Math.abs(to - from), 0, 0, [s.end ?? 1, s.end ?? 1])).transform(standOn(f, x, y, from, to < from))); });
    };
    /** From a side's plane in to an outline, across a shape's width. */
    const distances = (s: Shape, x: number, half: number, ring: [number, number][]) => { const f = frameOf(s.on, bounds); return [-half, -half / 2, 0, half / 2, half].flatMap((dx) => meets(ring, f.at[0] + f.right[0] * (x + dx), f.at[1] + f.right[1] * (x + dx), -f.out[0], -f.out[1]).filter((t) => t > -0.01).slice(0, 1)); };
    const sideways = (s: Shape) => ['front', 'back', 'left', 'right'].includes(s.on);
    const placed: [Shape, Manifold][] = [];
    for (const s of shapes.filter((x) => x.do === 'add')) {
      const high = s.depth ?? (s.kind === 'text' ? 0.6 : 2), side = sideways(s), inside = s.on.startsWith('inside');
      let made = join(...stand(s, (x, half) => { const deep = side ? distances(s, x, half, outerLine) : []; return [-(Math.max(0, ...deep) + 0.3 + (inside ? 0 : edge)), high]; }));
      // Nothing outside pokes through to the inside, and the sides stop where the lid begins.
      if (!inside) made = cut(made, cavity);
      if (side) made = both(made, below);
      if (side && s.kind === 'text') made = both(made, slab(k(outer.offset(high, 'Round', 2, 64)), bottom, top)); // Letters follow a curved wall.
      const onLid = s.on === 'top' || s.on === 'inside_lid', host = onLid ? lid : base;
      if (both(host, made).volume() < 0.01) { notes.push(`${called(s)} doesn’t touch the case, so it’s left out.`); continue; }
      if (inside && both(stuff(), made).volume() > 0.5) notes.push(`${called(s)} runs into the board or a part on it.`);
      if (s.on === 'inside_lid' && both(base, made).volume() > 0.5) notes.push(`${called(s)} runs into the walls when the lid goes on.`);
      if (onLid) lid = join(lid, made); else base = join(base, made);
      placed.push([s, made]);
      if (s.on === 'top') notes.push(`${called(s)} is raised on the lid, which is printed upside down. Print the lid with supports, or cut the shape into it instead.`);
    }

    const reachOut = Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0) + 30;
    const side = plugs.flatMap((p) => { // From the socket's face out through the wall.
      const [x, y] = at(p.at), out: [number, number] = [p.out.x, -p.out.y], far = toEdge(pcb, p.at, p.out) ?? 0, back = Math.max(1, -far), gone = Math.max(...meets(innerLine, x, y, ...out), -999);
      if (gone > 3.5 && roomy) { const own = plan.openings.find((q) => q.on && q.port?.part === p.part && q.what === p.what); if (own) own.note = `It’s ${Math.round(gone)} mm from the wall, so a plug may not reach.`; }
      const f = { right: [p.side[0], p.side[1], 0], up: [0, 0, 1], out: [...out, 0], at: [x, y, p.z] } as unknown as Frame, long = roomy || shapes.length ? reachOut : Math.max(0, far) + c.gap + c.wall + 12;
      const form = p.form?.shape === 'circle' ? k(C.circle(p.wide / 2, 64)) : rounded(C, p.wide, p.high, p.form?.radius ?? 0, k);
      const tube = (s: CrossSection) => k(k(s.extrude(back + long)).transform(standOn(f, 0, 0, -back, false)));
      // A socket that sticks out past the wall's inside needs the way down left open.
      return [tube(form), ...(gone < 0 ? [tube(k(k(C.square([p.wide, top + 1 - p.z])).translate(-p.wide / 2, 0)))] : [])];
    });
    if (side.length) { base = cut(base, ...side); lid = cut(lid, ...side.map((s) => both(s, below))); }
    const above: Manifold[] = [];
    for (const q of plan.openings.filter((x) => x.on)) for (const w of q.windows ?? []) {
      const e = d.openings?.[q.key], from = top - 0.2, to = roof + 40, move = [e?.x ?? 0, e?.y ?? 0] as const;
      const old = w.circle ? { x: at(w.circle)[0], y: at(w.circle)[1], w: w.circle.r * 2, h: w.circle.r * 2 } : { x: at(w.box!)[0] + w.box!.w / 2, y: at(w.box!)[1] - w.box!.h / 2, w: w.box!.w, h: w.box!.h };
      const x = old.x + move[0], y = old.y + move[1], wide = e?.width ?? old.w, form = e?.shape ?? (w.circle && !e?.height ? 'circle' : 'rectangle');
      if (w.vent && form === 'circle') { const r = wide / 2; for (let t = -r + 1; t <= r - 0.5; t += 2.8) { const half = Math.sqrt(Math.max(0, r * r - t * t)); if (half > 1) above.push(bar(x - half, y + t - 0.7, from, x + half, y + t + 0.7, to)); } }
      else above.push(slab(k((form === 'circle' ? k(C.circle(wide / 2, 64)) : rounded(C, wide, e?.height ?? old.h, e?.radius ?? 0, k)).translate(x, y)), from, to));
    }
    if (above.length) lid = cut(lid, ...above);
    if (c.vents) { // Slots in the floor, clear of the posts and the ledge.
      const { w, h } = { w: pcb.outline.w / MM, h: pcb.outline.h / MM }, area = k(k(board.offset(-6, 'Round', 2, 64)).extrude(floorThick + 2)), slots: Manifold[] = [];
      for (let y = -h / 2 + 8; y <= h / 2 - 8; y += 5) slots.push(bar(-w * 0.3, y - 0.9, bottom - 1, w * 0.3, y + 0.9, floor + 0.5));
      if (slots.length && !area.isEmpty()) base = cut(base, both(join(...slots), k(area.translate(0, 0, bottom - 1))));
    }
    const fitted = fitWheels(engine, d.wheels ?? [], bounds, c.wall, k), named = (w: { name?: string; id: string }) => `“${w.name ?? w.id}”`;
    if (fitted.length) base = cut(base, ...fitted.flatMap((f) => f.cuts));
    const posts = holes.length && shapes.some((s) => s.do === 'cut') ? join(...holes.map(([x, y]) => post(x, y, 3.3, floor, -THICK))) : undefined;
    for (const s of shapes.filter((x) => x.do === 'cut')) {
      const through = s.kind === 'text' ? 0.6 : undefined, thick = s.on === 'top' || s.on === 'inside_lid' ? lidThick : floorThick, side = sideways(s);
      const made = join(...stand(s, (x, half) => {
        if (!side) return [0.5 + (s.on.startsWith('inside') ? 0 : 60), -(s.depth ?? through ?? thick + 0.6)];
        const near = Math.max(0, ...distances(s, x, half, outerLine)), far = Math.max(c.wall, ...distances(s, x, half, innerLine)); // On a curved side, depth counts from the surface.
        return [40, -(s.depth !== undefined || through !== undefined ? near + (s.depth ?? through!) : far + 0.6)];
      }));
      placed.push([s, made]);
      if (posts && both(posts, made).volume() > 2) notes.push(`${called(s)} cuts into the posts that hold the board.`);
      const before = base.volume() + lid.volume();
      if (side) { base = cut(base, made); lid = cut(lid, made); } else if (s.on === 'top' || s.on === 'inside_lid') lid = cut(lid, made); else base = cut(base, made);
      if (before - base.volume() - lid.volume() < 0.01) notes.push(`${called(s)} doesn’t cut anything. It may be off the edge, or over another opening.`);
    }

    const gaps = [...side, ...above];
    if (gaps.length) { const open = join(...gaps); for (const [s, made] of placed) if (both(open, made).volume() > 0.3) notes.push(`${called(s)} runs into an opening.`); }
    const main = (m: Manifold, what: string) => {
      const all = m.decompose().map(k);
      if (!all.length) throw new Error(`Nothing is left of the ${what}. Cut less from it.`);
      const best = largest(all), lost = all.filter((p) => p !== best && p.volume() > 1);
      if (lost.length) notes.push(`${lost.length === 1 ? 'A piece' : `${lost.length} pieces`} of the ${what} came loose and ${lost.length === 1 ? 'is' : 'are'} left out. Middles of cut letters and shapes need a bridge to hold them, or a depth that doesn’t go through.`);
      return best;
    };
    const solid = toSolid;
    base = main(base, 'box'); lid = main(lid, 'lid');
    const low = Math.min(bottom, ...fitted.map((f) => f.placed.boundingBox().min[2]!));
    for (const f of fitted) {
      const w = f.wheel, under = f.placed.boundingBox().min[2]!, others = fitted.filter((o) => o !== f);
      if (both(join(base, lid), f.placed).volume() > 0.5) notes.push(`${named(w)} runs into the case.`);
      if (others.some((o) => both(o.placed, f.placed).volume() > 0.5)) notes.push(`${named(w)} runs into another wheel.`);
      if (under > low + 0.3) notes.push(`${named(w)} doesn’t reach the ground.`);
      if (f.motor) {
        const motor = join(f.motor.gearbox, f.motor.can);
        if (both(motor, stuff()).volume() > 0.5) notes.push(`The motor of ${named(w)} runs into the board or a part on it.`);
        if (both(motor, join(base, lid)).volume() > 0.5) notes.push(`The motor of ${named(w)} runs into the case.`);
        if (others.some((o) => o.motor && both(motor, join(o.motor.gearbox, o.motor.can)).volume() > 0.5)) notes.push(`The motor of ${named(w)} runs into another motor.`);
        if (TT.shaft - c.wall < 5) notes.push(`Only ${(TT.shaft - c.wall).toFixed(1)} mm of the shaft reaches ${named(w)}. Make the walls thinner.`);
        if (c.wall < TT.clipOut + 0.8) notes.push(`The clip on the motor of ${named(w)} needs walls of at least 2.9 mm.`);
      }
    }
    const round = (v: number) => Math.round(v * 10) / 10, cx = (bounds.x0 + bounds.x1) / 2, cy = (bounds.y0 + bounds.y1) / 2, cz = (bottom + roof) / 2;
    plan.size = { w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0, tall: roof - bottom };
    const guide: Guide = {
      faces: Object.fromEntries(FACES.map((f) => { const { w, h } = frameOf(f, bounds); return [f, { width: round(w), height: round(h) }]; })) as Guide['faces'], lid_seam_y: round(top - cz), board_top_y: round(-cz),
      parts: parts.map((p) => { const b = partBox(p); return { id: p.id, x: round((b.x0 + b.x1) / 2 - cx), y: round((b.y0 + b.y1) / 2 - cy), width: round(b.x1 - b.x0), height: round(b.y1 - b.y0), reaches: round(b.high) }; }), screws: holes.map(([x, y]) => [round(x - cx), round(y - cy)]), middle: [cx, cy],
    };
    plan.notes = [...new Set(notes)];
    const pieces = (d.wheels ?? []).filter((w) => !w.off).map((w) => { const m = wheelShape(engine, w, k, c.wall); return { id: w.id, name: w.name ?? w.id, count: w.side === 'both' ? 2 : 1, solid: solid(m), volume: m.volume() }; });
    const extras = fitted.flatMap((f): Built['extras'] => [{ solid: solid(f.placed), color: '#2b2d31', where: 'outside' }, ...(f.motor ? [{ solid: solid(f.motor.gearbox), color: '#f2c230', where: 'inside' as const }, { solid: solid(f.motor.can), color: '#c4c7cc', metal: true, where: 'inside' as const }] : [])]);
    const ends = [bounds, ...fitted.map(({ placed: m }) => { const { min, max } = m.boundingBox(); return { x0: min[0]!, x1: max[0]!, y0: min[1]!, y1: max[1]!, bottom: min[2]!, top: max[2]! }; })], most = (key: 'x1' | 'y1' | 'top') => Math.max(...ends.map((e) => e[key])), leastOf = (key: 'x0' | 'y0' | 'bottom') => Math.min(...ends.map((e) => e[key]));
    const whole = { w: most('x1') - leastOf('x0'), h: most('y1') - leastOf('y0'), tall: most('top') - leastOf('bottom'), clear: bottom - low };
    return { base: solid(base), lid: solid(lid), pieces: pieces.map(({ volume: _, ...p }) => p), extras, whole, plan, guide, volume: (base.volume() + lid.volume() + pieces.reduce((n, p) => n + p.volume * p.count, 0)) / 1000 };
  } finally { bin.forEach((x) => x.delete()); }
}

/** A binary STL file, sitting on the print bed. The lid is turned over, so that it prints without supports. */
export function stl({ positions: v, triangles: t }: Solid, flip = false): Uint8Array<ArrayBuffer> {
  const p = v.slice();
  if (flip) for (let i = 0; i < p.length; i += 3) { p[i + 1] = -p[i + 1]!; p[i + 2] = -p[i + 2]!; }
  let low = Infinity;
  for (let i = 2; i < p.length; i += 3) low = Math.min(low, p[i]!);
  const count = t.length / 3, out = new DataView(new ArrayBuffer(84 + count * 50));
  out.setUint32(80, count, true);
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [0, 1, 2].map((n) => { const j = t[i * 3 + n]! * 3; return [p[j]!, p[j + 1]!, p[j + 2]! - low]; }) as [number[], number[], number[]];
    const u = b.map((x, n) => x - a[n]!), w = c.map((x, n) => x - a[n]!), n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!], long = Math.hypot(...n) || 1;
    [...n.map((x) => x / long), ...a, ...b, ...c].forEach((x, j) => out.setFloat32(84 + i * 50 + j * 4, x, true));
  }
  return new Uint8Array(out.buffer);
}
