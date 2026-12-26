import { useEffect, useRef, useState } from 'react';

/** How long things take to leave. The styles in index.css use the same times. */
export const LEAVE = 180, SLIDE = 320;
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Keeps the last value for a moment after it's gone, so what showed it can be seen leaving. */
export function useLinger<T>(value: T | null, ms: number): [value: T | null, leaving: boolean] {
  const here = value !== null, last = useRef(value);
  if (here) last.current = value;
  const [gone, setGone] = useState(!here);
  useEffect(() => {
    if (here) { setGone(false); return; }
    const t = setTimeout(() => setGone(true), ms);
    return () => clearTimeout(t);
  }, [here, ms]);
  return here ? [value, false] : gone ? [null, false] : [last.current, true];
}

type Item = { id: string };
export type Lingering<T> = { item: T; leaving: boolean; /** Wasn't there at the start. */ fresh: boolean };
type Kept<T> = { items: T[]; first: Set<string>; gone: { item: T; at: number }[] };

/** What changed between two lists. The same `gone` comes back if nothing did, so its timer isn't started again. */
export function follow<T extends Item>(was: Kept<T>, items: T[]): Kept<T> {
  const ids = new Set(items.map((i) => i.id));
  const lost = was.items.map((item, at) => ({ item, at })).filter((g) => !ids.has(g.item.id));
  const back = was.gone.some((g) => ids.has(g.item.id));
  return {
    items,
    // Something that left and came back is new again.
    first: lost.length ? new Set([...was.first].filter((id) => ids.has(id))) : was.first,
    gone: lost.length || back ? [...was.gone.filter((g) => !ids.has(g.item.id)), ...lost] : was.gone,
  };
}
export function merge<T extends Item>({ items, first, gone }: Kept<T>): Lingering<T>[] {
  const all = items.map((item) => ({ item, leaving: false, fresh: !first.has(item.id) }));
  for (const g of gone) all.splice(Math.min(g.at, all.length), 0, { item: g.item, leaving: true, fresh: false });
  return all;
}

/** A list in which what's removed stays in place for a moment, marked as leaving. */
export function useLingerList<T extends Item>(items: T[], ms = LEAVE): Lingering<T>[] {
  const [kept, setKept] = useState<Kept<T>>(() => ({ items, first: new Set(items.map((i) => i.id)), gone: [] }));
  const now = kept.items === items ? kept : follow(kept, items);
  if (now !== kept) setKept(now);
  const { gone } = now;
  useEffect(() => {
    if (!gone.length) return;
    const t = setTimeout(() => setKept((k) => ({ ...k, gone: k.gone.filter((g) => !gone.includes(g)) })), ms);
    return () => clearTimeout(t);
  }, [gone, ms]);
  return merge(now);
}
