import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { type Box, frameOf, standOn } from './design.ts';

/** A pair of wheels on the sides of a case, or one. All in mm, from the middle of the case. */
export type Wheel = {
  id: string; name?: string; off?: boolean; side: 'both' | 'left' | 'right'; forward: number; up: number; size: number; width: number;
  /** A yellow "TT" gear motor inside the case turns it, reaching to the front or back from the axle. Without one it spins on an M3 screw. */
  motor?: 'front' | 'back'; tyre?: 'band' | 'smooth'; spokes?: number;
};
/** TT gear motor, from two makers' drawings. They put the screw holes 20.1 and 22.6 mm from the shaft, so those are slots. */
export const TT = { thick: 18.7, high: 22.5, shaft: 9.1, ahead: 11.6, gearbox: 37, tab: 5, behind: 53.5, boss: 11.25, screws: [20.1, 22.6], apart: 17.5, clip: [26, 55], clipOut: 2.1 } as const;
/** Room beside the wall for screw heads, and where the hub ends. */
const GAP = 4, HUB = 0.6, WEB = 4, RECESS = 5;

const fail = (why: string): never => { throw new Error(why); };
export function readWheels(raw: unknown): Wheel[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > 8) return fail('A case can have up to 8 pairs of wheels.');
  const wheels = (raw as Wheel[]).map((w): Wheel => {
    const id = typeof w?.id === 'string' && /^[\w-]{1,40}$/.test(w.id) ? w.id : fail('Each wheel needs a short id of letters, digits and dashes.');
    const num = (v: unknown, low: number, high: number, what: string): number => (typeof v === 'number' && v >= low && v <= high ? v : fail(`${what} of “${id}” has to be between ${low} and ${high}.`));
    return {
      id, ...(typeof w.name === 'string' && w.name.trim() && { name: w.name.trim().slice(0, 40) }), ...(w.off && { off: true }), side: w.side === 'left' || w.side === 'right' ? w.side : 'both',
      forward: num(w.forward ?? 0, -300, 300, 'The place'), up: num(w.up ?? 0, -100, 100, 'The height'), size: num(w.size ?? 60, 24, 200, 'The size'), width: num(w.width ?? 14, 8, 60, 'The width'),
      ...((w.motor === 'front' || w.motor === 'back') && { motor: w.motor }), ...((w.tyre === 'band' || w.tyre === 'smooth') && { tyre: w.tyre }), ...(w.spokes !== undefined && { spokes: Math.round(num(w.spokes, 0, 12, 'The number of spokes')) }),
    };
  });
  if (new Set(wheels.map((w) => w.id)).size !== wheels.length) fail('Two wheels have the same id.');
  return wheels.length ? wheels : undefined;
}

type Keep = <T extends { delete: () => void }>(x: T) => T;
export type Fitted = { wheel: Wheel; side: 'left' | 'right'; placed: Manifold; cuts: Manifold[]; motor?: { gearbox: Manifold; can: Manifold } };
/** One wheel lying as it stands beside a wall: its axle goes up from the wall, at 0. */
export function wheelShape({ Manifold: M, CrossSection: C }: ManifoldToplevel, w: Wheel, k: Keep, wall: number): Manifold {
  const r = w.size / 2, out = GAP + w.width, rim = Math.min(3.4, r * 0.16), hub = Math.min(7, r - rim - 1);
  const tube = (s: CrossSection, from: number, to: number) => k(k(s.extrude(to - from)).translate(0, 0, from)), disc = (radius: number, sides = 128) => k(C.circle(radius, sides));
  let web = disc(r - 0.5);
  const inner = r - rim, count = w.spokes ?? 5, room = inner - hub;
  if (count > 1 && room > 5) {
    // Windows between the spokes: a ring, less the spokes, with its corners rounded.
    const bar = k(k(C.square([inner + 5, Math.max(4, r * 0.22)])).translate(0, -Math.max(4, r * 0.22) / 2)), bars = Array.from({ length: count }, (_, i) => k(bar.rotate((360 * i) / count)));
    const holes = k(k(disc(inner - 0.5).subtract(disc(hub + 1.5))).subtract(k(C.union(bars))));
    web = k(web.subtract(k(k(holes.offset(-1, 'Round', 2, 32)).offset(1, 'Round', 2, 32))));
  }
  const ring = k(disc(r).subtract(disc(inner)));
  let made = k(M.union([tube(ring, GAP, out), tube(web, out - WEB, out), tube(disc(hub, 64), HUB, out)]));
  const cuts: Manifold[] = [];
  if ((w.tyre ?? (w.motor ? 'band' : 'smooth')) === 'band') cuts.push(tube(k(disc(r + 1).subtract(disc(r - 1.4))), GAP + 2, out - 2)); // Rubber bands sit in this.
  if (w.motor) {
    // The shaft is 5.4 mm with two flats 3.7 mm apart. A small screw into its end holds the wheel on.
    cuts.push(tube(k(disc(2.8, 48).intersect(k(C.square([6, 3.85], true)))), HUB - 1, TT.shaft - wall + 0.4), tube(disc(1.4, 32), 0, out + 1), tube(disc(2.9, 48), out - RECESS, out + 1));
  } else cuts.push(tube(disc(1.7, 32), 0, out + 1), tube(disc(3.2, 48), out - RECESS, out + 1));
  made = k(M.difference([made, ...cuts]));
  return made;
}

/** Every wheel in its place, with what it needs cut from the walls and the motor behind it. */
export function fitWheels(engine: ManifoldToplevel, wheels: Wheel[], box: Box, wall: number, k: Keep): Fitted[] {
  const { Manifold: M, CrossSection: C } = engine;
  return wheels.filter((w) => !w.off).flatMap((w) => {
    // The bore is as deep as the shaft reaches through this wall.
    const shape = wheelShape(engine, w, k, wall);
    return (w.side === 'both' ? (['left', 'right'] as const) : [w.side]).map((side): Fitted => {
      const f = frameOf(side, box), back = side === 'right' ? 1 : -1, x = -w.forward * back, to = w.motor === 'front' ? -back : back; // x runs to the back on the right side, to the front on the left.
      const stand = (m: Manifold) => k(m.transform(standOn(f, x, w.up, 0, false)));
      const hole = (s: CrossSection, dx: number, dy: number, from: number, deep: number) => stand(k(k(s.extrude(deep)).translate(dx, dy, from)));
      if (!w.motor) return { wheel: w, side, placed: stand(shape), cuts: [hole(k(C.circle(1.6, 32)), 0, 0, -wall - 1, wall + 2)] };
      const [near, far] = TT.screws, slot = k(C.hull([k(k(C.circle(1.65, 32)).translate(near * to, 0)), k(k(C.circle(1.65, 32)).translate(far * to, 0))])), [c0, c1] = TT.clip;
      const block = (a: number, b: number, high: number, thick: number, inset = 0) => stand(k(k(M.cube([Math.abs(b - a), high, thick])).translate(Math.min(a * to, b * to), -high / 2, -wall - inset - thick)));
      return {
        wheel: w, side, placed: stand(shape),
        cuts: [
          hole(k(C.circle(3.6, 48)), 0, 0, -wall - 1, wall + 2), hole(k(C.circle(2.5, 32)), TT.boss * to, 0, -wall - 1, wall + 2), ...[-1, 1].map((s) => hole(slot, 0, (s * TT.apart) / 2, -wall - 1, wall + 2)),
          block(c0, c1, 24, Math.min(TT.clipOut, wall - 0.8) + 1, -Math.min(TT.clipOut, wall - 0.8)), // Room for the clip that holds the motor in its gearbox.
        ],
        motor: { gearbox: block(-TT.ahead, TT.gearbox - TT.ahead, TT.high, TT.thick), can: block(TT.gearbox - TT.ahead, TT.behind, TT.high - 2, TT.thick - 1, 0.5) },
      };
    });
  });
}
