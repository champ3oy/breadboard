import { BufferAttribute, BufferGeometry, Group, type Material, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Solid, stl } from '@/model/case';
import { zip } from '@/model/gerber';
import type { Copy, MadeModel, Model, XYZ } from '@/model/model3d';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard, drawPart } from './board';
import { makeModel } from './maker';

const RAD = Math.PI / 180;
/** Puts something where a copy goes. Turns are about x, then y, then z, which three calls ZYX. */
export function stand(o: Object3D, { at = [0, 0, 0], turn = [0, 0, 0] }: Copy) { o.position.set(...at); o.rotation.set(turn[0] * RAD, turn[1] * RAD, turn[2] * RAD, 'ZYX'); }
const tidy = (v: number, step: number) => { const r = Math.round(v / step) * step; return Math.round(r * 100) / 100 || 0; };
export const readPlace = (o: Object3D): { at: XYZ; turn: XYZ } => ({ at: o.position.toArray().map((v) => tidy(v, 0.1)) as XYZ, turn: [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => tidy(v / RAD, 0.1)) as XYZ });

/** `holders` are what can be picked and moved: each piece and thing by id, the first copy first. */
export type BuiltModel = Built & { holders: Map<string, Group[]>; things: Group[]; world: Group; made: MadeModel };

/** The whole model, in its own directions inside `world`: x right, y back, z up. */
export async function showModel(m: Model, pcb: Pcb | undefined, circuit: Circuit | undefined, about?: XYZ): Promise<BuiltModel> {
  const made = await makeModel(m, pcb, circuit), own: { dispose: () => void }[] = [], looks = new Map<string, Material>();
  const look = (color: string, metal = false) => { const key = color + metal; if (!looks.has(key)) { const l = new MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.68, metalness: metal ? 0.75 : 0 }); looks.set(key, l); own.push(l); } return looks.get(key)!; };
  const shape = ({ positions, triangles }: Solid) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setIndex(new BufferAttribute(triangles, 1));
    const smooth = toCreasedNormals(g, 0.5);
    g.dispose(); own.push(smooth);
    return smooth;
  };
  const world = new Group(), group = new Group(), holders = new Map<string, Group[]>(), things: Group[] = [];
  const hold = (id: string, places: Copy[], fill: (into: Group) => void) => holders.set(id, places.map((c) => {
    const at = new Group(), inside = new Group();
    stand(at, c);
    if (c.mirror) inside.scale.x = -1;
    fill(inside); at.add(inside); at.userData.id = id; world.add(at);
    return at;
  }));
  const mesh = (g: BufferGeometry, l: Material) => { const x = new Mesh(g, l); x.castShadow = x.receiveShadow = true; return x; };
  for (const p of made.pieces) { const g = shape(p.solid); hold(p.id, p.places, (into) => into.add(mesh(g, look(p.color)))); }
  for (const t of made.things) {
    const drawn = await (async () => {
      if (!t.drawn) return null;
      if ('part' in t.drawn) return drawPart(t.drawn.part);
      const board = await buildBoard(pcb!, circuit!);
      board.group.position.y = 1.6; own.push(board);
      return board.group;
    })();
    if (drawn && 'part' in t.drawn!) drawn.traverse((n) => { if (n instanceof Mesh) own.push(n.geometry); });
    const parts = drawn ? [] : t.looks.map((l) => [shape(l.solid), look(l.color, l.metal)] as const);
    const all = hold(t.id, t.places, (into) => {
      if (!drawn) { for (const [g, l] of parts) into.add(mesh(g, l)); return; }
      const upright = new Group(); // Drawn with y up.
      upright.rotation.x = Math.PI / 2; upright.add(drawn.parent ? drawn.clone() : drawn); into.add(upright);
    }).get(t.id)!;
    things.push(...all);
  }
  const { min, max } = made.box, mid = about ?? ([0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as XYZ), reach = [0, 1, 2].map((i) => 2 * Math.max(max[i]! - mid[i]!, mid[i]! - min[i]!));
  world.rotation.x = -Math.PI / 2;
  world.position.set(-mid[0], -mid[2], mid[1]);
  group.add(world);
  return { group, parts: new Group(), holders, things, world, made, size: { w: reach[0]!, h: reach[1]!, tall: reach[2]! / 2, deep: reach[2]! / 2 }, dispose: () => own.forEach((x) => x.dispose()) };
}

const flipped = ({ positions, triangles }: Solid): Solid => { const p = positions.slice(), t = triangles.slice(); for (let i = 0; i < p.length; i += 3) p[i] = -p[i]!; for (let i = 0; i < t.length; i += 3) { t[i] = triangles[i + 1]!; t[i + 1] = triangles[i]!; } return { positions: p, triangles: t }; };
/** Every piece as its own STL file, lying as it should be printed. How many to print is in the name. */
export async function modelFiles(m: Model, pcb: Pcb | undefined, circuit: Circuit | undefined, only?: string) {
  const { pieces } = await makeModel(m, pcb, circuit), used = new Set<string>();
  const files = pieces.filter((p) => !only || p.id === only).flatMap((p) => {
    let base = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || p.id;
    if (used.has(base)) base += `-${p.id}`;
    used.add(base);
    const file = (tail: string, n: number, solid: Solid) => (n ? [{ name: `${base}${tail}${n > 1 ? `-print-${n}` : ''}.stl`, text: stl(solid) }] : []);
    return [...file('', p.count - p.mirrored, p.flat), ...file('-mirrored', p.mirrored, flipped(p.flat))];
  });
  return only && files.length === 1 ? { name: files[0]!.name, data: files[0]!.text, type: 'model/stl' } : { name: null, data: zip(files), type: 'application/zip' };
}
