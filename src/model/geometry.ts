import { defOf } from './catalog.ts';
import { MM, PITCH, type Part, type PartDef, type Pin, type PinRef, type Side } from './types.ts';

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Parts sit on half pitches, so their pins always line up. */
export const SNAP = PITCH / 2;
export const snap = (v: number) => Math.round(v / SNAP) * SNAP;

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
export const turn = (p: Point, rot: number): Point => [p, { x: -p.y, y: p.x }, { x: -p.x, y: -p.y }, { x: p.y, y: -p.x }][rot]!;

/** The body's outline in the part's own coordinates. */
export const localBox = (def: PartDef): Box => ({ x: def.offset.x * PITCH, y: def.offset.y * PITCH, w: def.size.w * MM, h: def.size.h * MM });

export function bodyBox(part: Part): Box {
  const b = localBox(defOf(part.type));
  const p = turn({ x: b.x, y: b.y }, part.rot), q = turn({ x: b.x + b.w, y: b.y + b.h }, part.rot);
  return { x: part.x + Math.min(p.x, q.x), y: part.y + Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) };
}

export function pinAt(part: Part, pin: Pin): Point & { side: Side } {
  const p = turn({ x: pin.x * PITCH, y: pin.y * PITCH }, part.rot);
  return { x: part.x + p.x, y: part.y + p.y, side: SIDES[(SIDES.indexOf(pin.side) + part.rot) % 4]! };
}

export function findPin(parts: Part[], ref: PinRef) {
  const part = parts.find((p) => p.id === ref.part);
  const pin = part && defOf(part.type).pins.find((p) => p.id === ref.pin);
  return part && pin ? { part, pin, at: pinAt(part, pin) } : undefined;
}

/** Body and pins together. */
export function fullBox(part: Part): Box {
  const b = bodyBox(part);
  if (defOf(part.type).category === 'Breadboards') return b; // Its holes are all inside.
  const pins = defOf(part.type).pins.map((p) => pinAt(part, p));
  const x = Math.min(b.x, ...pins.map((p) => p.x - 6)), y = Math.min(b.y, ...pins.map((p) => p.y - 6));
  return { x, y, w: Math.max(b.x + b.w, ...pins.map((p) => p.x + 6)) - x, h: Math.max(b.y + b.h, ...pins.map((p) => p.y + 6)) - y };
}

export function boundsOf(parts: Part[]): Box | null {
  if (!parts.length) return null;
  const boxes = parts.map(fullBox);
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** A quarter turn clockwise about the middle of the body, kept on the grid. */
export function rotatePart(part: Part): Part {
  const a = bodyBox(part);
  const next = { ...part, rot: ((part.rot + 1) % 4) as Part['rot'] };
  const b = bodyBox(next);
  return { ...next, x: snap(next.x + a.x + a.w / 2 - b.x - b.w / 2), y: snap(next.y + a.y + a.h / 2 - b.y - b.h / 2) };
}

/** Which of a part's blocks a point is on, such as a key. */
export function blockOn(part: Part, p: Point): number {
  const def = defOf(part.type), { x, y } = turn({ x: p.x - part.x, y: p.y - part.y }, (4 - part.rot) % 4), b = localBox(def), at = { x: (x - b.x) / MM, y: (y - b.y) / MM };
  return def.blocks?.findIndex((o) => at.x >= o.x && at.x <= o.x + o.w && at.y >= o.y && at.y <= o.y + o.h) ?? -1;
}
/** Where a spot on the sheet falls on a part's round screen, in its pixels. Off the glass, the nearest pixel. */
export function fingerOn(part: Part, p: Point): { on: boolean; at: { x: number; y: number; touched: 1 } } | undefined {
  const { screen } = defOf(part.type);
  if (!screen) return undefined;
  const { x, y } = turn({ x: p.x - part.x, y: p.y - part.y }, (4 - part.rot) % 4);
  const b = localBox(defOf(part.type)), k = screen.pixels / (screen.mm * MM), half = screen.pixels / 2;
  const dx = (x - b.x - b.w / 2) * k, dy = (y - b.y - b.h / 2) * k, fit = (v: number) => Math.min(screen.pixels - 1, Math.max(0, Math.floor(v + half)));
  return { on: Math.hypot(dx, dy) <= half, at: { x: fit(dx), y: fit(dy), touched: 1 } };
}
