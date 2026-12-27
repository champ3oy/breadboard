import type { Piece, Step, XY } from './model3d.ts';

/** Pieces to start from. Each is made of ordinary shapes, so all of it can be changed. */
const flats = (r: number, cut: number): XY[] => { // The flattened shaft of a TT motor: 5.4 across, 3.7 between its flats.
  const out: XY[] = [], from = Math.asin(cut / r);
  for (const side of [0, Math.PI]) for (let i = 0; i <= 8; i++) { const a = side - from + (2 * from * i) / 8; out.push([r * Math.cos(a), r * Math.sin(a)]); }
  return out;
};
/** Its outside is at 0, and the shaft goes in from the hollow side, which leaves room for screw heads on the car. */
export const ttWheel = (d = 65, w = 16): Step[] => [
  { kind: 'cylinder', d, h: w }, { kind: 'cylinder', d: d - 9, h: w, do: 'cut', at: [0, 0, 5] },
  { kind: 'cylinder', d: Math.min(9, d / 6), h: 9, do: 'cut', at: [d * 0.29, 0, -1], around: 6 }, { kind: 'cylinder', d: 13, h: w },
  { kind: 'outline', h: 20, do: 'cut', at: [0, 0, w - 9.6], outlines: [flats(2.8, 1.95)] }, { kind: 'cylinder', d: 2.9, h: 40, do: 'cut', at: [0, 0, -1] }, { kind: 'cylinder', d: 5.5, h: 4, do: 'cut', at: [0, 0, -1] },
  { kind: 'lathe', do: 'cut', outlines: [[[d / 2 - 1.2, 2.5], [d / 2 + 1, 2.5], [d / 2 + 1, w - 2.5], [d / 2 - 1.2, w - 2.5]]] },
];
/** The board goes behind it with its eyes through, and a servo's horn screws on below. */
export const sonarHolder = (): Step[] => [
  { kind: 'box', size: [49, 3, 24], round: 1, at: [0, -1.5, -3] }, { kind: 'box', size: [26, 23, 3], round: 3, at: [0, -11.5, -3] },
  { kind: 'outline', h: 2.5, turn: [90, 0, 90], at: [-12, 0, 0], outlines: [[[-14, -0.1], [-2, -0.1], [-2, 1.5]]] }, { kind: 'outline', h: 2.5, turn: [90, 0, 90], at: [9.5, 0, 0], outlines: [[[-14, -0.1], [-2, -0.1], [-2, 1.5]]] },
  { kind: 'cylinder', d: 16.6, h: 20, do: 'cut', turn: [90, 0, 0], at: [13, 5, 10], mirror: 'x' }, { kind: 'cylinder', d: 1.8, h: 12, do: 'cut', turn: [90, 0, 0], at: [20.7, 5, 1.8], mirror: 'x' }, { kind: 'cylinder', d: 1.8, h: 12, do: 'cut', turn: [90, 0, 0], at: [20.7, 5, 18.2], mirror: 'x' },
  { kind: 'cylinder', d: 6, h: 9, do: 'cut', at: [0, -12, -6] }, { kind: 'box', size: [16, 1.8, 9], do: 'cut', round: 0.8, at: [0, -12, -6] },
];
export const PRESETS: { id: string; label: string; piece: () => Omit<Piece, 'id'> }[] = [
  { id: 'block', label: 'Block', piece: () => ({ name: 'Block', steps: [{ kind: 'box', size: [40, 40, 10], round: 3 }] }) },
  { id: 'plate', label: 'Plate with screw holes', piece: () => ({ name: 'Plate', steps: [{ kind: 'box', size: [80, 60, 3], round: 6 }, { kind: 'screw_hole', do: 'cut', screw: 3, h: 9, at: [33, 23, 6], mirror: 'both' }] }) },
  { id: 'tube', label: 'Tube', piece: () => ({ name: 'Tube', steps: [{ kind: 'cylinder', d: 20, h: 30 }, { kind: 'cylinder', d: 15, h: 40, do: 'cut', at: [0, 0, -5] }] }) },
  { id: 'tray', label: 'Open box', piece: () => ({ name: 'Open box', steps: [{ kind: 'box', size: [70, 50, 25], round: 6 }, { kind: 'box', size: [65, 45, 30], round: 3.5, do: 'cut', at: [0, 0, 2.5] }] }) },
  { id: 'bracket', label: 'Bracket', piece: () => ({ name: 'Bracket', steps: [{ kind: 'box', size: [30, 30, 3], at: [0, 15, 0] }, { kind: 'box', size: [30, 3, 30], at: [0, 1.5, 0] }, { kind: 'outline', h: 3, at: [-1.5, 0, 0], turn: [90, 0, 90], outlines: [[[2.9, 2.9], [15, 2.9], [2.9, 15]]] }, { kind: 'screw_hole', do: 'cut', screw: 3, h: 9, at: [9, 20, 6], mirror: 'x' }, { kind: 'screw_hole', do: 'cut', screw: 3, h: 9, at: [9, -3, 20], turn: [90, 0, 0], mirror: 'x' }] }) },
  { id: 'wheel', label: 'Wheel for a TT motor', piece: () => ({ name: 'Wheel', color: '#2b2d31', steps: ttWheel() }) },
  { id: 'gear', label: 'Gear', piece: () => ({ name: 'Gear', steps: [{ kind: 'gear', teeth: 24, module: 1.5, h: 6 }, { kind: 'cylinder', d: 5.2, h: 9, do: 'cut', at: [0, 0, -1] }] }) },
  { id: 'sonar', label: 'Distance sensor holder', piece: () => ({ name: 'Sensor holder', steps: sonarHolder() }) },
];
/** A shape to add to a piece that's `size` large: on top of it, or through it. */
export const NEW_SHAPES: { id: string; label: string; step: Step }[] = [
  { id: 'box', label: 'Box', step: { kind: 'box', size: [20, 20, 10] } }, { id: 'cylinder', label: 'Cylinder', step: { kind: 'cylinder', d: 15, h: 10 } }, { id: 'ball', label: 'Ball', step: { kind: 'ball', d: 15 } },
  { id: 'hole', label: 'Round hole', step: { kind: 'cylinder', d: 8, h: 100, do: 'cut', at: [0, 0, -10] } }, { id: 'window', label: 'Square hole', step: { kind: 'box', size: [12, 12, 100], do: 'cut', at: [0, 0, -10] } }, { id: 'screw', label: 'Screw hole', step: { kind: 'screw_hole', do: 'cut', screw: 3, h: 50, at: [0, 0, 20] } },
  { id: 'text', label: 'Text', step: { kind: 'text', text: 'HELLO', d: 8, h: 2 } }, { id: 'gear', label: 'Gear', step: { kind: 'gear', teeth: 20, module: 1, h: 5 } },
];
