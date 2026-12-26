import { autoroute } from './autoroute.ts';
import { alignToHoles, isBreadboard, rotateParts, withRiders } from './breadboard.ts';
import { defOf, findDef } from './catalog.ts';
import { isOwn } from './own.ts';
import { checkCircuit, type Issue, partNames } from './checks.ts';
import { addWire, newId, newPart, removeItems, WIRE_COLORS, withParts } from './circuits.ts';
import { padsOf, turnOnBoard } from './footprint.ts';
import { pairKey, stackOf } from './stack.ts';
import { type Box, fullBox, pinAt, type Point, rotatePart, SNAP, snap } from './geometry.ts';
import { buildNets, type Node } from './nets.ts';
import { blankPcb, changeParts, elbow, footprintBox, growOutline, type Layer, type Pcb, placedParts, pruneTracks, readBoard, setBorder, setCorners, setShape, trimTracks, printedNames } from './pcb.ts';
import { polygon, resizeEdge, shapeProblem } from './edge.ts';
import { type Circuit, MM, type Part, type Pin, type PinRef } from './types.ts';

/**
 * Circuits and boards as an AI reads and changes them: in words and names, with nothing to see. Each change goes
 * through the same functions as in the editors. Mistakes are thrown as messages that say how to put them right.
 */
const list = (items: string[], max = 60) => (items.length > max ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', '));

export function findPart(circuit: Circuit, ref: string): Part {
  const byId = circuit.parts.find((p) => p.id === ref);
  if (byId) return byId;
  const names = partNames(circuit.parts), found = circuit.parts.filter((p) => names.get(p.id)!.toLowerCase() === ref.toLowerCase());
  if (found.length === 1) return found[0]!;
  if (found.length) throw new Error(`Several parts are called “${ref}”. Use an id: ${list(found.map((p) => p.id))}.`);
  throw new Error(`There’s no part “${ref}”. ${circuit.parts.length ? `The parts are: ${list(circuit.parts.map((p) => p.id))}.` : 'The circuit has no parts yet.'}`);
}
function pinOf(part: Part, ref: string): Pin {
  const { pins } = defOf(part.type), want = ref.trim().replace(/^-(?=$|[tb]\d)/, '–').toLowerCase();
  const exact = pins.find((p) => p.id.toLowerCase() === want) ?? pins.find((p) => p.label.toLowerCase() === want);
  if (exact) return exact;
  const n = /^(?:gpio|io|gp|d|pin)\s*(\d+)$/.exec(want)?.[1], numbered = n && pins.find((p) => p.id === n || p.id === `GP${n}`);
  if (numbered) return numbered;
  throw new Error(`${part.id} (${defOf(part.type).name}) has no pin “${ref}”. ${isBreadboard(part.type) ? 'Its holes are a1 to j30 (j63 on the full size), and the rails +t1, –t1, +b1, –b1 and so on.' : `Its pins are: ${pins.map((p) => p.id).join(', ')}.`}`);
}
/** "esp.21", or "HC-SR04.TRIG". */
export function findRef(circuit: Circuit, ref: string): PinRef & { at: Part; pinDef: Pin } {
  for (let dot = ref.indexOf('.'); dot > 0; dot = ref.indexOf('.', dot + 1)) {
    const name = ref.slice(0, dot), names = partNames(circuit.parts);
    if (!circuit.parts.some((p) => p.id === name || names.get(p.id)!.toLowerCase() === name.toLowerCase())) continue;
    const at = findPart(circuit, name), pinDef = pinOf(at, ref.slice(dot + 1));
    return { part: at.id, pin: pinDef.id, at, pinDef };
  }
  if (ref.includes('.')) findPart(circuit, ref.slice(0, ref.indexOf('.')));
  throw new Error(`“${ref}” isn’t a pin. Write the part, a dot, then the pin, such as esp.21.`);
}

// ---------------------------------------------------------------- Circuits

export type CircuitChange =
  | { op: 'add_part'; type: string; id?: string; name?: string; x?: number; y?: number; turns?: number; options?: Record<string, string> }
  | { op: 'update_part'; part: string; name?: string; options?: Record<string, string> }
  | { op: 'move_part'; part: string; x: number; y: number }
  | { op: 'turn_part'; part: string; turns: number }
  | { op: 'plug_in'; part: string; pin: string; hole: string }
  | { op: 'remove_part'; part: string }
  | { op: 'connect'; from: string; to: string; color?: string }
  | { op: 'disconnect'; from: string; to?: string }
  | { op: 'recolor'; from: string; to: string; color: string };

const placeAt = (part: Part, x: number, y: number): Part => { const b = fullBox(part); return { ...part, x: snap(part.x + x - b.x), y: snap(part.y + y - b.y) }; };
const touching = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/** The first free spot, reading down and then to the right, with room around it for wires. */
function freeSpot(parts: Part[], part: Part): Part {
  if (!parts.length) return placeAt(part, 0, 0);
  const boxes = parts.map(fullBox), size = fullBox(part), GAP = 80;
  const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y)), right = Math.max(...boxes.map((b) => b.x + b.w)), bottom = Math.max(...boxes.map((b) => b.y + b.h));
  for (let x = left; x < right + GAP; x += 40) {
    for (let y = top; y === top || y + size.h <= Math.max(bottom, top + 400); y += 40) if (boxes.every((b) => !touching({ ...size, x, y }, b, GAP))) return placeAt(part, x, y);
  }
  return placeAt(part, right + GAP, top);
}
function withOptions(part: Part, options: Record<string, string>): Part {
  const def = defOf(part.type);
  for (const [id, value] of Object.entries(options)) {
    const option = def.options?.find((o) => o.id === id);
    if (!option) throw new Error(`${def.name} has no option “${id}”. ${def.options ? `It has: ${def.options.map((o) => o.id).join(', ')}.` : 'It has none.'}`);
    if (!option.choices.some((c) => c.value === value)) throw new Error(`“${value}” isn’t a choice for ${id}. Choose from: ${option.choices.map((c) => c.value).join(', ')}.`);
  }
  return { ...part, options: { ...part.options, ...options } };
}
const quarter = (turns: number) => ((turns % 4) + 4) % 4;
const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 60);
const checkColor = (color: string) => { if (!WIRE_COLORS.some((c) => c.id === color)) throw new Error(`Wires can be ${list(WIRE_COLORS.map((c) => c.id))}.`); return color; };

function changeCircuit(c: Circuit, change: CircuitChange): Circuit {
  const swap = (part: Part) => c.parts.map((p) => (p.id === part.id ? part : p));
  switch (change.op) {
    case 'add_part': {
      if (!findDef(change.type)) throw new Error(`There’s no part type “${change.type}”. Call find_parts to see them.`);
      if (change.id !== undefined && !/^[A-Za-z][\w-]{0,30}$/.test(change.id)) throw new Error('A part’s id is a letter, then letters, numbers, - or _.');
      if (c.parts.some((p) => p.id === change.id)) throw new Error(`There’s already a part with the id “${change.id}”.`);
      const name = change.name && cleanName(change.name);
      let part: Part = { ...newPart(change.type, 0, 0), id: change.id ?? newId(), ...(name && { name }) };
      if (change.options) part = withOptions(part, change.options);
      for (let i = 0; i < quarter(change.turns ?? 0); i++) part = rotatePart(part);
      const chosen = change.x !== undefined && change.y !== undefined;
      part = chosen ? placeAt(part, change.x!, change.y!) : freeSpot(c.parts, part);
      const parts = [...c.parts, part];
      return { ...c, parts: chosen ? alignToHoles(parts, new Set([part.id])) : parts };
    }
    case 'update_part': {
      const part = findPart(c, change.part), next = change.options ? withOptions(part, change.options) : { ...part };
      if (change.name !== undefined) { const name = cleanName(change.name); if (name) next.name = name; else delete next.name; }
      return { ...c, parts: swap(next) };
    }
    case 'move_part': {
      const part = findPart(c, change.part), to = placeAt(part, change.x, change.y), ids = withRiders(c.parts, new Set([part.id]));
      return withParts(c, alignToHoles(c.parts.map((p) => (ids.has(p.id) ? { ...p, x: p.x + to.x - part.x, y: p.y + to.y - part.y } : p)), ids));
    }
    case 'turn_part': {
      const ids = new Set([findPart(c, change.part).id]);
      let next = c;
      for (let i = 0; i < quarter(change.turns); i++) next = withParts(next, rotateParts(next.parts, ids));
      return next;
    }
    case 'plug_in': {
      const part = findPart(c, change.part), pin = pinOf(part, change.pin), hole = findRef(c, change.hole);
      if (!isBreadboard(hole.at.type)) throw new Error(`${hole.part} isn’t a breadboard. Give a hole such as bb.e5.`);
      const a = pinAt(part, pin), b = pinAt(hole.at, hole.pinDef);
      return withParts(c, swap({ ...part, x: part.x + b.x - a.x, y: part.y + b.y - a.y }));
    }
    case 'remove_part': return removeItems(c, new Set([findPart(c, change.part).id]));
    case 'connect': {
      const from = findRef(c, change.from), to = findRef(c, change.to), next = addWire(c, { part: from.part, pin: from.pin }, { part: to.part, pin: to.pin });
      if (next === c) throw new Error(from.part === to.part && from.pin === to.pin ? 'Both ends are the same pin.' : 'Those pins already have a wire between them.');
      return change.color ? { ...next, wires: next.wires.map((w, i) => (i === next.wires.length - 1 ? { ...w, color: checkColor(change.color!) } : w)) } : next;
    }
    case 'disconnect': case 'recolor': {
      const from = findRef(c, change.from), to = change.to === undefined ? undefined : findRef(c, change.to);
      const is = (r: PinRef, p?: PinRef) => !p || (r.part === p.part && r.pin === p.pin);
      const gone = new Set(c.wires.filter((w) => (is(w.from, from) && is(w.to, to)) || (is(w.to, from) && is(w.from, to))).map((w) => w.id));
      if (!gone.size) throw new Error(`There’s no wire ${to ? `between ${change.from} and ${change.to}` : `on ${change.from}`}.`);
      return change.op === 'disconnect' ? removeItems(c, gone) : { ...c, wires: c.wires.map((w) => (gone.has(w.id) ? { ...w, color: checkColor(change.color) } : w)) };
    }
  }
}
/** Makes every change, or throws without making any. */
const each = <T, C>(start: T, changes: C[], make: (value: T, change: C) => T): T => changes.reduce((value, change, i) => {
  try { return make(value, change); } catch (e) { throw new Error(`Change ${i + 1} of ${changes.length} didn’t work, so none were made. ${(e as Error).message}`); }
}, start);
export const editCircuit = (circuit: Circuit, changes: CircuitChange[]): Circuit => each(circuit, changes, changeCircuit);

const say = (issue: Issue) => ({ severity: issue.severity, problem: issue.title, detail: issue.detail, pins: issue.pins.map((k) => k.replace(':', '.')) });
const key = (n: Node) => n.key.replace(':', '.');
const round = (v: number) => Math.round(v * 10) / 10;

export function describeCircuit(circuit: Circuit) {
  const nets = buildNets(circuit), names = partNames(circuit.parts), boxes = circuit.parts.map((p) => [p, fullBox(p)] as const);
  const resting = boxes.flatMap(([p, a], i) => boxes.slice(i + 1).flatMap(([q, b]) => (!isBreadboard(p.type) && !isBreadboard(q.type) && touching(a, b, 0) ? [`${p.id} and ${q.id}`] : [])));
  return {
    parts: boxes.map(([p, b]) => ({ id: p.id, name: names.get(p.id), type: isOwn(p.type) ? `the person’s own part “${defOf(p.type).name}”` : p.type, x: round(b.x), y: round(b.y), width: round(b.w), height: round(b.h), ...(p.rot && { turns: p.rot }), ...(p.options && { options: p.options }) })),
    wires: circuit.wires.map((w) => `${w.from.part}.${w.from.pin} – ${w.to.part}.${w.to.pin} (${w.color})`),
    connected: nets.list.map((n) => n.nodes.filter((x) => nets.wired.has(x.key)).map(key)).filter((n) => n.length > 1),
    problems: checkCircuit(circuit).map(say),
    ...(resting.length && { overlapping: resting }),
  };
}

// ---------------------------------------------------------------- Boards

export type PcbChange =
  | { op: 'move_part'; part: string; x: number; y: number }
  | { op: 'turn_part'; part: string; turns: number }
  | { op: 'resize'; width: number; height: number }
  | { op: 'set_shape'; shape: 'rectangle' | 'round' | 'hexagon' | 'custom'; corners?: { x: number; y: number }[]; corner_radius?: number }
  | { op: 'fit_to_parts' }
  | { op: 'set_border'; on: boolean }
  | { op: 'set_holes'; on: boolean }
  | { op: 'route' }
  | { op: 'set_ground_fill'; on: boolean }
  | { op: 'set_stacked'; parts: [string, string]; on?: boolean }
  | { op: 'clear_tracks' }
  | { op: 'add_track'; from: string; to: string; layer: Layer; corners?: { x: number; y: number }[] }
  | { op: 'remove_track'; track: string };

/** On a board, x and y are millimetres from its top left corner. */
const toBoard = (pcb: Pcb, p: Point) => ({ x: round((p.x - pcb.outline.x) / MM), y: round((p.y - pcb.outline.y) / MM) });
const fromBoard = (pcb: Pcb, p: Point) => ({ x: pcb.outline.x + p.x * MM, y: pcb.outline.y + p.y * MM });

function changePcb(pcb: Pcb, circuit: Circuit, change: PcbChange, notes: string[]): Pcb {
  const placed = (ref: string) => {
    const { id } = findPart(circuit, ref), part = placedParts(pcb, circuit).find((p) => p.id === id);
    if (!part) throw new Error(`${ref} isn’t on the board. Breadboards are left out.`);
    return part;
  };
  switch (change.op) {
    case 'move_part': {
      const part = placed(change.part), b = footprintBox(part), to = fromBoard(pcb, change);
      return changeParts(pcb, circuit, new Set([part.id]), (p) => ({ ...p, x: snap(p.x + to.x - b.x), y: snap(p.y + to.y - b.y) }));
    }
    case 'turn_part': {
      const ids = new Set([placed(change.part).id]);
      let next = pcb;
      for (let i = 0; i < quarter(change.turns); i++) next = changeParts(next, circuit, ids, turnOnBoard);
      return next;
    }
    case 'resize':
      if ([change.width, change.height].some((v) => !(v >= 10 && v <= 400))) throw new Error('A board can be 10 to 400 mm on each side.');
      return { ...pcb, outline: resizeEdge(pcb.outline, change.width * MM, change.height * MM) };
    case 'set_shape': {
      if (change.corners && change.shape !== 'custom') throw new Error('Corners go with the custom shape.');
      const next = setShape(pcb, circuit, change.shape), r = change.corner_radius === undefined ? undefined : change.corner_radius * MM;
      if (change.shape === 'custom') {
        const points = change.corners?.map((p) => fromBoard(pcb, p)) ?? next.outline.points!, radius = r ?? (change.corners ? undefined : next.outline.r), problem = shapeProblem(points, radius);
        if (problem) throw new Error(problem);
        return trimTracks({ ...next, outline: polygon('custom', points, radius) }, circuit);
      }
      return r === undefined || change.shape === 'round' ? next : trimTracks(setCorners(next, r), circuit);
    }
    case 'fit_to_parts': return growOutline(pcb, circuit, true);
    case 'set_border': return setBorder(pcb, circuit, change.on);
    case 'set_holes': return { ...pcb, holes: change.on };
    case 'set_ground_fill': return { ...pcb, fill: change.on };
    case 'set_stacked': {
      const [a, b] = [placed(change.parts[0]), placed(change.parts[1])], key = pairKey(a.id, b.id), rest = (pcb.stacked ?? []).filter((k) => k !== key);
      if (change.on === false) return { ...pcb, stacked: rest };
      const { upper, problem } = stackOf(a, b);
      if (problem === 'flat') throw new Error('Neither of these stands on header pins, so one can’t go above the other.');
      if (problem === 'pins') throw new Error(`The pins of ${upper.id} would come down onto the other part. Move one so that the pins are beside it.`);
      return { ...pcb, stacked: [...rest, key] };
    }
    case 'clear_tracks': return { ...pcb, tracks: [], vias: [] };
    case 'remove_track':
      if (!pcb.tracks.some((t) => t.id === change.track)) throw new Error(`There’s no track “${change.track}”.`);
      return pruneTracks({ ...pcb, tracks: pcb.tracks.filter((t) => t.id !== change.track) }, circuit);
    case 'route': {
      const { pcb: next, left } = autoroute(pcb, circuit);
      notes.push(left ? `${left} ${left === 1 ? 'connection' : 'connections'} didn’t fit. Move parts apart or make the board bigger, then route again.` : 'Everything is connected.');
      return next;
    }
    case 'add_track': {
      const [a, b] = [change.from, change.to].map((ref) => { const r = findRef(circuit, ref); const p = placed(r.part); return padsOf(p).find((q) => q.pin.id === r.pinDef.id) ?? pinAt(p, r.pinDef); });
      const stops = [a!, ...(change.corners ?? []).map((p) => fromBoard(pcb, p)), b!].map(({ x, y }) => ({ x, y }));
      const points = stops.slice(1).reduce<Point[]>((all, p) => [...all, ...elbow(all.at(-1)!, p).slice(1)], [stops[0]!]);
      return { ...pcb, tracks: [...pcb.tracks, { id: newId(), layer: change.layer, points }] };
    }
  }
}
export function editPcb(pcb: Pcb, circuit: Circuit, changes: PcbChange[]): { pcb: Pcb; notes: string[] } {
  const notes: string[] = [];
  return { pcb: each(pcb, changes, (p, change) => changePcb(p, circuit, change, notes)), notes };
}

export function describePcb(pcb: Pcb, circuit: Circuit) {
  const board = readBoard(pcb, circuit), names = partNames(circuit.parts), prints = printedNames(circuit.parts);
  return {
    size: { width: round(pcb.outline.w / MM), height: round(pcb.outline.h / MM) }, shape: pcb.outline.shape ?? 'rectangle', ...(pcb.outline.points && { corners: pcb.outline.points.map((p) => toBoard(pcb, p)) }), border: !pcb.tight, screw_holes: pcb.holes, ground_fill: !!pcb.fill, ...(pcb.stacked?.length && { stacked: pcb.stacked.map((k) => k.split('+')) }),
    parts: board.parts.map((p) => { const b = footprintBox(p); const printed = prints.get(p.id); return { id: p.id, name: names.get(p.id), ...(printed !== names.get(p.id) && { printed_as: printed }), ...toBoard(pcb, b), width: round(b.w / MM), height: round(b.h / MM), ...(p.rot && { turns: p.rot }) }; }),
    connections: { wanted: board.wanted, missing: board.missing.map((m) => m.keys.map((k) => k.replace(':', '.')).join(' – ')) },
    tracks: pcb.tracks.map((t) => ({ id: t.id, layer: t.layer, points: t.points.map((p) => toBoard(pcb, p)).map((p) => [p.x, p.y]) })), vias: pcb.vias.length,
    problems: board.issues.map(say),
  };
}
export const newPcb = (circuitFile: string) => blankPcb(circuitFile);
export { SNAP };
