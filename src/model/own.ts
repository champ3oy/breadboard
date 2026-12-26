import { type Extra, gnd } from './pins.ts';
import type { PartDef, Pin, Side } from './types.ts';

/**
 * Parts people could once describe themselves. None can be made any more, but the whole description is the part's type,
 * so a circuit that holds one still opens and works.
 */
const DOES = [
  ['ground', 'Ground'], ['power', 'Takes power'], ['gives', 'Gives power'], ['io', 'Signal, both ways'], ['in', 'Signal in'], ['out', 'Signal out'], ['analog', 'Analog out'], ['sda', 'I2C data (SDA)'], ['scl', 'I2C clock (SCL)'], ['metal', 'Just metal'], ['none', 'Not connected'],
] as const;
type Does = (typeof DOES)[number][0];
type OwnPin = { label: string; does: Does; side: Side };
type OwnPart = {
  id: string; name: string; summary: string; color: string;
  /** In mm. `rows` is how far apart the pins on opposite sides are. */
  width: number; height: number; tall: number; rows?: number;
  /** The supply it takes, and what its signals reach: its own supply, unless it says otherwise. */
  min: number; max: number; signal?: number; current?: number; address?: number;
  pins: OwnPin[];
};

const PRE = 'own:', SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
export const isOwn = (type: string) => type.startsWith(PRE);

/** Reads a description, and says in plain words what's wrong with it. */
function readOwn(raw: unknown): OwnPart {
  const r = raw as Partial<OwnPart> | null, fail = (why: string): never => { throw new Error(why); };
  if (!r || typeof r !== 'object') return fail('This isn’t a part.');
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const num = (v: unknown, low: number, high: number, what: string): number => (typeof v === 'number' && v >= low && v <= high ? v : fail(`${what} has to be between ${low} and ${high}.`));
  const name = text(r.name, 40) || fail('Give the part a name.');
  const min = num(r.min ?? 3, 0, 60, 'The lowest supply'), max = num(r.max ?? 5.5, 0, 60, 'The highest supply');
  if (min > max) fail('The lowest supply is above the highest.');
  if (!Array.isArray(r.pins) || !r.pins.length || r.pins.length > 80) fail('A part needs 1 to 80 pins.');
  return {
    id: text(r.id, 40) || fail('The part has no id.'), name, summary: text(r.summary, 80), color: /^#[0-9a-f]{6}$/i.test(r.color ?? '') ? r.color! : '#2d62b8',
    width: num(r.width, 2, 200, 'The width'), height: num(r.height, 2, 200, 'The height'), tall: num(r.tall ?? 4, 0.5, 100, 'The thickness'), min, max,
    ...(r.rows !== undefined && { rows: num(r.rows, 2, 200, 'The distance between rows') }), ...(r.signal !== undefined && { signal: num(r.signal, 0, 60, 'The signal voltage') }),
    ...(r.current !== undefined && { current: num(r.current, 0, 20000, 'The current') }), ...(r.address !== undefined && { address: num(r.address, 1, 127, 'The I2C address') }),
    pins: r.pins!.map((p) => ({ label: text(p?.label, 12) || fail('Every pin needs a name.'), does: DOES.some(([d]) => d === p.does) ? p.does : fail(`“${p.label}” needs to say what it does.`), side: SIDES.includes(p.side) ? p.side : fail(`“${p.label}” needs a side.`) })),
  };
}

const ownOf = (type: string): OwnPart => readOwn(JSON.parse(type.slice(PRE.length)));

export function defineOwn(type: string): PartDef {
  const o = ownOf(type), P = 2.54, half = (mm: number) => Math.round(mm / (P / 2)) / 2; // In half pitches, so that it lines up with a breadboard.
  const across = o.pins.some((p) => p.side === 'left' || p.side === 'right'), upright = o.pins.some((p) => p.side === 'top' || p.side === 'bottom');
  const wide = Math.max(1, half(across && o.rows ? o.rows : o.width - P)), high = Math.max(1, half(upright && !across && o.rows ? o.rows : o.height - P));
  const signal: Extra = { volts: o.signal ?? 'supply', max: o.signal ?? Math.max(3.6, o.max) };
  // Something has to say what "its supply" is.
  if (signal.volts === 'supply' && !o.pins.some((p) => p.does === 'power')) signal.volts = 3.3;
  const EXTRA: Record<Does, Extra> = {
    ground: gnd, power: { kind: 'power-in', range: [o.min, o.max] }, gives: { kind: 'power-out', volts: o.max, budget: o.current ?? 500 }, io: { kind: 'io', ...signal }, in: { kind: 'in', max: signal.max }, out: { kind: 'out', volts: signal.volts },
    analog: { kind: 'out', role: 'analog', volts: signal.volts }, sda: { kind: 'io', role: 'sda', ...signal }, scl: { kind: 'io', role: 'scl', ...signal }, metal: { kind: 'passive' }, none: { kind: 'nc' },
  };
  const seen = new Map<string, number>(), pins: Pin[] = [];
  for (const side of SIDES) {
    const list = o.pins.filter((p) => p.side === side), long = side === 'left' || side === 'right';
    const from = Math.round((((long ? high : wide) - (list.length - 1)) / 2) * 2) / 2;
    list.forEach((p, i) => {
      const n = (seen.get(p.label) ?? 0) + 1;
      seen.set(p.label, n);
      pins.push({ ...EXTRA[p.does], kind: EXTRA[p.does].kind!, id: n === 1 ? p.label : `${p.label}.${n}`, label: p.label, side, x: side === 'left' ? 0 : side === 'right' ? wide : from + i, y: side === 'top' ? 0 : side === 'bottom' ? high : from + i });
    });
  }
  const sda = pins.some((p) => p.role === 'sda') && pins.some((p) => p.role === 'scl');
  return {
    type, name: o.name, category: 'Yours', summary: o.summary || 'Your own part', color: o.color, size: { w: o.width, h: o.height, tall: o.tall }, pins,
    offset: { x: (wide - o.width / P) / 2, y: (high - o.height / P) / 2 }, ...(o.current && !o.pins.some((p) => p.does === 'gives') && { draws: o.current }), ...(sda && o.address && { i2c: { address: o.address } }),
    blocks: [{ x: o.width * 0.25, y: o.height * 0.3, w: o.width * 0.5, h: o.height * 0.4, tall: Math.max(0.5, o.tall - 1.6), look: 'chip' }],
    facts: [...(o.pins.some((p) => p.does === 'power') ? [['Supply', o.min === o.max ? `${o.min} V` : `${o.min}–${o.max} V`] as [string, string]] : [])],
  };
}
