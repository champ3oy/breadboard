import { defOf } from './catalog.ts';
import { bodyBox, type Point, rotatePart, turn, pinAt } from './geometry.ts';
import { type Part, type PartDef, type Pin, PITCH } from './types.ts';

export const isBreadboard = (type: string) => defOf(type).category === 'Breadboards';
/** These have sockets or cables instead of legs, so they reach a breadboard with jumper wires. */
const SOCKETS = new Set(['arduino-uno', 'servo', 'soil']);
export const plugsIn = (type: string) => !isBreadboard(type) && !SOCKETS.has(type) && defOf(type).category !== 'Power';
/** A push button's legs are springy and bend to reach the holes. The rest are stiff. */
const reachOf = (type: string) => (type === 'button' ? 0.5 : 0.15);

const holes = new Map<PartDef, Map<string, Pin>>();
function holesOf(def: PartDef) {
  let map = holes.get(def);
  if (!map) holes.set(def, (map = new Map(def.pins.map((p) => [`${p.x},${p.y}`, p]))));
  return map;
}
/** A spot on the canvas in a part's own pitches. */
const within = (board: Part, p: Point): Point => {
  const q = turn({ x: p.x - board.x, y: p.y - board.y }, (4 - board.rot) % 4);
  return { x: q.x / PITCH, y: q.y / PITCH };
};

export type Seat = { part: Part; pin: Pin; board: Part; hole: Pin };
/** Which pins sit in which holes. It follows from where things are, so it's never stored. */
export function seats(parts: Part[]): Seat[] {
  const boards = parts.filter((p) => isBreadboard(p.type));
  if (!boards.length) return [];
  return parts.filter((p) => plugsIn(p.type)).flatMap((part) => defOf(part.type).pins.filter((p) => !p.bare).flatMap((pin): Seat[] => {
    const at = pinAt(part, pin);
    for (const board of boards) {
      const q = within(board, at), x = Math.round(q.x), y = Math.round(q.y);
      const hole = Math.abs(q.x - x) <= reachOf(part.type) && Math.abs(q.y - y) <= reachOf(part.type) ? holesOf(defOf(board.type)).get(`${x},${y}`) : undefined;
      if (hole) return [{ part, pin, board, hole }];
    }
    return [];
  }));
}

/** These parts, and whatever is plugged into the breadboards among them: it all moves together. */
export function withRiders(parts: Part[], ids: Set<string>): Set<string> {
  if (!parts.some((p) => ids.has(p.id) && isBreadboard(p.type))) return ids;
  return new Set([...ids, ...seats(parts).filter((s) => ids.has(s.board.id)).map((s) => s.part.id)]);
}

/** Parts sit on half pitches, holes on whole ones: nudges parts that were moved over a breadboard onto its holes. */
export function alignToHoles(parts: Part[], ids: Set<string>): Part[] {
  const boards = parts.filter((p) => isBreadboard(p.type) && !ids.has(p.id));
  if (!boards.length || parts.some((p) => ids.has(p.id) && isBreadboard(p.type))) return parts;
  for (const part of parts) {
    if (!ids.has(part.id) || !plugsIn(part.type)) continue;
    const at = pinAt(part, defOf(part.type).pins[0]!);
    const board = boards.find((b) => { const o = bodyBox(b); return at.x >= o.x && at.x <= o.x + o.w && at.y >= o.y && at.y <= o.y + o.h; });
    if (!board) continue;
    const q = within(board, at), d = turn({ x: (Math.round(q.x) - q.x) * PITCH, y: (Math.round(q.y) - q.y) * PITCH }, board.rot);
    const dx = Math.round(d.x), dy = Math.round(d.y);
    return dx || dy ? parts.map((p) => (ids.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p)) : parts;
  }
  return parts;
}

/** Turns parts. A breadboard takes what's plugged into it along. */
export function rotateParts(parts: Part[], ids: Set<string>): Part[] {
  const carried = new Map<string, Part>();
  for (const s of seats(parts)) if (ids.has(s.board.id)) carried.set(s.part.id, s.board);
  return alignToHoles(parts.map((p) => {
    const board = carried.get(p.id);
    if (!board) return ids.has(p.id) ? rotatePart(p) : p;
    const to = rotatePart(board), d = turn({ x: p.x - board.x, y: p.y - board.y }, 1);
    return { ...p, x: to.x + d.x, y: to.y + d.y, rot: ((p.rot + 1) % 4) as Part['rot'] };
  }), ids);
}
