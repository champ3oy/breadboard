import { defOf } from './catalog.ts';
import { footprintOf } from './footprint.ts';
import { localBox, type Point, turn } from './geometry.ts';
import { reachOf, raised, tallOf, TOP } from './stack.ts';
import { MM, type Part, type PartDef } from './types.ts';

/** Where cables and cards go in at a part's edge, and what has to be seen or touched from above. In mm, on the board. */
export type Port = { part: Part; what: 'USB' | 'Power plug' | 'Card'; at: Point; out: Point; wide: number; high: number; /** The middle of the socket, above the board. */ z: number };
export type Window = { part: Part; what: string; vent?: boolean; circle?: { x: number; y: number; r: number }; box?: { x: number; y: number; w: number; h: number } };

type Dir = 'top' | 'right' | 'bottom' | 'left';
const OUT: Record<Dir, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
/** A plug's body is larger than its socket, and has to reach through the wall. */
const PLUG = { c: { what: 'USB', wide: 12.6, high: 7.4 }, b: { what: 'USB', wide: 13.4, high: 12.4 }, dc: { what: 'Power plug', wide: 12, high: 12 }, card: { what: 'Card', wide: 13, high: 3.4 } } as const;

const spot = (part: Part, x: number, y: number): Point => { const p = turn({ x, y }, part.rot); return { x: part.x / MM + p.x, y: part.y / MM + p.y }; };
const box = (part: Part, x: number, y: number, w: number, h: number) => { const a = spot(part, x, y), b = spot(part, x + w, y + h); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; };

export function portsOf(part: Part, lift: number): Port[] {
  const def = defOf(part.type), b = localBox(def), [bx, by, bw, bh] = [b.x / MM, b.y / MM, b.w / MM, b.h / MM], up = raised(part) ? TOP + lift : 0;
  const port = (kind: keyof typeof PLUG, dir: Dir, x: number, y: number, z: number): Port => ({ part, ...PLUG[kind], at: spot(part, x, y), out: turn(OUT[dir], part.rot), z });
  switch (part.type) {
    case 'usb-c-socket': return [port('c', 'bottom', 0, 3.65, 1.65)];
    case 'esp32-devkit': return [port('c', 'bottom', bx + bw / 2, by + bh + 0.6, up + 1.5)];
    case 'pico': case 'pico-w': return [port('c', 'top', bx + bw / 2, by - 1.3, up + 1.4)];
    case 'arduino-uno': return [port('b', 'left', bx - 6, by + 15.5, up + 5.4), port('dc', 'left', bx - 1.8, by + 45.5, up + 5.5)];
    case 'microsd': return [port('card', 'right', bx + bw, by + 12, up + 1)];
  }
  if (footprintOf(part)) return [];
  // On the small boards, a metal block that sticks out over the edge is the USB socket.
  return (def.blocks ?? []).flatMap((o) => {
    if (o.look !== 'metal' || o.label) return [];
    const z = up + o.tall / 2;
    if (o.y < -0.5) return [port('c', 'top', bx + o.x + o.w / 2, by + o.y, z)];
    if (o.x < -0.5) return [port('c', 'left', bx + o.x, by + o.y + o.h / 2, z)];
    if (o.x + o.w > bw + 0.5) return [port('c', 'right', bx + o.x + o.w, by + o.y + o.h / 2, z)];
    return o.y + o.h > bh + 0.5 ? [port('c', 'bottom', bx + o.x + o.w / 2, by + o.y + o.h, z)] : [];
  });
}

/** Parts that show or are touched from above: the hole in the lid, and how high the part is up to where the lid may rest. */
type See = (def: PartDef, b: { x: number; y: number; w: number; h: number }) => { what: string; vent?: boolean; c?: [x: number, y: number, r: number]; r?: [x: number, y: number, w: number, h: number] }[];
const first = (what: string, grow: number): See => (def) => { const o = def.blocks![0]!; return [{ what, r: [o.x - grow, o.y - grow, o.w + 2 * grow, o.h + 2 * grow] }]; };
const middle = (what: string, r: number, vent = false): See => (_, b) => [{ what, vent, c: [b.w / 2, b.h / 2, r] }];
const SEE: Record<string, { see: See; /** Above the module's own board, or above the PCB for a loose part. */ rest: number }> = {
  oled: { see: (_, b) => [{ what: 'Screen', r: [1.8, 7.4, b.w - 3.6, 13.6] }], rest: 1.8 },
  'waveshare-s3-amoled-175': { see: (def, b) => [{ what: 'Screen', c: [b.w / 2, b.h / 2, def.screen!.mm / 2 + 0.3] }], rest: 5.8 },
  lcd1602: { see: first('Screen', 0.4), rest: 0.6 }, tm1637: { see: first('Display', 0.4), rest: 0.6 }, max7219: { see: first('Display', 0.4), rest: 0.6 }, st7789: { see: first('Screen', -0.6), rest: 2.4 },
  'ws2812-strip': { see: (def) => def.blocks!.map((o) => ({ what: 'Lights', r: [o.x - 0.3, o.y - 0.3, o.w + 0.6, o.h + 0.6] })), rest: 0.6 },
  'ws2812-ring': { see: (def) => def.blocks!.map((o) => ({ what: 'Lights', c: [o.x + o.w / 2, o.y + o.h / 2, 3.2] })), rest: 0.6 },
  'ws2812b-chip': { see: () => [{ what: 'Light', c: [0, 0, 2.6] }], rest: 2 },
  led: { see: (_, b) => [{ what: 'Light', c: [b.w / 2, b.h / 2, 2.8] }], rest: 3.4 }, 'rgb-led': { see: middle('Light', 4.4), rest: 3.4 },
  button: { see: middle('Button', 3.2), rest: 4 }, potentiometer: { see: middle('Knob', 3.7), rest: 11 }, joystick: { see: () => [{ what: 'Stick', c: [19.5, 13, 13] }], rest: 11 }, encoder: { see: () => [{ what: 'Knob', c: [15.5, 9.5, 3.9] }], rest: 8 },
  'slide-switch': { see: middle('Switch', 2.6), rest: 4 }, buzzer: { see: middle('Sound', 4, true), rest: 0 }, 'buzzer-active': { see: middle('Sound', 4, true), rest: 0 },
  'hc-sr04': { see: (_, b) => [-13, 13].map((dx) => ({ what: 'Distance sensor', c: [b.w / 2 + dx, b.h / 2, 8.4] })), rest: 0.6 }, pir: { see: (_, b) => [{ what: 'Motion sensor', c: [b.w / 2, b.h / 2 - 1, 11.4] }], rest: 3.4 },
  dht22: { see: middle('Air', 6, true), rest: 0 }, bme280: { see: middle('Air', 5, true), rest: 0 }, 'bme280-chip': { see: () => [{ what: 'Air', vent: true, c: [0, 0, 4] }], rest: 0 }, ldr: { see: middle('Light sensor', 3), rest: 3 },
};
export function windowsOf(part: Part): Window[] {
  const def = defOf(part.type), b = localBox(def), flat = footprintOf(part), mm = { x: b.x / MM, y: b.y / MM, w: b.w / MM, h: b.h / MM };
  // A flat LED or button sits in the middle of its pads, not where the one with legs would.
  if (flat && part.type === 'led') return [{ part, what: 'Light', circle: { ...spot(part, 0, 0), r: 1.6 } }];
  if (flat && part.type === 'button') return [{ part, what: 'Button', circle: { ...spot(part, 0, 0), r: 3.2 } }];
  const zero = flat ? { x: 0, y: 0 } : mm;
  return (SEE[part.type]?.see(def, mm) ?? []).map(({ what, vent, c, r }) => ({ part, what, ...(vent && { vent }), ...(c && { circle: { ...spot(part, zero.x + c[0], zero.y + c[1]), r: c[2] } }), ...(r && { box: box(part, zero.x + r[0], zero.y + r[1], r[2], r[3]) }) }));
}

/** How high a part reaches, and how low a lid with a hole for it may sit. */
export function heights(part: Part, lift: number, loose: boolean): { top: number; rest: number } {
  const up = raised(part), top = up ? lift + reachOf(part.type) : tallOf(part, loose), rest = footprintOf(part) ? 0 : SEE[part.type]?.rest;
  return { top, rest: rest ? Math.min(top, (up ? TOP + lift : 0) + rest) : top };
}
