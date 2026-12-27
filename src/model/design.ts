import type { CrossSection, Mat4, ManifoldToplevel } from 'manifold-3d';
import { textLines } from './font.ts';
import { readWheels, type Wheel } from './wheels.ts';

/** How a case differs from the plain box: its outline, edges, colour, and shapes added to it or cut from it. In mm. */
export const FACES = ['top', 'bottom', 'front', 'back', 'left', 'right', 'inside_floor', 'inside_lid'] as const;
export type Face = (typeof FACES)[number];
type XY = [number, number];
export type Shape = {
  id: string; name?: string; off?: boolean; do: 'add' | 'cut'; on: Face;
  /** Its middle, from the middle of the face. */
  x: number; y: number;
  kind: 'rectangle' | 'circle' | 'polygon' | 'text'; width?: number; height?: number; radius?: number; sides?: number; outlines?: XY[][]; text?: string; line?: number;
  depth?: number; turn?: number; /** How large the far end is, next to the near one. */ end?: number;
  repeat?: { across: number; down: number; step_x: number; step_y: number; stagger?: boolean };
};
export type OpeningEdit = { x?: number; y?: number; width?: number; height?: number; shape?: 'rectangle' | 'circle'; radius?: number };
export type Design = {
  color?: string; corners?: number; edges?: { style: 'round' | 'angled'; size: number }; lid?: number; floor?: number;
  outline?: { shape: 'rectangle' | 'round' | 'custom'; points?: XY[] }; room?: { left?: number; right?: number; front?: number; back?: number };
  openings?: Record<string, OpeningEdit>; shapes?: Shape[]; wheels?: Wheel[];
};
export const PLASTIC = '#dcdee2';

const fail = (why: string): never => { throw new Error(why); };
const LETTERS = /^[A-Za-z0-9 .+/–-]+$/;
/** Reads a design, leaving out what isn't known, and says in plain words what's wrong. */
export function readDesign(raw: unknown): Design {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Design;
  const num = (v: unknown, low: number, high: number, what: string): number => (typeof v === 'number' && v >= low && v <= high ? v : fail(`${what} has to be between ${low} and ${high}.`));
  const maybe = <K extends string>(key: K, v: unknown, low: number, high: number, what: string) => (v === undefined || v === null ? {} : { [key]: num(v, low, high, what) }) as { [k in K]?: number };
  const points = (v: unknown, what: string): XY[] => (Array.isArray(v) && v.length >= 3 && v.length <= 1000 ? v.map((p) => [num(p?.[0], -500, 500, `Each point of ${what}`), num(p?.[1], -500, 500, `Each point of ${what}`)]) : fail(`${what} needs 3 to 1000 points.`));
  const shape = (s: Shape): Shape => {
    const id = typeof s?.id === 'string' && /^[\w-]{1,40}$/.test(s.id) ? s.id : fail('Each shape needs a short id of letters, digits and dashes.'), what = `“${id}”`;
    if (!['add', 'cut'].includes(s.do)) fail(`${what} has to add or cut.`);
    if (!FACES.includes(s.on)) fail(`${what} has to be on one of: ${FACES.join(', ')}.`);
    if (!['rectangle', 'circle', 'polygon', 'text'].includes(s.kind)) fail(`${what} has to be a rectangle, circle, polygon or text.`);
    if (s.kind === 'text' && !(typeof s.text === 'string' && s.text.trim() && s.text.length <= 60 && LETTERS.test(s.text))) fail(`${what} needs text of up to 60 letters, digits, spaces and . + - /`);
    const outlines = s.kind === 'polygon' ? (Array.isArray(s.outlines) && s.outlines.length && s.outlines.length <= 60 ? s.outlines.map((o) => points(o, what)) : fail(`${what} needs outlines.`)) : undefined;
    const w = s.kind === 'polygon' ? {} : s.kind === 'text' ? { height: num(s.height ?? 5, 1, 200, `The height of ${what}`) } : { width: num(s.width, 0.2, 500, `The width of ${what}`), ...(s.kind === 'rectangle' ? { height: num(s.height, 0.2, 500, `The height of ${what}`) } : maybe('height', s.height, 0.2, 500, `The height of ${what}`)) };
    const p = s.repeat, repeat = p && { across: Math.round(num(p.across ?? 1, 1, 100, `Across in ${what}`)), down: Math.round(num(p.down ?? 1, 1, 100, `Down in ${what}`)), step_x: num(p.step_x ?? 0, -500, 500, `The step of ${what}`), step_y: num(p.step_y ?? 0, -500, 500, `The step of ${what}`), ...(p.stagger && { stagger: true }) };
    if (repeat && repeat.across * repeat.down > 400) fail(`${what} repeats more than 400 times.`);
    return {
      id, ...(typeof s.name === 'string' && s.name.trim() && { name: s.name.trim().slice(0, 40) }), ...(s.off && { off: true }), do: s.do, on: s.on, x: num(s.x ?? 0, -500, 500, `x of ${what}`), y: num(s.y ?? 0, -500, 500, `y of ${what}`), kind: s.kind, ...w,
      ...maybe('radius', s.radius, 0, 250, `The corner radius of ${what}`), ...(s.sides !== undefined && { sides: Math.round(num(s.sides, 3, 24, `The sides of ${what}`)) }), ...(outlines && { outlines }), ...(s.kind === 'text' && { text: s.text }), ...maybe('line', s.line, 0.3, 20, `The line of ${what}`),
      ...maybe('depth', s.depth, 0.2, 300, `The depth of ${what}`), ...maybe('turn', s.turn, -360, 360, `The turn of ${what}`), ...maybe('end', s.end, 0.05, 5, `The end of ${what}`), ...(repeat && { repeat }),
    };
  };
  const shapes = r.shapes === undefined ? undefined : Array.isArray(r.shapes) && r.shapes.length <= 80 ? r.shapes.map(shape) : fail('A case can have up to 80 shapes.');
  if (shapes && new Set(shapes.map((s) => s.id)).size !== shapes.length) fail('Two shapes have the same id.');
  if (shapes && shapes.flatMap((s) => s.outlines ?? []).reduce((n, o) => n + o.length, 0) > 6000) fail('The shapes have too many points. Simplify the outlines.');
  const wheels = readWheels(r.wheels);
  const edit = (o: OpeningEdit): OpeningEdit => ({ ...maybe('x', o.x, -300, 300, 'x'), ...maybe('y', o.y, -300, 300, 'y'), ...maybe('width', o.width, 0.5, 300, 'The width'), ...maybe('height', o.height, 0.5, 300, 'The height'), ...maybe('radius', o.radius, 0, 100, 'The corner radius'), ...(['rectangle', 'circle'].includes(o.shape!) && { shape: o.shape }) });
  const openings = r.openings && Object.fromEntries(Object.entries(r.openings).map(([k, o]) => [k, edit(o)] as const).filter(([, o]) => Object.keys(o).length));
  const room = r.room && { ...maybe('left', r.room.left, 0, 200, 'The room'), ...maybe('right', r.room.right, 0, 200, 'The room'), ...maybe('front', r.room.front, 0, 200, 'The room'), ...maybe('back', r.room.back, 0, 200, 'The room') };
  return {
    ...(/^#[0-9a-f]{6}$/i.test(r.color ?? '') && { color: r.color }), ...maybe('corners', r.corners, 0, 100, 'The corner radius'), ...maybe('lid', r.lid, 1, 10, 'The lid'), ...maybe('floor', r.floor, 1, 10, 'The floor'),
    ...(r.edges && ['round', 'angled'].includes(r.edges.style) && { edges: { style: r.edges.style, size: num(r.edges.size, 0.2, 20, 'The size of the edges') } }),
    ...(r.outline && ['rectangle', 'round', 'custom'].includes(r.outline.shape) && { outline: { shape: r.outline.shape, ...(r.outline.shape === 'custom' && { points: points(r.outline.points, 'The outline') }) } }),
    ...(room && Object.values(room).some(Boolean) && { room }), ...(openings && Object.keys(openings).length && { openings }), ...(shapes?.length && { shapes }), ...(wheels && { wheels }),
  };
}

type V3 = [number, number, number];
export type Frame = { at: V3; right: V3; up: V3; out: V3; w: number; h: number };
export type Box = { x0: number; x1: number; y0: number; y1: number; bottom: number; top: number; floor: number; ceiling: number };
/** Where a face is, and which way right, up and out go as you look at it. */
export function frameOf(face: Face, b: Box): Frame {
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, cz = (b.bottom + b.top) / 2, w = b.x1 - b.x0, d = b.y1 - b.y0, h = b.top - b.bottom;
  switch (face) {
    case 'top': return { at: [cx, cy, b.top], right: [1, 0, 0], up: [0, 1, 0], out: [0, 0, 1], w, h: d };
    case 'bottom': return { at: [cx, cy, b.bottom], right: [-1, 0, 0], up: [0, 1, 0], out: [0, 0, -1], w, h: d };
    case 'front': return { at: [cx, b.y0, cz], right: [1, 0, 0], up: [0, 0, 1], out: [0, -1, 0], w, h };
    case 'back': return { at: [cx, b.y1, cz], right: [-1, 0, 0], up: [0, 0, 1], out: [0, 1, 0], w, h };
    case 'left': return { at: [b.x0, cy, cz], right: [0, -1, 0], up: [0, 0, 1], out: [-1, 0, 0], w: d, h };
    case 'right': return { at: [b.x1, cy, cz], right: [0, 1, 0], up: [0, 0, 1], out: [1, 0, 0], w: d, h };
    case 'inside_floor': return { at: [cx, cy, b.floor], right: [1, 0, 0], up: [0, 1, 0], out: [0, 0, 1], w, h: d };
    // The same way round as the top, so that things line up with what's there.
    case 'inside_lid': return { at: [cx, cy, b.ceiling], right: [1, 0, 0], up: [0, 1, 0], out: [0, 0, -1], w, h: d };
  }
}
/** Stands something drawn flat on a face. Its height goes out, or in. */
export const standOn = (f: Frame, x: number, y: number, z: number, inward: boolean): Mat4 => {
  const s = inward ? -1 : 1, p = f.at.map((v, i) => v + f.right[i]! * x + f.up[i]! * y + f.out[i]! * z);
  return [...f.right, 0, ...f.up, 0, ...f.out.map((v) => v * s), 0, ...p, 1] as unknown as Mat4;
};

/** The flat drawing of a shape, around its own middle. */
export function drawingOf({ CrossSection: C }: ManifoldToplevel, s: Shape, keep: <T extends { delete: () => void }>(x: T) => T): CrossSection {
  const turned = (c: CrossSection) => (s.turn ? keep(c.rotate(s.turn)) : c);
  switch (s.kind) {
    case 'rectangle': return turned(rounded(C, s.width!, s.height!, s.radius ?? 0, keep));
    case 'circle': { const c = keep(C.circle(s.width! / 2, s.sides ?? 64)); return turned(s.height ? keep(c.scale([1, s.height / s.width!])) : c); }
    case 'polygon': return turned(keep(new C(s.outlines!, 'EvenOdd')));
    case 'text': {
      const line = s.line ?? Math.max(0.5, s.height! * 0.15), dot = keep(C.circle(line / 2, 16)), at = (p: { x: number; y: number }) => keep(dot.translate([p.x, -p.y]));
      const strokes = textLines(s.text!, { x: 0, y: 0 }, s.height!).flatMap((l) => l.slice(1).map((p, i) => keep(C.hull([at(l[i]!), at(p)]))));
      return turned(keep(C.union(strokes)));
    }
  }
}
export function rounded(C: ManifoldToplevel['CrossSection'], w: number, h: number, r: number, keep: <T extends { delete: () => void }>(x: T) => T): CrossSection {
  const round = Math.min(r, w / 2 - 0.01, h / 2 - 0.01);
  if (round < 0.05) return keep(C.square([w, h], true));
  return keep(keep(C.square([w - 2 * round, h - 2 * round], true)).offset(round, 'Round', 2, 48));
}
/** Where its copies go, around its place. */
export const placesOf = ({ x, y, repeat: r }: Shape): XY[] => (!r ? [[x, y]] : Array.from({ length: r.across * r.down }, (_, i): XY => {
  const col = i % r.across, row = Math.floor(i / r.across);
  return [x + (col - (r.across - 1) / 2) * r.step_x + (r.stagger && row % 2 ? r.step_x / 2 : 0), y - (row - (r.down - 1) / 2) * r.step_y];
}));
/** How far along a line it meets an outline, nearest first. */
export function meets(line: readonly (readonly [number, number])[], x: number, y: number, dx: number, dy: number): number[] {
  const out: number[] = [];
  line.forEach((a, i) => {
    const b = line[(i + 1) % line.length]!, ex = b[0] - a[0], ey = b[1] - a[1], det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-9) return;
    const t = ((a[0] - x) * ey - (a[1] - y) * ex) / det, u = ((a[0] - x) * dy - (a[1] - y) * dx) / det;
    if (u >= 0 && u <= 1) out.push(t);
  });
  return out.sort((p, q) => p - q);
}
