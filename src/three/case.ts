import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasm from 'manifold-3d/manifold.wasm?url';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCase, type Case, type Plan, type Solid, stl } from '@/model/case';
import { PLASTIC } from '@/model/design';
import { zip } from '@/model/gerber';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard } from './board';

let engine: Promise<ManifoldToplevel> | undefined;
const load = () => (engine ??= Module({ locateFile: () => wasm }).then((m) => { m.setup(); return m; }));

/** The case with its board inside, in the same directions as the board's own 3D view. */
export async function showCase(c: Case, pcb: Pcb, circuit: Circuit, onPlan?: (plan: Plan) => void): Promise<Built> {
  const [m, board] = await Promise.all([load(), buildBoard(pcb, circuit)]), { base, lid, plan, guide } = buildCase(m, c, pcb, circuit);
  const skin = new MeshStandardMaterial({ color: c.design?.color ?? PLASTIC, roughness: 0.72 }), made: BufferGeometry[] = [];
  const mesh = ({ positions, triangles }: Solid) => {
    const g = new BufferGeometry(), v = new Float32Array(positions.length);
    for (let i = 0; i < v.length; i += 3) { v[i] = positions[i]!; v[i + 1] = positions[i + 2]!; v[i + 2] = -positions[i + 1]!; }
    g.setAttribute('position', new BufferAttribute(v, 3));
    g.setIndex(new BufferAttribute(triangles, 1));
    const smooth = toCreasedNormals(g, 0.5), out = new Mesh(smooth, skin);
    g.dispose(); made.push(smooth);
    out.castShadow = out.receiveShadow = true;
    return out;
  };
  const group = new Group(), top = new Group(), whole = new Group(), { w, h, tall } = plan.size;
  top.add(mesh(lid));
  whole.add(board.group, mesh(base), top);
  onPlan?.(plan);
  whole.position.set(-guide.middle[0], tall / 2 - plan.ceiling - (c.design?.lid ?? c.wall), guide.middle[1]); // Its middle is what the view turns about.
  group.add(whole);
  return { group, parts: board.group, lid: top, size: { w, h, tall: tall / 2 + 20, deep: tall / 2 }, dispose: () => { board.dispose(); made.forEach((g) => g.dispose()); skin.dispose(); } };
}

/** Both parts as STL files, ready for a slicer. */
export async function printFiles(c: Case, pcb: Pcb, circuit: Circuit, name: string) {
  const { base, lid, volume } = buildCase(await load(), c, pcb, circuit);
  return { data: zip([{ name: `${name}-base.stl`, text: stl(base) }, { name: `${name}-lid.stl`, text: stl(lid, true) }]), volume };
}
