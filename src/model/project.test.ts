import { describe, expect, it } from 'vitest';
import { autoroute } from './autoroute';
import { EXAMPLES } from './examples';
import { fabricationFiles, zip } from './gerber';
import { blankPcb, changeParts, type Pcb, pruneTracks, readBoard, syncPcb } from './pcb';
import { addFile, blankProject, freePath, movePath, removePath, treePaths } from './project';
import { starterSketch, wiredPins } from './sketch';

describe('files', () => {
  const p = addFile(addFile(blankProject('P'), { id: 'a', path: 'main.circuit' }), { id: 'b', path: 'code/main.ino' });
  it('keeps names unique and folders alive', () => {
    expect(freePath(p, 'main.circuit')).toBe('main-2.circuit');
    expect(treePaths(p)).toEqual(['main.circuit', 'code/main.ino']);
    expect(treePaths(removePath(p, 'code/main.ino'))).toEqual(['main.circuit', 'code/']);
    expect(removePath(p, 'code/').files).toHaveLength(1);
  });
  it('moves and renames, keeping each file its kind', () => {
    expect(movePath(p, 'main.circuit', 'sensor').files[0]!.path).toBe('sensor.circuit');
    expect(movePath(p, 'code/', 'src/').files[1]!.path).toBe('src/main.ino');
    expect(() => movePath(p, 'code/main.ino', 'code/x.pcb')).toThrow();
    expect(() => movePath(p, 'code/', 'code/deep/')).toThrow('inside itself');
    expect(() => movePath(addFile(p, { id: 'c', path: 'b.circuit' }), 'b.circuit', 'main.circuit')).toThrow('already');
  });
});

describe('sketch', () => {
  it('knows the pins from the circuit', () => {
    expect(wiredPins(EXAMPLES.blink()).map((p) => [p.number, p.constant, p.use])).toEqual([['13', 'LED_PIN', 'output']]);
    expect(starterSketch(EXAMPLES.weather())).toContain('Wire.begin(21, 22);');
    const sonar = starterSketch(EXAMPLES.distance());
    expect(sonar).toContain('const int HC_SR04_TRIG = 18;');
    expect(sonar).toContain('pinMode(HC_SR04_ECHO, INPUT);');
    expect(starterSketch()).toBe('void setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  // Runs over and over.\n}\n');
  });
});

describe('PCB', () => {
  for (const [name, make] of Object.entries(EXAMPLES)) {
    it(`lays out and routes ${name} with nothing wrong`, () => {
      const c = make(), pcb = syncPcb(blankPcb('c'), c);
      const before = readBoard(pcb, c);
      expect(before.issues.map((i) => i.id)).toEqual(['missing']);
      expect(before.missing).toHaveLength(before.wanted);
      const routed = autoroute(pcb, c);
      expect(routed.left).toBe(0);
      expect(readBoard(routed.pcb, c).issues).toEqual([]);
    });
  }
  const c = EXAMPLES.blink(), base = syncPcb(blankPcb('c'), c);
  const pad = (pcb: Pcb, key: string) => readBoard(pcb, c).pads.find((p) => p.key === key)!;
  const track = (pcb: Pcb, a: string, b: string) => ({ ...pcb, tracks: [{ id: 't', layer: 'top' as const, points: [pad(pcb, a), pad(pcb, b)].map(({ x, y }) => ({ x, y })) }] });
  it('sees a track that joins the wrong pads', () => {
    expect(readBoard(track(base, 'uno:12', 'uno:13'), c).issues.map((i) => i.id.split(':')[0])).toContain('short');
  });
  it('drops the tracks of a part that moves', () => {
    const drawn = track(base, 'r:2', 'led:A');
    expect(changeParts(drawn, c, new Set(['led']), (p) => ({ ...p, x: p.x + 10 })).tracks).toEqual([]);
    expect(changeParts(drawn, c, new Set(['uno']), (p) => ({ ...p, x: p.x + 10 })).tracks).toHaveLength(1);
  });
  it('takes both sides of a track that goes through a via', () => {
    const [a, b] = [pad(base, 'r:2'), pad(base, 'led:A')], mid = { x: a.x + 20, y: a.y };
    const drawn: Pcb = { ...base, vias: [{ id: 'v', ...mid }], tracks: [{ id: '1', layer: 'top', points: [{ x: a.x, y: a.y }, mid] }, { id: '2', layer: 'bottom', points: [mid, { x: b.x, y: b.y }] }] };
    const moved = changeParts(drawn, c, new Set(['led']), (p) => ({ ...p, y: p.y + 10 }));
    expect([moved.tracks, moved.vias]).toEqual([[], []]);
    expect(changeParts(drawn, c, new Set(['uno']), (p) => ({ ...p, x: p.x + 10 })).tracks).toHaveLength(2);
  });
  it('keeps every routed track when nothing moved off it', () => {
    const routed = autoroute(base, c).pcb;
    expect(pruneTracks(routed, c).tracks).toEqual(routed.tracks);
  });
  it('follows the circuit when parts come and go', () => {
    const fewer = syncPcb(base, { parts: c.parts.slice(1), wires: [] });
    expect(fewer.parts).toHaveLength(2);
    expect(syncPcb(fewer, c).parts).toHaveLength(3);
    expect(syncPcb(base, c)).toBe(base);
  });
  it('writes the files a factory needs', () => {
    const files = fabricationFiles(autoroute(base, c).pcb, c, 'board');
    expect(files.map((f) => f.name.split('.').at(-1))).toEqual(['gtl', 'gbl', 'gts', 'gbs', 'gto', 'gm1', 'drl', 'drl']);
    for (const f of files.slice(0, 6)) expect(f.text.trimEnd().endsWith('M02*')).toBe(true);
    expect([...zip(files).slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
  });
});
