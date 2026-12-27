import type { Joint } from './joints.ts';
import type { Copy, Model, Piece, Step, Thing, XYZ } from './model3d.ts';

/** Whole models to start from: real parts, the pieces that hold them, and joints that move. All of it can be changed. */
type Start = Pick<Model, 'pieces' | 'things' | 'joints'>;
/** A slot for a servo's horn, and a hole for the screw through its middle. The horn lies along x, from below. */
const horn = (at: XYZ = [0, 0, 0]): Step[] => [{ kind: 'box', size: [31, 5.8, 2.7], round: 1, do: 'cut', at: [at[0], at[1], at[2] - 0.1] }, { kind: 'cylinder', d: 7.4, h: 2.7, do: 'cut', at: [at[0], at[1], at[2] - 0.1] }, { kind: 'cylinder', d: 3, h: 30, do: 'cut', at }];

function deskRobot(): Start {
  const up = 86, wall = 3; // The height its head turns about.
  const base: Piece = { id: 'base', name: 'Base', color: '#2b2d31', print: [180, 0, 0], steps: [
    { kind: 'box', size: [88, 88, 24], round: 22 }, { kind: 'box', size: [82, 82, 21], round: 19, do: 'cut', at: [0, 0, -0.1] }, { kind: 'box', size: [23.4, 12.8, 20], do: 'cut', at: [5.5, 0, 14] },
    { kind: 'cylinder', d: 1.8, h: 20, do: 'cut', at: [19.4, 0, 14] }, { kind: 'cylinder', d: 1.8, h: 20, do: 'cut', at: [-8.4, 0, 14] }, { kind: 'box', size: [13, 20, 8], round: 2, do: 'cut', at: [0, 40, 5] },
  ] };
  const neck: Piece = { id: 'neck', name: 'Neck', at: [0, 0, 36.6], steps: [
    { kind: 'box', size: [101.8, 40, 5], round: 6, at: [-4.8, 0, 0] }, ...horn(),
    { kind: 'box', size: [wall, 32, up - 36.6 + 14], at: [-54.2, 0, 0] }, { kind: 'box', size: [wall, 24, up - 36.6 + 9], at: [44.6, 0, 0] },
    { kind: 'outline', h: 32, turn: [90, 0, 0], at: [0, 16, 0], outlines: [[[-52.8, 4.9], [-46, 4.9], [-52.8, 12]]] }, { kind: 'outline', h: 24, turn: [90, 0, 0], at: [0, 12, 0], outlines: [[[43.2, 4.9], [43.2, 12], [37, 4.9]]] },
    { kind: 'box', size: [10, 12.8, 23.4], do: 'cut', at: [-54, 0, up - 36.6 - 5.5 - 11.7] }, { kind: 'cylinder', d: 1.8, h: 10, do: 'cut', turn: [0, 90, 0], at: [-59, 0, up - 36.6 + 8.4] }, { kind: 'cylinder', d: 1.8, h: 10, do: 'cut', turn: [0, 90, 0], at: [-59, 0, up - 36.6 - 19.4] },
    { kind: 'cylinder', d: 3.4, h: 10, do: 'cut', turn: [0, 90, 0], at: [40, 0, up - 36.6] },
  ] };
  const head: Piece = { id: 'head', name: 'Head', at: [0, 0, up], print: [90, 0, 0], steps: [
    { kind: 'box', size: [80, 52, 66], round: 8, soft: 6, at: [0, 0, -33] }, { kind: 'box', size: [72, 52, 58], round: 4, do: 'cut', at: [0, 4, -29] },
    { kind: 'cylinder', d: 49.6, h: 1.4, do: 'cut', turn: [90, 0, 0], at: [0, -24.8, 0] }, { kind: 'cylinder', d: 46.6, h: 10, do: 'cut', turn: [90, 0, 0], at: [0, -18, 0] },
    { kind: 'box', size: [2.7, 5.8, 31], do: 'cut', at: [-38.7, 0, -15.5] }, { kind: 'cylinder', d: 7.4, h: 2.7, do: 'cut', turn: [0, 90, 0], at: [-40.05, 0, 0] }, { kind: 'cylinder', d: 3, h: 12, do: 'cut', turn: [0, 90, 0], at: [-45, 0, 0] }, { kind: 'cylinder', d: 2.7, h: 12, do: 'cut', turn: [0, 90, 0], at: [33, 0, 0] },
    { kind: 'cylinder', d: 4, h: 20, do: 'cut', at: [0, 10, 20], repeat: { count: [5, 1, 1], step: [9, 0, 0] } },
  ] };
  return {
    pieces: [base, neck, head],
    things: [{ id: 'pan', name: 'Servo that turns it', stock: 'servo', at: [5.5, 0, 24] }, { id: 'pan-horn', name: 'Turning horn', stock: 'servo-horn', at: [0, 0, 24] }, { id: 'tilt', name: 'Servo that nods', stock: 'servo', at: [-52.7, 0, up - 5.5], turn: [0, 90, 0] }, { id: 'tilt-horn', name: 'Nodding horn', stock: 'servo-horn', at: [-52.7, 0, up], turn: [0, 90, 0] }, { id: 'face', name: 'Face', stock: 'round-screen', at: [0, -18.9, up], turn: [90, 0, 0] }, { id: 'pivot', name: 'Screw it nods on', stock: 'screw', size: 3, length: 10, at: [46.1, 0, up], turn: [0, 90, 0] }],
    joints: [{ id: 'look', name: 'Look around', at: [0, 0, 24], axis: [0, 0, 1], min: -80, max: 80, moves: ['neck', 'pan-horn', 'tilt', 'pivot'] }, { id: 'nod', name: 'Nod', at: [0, 0, up], axis: [1, 0, 0], min: -20, max: 25, on: 'look', moves: ['head', 'tilt-horn', 'face'] }],
  };
}

/** Four legs of two servos each. One leg is worked out pointing right, then turned to its corner. */
function walker(): Start {
  const top = 50, corners = [45, 135, 225, 315];
  const round = ([x, y, z]: XYZ, a: number): XYZ => { const r = (a * Math.PI) / 180, t = (v: number) => Math.round(v * 1000) / 1000; return [t(x * Math.cos(r) - y * Math.sin(r)), t(x * Math.sin(r) + y * Math.cos(r)), z]; };
  const four = (at: XYZ, turn: XYZ = [0, 0, 0]): { at: XYZ; turn: XYZ; copies: Copy[] } => { const all = corners.map((a) => ({ at: round(at, a), turn: [turn[0], turn[1], (turn[2] + a) % 360] as XYZ })); return { ...all[0]!, copies: all.slice(1) }; };
  const body: Piece = { id: 'body', name: 'Body', print: [180, 0, 0], at: [0, 0, top - 20], steps: [
    { kind: 'cylinder', d: 126, h: 20 }, { kind: 'cylinder', d: 120, h: 17.1, do: 'cut', at: [0, 0, -0.1] },
    ...corners.flatMap((a): Step[] => [{ kind: 'box', size: [23.4, 12.8, 12], do: 'cut', at: round([42, 0, 12], a), turn: [0, 0, a] }, ...[28.1, 55.9].map((r): Step => ({ kind: 'cylinder', d: 1.8, h: 12, do: 'cut', at: round([r, 0, 12], a) }))]),
    { kind: 'cylinder', d: 12, h: 12, do: 'cut', at: [0, 0, 12] }, { kind: 'box', size: [16, 20, 9], round: 2, do: 'cut', at: [0, -60, 4] },
  ] };
  const thigh: Piece = { id: 'thigh', name: 'Thigh', print: [180, 0, 0], ...four([47.5, 0, top + 12.6]), steps: [
    { kind: 'box', size: [81, 18, 4.6], round: 9, at: [24, 0, 0] }, { kind: 'box', size: [36.5, 3, 19], at: [44.25, 0.5, -18.8] }, { kind: 'outline', h: 3, turn: [90, 0, 90], at: [60.5, 0, 0], outlines: [[[1.9, 0.1], [8, 0.1], [1.9, -9]]] },
    ...horn(), { kind: 'box', size: [23.4, 10, 12.8], do: 'cut', at: [43.5, 0.5, -15] }, ...[29.6, 57.4].map((x): Step => ({ kind: 'cylinder', d: 1.8, h: 12, do: 'cut', turn: [90, 0, 0], at: [x, 6, -8.6] })),
  ] };
  const shin: Piece = { id: 'shin', name: 'Shin', color: '#3b7dd8', ...four([96.5, 19.7, top + 4], [90, 0, 0]), steps: [
    { kind: 'hull', of: [{ kind: 'cylinder', d: 14, h: 5, at: [-13.5, 0, 0] }, { kind: 'cylinder', d: 14, h: 5, at: [17.5, 0, 0] }] }, { kind: 'hull', of: [{ kind: 'cylinder', d: 14, h: 5, at: [17.5, 0, 0] }, { kind: 'cylinder', d: 9, h: 5, at: [21, -26, 0] }] }, { kind: 'hull', of: [{ kind: 'cylinder', d: 9, h: 5, at: [21, -26, 0] }, { kind: 'cylinder', d: 8, h: 5, at: [13, top * -1, 0] }] },
    { kind: 'cylinder', d: 5, h: 9, do: 'cut', at: [17.2, -13, -1] }, { kind: 'box', size: [31, 5.8, 3], round: 1, do: 'cut', at: [0, 0, 2.4] }, { kind: 'cylinder', d: 7.4, h: 3, do: 'cut', at: [0, 0, 2.4] }, { kind: 'cylinder', d: 3, h: 9, do: 'cut', at: [0, 0, -1] },
  ] };
  const things: Thing[] = [{ id: 'hip', name: 'Hip servo', stock: 'servo', ...four([42, 0, top], [0, 0, 180]) }, { id: 'knee', name: 'Knee servo', stock: 'servo', ...four([91, 2, top + 4], [90, 0, 180]) }, { id: 'hip-horn', name: 'Hip horn', stock: 'servo-horn', ...four([47.5, 0, top], [0, 0, 180]) }, { id: 'knee-horn', name: 'Knee horn', stock: 'servo-horn', ...four([96.5, 2, top + 4], [90, 0, 180]) }, { id: 'brain', name: 'Round screen', stock: 'round-screen', at: [0, 0, top] }];
  const joints = corners.flatMap((a, i): Joint[] => [
    { id: `hip-${i + 1}`, name: `Hip ${i + 1}`, at: round([47.5, 0, top], a), axis: [0, 0, 1], min: -30, max: 30, moves: [`thigh:${i + 1}`, `hip-horn:${i + 1}`, `knee:${i + 1}`] },
    { id: `knee-${i + 1}`, name: `Knee ${i + 1}`, at: round([96.5, 2, top + 4], a), axis: round([0, -1, 0], a), min: -20, max: 40, on: `hip-${i + 1}`, moves: [`shin:${i + 1}`, `knee-horn:${i + 1}`] },
  ]);
  return { pieces: [body, thigh, shin], things, joints };
}

export const TEMPLATES: { id: string; label: string; make: () => Start }[] = [
  { id: 'desk-robot', label: 'Desk robot', make: deskRobot },
  { id: 'walker', label: 'Four-legged walker', make: walker },
];
