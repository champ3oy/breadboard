import { newId } from './circuits.ts';
import { type Point, SNAP as GRID } from './geometry.ts';
import { Heap } from './heap.ts';
import { keepOut, pegHoles } from './footprint.ts';
import { type Board, clearanceOf, type Copper, EDGE, HOLE, insideEdge, type Layer, mountingHoles, type Pcb, readBoard, sameLayer, segmentDistance, THIN_R, TRACK_R, VIA_R } from './pcb.ts';
import { defOf } from './catalog.ts';
import { type Circuit, MM } from './types.ts';

const LAYERS: Layer[] = ['top', 'bottom'];
const STEPS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
const TURN = 4, VIA = 70, ATTEMPTS = 60, TIME_MS = 2500, FINE_MS = 8000;

type Path = { layer: Layer; at: Point }[];

/**
 * Draws tracks for the connections that have none, around everything already on the board. When some don't fit, it
 * starts over with those first, and keeps the best result.
 */
export function autoroute(pcb: Pcb, circuit: Circuit): { pcb: Pcb; left: number } {
  const board = readBoard(pcb, circuit);
  const length = new Map<string, number>();
  for (const m of board.missing) length.set(m.net, (length.get(m.net) ?? 0) + Math.hypot(m.a.x - m.b.x, m.a.y - m.b.y));
  let order = [...length.keys()].sort((a, b) => length.get(a)! - length.get(b)!);
  let best = { pcb, left: board.missing.length };
  let kept = { order, left: Infinity, failed: [] as string[] }, seed = 7;
  const chance = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const until = Date.now() + (board.parts.some((p) => defOf(p.type).footprint) ? FINE_MS : TIME_MS);
  for (let i = 0; i < ATTEMPTS && best.left && Date.now() < until; i++) {
    let { next, failed } = attempt(pcb, board, order.filter((n) => n !== board.fill?.net)), now: Board | undefined;
    // The fill flows around the other tracks first. Then ground needs tracks only where it didn't reach.
    if (board.fill) {
      now = readBoard(next, circuit);
      const ground = now.missing.find((m) => m.net === board.fill!.net);
      if (ground) { const last = attempt(next, now, [ground.net]); next = last.next; failed = [...failed, ...last.failed]; now = undefined; }
    }
    const left = failed.length || board.fill ? (now ?? readBoard(next, circuit)).missing.length : 0;
    if (left < best.left) best = { pcb: next, left };
    if (left <= kept.left) kept = { order, left, failed };
    // First the ones that failed go to the front. If that only moves the trouble around, go on from the best order so far,
    // with what failed there somewhere else each time. The same steps every time, so a board always routes the same.
    const again = new Set(i < 3 ? failed : kept.failed), rest = (i < 3 ? order : kept.order).filter((n) => !again.has(n));
    if (i < 3) order = [...order.filter((n) => again.has(n)), ...rest];
    else {
      order = rest;
      for (const n of again) order.splice(chance(order.length + 1), 0, n);
      const a = chance(order.length), b = chance(order.length);
      [order[a], order[b]] = [order[b]!, order[a]!];
    }
  }
  return best;
}

function attempt(pcb: Pcb, board: Board, order: string[]): { next: Pcb; failed: string[] } {
  // Chips have legs closer together than a breadboard's holes, so boards with them get a finer grid and thinner tracks.
  const fine = board.parts.some((p) => defOf(p.type).footprint), flat = fine || board.pads.some((p) => p.layer === 'top');
  const o = pcb.outline, SNAP = fine && o.w * o.h < 9000 * MM * MM ? GRID / 4 : flat ? GRID / 2 : GRID, CLEARANCE = clearanceOf(board.parts), inset = EDGE + (fine ? THIN_R : TRACK_R);
  const x0 = Math.ceil((o.x + inset) / SNAP), y0 = Math.ceil((o.y + inset) / SNAP);
  const w = Math.floor((o.x + o.w - inset) / SNAP) - x0 + 1, h = Math.floor((o.y + o.h - inset) / SNAP) - y0 + 1;
  if (w < 2 || h < 2) return { next: pcb, failed: order };
  const pointOf = (n: number): Point => ({ x: ((n % w) + x0) * SNAP, y: (((n / w) | 0) + y0) * SNAP });

  // For each grid point, the copper close enough to matter to a step from it.
  const nearby: Copper[][] = Array.from({ length: w * h }, () => []);
  const lay = (c: Copper) => {
    const reach = c.r + VIA_R + CLEARANCE + SNAP * 1.5;
    const [l, r] = [Math.min(c.a.x, c.b.x) - reach, Math.max(c.a.x, c.b.x) + reach], [t, b] = [Math.min(c.a.y, c.b.y) - reach, Math.max(c.a.y, c.b.y) + reach];
    for (let y = Math.max(0, Math.ceil(t / SNAP) - y0); y < h && (y + y0) * SNAP <= b; y++) for (let x = Math.max(0, Math.ceil(l / SNAP) - x0); x < w && (x + x0) * SNAP <= r; x++) nearby[y * w + x]!.push(c);
  };
  board.copper.forEach(lay);
  const drilled = [...mountingHoles(pcb).map((p) => ({ ...p, r: HOLE.r })), ...board.parts.flatMap(pegHoles)].map((p): Copper => ({ kind: 'hole', id: 'hole', a: p, b: p, r: p.r, layer: 'both', net: 'hole' }));
  drilled.forEach(lay);
  const barred = new Uint8Array(w * h);
  for (const k of board.parts.flatMap((p) => keepOut(p) ?? [])) for (let n = 0; n < w * h; n++) { const p = pointOf(n); if (p.x > k.x - VIA_R && p.x < k.x + k.w + VIA_R && p.y > k.y - VIA_R && p.y < k.y + k.h + VIA_R) barred[n] = 1; }
  // Well inside, there's no need to measure to the edge at every step.
  const deep = Uint8Array.from({ length: w * h }, (_, n) => Number(insideEdge(o, pointOf(n), VIA_R + EDGE + SNAP * 1.5)));
  const clear = (node: number, a: Point, b: Point, r: number, layer: Layer | 'both', net: string) =>
    !barred[node] && (deep[node] || insideEdge(o, a, r + EDGE, b)) && nearby[node]!.every((c) => c.net === net || !sameLayer(c.layer, layer) || segmentDistance(a, b, c.a, c.b) >= c.r + r + CLEARANCE - 0.001);

  /** The same for a line of any length. */
  const all: Copper[] = [...board.copper, ...drilled];
  const free = (a: Point, b: Point, r: number, layer: Layer, net: string) => insideEdge(o, a, r + EDGE, b) && all.every((c) => c.net === net || !sameLayer(c.layer, layer) || segmentDistance(a, b, c.a, c.b) >= c.r + r + CLEARANCE - 0.001);
  const strong = new Set(board.pads.filter((p) => p.pin.kind === 'ground' || p.pin.kind.startsWith('power')).map((p) => p.net));

  const tracks = [...pcb.tracks], vias = [...pcb.vias], failed: string[] = [];
  const cost = new Float64Array(w * h * 2), from = new Int32Array(w * h * 2), dir = new Int8Array(w * h * 2);

  for (const net of order) {
    // The separate pieces of this net, each a set of copper.
    const own = board.copper.filter((c) => c.net === net);
    const needed = new Map<string, Copper[]>();
    const links = board.missing.filter((m) => m.net === net);
    const poured = board.fill?.net === net ? board.fill : undefined;
    board.copper.forEach((c, i) => { if (c.net === net) { const root = String(board.groups[i]); needed.set(root, [...(needed.get(root) ?? []), c]); } });
    const rootOf = new Map([...needed].map(([root, g]) => [g, Number(root)]));
    const wired = new Set(board.pads.filter((p) => p.net === net && p.wired).map((p) => p.key));
    const groups = [...needed.values()].filter((g) => g.some((c) => c.kind === 'pad' && wired.has(c.id)));
    if (!links.length || groups.length < 2) continue;

    /** Grid points where a track can meet this copper, and the exact spot on it. */
    const doors = (group: Copper[], TRACK_R: number) => {
      const found = new Map<number, Point[]>();
      for (const c of group) for (const p of c.a === c.b ? [c.a] : [c.a, c.b]) {
        const gx = p.x / SNAP - x0, gy = p.y / SNAP - y0;
        for (const x of new Set([Math.floor(gx + 0.01), Math.ceil(gx - 0.01)])) for (const y of new Set([Math.floor(gy + 0.01), Math.ceil(gy - 0.01)])) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const node = y * w + x;
          for (const [l, layer] of LAYERS.entries()) if (sameLayer(c.layer, layer) && !barred[node] && free(p, pointOf(node), TRACK_R, layer, net)) found.set(node * 2 + l, [p]);
        }
      }
      // Between fine legs the grid may not line up, so a track may also leave straight out from the end of a pad.
      if (flat) for (const c of group) {
        if (c.kind !== 'pad' || c.a === c.b) continue;
        const long = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y);
        if (long < 0.01) continue;
        const u = { x: (c.b.x - c.a.x) / long, y: (c.b.y - c.a.y) / long };
        for (const [from, s] of [[c.a, -1], [c.b, 1]] as const) for (const far of [0.4, 0.8, 1.2]) {
          const out = { x: from.x + s * u.x * (c.r + far * MM), y: from.y + s * u.y * (c.r + far * MM) };
          const gx = out.x / SNAP - x0, gy = out.y / SNAP - y0;
          for (const [l, layer] of LAYERS.entries()) {
            if (!sameLayer(c.layer, layer) || !free(from, out, TRACK_R, layer, net)) continue;
            for (const x of [Math.floor(gx), Math.ceil(gx)]) for (const y of [Math.floor(gy), Math.ceil(gy)]) {
              const node = y * w + x;
              if (x < 0 || y < 0 || x >= w || y >= h || barred[node] || found.has(node * 2 + l) || !free(out, pointOf(node), TRACK_R, layer, net)) continue;
              found.set(node * 2 + l, [from, out]);
            }
          }
        }
      }
      return found;
    };
    const throughHoles = new Set([...own.filter((c) => c.layer === 'both')].map((c) => `${c.a.x},${c.a.y}`));

    // Power goes on wide tracks where they fit.
    const widths = !fine ? [TRACK_R] : strong.has(net) ? [TRACK_R, THIN_R] : [THIN_R];
    let tries = 0;
    while (groups.length > 1) {
      const group = groups.shift()!, width = widths[tries]!;
      const starts = doors(group, width), goals = new Map<number, { spot: Point[]; group: number }>();
      groups.forEach((g, i) => { for (const [state, spot] of doors(g, width)) goals.set(state, { spot, group: i }); });
      if (poured) for (let n = 0; n < w * h; n++) for (const [l, layer] of LAYERS.entries()) {
        const piece = poured.pieceAt(layer, pointOf(n)), root = piece === undefined ? -1 : poured.group(piece), i = root < 0 ? -1 : groups.findIndex((g) => rootOf.get(g) === root);
        if (i >= 0 && !goals.has(n * 2 + l)) goals.set(n * 2 + l, { spot: [], group: i });
      }
      cost.fill(Infinity);
      from.fill(-1);
      dir.fill(-1);
      const heap = new Heap();
      for (const state of starts.keys()) { cost[state] = 0; heap.push(0, state); }
      const done = new Uint8Array(w * h * 2);
      let end = -1;
      while (heap.size) {
        const state = heap.pop();
        if (done[state]) continue;
        done[state] = 1;
        if (goals.has(state)) { end = state; break; }
        const node = state >> 1, l = state & 1, x = node % w, y = (node / w) | 0, at = pointOf(node);
        const relax = (next: number, step: number, d: number) => { const total = cost[state]! + step; if (total < cost[next]! - 1e-9) { cost[next] = total; from[next] = state; dir[next] = d; heap.push(total, next); } };
        STEPS.forEach(([dx, dy], d) => {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
          const next = ny * w + nx;
          if (done[next * 2 + l] || barred[next] || !clear(node, at, pointOf(next), width, LAYERS[l]!, net)) return;
          relax(next * 2 + l, (dx && dy ? 14.1 : 10) + (dir[state] === -1 || dir[state] === d ? 0 : TURN), d);
        });
        const through = throughHoles.has(`${at.x},${at.y}`);
        if (!done[state ^ 1] && (through || clear(node, at, at, VIA_R, 'both', net))) relax(state ^ 1, through ? 1 : VIA, -1);
      }
      if (end < 0) {
        if (tries + 1 < widths.length) { tries++; groups.unshift(group); continue; }
        tries = 0;
        failed.push(net);
        continue;
      }
      tries = 0;

      const path: Path = [];
      let state = end;
      for (; from[state] !== -1; state = from[state]!) path.push({ layer: LAYERS[state & 1]!, at: pointOf(state >> 1) });
      path.push({ layer: LAYERS[state & 1]!, at: pointOf(state >> 1) });
      path.reverse();
      const goal = goals.get(end)!;
      const first = path[0]!.layer, last = path.at(-1)!.layer;
      path.unshift(...starts.get(state)!.map((at) => ({ layer: first, at })));
      path.push(...goal.spot.toReversed().map((at) => ({ layer: last, at })));

      const added: Copper[] = [];
      let run: Point[] = [path[0]!.at];
      const finish = (layer: Layer) => {
        const points = straight(run);
        if (points.length < 2) return;
        const id = newId();
        tracks.push({ id, layer, points, ...(width !== TRACK_R && { r: width }) });
        points.slice(1).forEach((b, i) => added.push({ kind: 'track', id, a: points[i]!, b, r: width, layer, net }));
      };
      for (let i = 1; i < path.length; i++) {
        const [p, q] = [path[i - 1]!, path[i]!];
        if (p.layer === q.layer) { run.push(q.at); continue; }
        finish(p.layer);
        if (!throughHoles.has(`${p.at.x},${p.at.y}`)) {
          const via = { id: newId(), ...p.at };
          vias.push(via);
          throughHoles.add(`${p.at.x},${p.at.y}`);
          added.push({ kind: 'via', id: via.id, a: p.at, b: p.at, r: VIA_R, layer: 'both', net });
        }
        run = [q.at];
      }
      finish(path.at(-1)!.layer);
      added.forEach(lay);
      all.push(...added);
      const joined = [...groups[goal.group]!, ...group, ...added];
      rootOf.set(joined, rootOf.get(groups[goal.group]!)!);
      groups[goal.group] = joined;
    }
  }
  return { next: { ...pcb, tracks, vias }, failed };
}

/** Without the points in the middle of a straight run. */
function straight(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const a = out.at(-2), b = out.at(-1);
    if (b && Math.hypot(b.x - p.x, b.y - p.y) < 0.01) continue;
    if (a && b && Math.abs((b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x)) < 0.01 && (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) > 0) out.pop();
    out.push(p);
  }
  return out;
}
