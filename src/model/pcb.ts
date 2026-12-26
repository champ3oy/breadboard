import { isBreadboard } from './breadboard.ts';
import { defOf } from './catalog.ts';
import { type Issue, partNames } from './checks.ts';
import { circle, circleAround, CORNER, cornerOf, cornersOf, type Edge, edgeLine, fitShape, hexagon, insideEdge, MOST_CORNERS, polygon, segmentDistance, type Shape } from './edge.ts';
import { type Fill, pour } from './fill.ts';
import { boardBody, footprintOf, keepOut, PAD_R, padsOf, type PadSpot, pegHoles } from './footprint.ts';
import { textLines } from './font.ts';
import { type Box, pinAt, type Point, SNAP } from './geometry.ts';
import { buildNets, type Nets } from './nets.ts';
import { portsOf } from './ports.ts';
import { meet, pairKey, stackOf } from './stack.ts';
import { type Circuit, MM, type Part } from './types.ts';

/**
 * A board for a circuit. Positions use the circuit's scale (MM units to a millimetre). Which tracks belong together
 * is never stored: it's worked out from what touches what, so the board can't disagree with the circuit unnoticed.
 */
export { edgeLine, insideEdge, PAD_R, padsOf, segmentDistance };
export type Layer = 'top' | 'bottom';
export type Placed = { id: string; x: number; y: number; rot: Part['rot'] };
/** `r` is half its width, where that isn't the usual. */
export type Track = { id: string; layer: Layer; points: Point[]; r?: number };
export type Via = { id: string; x: number; y: number };
export type Pcb = { circuit: string | null; outline: Edge; holes: boolean; /** Cut close to the parts, with no space or screw holes around them. */ tight?: boolean; /** Fill what's empty with copper that joins the grounds. */ fill?: boolean; /** Pairs of parts meant to stand one above the other. */ stacked?: string[]; parts: Placed[]; tracks: Track[]; vias: Via[] };

export const VIA_R = 0.4 * MM, TRACK_R = 0.2 * MM, CLEARANCE = 0.2 * MM, EDGE = 0.4 * MM;
/** Tracks to chips with fine legs are half as wide, with a smaller gap that factories still make without extra cost. */
export const THIN_R = 0.1 * MM, FINE_CLEARANCE = 0.15 * MM;
export const trackR = (t: Track) => t.r ?? TRACK_R;
export const clearanceOf = (parts: Part[]) => (parts.some((p) => defOf(p.type).footprint) ? FINE_CLEARANCE : CLEARANCE);
export const HOLE = { r: 1.6 * MM, inset: 3.5 * MM };
const TIGHT_CORNER = 1 * MM;
export const TRACK_GRID = SNAP / 2;
const GAP = 4 * SNAP, MARGIN = 6 * MM;

export const blankPcb = (circuit: string | null): Pcb => ({ circuit, outline: { x: 0, y: 0, w: 50 * MM, h: 40 * MM }, holes: true, parts: [], tracks: [], vias: [] });

export function parsePcb(text: string): Pcb {
  const raw = JSON.parse(text) as Pcb;
  const num = (...v: unknown[]) => v.every((n) => Number.isFinite(n));
  const ok = raw && num(raw.outline?.x, raw.outline?.y, raw.outline?.w, raw.outline?.h) && Array.isArray(raw.parts) && raw.parts.every((p) => num(p.x, p.y) && [0, 1, 2, 3].includes(p.rot))
    && Array.isArray(raw.tracks) && raw.tracks.every((t) => (t.layer === 'top' || t.layer === 'bottom') && Array.isArray(t.points) && t.points.every((p) => num(p.x, p.y)) && (t.r === undefined || num(t.r)))
    && (raw.stacked === undefined || (Array.isArray(raw.stacked) && raw.stacked.every((k) => typeof k === 'string')))
    && (raw.outline.shape === undefined || raw.outline.shape === 'round' || ((raw.outline.shape === 'hexagon' || raw.outline.shape === 'custom') && Array.isArray(raw.outline.points) && raw.outline.points.length >= 3 && raw.outline.points.length <= MOST_CORNERS && raw.outline.points.every((p) => num(p.x, p.y))))
    && Array.isArray(raw.vias) && raw.vias.every((v) => num(v.x, v.y));
  if (!ok) throw new Error('This file isn’t a breadboard PCB.');
  return raw;
}

/** These sit beside the board on a cable, so all they need on it is a connector. */
export const offBoard = (type: string) => defOf(type).category === 'Power' || type === 'servo' || type === 'soil';

/** The parts of the circuit, where they are on the board. */
export function placedParts(pcb: Pcb, circuit: Circuit): Part[] {
  const at = new Map(pcb.parts.map((p) => [p.id, p]));
  return circuit.parts.flatMap((p) => { const place = at.get(p.id); return place ? [{ ...p, x: place.x, y: place.y, rot: place.rot }] : []; });
}

/** The room a part takes on the board. */
export function footprintBox(part: Part): Box {
  const spare = (footprintOf(part) ? 0.25 : 0.6) * MM, spots = padsOf(part).flatMap((p) => [p.a, p.b].map((q) => ({ ...q, r: p.r + spare })));
  const x = Math.min(...spots.map((p) => p.x - p.r)), y = Math.min(...spots.map((p) => p.y - p.r));
  const pads = { x, y, w: Math.max(...spots.map((p) => p.x + p.r)) - x, h: Math.max(...spots.map((p) => p.y + p.r)) - y };
  if (offBoard(part.type)) return pads;
  const b = boardBody(part), left = Math.min(b.x, x), top = Math.min(b.y, y);
  return { x: left, y: top, w: Math.max(b.x + b.w, x + pads.w) - left, h: Math.max(b.y + b.h, y + pads.h) - top };
}

/** The outline of that room: a circle for a round part. */
export function footprintShape(part: Part, grow = 0): Point[] {
  const b = footprintBox(part), N = 96;
  if (defOf(part.type).round) return Array.from({ length: N + 1 }, (_, i) => { const a = ((i % N) / N) * 2 * Math.PI, r = b.w / 2; return { x: b.x + r + (r + grow) * Math.cos(a), y: b.y + b.h / 2 + (r + grow) * Math.sin(a) }; });
  const [l, t, r, d] = [b.x - grow, b.y - grow, b.x + b.w + grow, b.y + b.h + grow];
  return [{ x: l, y: t }, { x: r, y: t }, { x: r, y: d }, { x: l, y: d }, { x: l, y: t }];
}

/** The height of printed names, and about how wide each letter is. */
const TEXT = 1.2 * MM;
const nameAbove = (part: Part, name: string) => { const b = footprintBox(part); return b.h < 6 * MM || offBoard(part.type) || b.w < name.length * TEXT; };

const LETTER: Record<string, string> = { resistor: 'R', capacitor: 'C', led: 'D', ss14: 'D', button: 'SW', 'usb-c-socket': 'J', 'jst-battery': 'J', ao3400a: 'Q', mmbt3904: 'Q' };
/** What's printed beside each part. Small flat ones get a letter and a number, as on factory boards, unless they have a short name of their own. */
export function printedNames(parts: Part[]): Map<string, string> {
  const names = partNames(parts), count = new Map<string, number>();
  return new Map(parts.map((p) => {
    if (!footprintOf(p)) return [p.id, names.get(p.id)!];
    const letter = LETTER[p.type] ?? 'U', n = (count.get(letter) ?? 0) + 1;
    count.set(letter, n);
    return [p.id, p.name && p.name.length <= 8 ? p.name : `${letter}${n}`];
  }));
}

/** Brings the board up to date: new parts are laid out in rows below what's there, and parts that are gone leave. */
export function syncPcb(pcb: Pcb, circuit: Circuit): Pcb {
  const known = new Set(pcb.parts.map((p) => p.id)), current = new Set(circuit.parts.map((p) => p.id));
  // A breadboard is for trying things out: the board takes its place.
  const fresh = circuit.parts.filter((p) => !isBreadboard(p.type) && !known.has(p.id));
  const kept = pcb.parts.filter((p) => current.has(p.id));
  if (!fresh.length && kept.length === pcb.parts.length) return pcb;
  const first = !kept.length, margin = marginOf(pcb);
  const names = printedNames(circuit.parts);
  const sizes = fresh.map((p) => {
    const part = { ...p, x: 0, y: 0, rot: 0 as const }, b = footprintBox(part);
    // A name printed above a narrow part needs its room too.
    const w = Math.max(b.w, nameAbove(part, names.get(p.id)!) ? names.get(p.id)!.length * TEXT : 0);
    return { part, box: { ...b, x: b.x - (w - b.w) / 2, w } };
  }).sort((a, b) => b.box.h - a.box.h);
  const area = sizes.reduce((sum, s) => sum + (s.box.w + GAP) * (s.box.h + GAP), 0);
  const width = Math.max(first ? Math.sqrt(area) * 1.35 : pcb.outline.w - 2 * margin, ...sizes.map((s) => s.box.w));
  const left = pcb.outline.x + margin;
  let x = left, row = 0;
  let y = first ? pcb.outline.y + margin : Math.max(...placedParts({ ...pcb, parts: kept }, circuit).map((p) => { const b = footprintBox(p); return b.y + b.h; })) + GAP;
  const up = (v: number) => Math.ceil(v / SNAP) * SNAP;
  const placed = sizes.map(({ part, box }): Placed => {
    if (x > left && x + box.w > left + width) { x = left; y += row + GAP; row = 0; }
    const at = { id: part.id, x: up(x - box.x), y: up(y - box.y), rot: 0 as const };
    x += box.w + GAP;
    row = Math.max(row, box.h);
    return at;
  });
  const next = pruneTracks({ ...pcb, parts: [...kept, ...placed] }, circuit);
  return fresh.length ? growOutline(next, circuit, first) : next;
}

const marginOf = (pcb: Pcb) => (pcb.tight ? 0 : MARGIN);

/** Makes the edge fit the parts. Without `exact` it only ever grows, and a shape someone drew is left as it is. */
export function growOutline(pcb: Pcb, circuit: Circuit, exact: boolean): Pcb {
  const parts = placedParts(pcb, circuit), boxes = parts.map(footprintBox);
  if (!boxes.length) return pcb;
  if (pcb.tight) {
    // Nothing spare, but every pin still needs its copper inside the edge, and every name its room.
    for (const p of parts) for (const pad of padsOf(p)) for (const at of [pad.a, pad.b]) { const r = pad.r + EDGE; boxes.push({ x: at.x - r, y: at.y - r, w: 2 * r, h: 2 * r }); }
    for (const line of printing(pcb, circuit).flatMap((p) => [...p.shape, ...p.text])) for (const p of line) boxes.push({ x: p.x, y: p.y, w: 0, h: 0 });
  }
  const MARGIN = marginOf(pcb);
  if (pcb.outline.shape) {
    const o = pcb.outline, must = [...parts.flatMap((p) => footprintShape(p)), ...(pcb.tight ? boxes.slice(parts.length).flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }]) : [])];
    if (!exact && (o.shape === 'custom' || must.every((p) => insideEdge(o, p, MARGIN)))) return pcb;
    if (o.shape !== 'round') return { ...pcb, outline: fitShape(o, must, MARGIN) };
    const { c, r } = circleAround([...must, ...(exact ? [] : edgeLine({ ...o, x: o.x + MARGIN, y: o.y + MARGIN, w: o.w - 2 * MARGIN, h: o.h - 2 * MARGIN }))]);
    const heads = pcb.holes && !pcb.tight ? MM : 0; // On a circle the screws come closer to the parts, and their heads need room.
    return { ...pcb, outline: circle(c, (Math.max(10, Math.ceil((2 * (r + MARGIN + heads)) / MM - 0.001)) * MM) / 2) };
  }
  const o = pcb.outline, seen = exact ? [] : [{ x: o.x + MARGIN, y: o.y + MARGIN, w: o.w - 2 * MARGIN, h: o.h - 2 * MARGIN }];
  const all = [...boxes, ...seen];
  const x = Math.min(...all.map((b) => b.x)) - MARGIN, y = Math.min(...all.map((b) => b.y)) - MARGIN;
  const whole = (v: number) => Math.ceil(v / MM - 0.001) * MM;
  return { ...pcb, outline: { ...(o.r !== undefined && o.r !== TIGHT_CORNER ? { r: o.r } : pcb.tight && { r: TIGHT_CORNER }), x, y, w: whole(Math.max(...all.map((b) => b.x + b.w)) + MARGIN - x), h: whole(Math.max(...all.map((b) => b.y + b.h)) + MARGIN - y) } };
}

/** Takes away tracks that a new edge, or its screw holes, would cut into. */
export function trimTracks(pcb: Pcb, circuit: Circuit): Pcb {
  const screws = mountingHoles(pcb);
  const fits = (a: Point, b: Point, r: number) => insideEdge(pcb.outline, a, r + EDGE, b) && screws.every((h) => segmentDistance(h, h, a, b) >= HOLE.r + r + CLEARANCE);
  const tracks = pcb.tracks.filter((t) => t.points.every((p, i) => fits(t.points[Math.max(0, i - 1)]!, p, trackR(t)))), vias = pcb.vias.filter((v) => fits(v, v, VIA_R));
  return tracks.length === pcb.tracks.length && vias.length === pcb.vias.length ? pcb : pruneTracks({ ...pcb, tracks, vias }, circuit);
}
/** Gives the board its border and screw holes, or cuts it close to the parts. */
export const setBorder = (pcb: Pcb, circuit: Circuit, on: boolean): Pcb => trimTracks(growOutline({ ...pcb, tight: !on, holes: on }, circuit, true), circuit);

/** Cuts the board to another shape, around its parts. `custom` starts from the shape it has, for someone to change. */
export function setShape(pcb: Pcb, circuit: Circuit, shape: Shape | 'rectangle'): Pcb {
  const o = pcb.outline;
  if ((o.shape ?? 'rectangle') === shape) return pcb;
  if (shape === 'custom') return { ...pcb, tight: false, outline: polygon('custom', cornersOf(o), o.shape === 'round' ? o.w / 2 : cornerOf(o)) };
  const c = { x: o.x + o.w / 2, y: o.y + o.h / 2 }, small = Math.min(o.w, o.h) / 2;
  const outline: Edge = shape === 'round' ? circle(c, small) : shape === 'hexagon' ? polygon('hexagon', hexagon(c, small)) : { x: o.x, y: o.y, w: o.w, h: o.h };
  return trimTracks(growOutline({ ...pcb, outline }, circuit, true), circuit);
}

/** Rounds the corners by another amount. */
export const setCorners = (pcb: Pcb, r: number): Pcb => { const o = pcb.outline; return { ...pcb, outline: o.points ? polygon(o.shape as 'custom', o.points, r) : { ...o, r } }; };

export function mountingHoles({ outline: o, holes }: Pcb): Point[] {
  if (!holes) return [];
  const { inset } = HOLE, r = cornerOf(o);
  const four = (l: number, t: number, w: number, h: number, d: number) => [{ x: l + d, y: t + d }, { x: l + w - d, y: t + d }, { x: l + d, y: t + h - d }, { x: l + w - d, y: t + h - d }];
  if (o.shape === 'round') return four(o.x, o.y, o.w, o.h, o.w / 2 - (o.w / 2 - inset) * Math.SQRT1_2);
  // A very round corner pushes its hole further in.
  if (!o.points) return four(o.x, o.y, o.w, o.h, r > inset ? r - (r - inset) * Math.SQRT1_2 : inset);
  const points = o.points, n = points.length;
  const spots = points.flatMap((p, i) => {
    // In from the corner, halfway between its sides, until there's room.
    const [u, v] = [points[(i + n - 1) % n]!, points[(i + 1) % n]!].map((q) => { const d = Math.hypot(q.x - p.x, q.y - p.y); return { x: (q.x - p.x) / d, y: (q.y - p.y) / d }; });
    const m = Math.hypot(u!.x + v!.x, u!.y + v!.y);
    if (m < 0.05) return [];
    for (let d = inset; d < Math.min(o.w, o.h) / 2; d += MM / 4) { const at = { x: p.x + ((u!.x + v!.x) / m) * d, y: p.y + ((u!.y + v!.y) / m) * d }; if (insideEdge(o, at, inset)) return [at]; }
    return [];
  });
  // Four are plenty: the ones furthest apart.
  const chosen = spots.slice(0, 1), gap = (p: Point) => Math.min(...chosen.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
  while (chosen.length && chosen.length < 4) { const next = spots.reduce((a, b) => (gap(b) > gap(a) ? b : a)); if (gap(next) < 4 * HOLE.r) break; chosen.push(next); }
  return chosen;
}

// ---------------------------------------------------------------- Copper

/** Copper as a thick line; a pad or via is one of no length. */
export type Copper = { kind: 'pad' | 'track' | 'via' | 'hole'; id: string; a: Point; b: Point; r: number; layer: Layer | 'both'; net: string };
export type Pad = PadSpot & { key: string; part: Part; net: string; wired: boolean };
export type Missing = { net: string; a: Point; b: Point; keys: [string, string] };
export type Board = { parts: Part[]; pads: Pad[]; copper: Copper[]; missing: Missing[]; issues: Issue[]; wanted: number; nets: Nets; /** For each piece of copper, a number shared by all it's joined to. */ groups: number[]; fill?: Fill & { net: string; group: (piece: number) => number } };

function pointToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
export const sameLayer = (a: Layer | 'both', b: Layer | 'both') => a === 'both' || b === 'both' || a === b;
const gapBetween = (p: Copper, q: Copper) => segmentDistance(p.a, p.b, q.a, q.b) - p.r - q.r;

/** Reads the board: which copper is joined, what's still missing, and what would go wrong if it were made. */
export function readBoard(pcb: Pcb, circuit: Circuit): Board {
  const parts = placedParts(pcb, circuit), names = partNames(circuit.parts), nets = buildNets(circuit);
  const clearance = clearanceOf(parts);
  const pads: Pad[] = parts.flatMap((part) => padsOf(part).map((spot) => {
    const key = `${part.id}:${spot.pin.id}`;
    // A pad that has to be joined on the board is wanted as soon as any of its signal's pins is wired.
    const wired = nets.wired.has(key) || (!!spot.pin.apart && defOf(part.type).pins.some((p) => p.join === spot.pin.join && nets.wired.has(`${part.id}:${p.id}`)));
    return { ...spot, key, part, net: nets.of(part.id, spot.pin.id).id, wired };
  }));
  const copper: Copper[] = [
    ...pads.map((p): Copper => ({ kind: 'pad', id: p.key, a: p.a, b: p.b, r: p.r, layer: p.layer, net: p.net })),
    ...pcb.vias.map((v): Copper => ({ kind: 'via', id: v.id, a: v, b: v, r: VIA_R, layer: 'both', net: '' })),
    ...pcb.tracks.flatMap((t) => t.points.slice(1).map((b, i): Copper => ({ kind: 'track', id: t.id, a: t.points[i]!, b, r: trackR(t), layer: t.layer, net: '' }))),
  ];

  // Join what touches, and pins that are one piece of metal inside a part.
  const parent = copper.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const joins = new Map<string, number>();
  pads.forEach((p, i) => {
    if (!p.pin.join || p.pin.apart) return;
    const key = `${p.part.id}:${p.pin.join}`, first = joins.get(key);
    if (first === undefined) joins.set(key, i); else parent[find(i)] = find(first);
  });
  const near: [number, number, number][] = [];
  for (let i = 0; i < copper.length; i++) for (let j = Math.max(i + 1, pads.length); j < copper.length; j++) {
    const p = copper[i]!, q = copper[j]!, reach = p.r + q.r + clearance;
    if (!sameLayer(p.layer, q.layer)
      || Math.min(p.a.x, p.b.x) - Math.max(q.a.x, q.b.x) > reach || Math.min(q.a.x, q.b.x) - Math.max(p.a.x, p.b.x) > reach
      || Math.min(p.a.y, p.b.y) - Math.max(q.a.y, q.b.y) > reach || Math.min(q.a.y, q.b.y) - Math.max(p.a.y, p.b.y) > reach) continue;
    const gap = gapBetween(p, q);
    if (gap < 0) parent[find(i)] = find(j);
    else if (gap < clearance - 0.01) near.push([i, j, gap]);
  }
  const islands = new Map<number, Pad[]>();
  pads.forEach((p, i) => { const root = find(i); islands.set(root, [...(islands.get(root) ?? []), p]); });
  copper.forEach((c, i) => { if (!c.net) c.net = islands.get(find(i))?.[0]?.net ?? `loose:${find(i)}`; });

  // The fill stays clear of everything else, so it can only join grounds.
  const drills = [...mountingHoles(pcb).map((p) => ({ ...p, r: HOLE.r })), ...parts.flatMap(pegHoles)];
  let fill: Board['fill'];
  const grounds = pcb.fill ? pads.filter((p) => p.pin.kind === 'ground' && p.wired) : [];
  if (grounds.length) {
    const tally = new Map<string, number>();
    for (const p of grounds) tally.set(p.net, (tally.get(p.net) ?? 0) + 1);
    const net = [...tally].sort((a, b) => b[1] - a[1])[0]![0];
    const poured = pour(pcb.outline, [...copper.map((c) => ({ ...c, own: c.net === net, pad: c.kind === 'pad' })), ...drills.map((d) => ({ a: d, b: d, r: d.r, layer: 'both' as const, own: false, pad: false }))],
      parts.flatMap((p) => keepOut(p) ?? []), clearance + 0.1 * MM);
    const seat = new Map<number, number>();
    for (const [i, pieces] of poured.joins) for (const piece of pieces) { const first = seat.get(piece); if (first === undefined) seat.set(piece, i); else parent[find(i)] = find(first); }
    fill = { ...poured, net, group: (piece) => { const i = seat.get(piece); return i === undefined ? -1 : find(i); } };
  }

  const issues: Issue[] = [];
  const say = (p: Pad) => `${names.get(p.part.id)} ${p.pin.label === '–' ? 'minus' : p.pin.label === '+' ? 'plus' : p.pin.label}`;
  const add = (severity: Issue['severity'], id: string, title: string, detail: string, pins: string[] = [], ids: string[] = []) => { if (!issues.some((i) => i.id === id)) issues.push({ id, severity, title, detail, pins, parts: ids }); };

  for (const [root, group] of islands) {
    const other = group.find((p) => p.net !== group[0]!.net);
    if (other) add('error', `short:${root}`, `Tracks join ${say(group[0]!)} to ${say(other)}`, 'They aren’t joined in the circuit. Delete the track that touches both.', [group[0]!.key, other.key], [group[0]!.part.id, other.part.id]);
  }
  const crowded = near.filter(([i, j]) => find(i) !== find(j) && copper[i]!.net !== copper[j]!.net);
  if (crowded.length) add('error', 'clearance', crowded.length === 1 ? 'Two pieces of copper are too close' : `Copper is too close in ${crowded.length} places`, `A factory needs at least ${Math.round((clearance / MM) * 100) / 100} mm between them. Move or redraw the track.`,
    crowded.flatMap(([i, j]) => [copper[i]!, copper[j]!].map((c) => c.id)));

  const o = pcb.outline;
  for (const part of parts) {
    if (pads.some((p) => p.part.id === part.id && !insideEdge(o, p.a, p.r + (p.hole && p.hole.a !== p.hole.b && footprintOf(part) ? 0 : EDGE), p.b))) add('error', `outside:${part.id}`, `${names.get(part.id)} is off the board`, 'Some of its pins have no board under them. Move it in, or make the board bigger.', [], [part.id]);
  }
  if (copper.some((c) => c.kind !== 'pad' && !insideEdge(o, c.a, c.r + EDGE, c.b))) add('error', 'edge', 'A track runs too close to the edge', 'Keep copper at least 0.4 mm inside, or it can be cut when the board is made.');
  if (mountingHoles(pcb).some((h) => copper.some((c) => segmentDistance(h, h, c.a, c.b) < HOLE.r + c.r + clearance - 0.01))) add('error', 'holes', 'A mounting hole cuts into copper', 'Move what’s in that corner, make the board bigger, or turn the holes off.');
  for (const part of parts) {
    if (pegHoles(part).some((h) => copper.some((c) => c.kind !== 'pad' && segmentDistance(h, h, c.a, c.b) < h.r + c.r + clearance - 0.01))) add('error', `peg:${part.id}`, `A track crosses a hole under ${names.get(part.id)}`, 'The part has a peg that goes through the board there. Move the track.', [], [part.id]);
    const keep = keepOut(part);
    if (keep && copper.some((c) => c.kind !== 'pad' && meet(keep, { x: Math.min(c.a.x, c.b.x) - c.r, y: Math.min(c.a.y, c.b.y) - c.r, w: Math.abs(c.a.x - c.b.x) + 2 * c.r, h: Math.abs(c.a.y - c.b.y) + 2 * c.r }))) add('warning', `antenna:${part.id}`, `Copper runs under ${names.get(part.id)}’s antenna`, 'It weakens the Wi-Fi and Bluetooth signal. Keep that end of the module clear, best at the edge of the board.', [], [part.id]);
  }
  for (const part of parts) if (part.type === 'usb-c-socket') {
    const { at, out } = portsOf(part, 0)[0]!, past = { x: (at.x + out.x) * MM, y: (at.y + out.y) * MM };
    if (insideEdge(o, past, 0)) add('warning', `port:${part.id}`, `${names.get(part.id)} doesn’t reach the edge`, 'A cable couldn’t plug in. Turn it so that its open side faces out, and move it to the edge of the board.', [], [part.id]);
  }
  const boxes = parts.map((part) => ({ part, box: footprintBox(part) }));
  boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => {
    if (!meet(p.box, q.box)) return;
    const key = pairKey(p.part.id, q.part.id), { lower, upper, problem } = stackOf(p.part, q.part), [low, high] = [names.get(lower.id), names.get(upper.id)], ids = [p.part.id, q.part.id];
    if (problem === 'flat') add('warning', `overlap:${key}`, `${low} and ${high} overlap`, 'They won’t both fit. Move one of them.', [], ids);
    else if (problem === 'pins') add('warning', `overlap:${key}`, `${high} can’t stand above ${low} here`, `Its pins would come down onto ${low}. Move one so that the pins are beside it.`, [], ids);
    else if (!pcb.stacked?.includes(key)) issues.push({ id: `overlap:${key}`, severity: 'warning', title: `${low} and ${high} overlap`, detail: `${high} can stand above on tall headers. If that’s what you want, mark them as stacked.`, pins: [], parts: ids, stack: key });
  }));

  // What the circuit joins and the copper doesn't yet, as the shortest set of links.
  const missing: Missing[] = [];
  let wanted = 0;
  const byNet = new Map<string, Map<number, Pad[]>>();
  pads.forEach((p, i) => { const net = byNet.get(p.net) ?? new Map<number, Pad[]>(); byNet.set(p.net, net.set(find(i), [...(net.get(find(i)) ?? []), p])); });
  for (const [net, groups] of byNet) {
    const needed = [...groups.values()].filter((g) => g.some((p) => p.wired));
    const separate = new Set(needed.flat().filter((p) => p.wired).map((p) => `${p.part.id}:${p.pin.apart ? p.pin.id : p.pin.join ?? p.pin.id}`)).size;
    wanted += Math.max(0, separate - 1);
    const joined = needed.slice(0, 1), rest = needed.slice(1);
    while (rest.length) {
      let best: { d: number; a: Pad; b: Pad; i: number } | undefined;
      rest.forEach((g, i) => { for (const b of g) for (const j of joined) for (const a of j) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (!best || d < best.d) best = { d, a, b, i }; } });
      missing.push({ net, a: best!.a, b: best!.b, keys: [best!.a.key, best!.b.key] });
      joined.push(rest.splice(best!.i, 1)[0]!);
    }
  }
  if (missing.length) add('warning', 'missing', missing.length === 1 ? '1 connection has no track yet' : `${missing.length} connections have no track yet`, 'The thin lines show which. Choose Route to draw them, or drag from pad to pad.', missing.flatMap((m) => m.keys));
  return { parts, pads, copper, missing, issues: issues.sort((a, b) => Number(a.severity !== 'error') - Number(b.severity !== 'error')), wanted, nets, groups: copper.map((_, i) => find(i)), fill };
}

// ---------------------------------------------------------------- Edits

/** Moves or turns parts. Tracks that ended on their pads no longer lead there, so they go. */
export function changeParts(pcb: Pcb, circuit: Circuit, ids: Set<string>, change: (p: Part) => Part): Pcb {
  const moved = placedParts(pcb, circuit).filter((p) => ids.has(p.id));
  const next = new Map(moved.map((p) => { const { id, x, y, rot } = change(p); return [id, { id, x, y, rot }]; }));
  if (moved.every((p) => { const n = next.get(p.id)!; return n.x === p.x && n.y === p.y && n.rot === p.rot; })) return pcb;
  const pads = moved.flatMap(padsOf);
  const onPad = (q: Point) => pads.some((p) => pointToSegment(q, p.a, p.b) < p.r);
  return pruneTracks({ ...pcb, parts: pcb.parts.map((p) => next.get(p.id) ?? p), tracks: pcb.tracks.filter((t) => !onPad(t.points[0]!) && !onPad(t.points.at(-1)!)) }, circuit);
}
/**
 * Drops tracks with an end that leads nowhere, then what that leaves hanging, and vias no track reaches. A track that
 * changes sides is several pieces, so losing one takes the rest of the way with it.
 */
export function pruneTracks(pcb: Pcb, circuit: Circuit): Pcb {
  const pads = placedParts(pcb, circuit).flatMap(padsOf);
  let { tracks } = pcb;
  for (;;) {
    const meets = (t: Track, at: Point, layer: Layer | 'both') => sameLayer(t.layer, layer) && t.points.slice(1).some((b, i) => pointToSegment(at, t.points[i]!, b) < trackR(t) * 2);
    const held = (t: Track, end: Point) => pads.some((p) => sameLayer(p.layer, t.layer) && pointToSegment(end, p.a, p.b) < p.r)
      // With a fill, a ground track may end at a via that goes down to it.
      || (pcb.fill && pcb.vias.some((v) => Math.hypot(v.x - end.x, v.y - end.y) < VIA_R))
      || tracks.some((o) => o !== t && meets(o, end, pcb.vias.some((v) => Math.hypot(v.x - end.x, v.y - end.y) < VIA_R) ? 'both' : t.layer));
    const kept = tracks.filter((t) => held(t, t.points[0]!) && held(t, t.points.at(-1)!));
    if (kept.length === tracks.length) break;
    tracks = kept;
  }
  return { ...pcb, tracks, vias: pcb.vias.filter((v) => tracks.some((t) => t.points.some((p) => Math.hypot(p.x - v.x, p.y - v.y) < VIA_R))) };
}

/** From one point to another along 45° lines: the diagonal first, then straight. */
export function elbow(a: Point, b: Point): Point[] {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.min(Math.abs(dx), Math.abs(dy));
  const mid = { x: a.x + Math.sign(dx) * d, y: a.y + Math.sign(dy) * d };
  return [a, mid, b].filter((p, i, all) => !i || Math.hypot(p.x - all[i - 1]!.x, p.y - all[i - 1]!.y) > 0.01);
}

// ---------------------------------------------------------------- Printing

/** The white printing: outlines, names, and plus signs where direction matters. The same lines go to the factory. */
export function silkscreen(pcb: Pcb, circuit: Circuit): Point[][] {
  const o = pcb.outline, room = 0.4 * MM, inside = (p: Point) => insideEdge(o, p, 0.2 * MM);
  return printing(pcb, circuit).flatMap(({ shape, text }) => {
    // A name moves in from the edge if it can. What still runs over it isn't printed.
    const xs = text.flat().map((p) => p.x), ys = text.flat().map((p) => p.y);
    const nudge = (low: number, high: number, from: number, to: number) => (high - low > to - from ? 0 : Math.max(0, from - low) - Math.max(0, high - to));
    const dx = nudge(Math.min(...xs), Math.max(...xs), o.x + room, o.x + o.w - room), dy = nudge(Math.min(...ys), Math.max(...ys), o.y + room, o.y + o.h - room);
    return [...shape, ...text.map((l) => l.map((p) => ({ x: p.x + dx, y: p.y + dy })))].flatMap((l) => (l.every(inside) ? [l] : cutLine(l, inside)));
  });
}
/** The stretches of a line that are inside. */
function cutLine(line: Point[], inside: (p: Point) => boolean): Point[][] {
  const out: Point[][] = [];
  let run: Point[] = [];
  const end = () => { if (run.length > 1) out.push(run); run = []; };
  line.forEach((b, i) => {
    const a = line[i - 1] ?? b, steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (0.25 * MM)));
    for (let s = i ? 1 : steps; s <= steps; s++) { const p = { x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps }; if (inside(p)) run.push(p); else end(); }
  });
  end();
  return out;
}

/** Everything that would be printed, wherever the edge is. */
function printing(pcb: Pcb, circuit: Circuit): { shape: Point[][]; text: Point[][] }[] {
  const names = printedNames(circuit.parts), all = placedParts(pcb, circuit), taken: Box[] = all.map(footprintBox);
  return all.map((part) => {
    const b = footprintBox(part), name = names.get(part.id)!, def = defOf(part.type);
    const size = TEXT, small = nameAbove(part, name);
    const plus = part.type === 'led' || def.category === 'Power' ? def.pins.find((p) => p.label === '+') : undefined;
    const fp = footprintOf(part), at = plus && !fp ? pinAt(part, plus) : undefined;
    const away = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] } as const;
    const long = name.length * size, up = { x: b.x + b.w / 2, y: b.y - size };
    // Beside a flat part, wherever there's room: above, below, or to a side.
    const spots = fp ? [up, { x: up.x, y: b.y + b.h + size }, { x: b.x + b.w + long / 2 + size * 0.4, y: b.y + b.h / 2 }, { x: b.x - long / 2 - size * 0.4, y: b.y + b.h / 2 }] : [];
    const room = (p: Point): Box => ({ x: p.x - long / 2, y: p.y - size * 0.6, w: long, h: size * 1.2 });
    const at0 = fp ? spots.find((p) => { const r = room(p); return insideEdge(pcb.outline, { x: r.x, y: r.y }, 0) && insideEdge(pcb.outline, { x: r.x + r.w, y: r.y + r.h }, 0) && !taken.some((t) => meet(r, t)); }) ?? up : small ? up : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    taken.push(room(at0));
    return { text: textLines(name, at0, size), shape: [footprintShape(part),
      // A dot beside the first pad says which way round a chip goes.
      ...(fp && def.pins.length > 2 ? [firstPad(part)] : []), ...(fp && plus ? textLines('+', beside(part, plus.id), size) : []),
      ...(at ? textLines('+', { x: at.x + away[at.side][0] * 2.6 * MM, y: at.y + away[at.side][1] * 2.6 * MM }, size) : [])] };
  });
}

/** Just outside the body from a pad, away from the middle. */
function beside(part: Part, pin: string): Point {
  const pad = padsOf(part).find((p) => p.pin.id === pin)!, b = footprintBox(part), dx = pad.x - (b.x + b.w / 2), dy = pad.y - (b.y + b.h / 2);
  return Math.abs(dx) * b.h >= Math.abs(dy) * b.w ? { x: dx < 0 ? b.x - 0.9 * MM : b.x + b.w + 0.9 * MM, y: pad.y } : { x: pad.x, y: dy < 0 ? b.y - 0.9 * MM : b.y + b.h + 0.9 * MM };
}
function firstPad(part: Part): Point[] {
  const { x, y } = beside(part, defOf(part.type).pins[0]!.id), r = 0.25 * MM;
  return Array.from({ length: 9 }, (_, i) => ({ x: x + r * Math.cos((i * Math.PI) / 4), y: y + r * Math.sin((i * Math.PI) / 4) }));
}
