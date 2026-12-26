import { describe, expect, it } from 'vitest';
import { autoroute } from './autoroute';
import { EXAMPLES } from './examples';
import { blankPcb, mountingHoles, readBoard, setBorder, syncPcb } from './pcb';

describe('the border', () => {
  for (const [name, make] of Object.entries(EXAMPLES)) it(`comes off and goes back on: ${name}`, () => {
    const c = make(), full = autoroute(syncPcb(blankPcb('c'), c), c).pcb;
    const bare = setBorder(full, c, false), bad = (p: typeof full) => readBoard(p, c).issues.filter((i) => i.severity === 'error').map((i) => i.id);
    expect(mountingHoles(bare)).toEqual([]);
    expect(bare.outline.w).toBeLessThan(full.outline.w);
    expect(bare.outline.h).toBeLessThan(full.outline.h);
    const routed = autoroute(bare, c);
    expect(routed.left).toBe(0);
    expect(bad(routed.pcb)).toEqual([]);
    const again = autoroute(setBorder(routed.pcb, c, true), c);
    expect([again.left, bad(again.pcb), mountingHoles(again.pcb).length]).toEqual([0, [], 4]);
    expect(again.pcb.outline).toEqual(full.outline);
  });
});
