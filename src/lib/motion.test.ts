import { describe, expect, it } from 'vitest';
import { follow, merge } from './motion';

const list = (s: string) => [...s].map((id) => ({ id }));
const start = (s: string) => ({ items: list(s), first: new Set(s), gone: [] });
const read = (k: Parameters<typeof merge>[0]) => merge(k).map((x) => x.item.id + (x.leaving ? '-' : '') + (x.fresh ? '+' : '')).join(' ');

describe('lists that change', () => {
  it('keeps what left in its place, and marks what’s new', () => {
    expect(read(follow(start('abc'), list('acd')))).toBe('a b- c d+');
  });
  it('never shows something twice when it comes back', () => {
    const cut = follow(start('abc'), list('ac'));
    expect(read(follow(cut, list('abc')))).toBe('a b+ c');
  });
  it('leaves the timer alone when nothing left', () => {
    const cut = follow(start('abc'), list('ac'));
    expect(follow(cut, list('ac')).gone).toBe(cut.gone);
  });
});
