import { Color, Group, type Mesh, type MeshStandardMaterial, type Object3D, PointLight, Quaternion, Euler, Vector3 } from 'three';
import { blankCase } from '@/model/case';
import { type Pcb, placedParts } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { showCase } from '@/three/case';
import { createStage } from '@/three/stage';
import board from './weather-pcb.json';
import weather from './weather.json';

const CIRCUIT = weather as Circuit, PCB = board as unknown as Pcb;
const smooth = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
const part = (t: number, from: number, to: number) => smooth((t - from) / (to - from));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where each part hangs in the air, in mm from the middle, and how it's turned: first loose, then lined up around the light. */
const LOOSE: Record<string, [number, number, number, number, number, number]> = {
  esp: [-34, 8, 4, 0.5, 0.3, 0.25], oled: [18, 34, -18, 0.9, -0.35, -0.2], dht: [50, 4, -8, 0.6, 0.5, -0.4], pot: [10, -14, 22, 0.3, 0.6, 0.35],
  led: [44, 44, 6, 0.3, 0.2, -0.45], r: [-12, 46, 0, 0.5, 0.8, 0.5], pull: [46, -30, 14, 0.4, -0.7, 0.3],
};
/** The order they land in. */
const LANDS = ['esp', 'oled', 'dht', 'pot', 'pull', 'r', 'led'];
/** Where it's seen from at each stop, how far off, and what's looked at. */
const VIEWS: { from: [number, number, number]; far: number; at: [number, number, number] }[] = [
  { from: [-0.25, 0.42, 1], far: 300, at: [4, 8, 0] },
  { from: [0.05, 0.62, 1], far: 235, at: [14, 14, 0] },
  { from: [-0.42, 1, 0.8], far: 262, at: [0, 0, 0] },
  { from: [-0.5, 0.72, 0.95], far: 300, at: [0, 0, 0] },
];

/** The weather station coming together. `t` goes from 0 (loose parts) through 1 (running) and 2 (on its board) to 3 (in its case). */
export async function createScene(canvas: HTMLCanvasElement) {
  const stage = createStage(canvas);
  const built = await showCase({ ...blankCase('x'), design: { color: '#ececee', corners: 7, edges: { style: 'round', size: 1.6 } } }, PCB, CIRCUIT);
  stage.set(built);
  // With a case, `parts` is the whole board, and its second piece is what stands on it.
  const lid = built.lid!, holder = built.parts, whole = lid.parent!, base = whole.children.find((o) => o !== lid && o !== holder)!, standing = holder.children[1]!;
  // The board by itself: everything on it that isn't a part.
  const plate = new Group();
  plate.add(...holder.children.filter((o) => o !== standing));
  holder.add(plate);
  const placed = placedParts(PCB, CIRCUIT), models = standing.children.slice(-placed.length), solder = standing.children.slice(0, -placed.length);
  const home = whole.position.clone();
  const flown = placed.map((p, i) => {
    const object = models[i]!, [x, y, z, rx, ry, rz] = LOOSE[p.id]!;
    return { id: p.id, object, home: object.position.clone(), flat: object.quaternion.clone(), away: new Vector3(x, y, z), tilt: new Quaternion().setFromEuler(new Euler(rx, ry, rz)), n: LANDS.indexOf(p.id) };
  });
  // The light is the only part that glows, so it gets a material of its own.
  const led = flown.find((f) => f.id === 'led')!, glow = new PointLight('#ff2a2a', 0, 90, 1.4), bulbs: MeshStandardMaterial[] = [];
  led.object.traverse((o: Object3D) => {
    const mesh = o as Mesh, m = mesh.material as MeshStandardMaterial | undefined;
    if (!mesh.isMesh || !m?.color || m.color.r < m.color.g * 3) return;
    mesh.material = m.clone();
    (mesh.material as MeshStandardMaterial).emissive = new Color('#ff0000');
    bulbs.push(mesh.material as MeshStandardMaterial);
  });
  glow.position.set(0, 12, 0);
  led.object.add(glow);

  const from = new Vector3(), at = new Vector3(), way = new Vector3(), q = new Quaternion();
  return {
    resize(w: number, h: number) {
      stage.resize(w, h, Math.min(2, window.devicePixelRatio));
      // Beside the words where there's room, and above them where there isn't.
      if (w >= 900) stage.camera.setViewOffset(w, h, -w * 0.21, 0, w, h); else stage.camera.setViewOffset(w, h, 0, h * 0.2, w, h);
    },
    draw(t: number, seconds: number, pointer: { x: number; y: number }) {
      const land = (n: number) => part(t, 1.15 + n * 0.07, 1.5 + n * 0.07);
      flown.forEach((f, i) => {
        const down = land(f.n), near = part(t, 0, 1), bob = (1 - down) * 1;
        way.copy(f.away).multiplyScalar(mix(1, 0.8, near));
        way.y += Math.sin(seconds * 0.9 + i * 1.7) * 2.2 * bob;
        way.y += Math.sin(down * Math.PI) * 14; // Up and over, and then down into its place.
        f.object.position.lerpVectors(way, f.home, down);
        q.setFromEuler(new Euler(Math.sin(seconds * 0.5 + i) * 0.12, Math.sin(seconds * 0.4 + i * 2) * 0.16, Math.cos(seconds * 0.6 + i) * 0.08));
        f.object.quaternion.copy(f.tilt).slerp(f.flat, near * 0.45).multiply(q).slerp(f.flat, down);
      });
      const settled = t > 1.93;
      for (const s of solder) s.visible = settled;
      const up = part(t, 1, 1.45);
      plate.visible = up > 0;
      plate.position.y = mix(-120, 0, up);
      plate.rotation.y = mix(-0.7, 0, up);
      const box = part(t, 2.15, 2.6), shut = part(t, 2.45, 2.95);
      base.visible = box > 0;
      base.position.y = mix(-150, 0, box);
      lid.visible = shut > 0;
      lid.position.y = mix(150, 0, shut);
      lid.rotation.set(mix(-0.35, 0, shut), 0, mix(0.25, 0, shut));

      const lit = part(t, 0.45, 0.75) * (t < 1.1 ? 0.72 + 0.28 * Math.sign(Math.sin(seconds * 3)) : 1);
      glow.intensity = lit * 900;
      for (const b of bulbs) b.emissiveIntensity = lit * 0.8;

      const i = Math.min(2, Math.floor(t)), k = smooth(t - i), a = VIEWS[i]!, b = VIEWS[i + 1]!;
      from.set(...a.from).normalize().lerp(way.set(...b.from).normalize(), k).applyAxisAngle(way.set(0, 1, 0), pointer.x * 0.22 + Math.sin(seconds * 0.25) * 0.05);
      from.y += pointer.y * 0.12;
      at.set(...a.at).lerp(way.set(...b.at), k);
      whole.position.copy(home).multiplyScalar(part(t, 2.1, 2.7));
      const aspect = stage.renderer.domElement.width / stage.renderer.domElement.height;
      stage.camera.position.copy(from.normalize()).multiplyScalar(mix(a.far, b.far, k) * (aspect < 1 ? 0.98 / Math.max(0.42, aspect) : Math.max(1, 1.6 / aspect))).add(at);
      stage.camera.lookAt(at);
      stage.render();
    },
    dispose() { glow.dispose(); bulbs.forEach((b) => b.dispose()); stage.dispose(); },
  };
}
export type Scene = Awaited<ReturnType<typeof createScene>>;
