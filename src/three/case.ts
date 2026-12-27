import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Case, type Plan, type Solid, stl } from '@/model/case';
import { PLASTIC } from '@/model/design';
import { zip } from '@/model/gerber';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard } from './board';
import { makeCase as make } from './maker';

/** The case with its board inside, in the same directions as the board's own 3D view. */
export async function showCase(c: Case, pcb: Pcb, circuit: Circuit, onPlan?: (plan: Plan) => void): Promise<Built> {
  const [{ base, lid, plan, guide, extras, whole: full }, board] = await Promise.all([make(c, pcb, circuit), buildBoard(pcb, circuit)]);
  const skin = new MeshStandardMaterial({ color: c.design?.color ?? PLASTIC, roughness: 0.72 }), looks = new Map<string, MeshStandardMaterial>(), made: BufferGeometry[] = [];
  const mesh = ({ positions, triangles }: Solid, look = skin) => {
    const g = new BufferGeometry(), v = new Float32Array(positions.length);
    for (let i = 0; i < v.length; i += 3) { v[i] = positions[i]!; v[i + 1] = positions[i + 2]!; v[i + 2] = -positions[i + 1]!; }
    g.setAttribute('position', new BufferAttribute(v, 3));
    g.setIndex(new BufferAttribute(triangles, 1));
    const smooth = toCreasedNormals(g, 0.5), out = new Mesh(smooth, look);
    g.dispose(); made.push(smooth);
    out.castShadow = out.receiveShadow = true;
    return out;
  };
  const group = new Group(), top = new Group(), whole = new Group(), { w, h, tall } = plan.size;
  top.add(mesh(lid));
  whole.add(board.group, mesh(base), top);
  for (const e of extras) {
    if (!looks.has(e.color)) looks.set(e.color, new MeshStandardMaterial({ color: e.color, roughness: e.metal ? 0.35 : 0.7, metalness: e.metal ? 0.7 : 0 }));
    (e.where === 'outside' ? whole : board.group).add(mesh(e.solid, looks.get(e.color)));
  }
  onPlan?.(plan);
  whole.position.set(-guide.middle[0], tall / 2 - plan.ceiling - (c.design?.lid ?? c.wall), guide.middle[1]); // Its middle is what the view turns about.
  group.add(whole);
  return { group, parts: board.group, lid: top, size: { w: Math.max(w, full.w), h: Math.max(h, full.h), tall: full.tall - full.clear - tall / 2 + 20, deep: tall / 2 + full.clear }, dispose: () => { board.dispose(); made.forEach((g) => g.dispose()); skin.dispose(); looks.forEach((m) => m.dispose()); } };
}

/** Every part as STL files, ready for a slicer. */
export async function printFiles(c: Case, pcb: Pcb, circuit: Circuit, name: string) {
  const { base, lid, pieces, volume } = await make(c, pcb, circuit);
  return { data: zip([{ name: `${name}-base.stl`, text: stl(base) }, { name: `${name}-lid.stl`, text: stl(lid, true) }, ...pieces.map((p) => ({ name: `${name}-${p.id}${p.count > 1 ? `-print-${p.count}` : ''}.stl`, text: stl(p.solid, true) }))]), volume };
}
