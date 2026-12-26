import { ACESFilmicToneMapping, DirectionalLight, PCFShadowMap, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard } from './board';

/** A lit scene for one board at a time. */
export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(26, 1, 1, 4000);
  const pmrem = new PMREMGenerator(renderer), room = new RoomEnvironment(), light = pmrem.fromScene(room, 0.03);
  scene.environment = light.texture;
  scene.environmentIntensity = 0.55;
  const key = new DirectionalLight('#ffffff', 2.1), under = new DirectionalLight('#dfe6ff', 1.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.05;
  under.position.set(-40, -100, 30);
  scene.add(key, under);
  let built: Built | null = null;

  return {
    renderer, scene, camera,
    set(next: Built) {
      if (built) { scene.remove(built.group); built.dispose(); }
      built = next;
      scene.add(next.group);
      const r = Math.hypot(next.size.w, next.size.h) / 2 + next.size.tall;
      key.position.set(-r * 0.7, r * 1.6, -r * 0.5);
      Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 5 });
      key.shadow.camera.updateProjectionMatrix();
    },
    get built() { return built; },
    resize(w: number, h: number, ratio: number) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    /** Looks at the whole board from a direction, as close as it fits. */
    frame(from: Vector3) {
      if (!built) return;
      const { w, h, tall, deep = 2 } = built.size, dir = from.clone().normalize();
      camera.position.copy(dir);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      let distance = 10;
      for (const x of [-w / 2, w / 2]) for (const y of [-deep, tall]) for (const z of [-h / 2, h / 2]) {
        const p = new Vector3(x, y, z);
        distance = Math.max(distance, p.dot(dir) + Math.max(Math.abs(p.dot(up)) / tan, Math.abs(p.dot(right)) / (tan * camera.aspect)));
      }
      camera.position.copy(dir.multiplyScalar(distance * 1.06));
      camera.lookAt(0, 0, 0);
    },
    render() { renderer.render(scene, camera); },
    dispose() { built?.dispose(); light.dispose(); pmrem.dispose(); room.dispose(); key.dispose(); renderer.dispose(); },
  };
}
export const VIEWS = { top: new Vector3(-0.32, 1, 0.62), bottom: new Vector3(-0.32, -1, 0.62) };

// ---------------------------------------------------------------- Stills

let studio: ReturnType<typeof createStage> | undefined, queue: Promise<unknown> = Promise.resolve();
/** A picture of a board, for the dashboard. One at a time, all from the same renderer. */
export function still(pcb: Pcb, circuit: Circuit, w: number, h: number, from?: readonly [number, number, number]): Promise<HTMLCanvasElement> {
  const job = queue.then(async () => {
    studio ??= createStage(document.createElement('canvas'));
    studio.set(await buildBoard(pcb, circuit));
    studio.resize(w, h, 1);
    studio.frame(from ? new Vector3(...from) : VIEWS.top);
    studio.render();
    const copy = document.createElement('canvas');
    copy.width = w;
    copy.height = h;
    copy.getContext('2d')!.drawImage(studio.renderer.domElement, 0, 0);
    return copy;
  });
  queue = job.catch(() => undefined);
  return job;
}
