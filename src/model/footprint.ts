import { defOf } from './catalog.ts';
import { bodyBox, type Box, pinAt, type Point, rotatePart, turn } from './geometry.ts';
import { type Footprint, MM, type Part, type Pin } from './types.ts';

/** A pad on the board: a line with round ends, `r` to each side. One of no length is a circle. */
export type PadSpot = Point & { pin: Pin; a: Point; b: Point; r: number; layer: 'top' | 'both'; hole?: { r: number; a: Point; b: Point } };

export const PAD_R = 0.85 * MM;

/** The pads a part is soldered to, if it isn't one on ordinary pins. */
export function footprintOf(part: Part): Footprint | undefined {
  const def = defOf(part.type);
  return def.footprint ?? def.footprints?.[part.options?.package ?? def.options?.find((o) => o.id === 'package')?.initial ?? ''];
}

const at = (part: Part, x: number, y: number): Point => { const p = turn({ x: x * MM, y: y * MM }, part.rot); return { x: part.x + p.x, y: part.y + p.y }; };
const boxAt = (part: Part, b: Box): Box => {
  const p = at(part, b.x, b.y), q = at(part, b.x + b.w, b.y + b.h);
  return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) };
};

const known = new WeakMap<Part, PadSpot[]>();
export function padsOf(part: Part): PadSpot[] {
  const found = known.get(part);
  if (found) return found;
  const fp = footprintOf(part);
  const pads = defOf(part.type).pins.flatMap((pin): PadSpot[] => {
    if (!fp) { const { x, y } = pinAt(part, pin), p = { x, y }; return [{ ...p, pin, a: p, b: p, r: PAD_R, layer: 'both', hole: { r: 0.5 * MM, a: p, b: p } }]; }
    const pad = fp.pads[pin.id];
    if (!pad) return [];
    const { x, y, w, h, hole, slot = hole } = pad, r = Math.min(w, h) / 2, wide = w > h;
    const ends = (half: number) => { const d = Math.max(0, half); return { a: at(part, x - (wide ? d : 0), y - (wide ? 0 : d)), b: at(part, x + (wide ? d : 0), y + (wide ? 0 : d)) }; };
    return [{ ...at(part, x, y), pin, ...ends(Math.max(w, h) / 2 - r), r: r * MM, layer: hole ? 'both' : 'top', ...(hole && { hole: { r: (hole / 2) * MM, ...ends((slot! - hole) / 2) } }) }];
  });
  known.set(part, pads);
  return pads;
}

/** The part's body, as it sits on the board. */
export const boardBody = (part: Part): Box => { const fp = footprintOf(part); return fp ? boxAt(part, fp.body) : bodyBox(part); };
/** Where no copper may go, such as under an antenna. */
export const keepOut = (part: Part): Box | undefined => { const keep = footprintOf(part)?.keep; return keep && boxAt(part, keep); };
/** Holes for a part's own pegs. */
export const pegHoles = (part: Part): (Point & { r: number })[] => (footprintOf(part)?.pegs ?? []).map((p) => ({ ...at(part, p.x, p.y), r: p.r * MM }));
/** A quarter turn on the board: about its own middle, where the pads aren't on the grid. */
export const turnOnBoard = (part: Part): Part => (footprintOf(part) ? { ...part, rot: ((part.rot + 1) % 4) as Part['rot'] } : rotatePart(part));

/** These sit beside the board on a cable, so all they need on it is a connector. */
export const offBoard = (part: Part) => ['servo', 'soil', 'dc-motor'].includes(part.type) || defOf(part.type).category === 'Power' || part.options?.package === 'wires';
