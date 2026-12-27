import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { defOf } from './catalog.ts';
import { localBox } from './geometry.ts';
import { MM, type Part } from './types.ts';

/** What things you buy look like, for fitting printed pieces around them. All in mm, z up. Typical sizes: modules vary. */
export type Keep = <T extends { delete: () => void }>(x: T) => T;
export type Look = { solid: Manifold; color: string; metal?: boolean; /** It turns with what's on it, so it isn't in the way of that. */ turns?: boolean };
export const STOCK = {
  'tt-motor': { name: 'TT gear motor', about: 'Yellow gear motor. 0,0,0 is its shaft where it leaves the face you screw to a plate. The shaft points right (+x) for 9.1, 5.4 across and 3.7 between its flats, which face front and back; the body is 18.7 thick to the left, 11.6 to the front, 53.5 to the back, 22.5 tall. Screw holes: 17.5 apart up and down, 20.1 or 22.6 behind the shaft depending on the maker, so make 3.3 wide slots. A metal clip sticks out 2 towards the plate from 26 to 55 behind the shaft' },
  standoff: { name: 'Pillar', about: 'Brass pillar with M3 threads, 5.5 across. Stands on 0,0,0. length' },
  screw: { name: 'Screw', about: 'Its head sits on 0,0,0 and the thread goes down. size (3 for M3), length' },
  nut: { name: 'Nut', about: 'Lies on 0,0,0. size' },
  '18650': { name: '18650 battery', about: '18.5 across and 65 long, standing on 0,0,0' },
  'aa-holder': { name: '3 × AA holder', about: '47 wide, 58 deep, 16 tall, lying on 0,0,0' },
  servo: { name: 'Micro servo', about: 'SG90. Its ears rest on 0,0,0: the body hangs 15.9 below through a 23.4 × 12.8 hole, screw holes 27.8 apart. The shaft is 5.5 to the left (-x) and points up. Add a servo-horn at the shaft, with the same turn, and a joint there that moves the horn and what’s on it' },
  'servo-horn': { name: 'Servo horn', about: 'The arm on a micro servo’s shaft: 30 long along x, 5.2 wide, from 12.8 to 15 above 0,0,0, with a hub 6.8 across from 10.8. Place it at the servo’s shaft' },
  'lipo-2s': { name: '7.4 V LiPo battery', about: 'About 1000 mAh: 70 wide, 35 deep, 14 tall, lying on 0,0,0, wires to the right' },
  'round-screen': { name: 'Round AMOLED 1.75', about: 'Touch screen with an ESP32-S3 behind it, lying on 0,0,0 with its glass up: 46 across, and 49 for the glass from 5.9 to 7 above' },
} as const;
export type Stock = keyof typeof STOCK;
export const isStock = (v: unknown): v is Stock => typeof v === 'string' && v in STOCK;
/** The parts of a circuit with a shape of their own here. Others are drawn from the parts list. */
const SHAPED: Record<string, string> = {
  servo: 'SG90. Its ears rest on 0,0,0: the body hangs 15.9 below through a 23.4 × 12.8 hole, screw holes 27.8 apart. The shaft is 5.5 to the left (-x), and its horn ends 15 above',
  'hc-sr04': 'Stands up facing the front (-y). 0,0,0 is the middle of its lower edge, on the board’s face. 45 wide, 20 tall. Eyes 16 across, 26 apart, 10 up, reaching 12 to the front. Pins at the top',
  aa: '3 × AA holder: 47 wide, 58 deep, 16 tall, lying on 0,0,0', 'psu-5v': 'Power bank: 62 wide, 95 deep, 14 tall, lying on 0,0,0, sockets to the back', 'dc-motor': STOCK['tt-motor'].about,
};
export const hasShape = (type: string) => type in SHAPED;
export function aboutPart(part: Part): string {
  if (SHAPED[part.type]) return SHAPED[part.type]!;
  const { w, h, tall } = sizeOfPart(part);
  return `${w} wide, ${h} deep, about ${tall} tall. 0,0,0 is the middle of its underside`;
}
const sizeOfPart = (part: Part) => { const def = defOf(part.type), b = localBox(def), r = (v: number) => Math.round(v * 10) / 10; return { w: r(b.w / MM), h: r(b.h / MM), tall: r(1.6 + Math.max(def.size.tall ?? 2, ...(def.blocks ?? []).map((o) => o.tall))) }; };

function tools({ Manifold: M }: ManifoldToplevel, k: Keep) {
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => k(k(M.cube([x1 - x0, y1 - y0, z1 - z0])).translate(x0, y0, z0));
  const rod = (x: number, y: number, z0: number, z1: number, r: number, sides = 48) => k(k(M.cylinder(z1 - z0, r, r, sides)).translate(x, y, z0));
  const deep = (x: number, z: number, y0: number, y1: number, r: number) => k(k(k(M.cylinder(y1 - y0, r, r, 48)).rotate(-90, 0, 0)).translate(x, y0, z));
  const wide = (y: number, z: number, x0: number, x1: number, r: number) => k(k(k(M.cylinder(x1 - x0, r, r, 48)).rotate(0, 90, 0)).translate(x0, y, z));
  return { box, rod, deep, wide, join: (...all: Manifold[]) => k(M.union(all)) };
}

export function stockLooks(engine: ManifoldToplevel, kind: Stock, k: Keep, { size = 3, length = 20 }: { size?: number; length?: number } = {}): Look[] {
  const { box, rod, deep, wide, join } = tools(engine, k), M = engine.Manifold;
  switch (kind) {
    case 'tt-motor': {
      const body = join(box(-18.7, -11.6, -11.25, 0, 25.4, 11.25), box(-10.8, -16.6, -2.5, -7.9, -11.6, 2.5));
      const holes = [-8.75, 8.75].map((z) => wide(21.3, z, -20, 1, 1.5));
      return [
        { solid: k(body.subtract(join(...holes))), color: '#f2c230' }, { solid: join(k(M.intersection(wide(0, 0, 0, 9.1, 2.7), box(-1, -1.85, -3, 10, 1.85, 3))), wide(11.25, 0, 0, 1.9, 2)), color: '#f7f7f5' },
        { solid: k(M.intersection(deep(-9.35, 0, 25.4, 50.5, 11.2), box(-18.6, 25, -10.1, -0.1, 51, 10.1))), color: '#c4c7cc', metal: true }, { solid: deep(-9.35, 0, 50.5, 53.5, 4.8), color: '#2b2d31' },
        { solid: join(box(-20.5, 27, -4, -18.7, 48, 4), box(0, 27, -4, 1.9, 48, 4)), color: '#e8e8e6' },
      ];
    }
    case 'standoff': return [{ solid: k(rod(0, 0, 0, length, 5.5 / Math.sqrt(3), 6).subtract(rod(0, 0, -1, length + 1, 1.25))), color: '#d0a24a', metal: true }];
    case 'screw': return [{ solid: join(rod(0, 0, -length, 0.01, size / 2 - 0.05, 24), k(rod(0, 0, 0, size * 0.7, size * 0.92, 32).subtract(rod(0, 0, size * 0.3, size, size * 0.42, 6)))), color: '#3a3d42', metal: true }];
    case 'nut': return [{ solid: k(rod(0, 0, 0, size * 0.8, (size * 1.83) / Math.sqrt(3), 6).subtract(rod(0, 0, -1, size, size / 2, 24))), color: '#c4c7cc', metal: true }];
    case 'servo': return [
      { solid: join(box(-11.4, -6.1, -15.9, 11.4, 6.1, 6.8), k(box(-16.1, -6.1, 0, 16.1, 6.1, 2.5).subtract(join(rod(-13.9, 0, -1, 4, 1), rod(13.9, 0, -1, 4, 1)))), rod(-5.5, 0, 6, 10.8, 5.9)), color: '#2f6fd0' },
      { solid: box(-9.5, -6.25, -11, 9.5, -6.1, -2), color: '#e8eaee' },
    ];
    case 'servo-horn': return [{ solid: join(rod(0, 0, 10.8, 15, 3.4), box(-15, -2.6, 12.8, 15, 2.6, 15)), color: '#f4f4f5' }];
    case 'lipo-2s': return [{ solid: k(M.hull([-1, 1].flatMap((x) => [-1, 1].map((y) => rod(x * 32, y * 14.5, 0, 14, 3))))), color: '#b9bec7' }, { solid: box(-20, -14, 13.9, 26, 14, 14.2), color: '#2b2d31' }, { solid: k(k(k(M.cylinder(14, 1.4, 1.4, 16)).rotate(0, 90, 0)).translate(34, 3, 7)), color: '#d13b3b' }, { solid: k(k(k(M.cylinder(14, 1.4, 1.4, 16)).rotate(0, 90, 0)).translate(34, -3, 7)), color: '#17181b' }];
    case 'round-screen': return [{ solid: rod(0, 0, 0, 1.6, 23, 96), color: '#1f55a5' }, { solid: rod(0, 0, 1.6, 5.9, 20.5, 96), color: '#2b2d32' }, { solid: rod(0, 0, 5.9, 7, 24.5, 96), color: '#0c0d10' }, { solid: join(...[-8, 8].map((x) => k(k(rod(0, 0, 0, 0.2, 2.6, 32).scale([1, 1.5, 1])).translate(x, 4, 6.95))), box(-6, -7.4, 6.95, 6, -6.2, 7.15)), color: '#f4f4f5' }];
    case '18650': return [{ solid: rod(0, 0, 0, 63.5, 9.25), color: '#2f6fd0' }, { solid: rod(0, 0, 63.5, 65, 4), color: '#d5d7db', metal: true }];
    case 'aa-holder': return [
      { solid: k(box(-23.5, -29, 0, 23.5, 29, 15).subtract(box(-22, -27, 2, 22, 27, 20))), color: '#26282c' },
      ...[-1, 0, 1].flatMap((n): Look[] => [{ solid: deep(n * 14.6, 9.2, -25, 14, 7.1), color: '#4a4e55' }, { solid: deep(n * 14.6, 9.2, 14, 24, 7.1), color: '#c98a3a', metal: true }, { solid: deep(n * 14.6, 9.2, 24, 25.5, 2.7), color: '#d5d7db', metal: true }]),
    ];
  }
}

export function partLooks(engine: ManifoldToplevel, part: Part, k: Keep): Look[] {
  const { box, rod, deep, join } = tools(engine, k), M = engine.Manifold;
  switch (part.type) {
    case 'dc-motor': return stockLooks(engine, 'tt-motor', k);
    case 'aa': return stockLooks(engine, 'aa-holder', k);
    case 'servo': return [...stockLooks(engine, 'servo', k), ...stockLooks(engine, 'servo-horn', k).map((l) => ({ ...l, solid: k(l.solid.translate(-5.5, 0, 0)), turns: true }))];
    case 'hc-sr04': return [
      { solid: k(box(-22.5, 0, 0, 22.5, 1.6, 20).subtract(join(...[-1, 1].flatMap((s) => [1.8, 18.2].map((z) => deep(s * 20.7, z, -1, 3, 0.9)))))), color: '#1f5fae' },
      ...[-1, 1].flatMap((s): Look[] => [{ solid: deep(s * 13, 10, -12, 0, 8), color: '#c9ccd1', metal: true }, { solid: deep(s * 13, 10, -12.2, -12, 6.4), color: '#33363b' }]),
      { solid: join(...[-3.8, -1.3, 1.3, 3.8].map((x) => box(x - 0.3, 1.6, 18, x + 0.3, 2.2, 26))), color: '#d6b25a', metal: true },
    ];
    case 'psu-5v': return [
      { solid: k(M.hull([-1, 1].flatMap((s) => [-1, 1].map((t) => rod(s * 26, t * 42.5, 0, 14, 5))))), color: '#3d4147' }, { solid: box(-7, 47.4, 4, 7, 47.9, 10), color: '#c9ccd1', metal: true },
    ];
  }
  const def = defOf(part.type), { w, h, tall } = sizeOfPart(part);
  if (!def.blocks?.length && part.type !== 'esp32-devkit') return [{ solid: box(-w / 2, -h / 2, 0, w / 2, h / 2, tall), color: def.color ?? '#2d62b8' }];
  return [{ solid: box(-w / 2, -h / 2, 0, w / 2, h / 2, 1.6), color: def.color ?? '#26272c' }, ...(def.blocks ?? []).map((o): Look => ({ solid: o.round ? rod(o.x + o.w / 2 - w / 2, h / 2 - o.y - o.h / 2, 1.6, 1.6 + o.tall, o.w / 2) : box(o.x - w / 2, h / 2 - o.y - o.h, 1.6, o.x + o.w - w / 2, h / 2 - o.y, 1.6 + o.tall), color: o.color ?? (o.look === 'metal' ? '#c9ccd1' : '#26272c'), metal: o.look === 'metal' }))];
}
