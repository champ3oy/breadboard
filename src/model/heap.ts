/** A queue that gives back the cheapest state first. */
export class Heap {
  private items: [cost: number, state: number][] = [];
  get size() { return this.items.length; }
  push(cost: number, state: number) {
    const a = this.items;
    let i = a.push([cost, state]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up]![0] <= a[i]![0]) break;
      [a[up], a[i]] = [a[i]!, a[up]!];
      i = up;
    }
  }
  pop(): number {
    const a = this.items, top = a[0]!, last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1;
        if (l >= a.length) break;
        const c = l + 1 < a.length && a[l + 1]![0] < a[l]![0] ? l + 1 : l;
        if (a[i]![0] <= a[c]![0]) break;
        [a[i], a[c]] = [a[c]!, a[i]!];
        i = c;
      }
    }
    return top[1];
  }
}
