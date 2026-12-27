import { defOf } from './catalog.ts';
import { boardBody, footprintOf, offBoard, padsOf } from './footprint.ts';
import type { Box } from './geometry.ts';
import type { Part } from './types.ts';

/** Modules stand on a row of header pins this high, in mm. */
export const LIFT = 2.5, TOP = LIFT + 1.6;
export const SIDES: Record<string, string> = { 'esp32-devkit': '#26272c', pico: '#1f7a4d', 'pico-w': '#1f7a4d', 'arduino-uno': '#0f7f8c', bme280: '#6b4aa8', mpu6050: '#2d62b8', 'hc-sr04': '#2563b0', pir: '#23804f', oled: '#1f4e9c' };
/** Whether a part stands on headers, so that taller ones can hold it above something else. */
export const raised = (part: Part) => { const def = defOf(part.type); return !offBoard(part) && !footprintOf(part) && (part.type in SIDES || !!def.blocks || !!def.screen); };
/** How far up a module's own parts reach, where it's more than its thickness says. */
const REACH: Record<string, number> = { 'esp32-devkit': 7.5, pico: 7, 'pico-w': 7.5, 'arduino-uno': 15.5, 'hc-sr04': 16.5, pir: 19 };
export const reachOf = (type: string) => { const { blocks, screen } = defOf(type); return screen ? TOP + 5.4 : blocks ? TOP + Math.max(1.5, ...blocks.map((o) => o.tall)) : REACH[type] ?? TOP + 1.5; };
const shows = (p: Part) => p.type === 'oled' || !!defOf(p.type).screen;
const area = (p: Part) => { const b = boardBody(p); return b.w * b.h; };
export const meet = (p: Box, q: Box) => p.x < q.x + q.w - 0.5 && q.x < p.x + p.w - 0.5 && p.y < q.y + q.h - 0.5 && q.y < p.y + p.h - 0.5;
/** From the bottom of a stack up: large parts first, and screens last, where they can be seen. */
const upwards = (a: Part, b: Part) => Number(raised(a)) - Number(raised(b)) || Number(shows(a)) - Number(shows(b)) || area(b) - area(a);
export const tallOf = (part: Part, loose: boolean) => (loose ? 6 : footprintOf(part)?.tall ?? defOf(part.type).size.tall ?? 3);

/** Modules laid over something else stand on taller headers, above it. */
export function liftsOf(parts: Part[], boxes: (p: Part) => Box, loose: (p: Part) => boolean): Map<string, number> {
  const lifts = new Map<string, number>(), box = new Map(parts.map((p) => [p.id, boxes(p)]));
  const over = (a: Part, b: Part) => meet(box.get(a.id)!, box.get(b.id)!);
  const modules = parts.filter(raised).sort(upwards);
  modules.forEach((m, i) => {
    const under = modules.slice(0, i).filter((o) => over(m, o)).map((o) => lifts.get(o.id)! + reachOf(o.type));
    const low = parts.filter((p) => !raised(p) && over(m, p)).map((p) => tallOf(p, loose(p)) - LIFT);
    lifts.set(m.id, Math.max(0, ...under, ...low));
  });
  return lifts;
}

/** Two parts in one place: which stands above, and what stops it, if anything. */
export function stackOf(a: Part, b: Part): { lower: Part; upper: Part; problem?: 'flat' | 'pins' } {
  const [lower, upper] = [a, b].sort(upwards) as [Part, Part];
  if (!raised(upper)) return { lower, upper, problem: 'flat' };
  const body = boardBody(lower), through = padsOf(upper).some((p) => p.x > body.x - 6 && p.x < body.x + body.w + 6 && p.y > body.y - 6 && p.y < body.y + body.h + 6);
  return { lower, upper, ...(through && { problem: 'pins' as const }) };
}
export const pairKey = (a: string, b: string) => [a, b].sort().join('+');
