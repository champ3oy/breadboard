import { SPOKE_R } from './fill.ts';
import { padsOf, pegHoles, type PadSpot } from './footprint.ts';
import type { Point } from './geometry.ts';
import { edgeLine, HOLE, mountingHoles, type Pcb, placedParts, readBoard, silkscreen, trackR, VIA_R } from './pcb.ts';
import { type Circuit, MM } from './types.ts';

/** What a PCB factory needs: one Gerber file per layer, and the drill files. */
export function fabricationFiles(pcb: Pcb, circuit: Circuit, name: string): { name: string; text: string }[] {
  const o = pcb.outline;
  // Millimetres from the bottom left corner: factories count upwards.
  const mm = (p: Point) => ({ x: (p.x - o.x) / MM, y: (o.y + o.h - p.y) / MM });
  const at = (p: Point) => { const { x, y } = mm(p); return `X${Math.round(x * 1e6)}Y${Math.round(y * 1e6)}`; };
  const placed = placedParts(pcb, circuit), pads = placed.flatMap(padsOf), fill = pcb.fill ? readBoard(pcb, circuit).fill : undefined;

  type Flash = { at: Point; w: number; h: number }; // A circle, or a bar with round ends.
  /** A pad with some spare on each side. */
  const flash = (p: PadSpot, spare = 0): Flash => ({ at: { x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }, w: Math.abs(p.b.x - p.a.x) + 2 * (p.r + spare), h: Math.abs(p.b.y - p.a.y) + 2 * (p.r + spare) });
  const layer = (func: string, flashes: Flash[], lines: [r: number, paths: Point[][]][], areas: { points: Point[]; hole: boolean }[] = []) => {
    const mmOf = (v: number) => (v / MM).toFixed(3), apertures: string[] = [], known = new Map<string, number>();
    const pick = (shape: string) => { if (!known.has(shape)) { known.set(shape, 10 + known.size); apertures.push(`%ADD${known.get(shape)}${shape}*%`); } return known.get(shape)!; };
    const groups = new Map<number, string[]>();
    const put = (d: number, ...text: string[]) => groups.set(d, [...(groups.get(d) ?? []), ...text]);
    for (const f of flashes) put(pick(Math.abs(f.w - f.h) < 0.01 ? `C,${mmOf(f.w)}` : `O,${mmOf(f.w)}X${mmOf(f.h)}`), `${at(f.at)}D03*`);
    for (const [r, paths] of lines) for (const path of paths) put(pick(`C,${mmOf(r * 2)}`), ...path.map((p, n) => `${at(p)}D0${n ? 1 : 2}*`));
    // The largest areas come first, so that each hole is cut from what's around it before anything inside is drawn.
    const regions = areas.flatMap((a) => [`%LP${a.hole ? 'C' : 'D'}*%`, 'G36*', ...a.points.map((p, n) => `${at(p)}D0${n ? 1 : 2}*`), 'G37*']);
    return ['%TF.GenerationSoftware,breadboard*%', `%TF.FileFunction,${func}*%`, '%FSLAX46Y46*%', '%MOMM*%', '%LPD*%', 'G01*', ...apertures, ...regions, ...(regions.length ? ['%LPD*%'] : []), ...[...groups].flatMap(([d, body]) => [`D${d}*`, ...body]), 'M02*', ''].join('\n');
  };
  const on = (side: 'top' | 'bottom') => pads.filter((p) => p.layer === 'both' || p.layer === side);
  const vias = pcb.vias.map((v): Flash => ({ at: v, w: 2 * VIA_R, h: 2 * VIA_R }));
  const copper = (side: 'top' | 'bottom', func: string) => {
    const widths = Map.groupBy(pcb.tracks.filter((t) => t.layer === side), trackR), spokes = fill?.spokes.filter((k) => k.layer === side) ?? [];
    return layer(func, [...on(side).map((p) => flash(p)), ...vias], [...[...widths].map(([r, tracks]): [number, Point[][]] => [r, tracks.map((t) => t.points)]), ...(spokes.length ? [[SPOKE_R, spokes.map((k) => [k.a, k.b])] as [number, Point[][]]] : [])], fill?.loops[side]);
  };
  const mask = (side: 'top' | 'bottom') => on(side).map((p) => flash(p, 0.05 * MM));
  // Solder paste for the flat pads. Large ones get less, or the chip would float on it.
  const paste = pads.filter((p) => p.layer === 'top').map((p) => flash(p, p.r > MM ? -0.15 * p.r : 0));
  const edge = edgeLine(o);
  type Drill = [mm: number, a: Point, b?: Point];
  const drill = (all: Drill[]) => {
    const xy = (p: Point) => { const { x, y } = mm(p); return `X${x.toFixed(3)}Y${y.toFixed(3)}`; };
    const tools = [...Map.groupBy(all, ([d]) => d.toFixed(3))].sort(([a], [b]) => Number(a) - Number(b));
    return ['M48', 'METRIC,TZ', ...tools.map(([d], i) => `T${i + 1}C${d}`), '%', 'G90', 'G05', ...tools.flatMap(([, holes], i) => [`T${i + 1}`, ...holes.map(([, a, b]) => (b && Math.hypot(b.x - a.x, b.y - a.y) > 0.01 ? `${xy(a)}G85${xy(b)}` : xy(a)))]), 'M30', ''].join('\n');
  };
  const plain: Drill[] = [...mountingHoles(pcb).map((p): Drill => [(HOLE.r * 2) / MM, p]), ...placed.flatMap(pegHoles).map((p): Drill => [(p.r * 2) / MM, p])];
  return [
    { name: `${name}-F_Cu.gtl`, text: copper('top', 'Copper,L1,Top') },
    { name: `${name}-B_Cu.gbl`, text: copper('bottom', 'Copper,L2,Bot') },
    { name: `${name}-F_Mask.gts`, text: layer('Soldermask,Top', mask('top'), []) },
    { name: `${name}-B_Mask.gbs`, text: layer('Soldermask,Bot', mask('bottom'), []) },
    ...(paste.length ? [{ name: `${name}-F_Paste.gtp`, text: layer('Paste,Top', paste, []) }] : []),
    { name: `${name}-F_Silkscreen.gto`, text: layer('Legend,Top', [], [[0.075 * MM, silkscreen(pcb, circuit)]]) },
    { name: `${name}-Edge_Cuts.gm1`, text: layer('Profile,NP', [], [[0.05 * MM, [edge]]]) },
    { name: `${name}-PTH.drl`, text: drill([...pcb.vias.map((v): Drill => [0.4, v]), ...pads.flatMap((p): Drill[] => (p.hole ? [[(p.hole.r * 2) / MM, p.hole.a, p.hole.b]] : []))]) },
    ...(plain.length ? [{ name: `${name}-NPTH.drl`, text: drill(plain) }] : []),
  ];
}

/** Packs files into an uncompressed zip. */
export function zip(files: { name: string; text: string | Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const crc = (data: Uint8Array) => { let c = ~0; for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const le = (...fields: [value: number, bytes: number][]) => fields.flatMap(([v, n]) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255));
  const DATE = (46 << 9) | (1 << 5) | 1; // 1 January 2026: zip needs some date.
  const body: number[][] = [], index: number[][] = [];
  let offset = 0;
  for (const f of files) {
    const name = encode.encode(f.name), data = typeof f.text === 'string' ? encode.encode(f.text) : f.text;
    const common = le([20, 2], [0x800, 2], [0, 2], [0, 2], [DATE, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]);
    const head = [...le([0x04034b50, 4]), ...common, ...name];
    index.push([...le([0x02014b50, 4], [20, 2]), ...common, ...le([0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), ...name]);
    body.push([...head, ...data]);
    offset += head.length + data.length;
  }
  const directory = index.flat();
  return new Uint8Array([...body.flat(), ...directory, ...le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [directory.length, 4], [offset, 4], [0, 2])]);
}
