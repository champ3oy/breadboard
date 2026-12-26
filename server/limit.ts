import { Refusal } from './accounts.ts';

/** At most `most` of something for each key, in any `minutes`. */
export function limiter(most: number, minutes: number, message: string) {
  const seen = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now(), recent = (seen.get(key) ?? []).filter((t) => now - t < minutes * 60_000);
    if (recent.length >= most) throw new Refusal(429, message);
    if (seen.size > 10_000) for (const [k, all] of seen) if (all.every((t) => now - t >= minutes * 60_000)) seen.delete(k);
    seen.set(key, [...recent, now]);
  };
}
