import { defOf, findDef } from './catalog.ts';
import { snap } from './geometry.ts';
import { buildNets } from './nets.ts';
import type { Circuit, Part, PinRef, Wire } from './types.ts';

export const WIRE_COLORS: { id: string; name: string; value: string }[] = [
  { id: 'red', name: 'Red', value: '#e5484d' },
  { id: 'black', name: 'Black', value: 'var(--wire-black)' },
  { id: 'blue', name: 'Blue', value: '#3e8ef7' },
  { id: 'yellow', name: 'Yellow', value: '#e5a50a' },
  { id: 'green', name: 'Green', value: '#30a46c' },
  { id: 'orange', name: 'Orange', value: '#f27328' },
  { id: 'purple', name: 'Purple', value: '#8e6bd8' },
  { id: 'pink', name: 'Pink', value: '#e25aa5' },
];
export const colorValue = (id: string) => WIRE_COLORS.find((c) => c.id === id)?.value ?? WIRE_COLORS[2]!.value;

export const newId = () => crypto.randomUUID().slice(0, 8);

/** Red for power, black for ground, and a different colour in turn for each signal, as on a real bench. */
export function pickColor(circuit: Circuit, from: PinRef, to: PinRef): string {
  // A breadboard hole says little by itself: what counts is what's already in its strip.
  const nets = buildNets(circuit);
  const ends = [from, to].map((r) => nets.node(r.part, r.pin)?.pin);
  const pins = [...ends, ...[from, to].flatMap((r) => (nets.node(r.part, r.pin) ? nets.of(r.part, r.pin).nodes.map((n) => n.pin) : []))];
  if (pins.some((p) => p?.kind === 'ground')) return 'black';
  if (pins.some((p) => p?.kind.startsWith('power'))) return 'red';
  const rail = ends.find((p) => p && /^[+–][tb]\d/.test(p.id));
  if (rail) return rail.label === '+' ? 'red' : 'black';
  if (pins.some((p) => p?.role === 'sda')) return 'blue';
  if (pins.some((p) => p?.role === 'scl')) return 'yellow';
  const signals = ['green', 'orange', 'purple', 'pink', 'blue', 'yellow'];
  const count = (c: string) => circuit.wires.filter((w) => w.color === c).length;
  return signals.reduce((best, c) => (count(c) < count(best) ? c : best));
}

export const sameRef = (a: PinRef, b: PinRef) => a.part === b.part && a.pin === b.pin;

export function addWire(circuit: Circuit, from: PinRef, to: PinRef): Circuit {
  const exists = circuit.wires.some((w) => (sameRef(w.from, from) && sameRef(w.to, to)) || (sameRef(w.from, to) && sameRef(w.to, from)));
  if (sameRef(from, to) || exists) return circuit;
  const wire: Wire = { id: newId(), from, to, color: pickColor(circuit, from, to) };
  return { ...circuit, wires: [...circuit.wires, wire] };
}

/** Moves one end of a wire to another pin. The rest of its shape was for the old spot, so it goes. */
export function rewire(circuit: Circuit, id: string, end: 'from' | 'to', to: PinRef): Circuit {
  const wire = circuit.wires.find((w) => w.id === id);
  if (!wire || sameRef(wire[end], to)) return circuit;
  const rest = { ...circuit, wires: circuit.wires.filter((w) => w.id !== id) };
  const next = { ...wire, [end]: to, via: undefined };
  const made = addWire(rest, next.from, next.to).wires.at(-1);
  if (!made || made === rest.wires.at(-1)) return circuit; // Back on itself, or the same as another wire.
  // Red and black mean something, so they follow the pins. A signal keeps its colour.
  const supply = (c: string) => c === 'red' || c === 'black';
  next.color = supply(made.color) || supply(wire.color) ? made.color : wire.color;
  return { ...circuit, wires: circuit.wires.map((w) => (w.id === id ? next : w)) };
}

/** The circuit with its parts moved. A wire whose two ends move together keeps its shape. */
export function withParts(circuit: Circuit, parts: Part[]): Circuit {
  const before = new Map(circuit.parts.map((p) => [p.id, p])), after = new Map(parts.map((p) => [p.id, p]));
  const wires = circuit.wires.map((w) => {
    if (!w.via) return w;
    const [a, b] = [w.from.part, w.to.part].map((id) => { const p = before.get(id)!, q = after.get(id)!; return { dx: q.x - p.x, dy: q.y - p.y, turned: p.rot !== q.rot }; });
    if (a!.turned && b!.turned) return { ...w, via: undefined };
    if (a!.dx !== b!.dx || a!.dy !== b!.dy || (!a!.dx && !a!.dy)) return w;
    return { ...w, via: w.via.map((p) => ({ x: p.x + a!.dx, y: p.y + a!.dy })) };
  });
  return { ...circuit, parts, wires: wires.some((w, i) => w !== circuit.wires[i]) ? wires : circuit.wires };
}

export const newPart = (type: string, x: number, y: number): Part => ({ id: newId(), type, x, y, rot: 0 });

export function removeItems(circuit: Circuit, ids: Set<string>): Circuit {
  return {
    ...circuit,
    parts: circuit.parts.filter((p) => !ids.has(p.id)),
    wires: circuit.wires.filter((w) => !ids.has(w.id) && !ids.has(w.from.part) && !ids.has(w.to.part)),
  };
}

/** Copies parts and the wires between them, a little down and to the right. Returns the new parts' ids too. */
export function duplicateParts(circuit: Circuit, ids: Set<string>): { circuit: Circuit; ids: string[] } {
  const fresh = new Map(circuit.parts.filter((p) => ids.has(p.id)).map((p) => [p.id, newId()]));
  const parts = circuit.parts.flatMap((p) => (fresh.has(p.id) ? [{ ...p, id: fresh.get(p.id)!, x: p.x + 40, y: p.y + 40 }] : []));
  const wires = circuit.wires.flatMap((w) => {
    const a = fresh.get(w.from.part), b = fresh.get(w.to.part);
    return a && b ? [{ ...w, id: newId(), from: { ...w.from, part: a }, to: { ...w.to, part: b }, ...(w.via && { via: w.via.map((p) => ({ x: p.x + 40, y: p.y + 40 })) }) }] : [];
  });
  return { circuit: { ...circuit, parts: [...circuit.parts, ...parts], wires: [...circuit.wires, ...wires] }, ids: parts.map((p) => p.id) };
}

export const blankCircuit = (): Circuit => ({ parts: [], wires: [] });

/** Reads a circuit file. Throws a message worth showing when it isn't one. */
export function parseCircuit(text: string): Circuit {
  const bad = new Error('That file isn’t a breadboard circuit.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw bad; }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(raw) || !Array.isArray(raw.parts) || !Array.isArray(raw.wires)) throw bad;
  const parts = raw.parts.map((p): Part => {
    if (!isObject(p) || typeof p.id !== 'string' || typeof p.type !== 'string' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw bad;
    if (!findDef(p.type)) throw new Error(`This circuit uses a part breadboard doesn’t have: ${p.type}.`);
    const options = isObject(p.options) ? Object.fromEntries(Object.entries(p.options).filter((e): e is [string, string] => typeof e[1] === 'string')) : undefined;
    return { id: p.id, type: p.type, x: p.x as number, y: p.y as number, rot: ([0, 1, 2, 3] as const).find((r) => r === p.rot) ?? 0, ...(typeof p.name === 'string' && { name: p.name }), ...(options && { options }) };
  });
  if (new Set(parts.map((p) => p.id)).size !== parts.length) throw bad;
  const refOk = (r: unknown): r is PinRef => isObject(r) && parts.some((p) => p.id === r.part && defOf(p.type).pins.some((pin) => pin.id === r.pin));
  const wires = raw.wires.map((w): Wire => {
    if (!isObject(w) || !refOk(w.from) || !refOk(w.to)) throw bad;
    const via = Array.isArray(w.via) ? w.via.flatMap((p) => (isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.y) ? [{ x: snap(p.x as number), y: snap(p.y as number) }] : [])) : [];
    return { id: typeof w.id === 'string' ? w.id : newId(), from: { part: w.from.part, pin: w.from.pin }, to: { part: w.to.part, pin: w.to.pin }, color: typeof w.color === 'string' ? w.color : 'blue', ...(via.length && { via }) };
  });
  return { parts, wires };
}
