import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Built as Made, type Case, type Plan, type Solid, stl } from '@/model/case';
import { PLASTIC } from '@/model/design';
import { zip } from '@/model/gerber';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard } from './board';
import type { Ask } from './caseWorker';

let worker: Worker | undefined, count = 0;
const waiting = new Map<number, { done: (m: Made) => void; fail: (e: Error) => void }>();
function make(c: Case, pcb: Pcb, circuit: Circuit): Promise<Made> {
  if (!worker) {
    worker = new Worker(new URL('./caseWorker.ts', import.meta.url), { type: 'module', name: 'case' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; made?: Made; why?: string }>) => {
      const ask = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.made) ask?.done(data.made); else ask?.fail(new Error(data.why));
    };
    // It never got going, or it broke: the next case starts a new one.
    worker.onerror = () => { worker?.terminate(); worker = undefined; for (const { fail } of waiting.values()) fail(new Error('The case couldn’t be made. Reload the page and try again.')); waiting.clear(); };
  }
  const id = ++count, ask: Ask = { id, c, pcb, circuit };
  return new Promise((done, fail) => { waiting.set(id, { done, fail }); worker!.postMessage(ask); });
}

/** The case with its board inside, in the same directions as the board's own 3D view. */
export async function showCase(c: Case, pcb: Pcb, circuit: Circuit, onPlan?: (plan: Plan) => void): Promise<Built> {
  const [{ base, lid, plan, guide }, board] = await Promise.all([make(c, pcb, circuit), buildBoard(pcb, circuit)]);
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
  const { base, lid, volume } = await make(c, pcb, circuit);
  return { data: zip([{ name: `${name}-base.stl`, text: stl(base) }, { name: `${name}-lid.stl`, text: stl(lid, true) }]), volume };
}
