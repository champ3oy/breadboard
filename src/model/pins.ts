import type { Pin, Side } from './types.ts';

export type Extra = Partial<Omit<Pin, 'id' | 'label' | 'x' | 'y' | 'side'>>;
export type Row = [label: string, extra: Extra, id?: string];

/** Pins one pitch apart in a line. Repeated labels get a number, so every id is unique within the part. */
export function line(x: number, y: number, step: 'down' | 'right', side: Side, rows: Row[], seen = new Map<string, number>()): Pin[] {
  return rows.map(([label, extra, id], i) => {
    const base = id ?? label;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { kind: 'io', ...extra, id: n === 1 ? base : `${base}.${n}`, label, side, x: step === 'right' ? x + i : x, y: step === 'down' ? y + i : y };
  });
}

export const gnd: Extra = { kind: 'ground', join: 'gnd' };
export const nc: Extra = { kind: 'nc' };
