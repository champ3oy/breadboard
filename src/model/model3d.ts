import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { aboutPart, hasShape, isStock, type Keep, type Look, partLooks, STOCK, type Stock, stockLooks } from './bodies.ts';
import { type Solid, toSolid } from './case.ts';
import { defOf } from './catalog.ts';
import { partNames } from './checks.ts';
import { textLines } from './font.ts';
import { boardBody, padsOf } from './footprint.ts';
import { footprintBox, offBoard, type Pcb, edgeLine, HOLE, mountingHoles, placedParts } from './pcb.ts';
import { above, type Joint, jointOf, turned } from './joints.ts';
import { heights } from './ports.ts';
import { liftsOf } from './stack.ts';
import { type Circuit, MM, type Part } from './types.ts';

/**
 * Anything you print, and what goes in it. Pieces are built up from shapes, in order: each adds to what's there or cuts from it.
 * Millimetres and degrees. x is right, y is to the back, z is up. Turns are about x, then y, then z.
 */
export type XYZ = [number, number, number];
export type XY = [number, number];
type Place = { at?: XYZ; turn?: XYZ };
export type Kind = 'box' | 'cylinder' | 'ball' | 'outline' | 'lathe' | 'bar' | 'text' | 'gear' | 'screw_hole' | 'hull';
export type Step = Place & {
  kind: Kind; do?: 'add' | 'cut' | 'keep'; off?: boolean;
  /** box: width, depth, height. */ size?: XYZ; /** Of upright corners. */ round?: number; /** Of every edge. */ soft?: number;
  d?: number; /** At the top, for a cone. */ d2?: number; h?: number; sides?: number;
  outlines?: XY[][]; twist?: number; end?: number; degrees?: number; points?: XYZ[]; text?: string; line?: number;
  teeth?: number; module?: number; screw?: number; head?: 'none' | 'round' | 'flat' | 'nut'; of?: Step[];
  repeat?: { count: XYZ; step: XYZ }; around?: number; mirror?: 'x' | 'y' | 'both';
};
export type Copy = Place & { mirror?: boolean };
export type Piece = Place & { id: string; name?: string; color?: string; off?: boolean; steps: Step[]; copies?: Copy[]; /** How to turn it for printing. */ print?: XYZ };
/** Something that isn't printed: the PCB, a part from the circuit, or something you buy. */
export type Thing = Place & { id: string; name?: string; off?: boolean; pcb?: true; part?: string; stock?: Stock; size?: number; length?: number; copies?: Copy[] };
export type Model = { pcb: string | null; circuit: string | null; pieces: Piece[]; things: Thing[]; joints: Joint[] };
export const COLORS = ['#dcdee2', '#2b2d31', '#f2c230', '#e2574c', '#3b7dd8', '#3f9d6b'];
export const blankModel = (circuit: string | null, pcb: string | null): Model => ({ pcb, circuit, pieces: [], things: pcb ? [{ id: 'pcb', pcb: true }] : [], joints: [] });

const fail = (why: string): never => { throw new Error(why); };
const KINDS: Kind[] = ['box', 'cylinder', 'ball', 'outline', 'lathe', 'bar', 'text', 'gear', 'screw_hole', 'hull'];
const LETTERS = /^[A-Za-z0-9 .+/–-]+$/;

/** Reads a model, leaving out what isn't known, and says in plain words what's wrong. */
export function readModel(raw: unknown): Model {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('This isn’t a 3D model.');
  const r = raw as Model, num = (v: unknown, low: number, high: number, what: string): number => (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high ? v : fail(`${what} has to be a number from ${low} to ${high}.`));
  const three = (v: unknown, low: number, high: number, what: string): XYZ => (Array.isArray(v) && v.length === 3 ? v.map((n) => num(n, low, high, what)) as XYZ : fail(`${what} needs three numbers.`));
  const id = (v: unknown): string => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : fail('Every piece needs a short id of letters, digits and dashes.'));
  const place = (p: Place, what: string): Place => ({ ...(p.at && { at: three(p.at, -2000, 2000, `The place of ${what}`) }), ...(p.turn && { turn: three(p.turn, -360, 360, `The turn of ${what}`) }) });
  const name = (v: unknown) => (typeof v === 'string' && v.trim() ? { name: v.trim().slice(0, 40) } : {});
  const copies = (v: Copy[] | undefined, what: string) => (v === undefined ? {} : Array.isArray(v) && v.length <= 60 ? v.length ? { copies: v.map((c) => ({ ...place(c, what), ...(c.mirror && { mirror: true }) })) } : {} : fail(`${what} can have up to 60 copies.`));
  const step = (s: Step, what: string, depth = 0): Step => {
    if (!s || !KINDS.includes(s.kind)) return fail(`Each shape in ${what} has to be one of: ${KINDS.join(', ')}.`);
    const here = `the ${s.kind.replace('_', ' ')} in ${what}`, len = (v: unknown, of: string, low = 0.1) => num(v, low, 2000, `${of} of ${here}`), maybe = (key: keyof Step, low: number, high: number) => (s[key] === undefined ? {} : { [key]: num(s[key], low, high, `“${key}” of ${here}`) });
    const own = ((): Partial<Step> => {
      switch (s.kind) {
        case 'box': return { size: three(s.size, 0.1, 2000, `The size of ${here}`), ...maybe('round', 0, 1000), ...maybe('soft', 0, 1000) };
        case 'cylinder': return { d: len(s.d, 'The width'), ...maybe('d2', 0, 2000), h: len(s.h, 'The height'), ...(s.sides !== undefined && { sides: Math.round(num(s.sides, 3, 200, `The sides of ${here}`)) }) };
        case 'ball': return { d: len(s.d, 'The width') };
        case 'outline': case 'lathe': {
          if (!Array.isArray(s.outlines) || !s.outlines.length || s.outlines.length > 60) return fail(`${here} needs outlines.`);
          const outlines = s.outlines.map((o) => (Array.isArray(o) && o.length >= 3 && o.length <= 2000 ? o.map((p): XY => [num(p?.[0], -2000, 2000, `Each point of ${here}`), num(p?.[1], -2000, 2000, `Each point of ${here}`)]) : fail(`Each outline of ${here} needs 3 to 2000 points.`)));
          return s.kind === 'lathe' ? { outlines, ...maybe('degrees', 1, 360) } : { outlines, h: len(s.h, 'The height'), ...maybe('twist', -3600, 3600), ...maybe('end', 0, 10), ...maybe('round', 0, 1000) };
        }
        case 'bar': return { d: len(s.d, 'The width'), points: Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 200 ? s.points.map((p) => three(p, -2000, 2000, `Each point of ${here}`)) : fail(`${here} needs 2 to 200 points.`) };
        case 'text': return { text: typeof s.text === 'string' && s.text.trim() && s.text.length <= 60 && LETTERS.test(s.text) ? s.text : fail(`${here} needs up to 60 letters, digits, spaces and . + - /`), d: len(s.d ?? 8, 'The letter height', 1), h: len(s.h ?? 1, 'The depth'), ...maybe('line', 0.3, 50) };
        case 'gear': return { teeth: Math.round(num(s.teeth, 6, 200, `The teeth of ${here}`)), module: num(s.module ?? 1, 0.3, 20, `The module of ${here}`), h: len(s.h, 'The height'), ...maybe('twist', -90, 90) };
        case 'screw_hole': return { screw: num(s.screw ?? 3, 1.4, 12, `The screw of ${here}`), h: len(s.h, 'The depth'), ...(s.head && ['none', 'round', 'flat', 'nut'].includes(s.head) && { head: s.head }) };
        case 'hull': return { of: depth < 2 && Array.isArray(s.of) && s.of.length && s.of.length <= 40 ? s.of.map((o) => step(o, what, depth + 1)) : fail(`${here} needs shapes in “of”.`) };
      }
    })();
    const rep = s.repeat && { count: three(s.repeat.count, 1, 100, `The count of ${here}`).map(Math.round) as XYZ, step: three(s.repeat.step, -1000, 1000, `The step of ${here}`) };
    if (rep && rep.count[0] * rep.count[1] * rep.count[2] > 400) fail(`${here} repeats more than 400 times.`);
    return { kind: s.kind, do: s.kind === 'screw_hole' ? 'cut' : s.do === 'cut' || s.do === 'keep' ? s.do : 'add', ...(s.off && { off: true }), ...own, ...place(s, here), ...(rep && { repeat: rep }), ...(s.around !== undefined && { around: Math.round(num(s.around, 1, 120, `“around” of ${here}`)) }), ...(s.mirror && ['x', 'y', 'both'].includes(s.mirror) && { mirror: s.mirror }) };
  };
  const list = <T,>(v: unknown, most: number, what: string): T[] => (v === undefined ? [] : Array.isArray(v) && v.length <= most ? v : fail(`A model can have up to ${most} ${what}.`));
  const pieces = list<Piece>(r.pieces, 80, 'pieces').map((p): Piece => {
    const key = id(p?.id), what = `“${p.name ?? key}”`;
    return { id: key, ...name(p.name), ...(/^#[0-9a-f]{6}$/i.test(p.color ?? '') && { color: p.color }), ...(p.off && { off: true }), ...place(p, what), steps: list<Step>(p.steps, 120, `shapes in ${what}`).map((s) => step(s, what)), ...copies(p.copies, what), ...(p.print && { print: three(p.print, -360, 360, `The print turn of ${what}`) }) };
  });
  const things = list<Thing>(r.things, 200, 'other things').map((t): Thing => {
    const key = id(t?.id), what = `“${t.name ?? key}”`, kind = t.pcb ? { pcb: true as const } : typeof t.part === 'string' && t.part ? { part: t.part } : isStock(t.stock) ? { stock: t.stock } : fail(`${what} has to be the PCB, a part from the circuit, or one of: ${Object.keys(STOCK).join(', ')}.`);
    return { id: key, ...name(t.name), ...(t.off && { off: true }), ...kind, ...(t.size !== undefined && { size: num(t.size, 1.4, 12, `The size of ${what}`) }), ...(t.length !== undefined && { length: num(t.length, 1, 300, `The length of ${what}`) }), ...place(t, what), ...copies(t.copies, what) };
  });
  const ids = [...pieces, ...things].map((x) => x.id), twice = ids.find((x, i) => ids.indexOf(x) !== i);
  if (twice) fail(`Two things have the id “${twice}”.`);
  // What's gone from the model is dropped from its joints. A place is carried by one joint: the first that names it.
  const places = new Map([...pieces, ...things].map((x) => [x.id, 1 + (x.copies?.length ?? 0)])), taken = new Set<string>();
  const joints = list<Joint>(r.joints, 80, 'joints').map((j): Joint => {
    const key = id(j?.id), what = `the joint “${j.name ?? key}”`, axis = three(j.axis ?? [0, 0, 1], -1000, 1000, `The axis of ${what}`), min = num(j.min ?? -90, -360, 360, `The lowest angle of ${what}`), max = num(j.max ?? 90, -360, 360, `The highest angle of ${what}`);
    if (!axis.some(Boolean)) fail(`The axis of ${what} has to point somewhere, such as [0, 0, 1] for up.`);
    if (min > 0 || max < 0 || min === max) fail(`${what[0]!.toUpperCase()}${what.slice(1)} has to go from 0 or less to 0 or more: 0 is how it’s drawn.`);
    if (!Array.isArray(j.moves)) fail(`${what[0]!.toUpperCase()}${what.slice(1)} needs a list of what it moves.`);
    const moves = j.moves.filter((m) => { const [who, n] = typeof m === 'string' ? m.split(':') : [], count = places.get(who ?? ''); if (!count || (n !== undefined && !(Number(n) >= 1 && Number(n) <= count)) || taken.has(m)) return false; taken.add(m); return true; });
    return { id: key, ...name(j.name), at: three(j.at ?? [0, 0, 0], -2000, 2000, `The place of ${what}`), axis, min, max, ...(typeof j.on === 'string' && j.on && { on: j.on }), moves };
  });
  const known = new Set(joints.map((j) => j.id));
  if (known.size < joints.length) fail('Two joints have the same id.');
  for (const j of joints) { if (j.on && !known.has(j.on)) delete j.on; if (j.on && above(joints, j.id).has(j.on)) fail(`The joint “${j.name ?? j.id}” can’t sit on a joint that sits on it.`); }
  return { pcb: typeof r.pcb === 'string' ? r.pcb : null, circuit: typeof r.circuit === 'string' ? r.circuit : null, pieces, things, joints };
}
export const parseModel = (text: string): Model => readModel(JSON.parse(text));

// ---------------------------------------------------------------- Shapes

function base(engine: ManifoldToplevel, s: Step, k: Keep): Manifold {
  const { Manifold: M, CrossSection: C } = engine, around = (d: number) => Math.min(128, Math.max(24, Math.round(d * 2.4) + 16));
  const up = (c: CrossSection, h: number, twist = 0, end = 1) => k(c.extrude(h, twist ? Math.ceil(Math.abs(twist) / 4) : 0, twist, [end, end]));
  switch (s.kind) {
    case 'box': {
      const [w, d, h] = s.size!, soft = Math.min(s.soft ?? 0, w / 2 - 0.01, d / 2 - 0.01, h / 2 - 0.01), r = Math.min(Math.max(s.round ?? 0, 0), w / 2 - 0.01, d / 2 - 0.01);
      if (soft > 0.05) { // Rounded on every edge: wrapped around rings that follow the curve.
        const rings: XYZ[] = [], turns = 6;
        for (let i = 0; i <= turns; i++) {
          const a = (i / turns) * (Math.PI / 2), inset = soft * (1 - Math.sin(a)), rise = soft * (1 - Math.cos(a)), corner = Math.max(r, soft) - inset + 0.001;
          const ring = k(k(C.square([Math.max(0.01, w - 2 * inset - 2 * corner), Math.max(0.01, d - 2 * inset - 2 * corner)], true)).offset(corner, 'Round', 2, 40)).toPolygons().flat();
          for (const [x, y] of ring) rings.push([x, y, rise], [x, y, h - rise]);
        }
        return k(M.hull(rings));
      }
      return up(r > 0.05 ? k(k(C.square([w - 2 * r, d - 2 * r], true)).offset(r, 'Round', 2, 64)) : k(C.square([w, d], true)), h);
    }
    case 'cylinder': return k(M.cylinder(s.h!, s.d! / 2, (s.d2 ?? s.d!) / 2, s.sides ?? around(Math.max(s.d!, s.d2 ?? 0))));
    case 'ball': return k(M.sphere(s.d! / 2, Math.min(72, around(s.d!))));
    case 'outline': { const c = k(new C(s.outlines!, 'EvenOdd')); return up(s.round ? k(k(k(c.offset(-s.round, 'Round', 2, 64)).offset(2 * s.round, 'Round', 2, 64)).offset(-s.round, 'Round', 2, 64)) : c, s.h!, s.twist, s.end); }
    case 'lathe': return k(M.revolve(k(new C(s.outlines!, 'EvenOdd')), 96, s.degrees ?? 360));
    case 'bar': { const ball = k(M.sphere(s.d! / 2, 32)), at = s.points!.map((p) => k(ball.translate(p))); return k(M.union(at.slice(1).map((b, i) => k(M.hull([at[i]!, b]))))); }
    case 'text': {
      const line = s.line ?? Math.max(0.6, s.d! * 0.15), dot = k(C.circle(line / 2, 16)), at = (p: { x: number; y: number }) => k(dot.translate([p.x, -p.y]));
      return up(k(C.union(textLines(s.text!, { x: 0, y: 0 }, s.d!).flatMap((l) => l.slice(1).map((p, i) => k(C.hull([at(l[i]!), at(p)])))))), s.h!);
    }
    case 'gear': return up(k(new C([gearOutline(s.teeth!, s.module!)], 'NonZero')), s.h!, s.twist);
    case 'screw_hole': { // From its top at 0 down. Room for the thread to pass, and for a head or nut at the top.
      const m = s.screw!, rod = (d: number, from: number, to: number, sides = 48, d2 = d) => k(k(M.cylinder(to - from, d / 2, d2 / 2, sides)).translate(0, 0, from)), head = s.head ?? 'none', through = rod(m + 0.4, -s.h!, 0.5);
      if (head === 'none') return through;
      return k(M.union([through, head === 'nut' ? rod((m * 1.83 + 0.4) / (Math.sqrt(3) / 2), -(m * 0.8 + 0.4), 0.5, 6) : head === 'flat' ? k(M.union([rod(m + 0.4, -(m * 0.55), 0.01, 48, m * 2 + 0.6), rod(m * 2 + 0.6, 0, 0.5)])) : rod(m * 1.9 + 0.5, -(m + 0.3), 0.5)]));
    }
    case 'hull': return k(M.hull(s.of!.filter((o) => !o.off).map((o) => stepShape(engine, o, k))));
  }
}
/** Teeth with involute sides, at a pressure angle of 20°. Gears of one module run together with their middles (teeth + teeth) × module ÷ 2 apart. */
function gearOutline(teeth: number, module: number): XY[] {
  const pitch = (teeth * module) / 2, inner = pitch * Math.cos((20 * Math.PI) / 180), outer = pitch + module, root = Math.max(module * 0.5, pitch - 1.25 * module), out: XY[] = [];
  const inv = (r: number) => { const a = Math.acos(Math.min(1, inner / r)); return Math.tan(a) - a; }, half = Math.PI / 2 / teeth - 0.05 / pitch, start = Math.max(root, inner);
  for (let i = 0; i < teeth; i++) {
    const mid = (2 * Math.PI * i) / teeth, side: [number, number][] = Array.from({ length: 7 }, (_, n) => { const r = start + ((outer - start) * n) / 6; return [r, half + inv(pitch) - inv(r)]; });
    const put = (r: number, a: number) => out.push([r * Math.cos(mid + a), r * Math.sin(mid + a)]);
    put(root, -side[0]![1]); side.forEach(([r, a]) => put(r, -Math.max(a, 0.02 / outer))); side.reverse().forEach(([r, a]) => put(r, Math.max(a, 0.02 / outer))); put(root, side.at(-1)![1]);
  }
  return out;
}

const put = (m: Manifold, p: Place, k: Keep): Manifold => { const turned = p.turn && p.turn.some(Boolean) ? k(m.rotate(p.turn)) : m; return p.at && p.at.some(Boolean) ? k(turned.translate(p.at)) : turned; };
export function stepShape(engine: ManifoldToplevel, s: Step, k: Keep): Manifold {
  let m = put(base(engine, s, k), s, k);
  const M = engine.Manifold, all = (list: Manifold[]) => (list.length === 1 ? list[0]! : k(M.union(list)));
  if (s.repeat) { // A grid with its middle where the shape is.
    const { count: [a, b, c], step: [x, y, z] } = s.repeat, one = m, made: Manifold[] = [];
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) for (let n = 0; n < c; n++) made.push(k(one.translate((i - (a - 1) / 2) * x, (j - (b - 1) / 2) * y, (n - (c - 1) / 2) * z)));
    m = all(made);
  }
  if (s.around && s.around > 1) { const one = m; m = all(Array.from({ length: s.around }, (_, i) => k(one.rotate(0, 0, (360 * i) / s.around!)))); }
  if (s.mirror === 'x' || s.mirror === 'both') m = all([m, k(m.mirror([1, 0, 0]))]);
  if (s.mirror === 'y' || s.mirror === 'both') m = all([m, k(m.mirror([0, 1, 0]))]);
  return m;
}
export function pieceShape(engine: ManifoldToplevel, p: Piece, k: Keep): Manifold | undefined {
  const { Manifold: M } = engine;
  let made: Manifold | undefined;
  for (const s of p.steps) {
    if (s.off) continue;
    const shape = stepShape(engine, s, k), how = s.do ?? 'add';
    if (how === 'add') made = made ? k(M.union([made, shape])) : shape;
    else if (made) made = how === 'cut' ? k(M.difference([made, shape])) : k(M.intersection([made, shape]));
  }
  return made && !made.isEmpty() ? made : undefined;
}

// ---------------------------------------------------------------- The whole of it

export type MadePiece = { id: string; name: string; color: string; places: Copy[]; solid: Solid; /** As it's printed, on the bed. */ flat: Solid; mirrored: number; count: number; size: XYZ; cm3: number };
export type MadeThing = { id: string; name: string; places: Copy[]; looks: { solid: Solid; color: string; metal?: boolean }[]; /** Drawn from the parts list where that looks better. */ drawn?: { pcb: true } | { part: Part } };
export type MadeModel = { pieces: MadePiece[]; things: MadeThing[]; notes: string[]; box: { min: XYZ; max: XYZ }; /** Parts of the circuit that aren't in it yet. */ missing: { id: string; name: string; about: string }[] };
export const placesOf = (x: Piece | Thing): Copy[] => [{ at: x.at, turn: x.turn }, ...(x.copies ?? [])];
/** The PCB as blocks: its underside is at 0. */
function pcbLooks({ Manifold: M, CrossSection: C }: ManifoldToplevel, pcb: Pcb, circuit: Circuit, k: Keep): Look[] {
  const o = pcb.outline, at = (p: { x: number; y: number }): XY => [(p.x - o.x - o.w / 2) / MM, (o.y + o.h / 2 - p.y) / MM], parts = placedParts(pcb, circuit), lifts = liftsOf(parts, footprintBox, offBoard);
  const holes = mountingHoles(pcb).map((p) => { const [x, y] = at(p); return k(k(C.circle(HOLE.r / MM, 32)).translate(x, y)); }), face = k(new C([edgeLine(o).slice(0, -1).map(at).reverse()], 'NonZero'));
  const slab = k((holes.length ? k(face.subtract(k(C.union(holes)))) : face).extrude(1.6));
  return [{ solid: slab, color: '#2c3442' }, ...parts.map((p): Look => { const pads = padsOf(p), xs = pads.map((q) => q.x), ys = pads.map((q) => q.y), edge = 1.3 * MM, low = { x: Math.min(...xs) - edge, y: Math.min(...ys) - edge }, b = offBoard(p) && pads.length ? { ...low, w: Math.max(...xs) + edge - low.x, h: Math.max(...ys) + edge - low.y } : boardBody(p), [x, y] = at({ x: b.x, y: b.y + b.h }), high = Math.max(0.5, heights(p, lifts.get(p.id) ?? 0, offBoard(p)).top); return { solid: k(k(M.cube([b.w / MM, b.h / MM, high])).translate(x, y, 1.6)), color: offBoard(p) ? '#e8e8e6' : defOf(p.type).color ?? '#26272c' }; })];
}

export function buildModel(engine: ManifoldToplevel, model: Model, pcb?: Pcb, circuit?: Circuit): MadeModel {
  const { Manifold: M } = engine, bin: { delete: () => void }[] = [], k: Keep = (x) => { bin.push(x); return x; }, notes: string[] = [];
  const names = circuit ? partNames(circuit.parts) : new Map<string, string>(), r1 = (v: number) => Math.round(v * 10) / 10;
  const stand = (m: Manifold, c: Copy) => put(c.mirror ? k(m.mirror([1, 0, 0])) : m, c, k);
  try {
    const placed: { name: string; at: Manifold; thing: boolean; screw?: boolean; joint?: string; still?: Manifold }[] = [], pieces: MadePiece[] = [], things: MadeThing[] = [];
    for (const p of model.pieces) {
      const name = p.name ?? p.id;
      if (p.off || !p.steps.length) continue;
      let m: Manifold | undefined;
      try { m = pieceShape(engine, p, k); } catch (e) { if (/memory|bounds/i.test(String(e))) throw e; }
      if (!m) { notes.push(`Nothing is left of ${name}. Its first shape has to add something.`); continue; }
      const apart = m.decompose().map(k).filter((x) => x.volume() > 0.5).length, { min, max } = m.boundingBox(), size = [0, 1, 2].map((i) => r1(max[i]! - min[i]!)) as XYZ;
      if (apart > 1) notes.push(`${name} is ${apart} separate lumps, so they’d come off the printer loose.`);
      const places = placesOf(p), flat = p.print ? k(m.rotate(p.print)) : m, low = flat.boundingBox(), bed = [0, 1].map((i) => low.max[i]! - low.min[i]!), foot = k(flat.slice(low.min[2]! + 0.15)).area();
      if (Math.max(...bed) > 220 || low.max[2]! - low.min[2]! > 220) notes.push(`${name} is over 220 mm, which is more than many printers can make in one go.`);
      if (foot < 12) notes.push(`${name} has almost nothing to stand on when it’s printed. Turn it with “print”, or print it with supports.`);
      pieces.push({ id: p.id, name, color: p.color ?? COLORS[0]!, places, solid: toSolid(k(m.simplify(0.005))), flat: toSolid(k(k(flat.translate(0, 0, -low.min[2]!)).simplify(0.005))), mirrored: places.filter((c) => c.mirror).length, count: places.length, size, cm3: r1(m.volume() / 1000) });
      places.forEach((c, i) => placed.push({ name, at: stand(m!, c), thing: false, joint: jointOf(model.joints, p.id, i)?.id }));
    }
    for (const t of model.things) {
      const part = t.part ? circuit?.parts.find((p) => p.id === t.part) : undefined, name = t.name ?? (t.pcb ? 'PCB' : part ? names.get(part.id)! : t.stock ? STOCK[t.stock].name : t.id);
      if (t.off) continue;
      if (t.pcb ? !pcb || !circuit : t.part && !part) { notes.push(t.pcb ? 'The PCB of this model isn’t in the project any more.' : `“${t.id}” isn’t in the circuit any more.`); continue; }
      const looks = t.pcb ? pcbLooks(engine, pcb!, circuit!, k) : part ? partLooks(engine, part, k) : stockLooks(engine, t.stock!, k, t), body = looks.length > 1 ? k(M.union(looks.map((l) => l.solid))) : looks[0]!.solid, places = placesOf(t), fixed = looks.some((l) => l.turns) && k(M.union(looks.filter((l) => !l.turns).map((l) => l.solid)));
      things.push({ id: t.id, name, places, looks: looks.map((l) => ({ solid: toSolid(l.solid), color: l.color, ...(l.metal && { metal: true }) })), ...(t.pcb ? { drawn: { pcb: true as const } } : part && !hasShape(part.type) && { drawn: { part } }) });
      places.forEach((c, i) => placed.push({ name, at: stand(body, c), thing: true, screw: t.stock === 'screw' || t.stock === 'nut' || t.stock === 'standoff', joint: jointOf(model.joints, t.id, i)?.id, ...(fixed && { still: stand(fixed, c) }) }));
    }
    // What's in the same place as something else. Threads bite into what they're in, so those don't count.
    const found = new Map<string, number>(), boxes = placed.map((p) => p.at.boundingBox());
    placed.forEach((a, i) => placed.slice(i + 1).forEach((b, j) => {
      if (a.screw || b.screw) return;
      const p = boxes[i]!, q = boxes[i + 1 + j]!;
      if ([0, 1, 2].some((n) => p.max[n]! <= q.min[n]! + 0.01 || q.max[n]! <= p.min[n]! + 0.01)) return;
      const v = k(M.intersection(a.at, b.at)).volume();
      if (v > 2) { const key = `${a.name} and ${b.name === a.name ? 'its copy' : b.name}`; found.set(key, Math.max(v, found.get(key) ?? 0)); }
    }));
    for (const [who, v] of found) notes.push(`${who} are in the same place (${v < 1000 ? `${Math.round(v)} mm³` : `${r1(v / 1000)} cm³`} overlaps).`);
    // The same at both ends of each joint, with the others at 0, for what isn't touching to begin with.
    for (const j of model.joints) {
      const load = above(model.joints, j.id), goes = placed.filter((p) => p.joint && load.has(p.joint) && !p.screw), stays = placed.map((p, i) => ({ ...p, box: boxes[i]! })).filter((p) => !(p.joint && load.has(p.joint)) && !p.screw), said = new Set<string>();
      if (!goes.length) { notes.push(`The joint “${j.name ?? j.id}” doesn’t move anything yet.`); continue; }
      for (const degrees of [j.min, j.max]) if (degrees) for (const a of goes) {
        const there = k(a.at.transform(turned(j, degrees) as never)), p = there.boundingBox();
        for (const b of stays) {
          const key = `${a.name} hits ${b.name === a.name ? 'its copy' : b.name}`, q = b.box;
          if (said.has(key) || found.has(`${a.name} and ${b.name}`) || found.has(`${b.name} and ${a.name}`) || [0, 1, 2].some((n) => p.max[n]! <= q.min[n]! + 0.01 || q.max[n]! <= p.min[n]! + 0.01)) continue;
          if (k(M.intersection(there, b.still ?? b.at)).volume() > 4) { said.add(key); notes.push(`${key} when “${j.name ?? j.id}” is at ${degrees}°.`); }
        }
      }
    }
    const min: XYZ = [0, 1, 2].map((n) => Math.min(...boxes.map((b) => b.min[n]!))) as XYZ, max: XYZ = [0, 1, 2].map((n) => Math.max(...boxes.map((b) => b.max[n]!))) as XYZ;
    const has = new Set(model.things.map((t) => t.part)), onBoard = pcb && model.things.some((t) => t.pcb);
    const missing = (circuit?.parts ?? []).filter((p) => !has.has(p.id) && !p.type.startsWith('breadboard') && (!onBoard || offBoard(p))).map((p) => ({ id: p.id, name: names.get(p.id)!, about: aboutPart(p) }));
    return { pieces, things, notes, box: boxes.length ? { min, max } : { min: [-40, -40, 0], max: [40, 40, 40] }, missing };
  } finally { bin.forEach((x) => x.delete()); }
}
