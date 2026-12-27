import { IconCameraFilled, IconZoomScanFilled } from '@tabler/icons-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ArrowHelper, Box3, Box3Helper, Color, type Group, Matrix4, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { easeOut, still } from '@/lib/motion';
import { type Angles, carried, dancing, jointOf } from '@/model/joints';
import type { MadeModel, Model, XYZ } from '@/model/model3d';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type BuiltModel, readPlace, showModel, stand } from '@/three/model';
import { createStage } from '@/three/stage';
import { Tool, ToolBar } from './ToolBar';

export type Picked = { id: string; copy: number } | null;
export type Handle = 'move' | 'turn' | null;
type Props = {
  name: string; model: Model; pcb?: Pcb; circuit?: Circuit; picked: Picked; onPick: (p: Picked) => void; handle: Handle; things: boolean; apart: boolean;
  /** How far each joint is turned, whether they're all moving by themselves, and the joint to point out. */
  angles: Angles; playing: boolean; joint: string | null;
  onMade: (made: MadeModel, of: Model) => void; onFail: (why: string) => void; onPlace: (p: { id: string; copy: number }, place: { at: XYZ; turn: XYZ }) => void; children?: ReactNode;
};
const FROM = new Vector3(-0.62, 0.62, 1);

/** The model, to turn, pick from and move things in. Drag the view to turn it, and click a piece to pick it. */
export default function Model3D(props: Props) {
  const { name, model, pcb, circuit, picked, handle, things, apart, angles, playing, joint, children } = props;
  const host = useRef<HTMLDivElement>(null), now = useRef(props), api = useRef<{ load: () => void; fit: () => void; mark: () => void; spread: () => void; bend: () => void; play: () => void; picture: () => void }>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  now.current = props;

  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.className = 'enter-fade absolute inset-0 size-full outline-none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D view of the model');
    host.current!.prepend(canvas);
    let stage: ReturnType<typeof createStage>;
    try { stage = createStage(canvas); } catch { canvas.remove(); setState('failed'); return; }
    const orbit = new OrbitControls(stage.camera, canvas), grip = new TransformControls(stage.camera, canvas), box = new Box3(), frameOf = new Box3Helper(box, new Color('#3b7dd8')), arrows = grip.getHelper();
    orbit.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    orbit.dampingFactor = 0.09;
    grip.setSize(0.8);
    grip.setTranslationSnap(0.5);
    grip.setRotationSnap(Math.PI / 36);
    frameOf.visible = false;
    stage.scene.add(frameOf, arrows);
    let frame = 0, gone = false, latest = 0, about: XYZ | undefined, turning = 0, spreading = 0, dance = 0, out = 0, moved = false, posed: Angles = {};
    const axis = new ArrowHelper(new Vector3(0, 0, 1), new Vector3(), 40, '#3b7dd8', 9, 5), bent = () => Object.values(posed).some((v) => Math.abs(v) > 0.01);
    const built = () => stage.built as BuiltModel | null;
    const draw = () => { frame ||= requestAnimationFrame(() => { frame = 0; orbit.update(); stage.render(); }); };
    orbit.addEventListener('change', draw);
    orbit.addEventListener('start', () => cancelAnimationFrame(turning));
    const outline = () => { const p = now.current.picked, at = p && built()?.holders.get(p.id)?.[p.copy]; frameOf.visible = !!at; if (at) { at.updateWorldMatrix(true, true); box.setFromObject(at); } };
    grip.addEventListener('change', () => { outline(); draw(); });
    grip.addEventListener('dragging-changed', ({ value }) => { orbit.enabled = !value; });
    grip.addEventListener('mouseDown', () => { moved = false; });
    grip.addEventListener('objectChange', () => { moved = true; });
    grip.addEventListener('mouseUp', () => { const p = now.current.picked; if (moved && p && grip.object) now.current.onPlace(p, readPlace(grip.object)); moved = false; });
    const mark = () => {
      const { picked: p, handle: h } = now.current, at = p && built()?.holders.get(p.id)?.[p.copy];
      outline();
      if (at && h && !now.current.apart && !bent()) { grip.setMode(h === 'move' ? 'translate' : 'rotate'); if (grip.object !== at) grip.attach(at); } else grip.detach();
      draw();
    };
    /** Pulls everything apart, away from the middle, to see how it goes together. */
    const pull = (k: number) => {
      const b = built();
      if (!b) return;
      out = k;
      const { min, max } = b.made.box, mid = [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2), joints = now.current.model.joints, loads = bent() ? new Map([...carried(joints, posed)].map(([id, m]) => { const at = new Matrix4().fromArray(m); return [id, { at, turn: new Quaternion().setFromRotationMatrix(at) }]; })) : null;
      for (const [id, list] of b.holders) list.forEach((g, i) => { const made = b.made.pieces.find((p) => p.id === id) ?? b.made.things.find((t) => t.id === id)!, at = made.places[i]!.at ?? [0, 0, 0], load = loads?.get(jointOf(joints, id, i)?.id ?? ''); stand(g, made.places[i]!); g.position.set(at[0] + (at[0] - mid[0]!) * 0.35 * k, at[1] + (at[1] - mid[1]!) * 0.35 * k, at[2] + (at[2] - mid[2]!) * 1.4 * k); if (load) { g.position.applyMatrix4(load.at); g.quaternion.premultiply(load.turn); } });
      const j = joints.find((x) => x.id === now.current.joint);
      axis.visible = !!j;
      if (j) { // Through the middle of the joint, and carried by the one it sits on.
        const way = new Vector3(...j.axis).normalize(), from = new Vector3(...j.at), under = loads?.get(j.on ?? '');
        if (under) { way.applyQuaternion(under.turn); from.applyMatrix4(under.at); }
        b.world.add(axis); axis.setDirection(way); axis.position.copy(from).addScaledVector(way, -28); axis.setLength(56, 9, 5);
      }
    };
    const bend = (to: Angles) => { posed = to; pull(out); outline(); draw(); };
    const show = () => { const b = built(); if (b) for (const g of b.things) g.visible = now.current.things; };
    const fit = (arriving = false) => {
      cancelAnimationFrame(turning);
      const b = built();
      if (!b) return;
      const start = stage.camera.position.clone(), target = orbit.target.clone();
      if (!arriving) { // The middle may have moved since it was last fitted.
        const { min, max } = b.made.box, mid = [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as XYZ, was = about ?? mid, shift = new Vector3(mid[0] - was[0], mid[2] - was[2], was[1] - mid[1]);
        about = mid; start.sub(shift); target.sub(shift);
        b.world.position.set(-mid[0], -mid[2], mid[1]);
        Object.assign(b.size, { w: max[0]! - min[0]!, h: max[1]! - min[1]!, tall: (max[2]! - min[2]!) / 2, deep: (max[2]! - min[2]!) / 2 });
        outline();
      }
      stage.frame(FROM);
      const end = stage.camera.position.clone(), begun = performance.now(), time = still() ? 0 : arriving ? 800 : 500;
      if (arriving) start.copy(end).multiplyScalar(1.35).applyAxisAngle(new Vector3(0, 1, 0), -0.6);
      const step = () => {
        const t = time ? Math.min(1, (performance.now() - begun) / time) : 1, e = easeOut(t);
        orbit.target.copy(target).multiplyScalar(1 - e);
        stage.camera.position.lerpVectors(start, end, e);
        draw();
        if (t < 1) turning = requestAnimationFrame(step);
      };
      step();
    };
    // A click picks, a drag turns the view.
    const ray = new Raycaster(), spot = new Vector2();
    let down: { x: number; y: number; grip: boolean } | null = null;
    const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, grip: !!grip.axis }; };
    const release = (e: PointerEvent) => {
      const from = down, b = built();
      down = null;
      if (!from || from.grip || !b || e.button || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(spot.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), stage.camera);
      const all = [...b.holders.values()].flat().filter((g) => g.visible), hit = ray.intersectObjects(all, true)[0];
      let at = hit?.object ?? null;
      while (at && !at.userData.id) at = at.parent;
      now.current.onPick(at ? { id: at.userData.id as string, copy: b.holders.get(at.userData.id as string)!.indexOf(at as Group) } : null);
    };
    canvas.addEventListener('pointerdown', press);
    canvas.addEventListener('pointerup', release);
    const watch = new ResizeObserver(([entry]) => { const { width, height } = entry!.contentRect; if (width && height) { stage.resize(width, height, Math.min(2, devicePixelRatio)); draw(); } });
    watch.observe(host.current!);
    const room = host.current!.getBoundingClientRect();
    stage.resize(room.width || 1, room.height || 1, Math.min(2, devicePixelRatio));
    api.current = {
      load() {
        const mine = ++latest, { model: of, pcb: board, circuit: wiring } = now.current;
        showModel(of, board, wiring, about).then((next) => {
          if (gone || mine !== latest) { next.dispose(); return; }
          const first = !about, { min, max } = next.made.box;
          about ??= [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as XYZ;
          grip.detach();
          axis.removeFromParent();
          stage.set(next);
          orbit.minDistance = 10;
          orbit.maxDistance = Math.max(400, Math.hypot(next.size.w, next.size.h, next.size.tall) * 6);
          show(); pull(out); mark();
          if (first) fit(true);
          if (!next.holders.size) about = undefined; // The first thing in an empty model gets a view of its own.
          setState('ready');
          now.current.onMade(next.made, of);
        }, (e: Error) => { if (!gone && mine === latest) { setState((s) => (s === 'loading' ? 'ready' : s)); now.current.onFail(e.message); } });
      },
      fit: () => fit(), mark() { show(); mark(); },
      bend() { if (!now.current.playing) { bend(now.current.angles); mark(); } },
      play() {
        cancelAnimationFrame(dance);
        if (!now.current.playing) { // Back to where the sliders are, without a jump.
          const from = posed, to = now.current.angles, begun = performance.now(), time = still() ? 0 : 320;
          const step = () => { const e = time ? easeOut(Math.min(1, (performance.now() - begun) / time)) : 1; bend(Object.fromEntries(now.current.model.joints.map((j) => [j.id, (from[j.id] ?? 0) + ((to[j.id] ?? 0) - (from[j.id] ?? 0)) * e]))); if (performance.now() - begun < time) dance = requestAnimationFrame(step); else { bend(now.current.angles); mark(); } };
          if (from !== to) step();
          return;
        }
        grip.detach();
        const begun = performance.now(), step = () => { bend(dancing(now.current.model.joints, (performance.now() - begun) / 1000)); dance = requestAnimationFrame(step); };
        step();
      },
      spread() {
        cancelAnimationFrame(spreading);
        const from = out, to = now.current.apart ? 1 : 0, begun = performance.now(), time = still() ? 0 : 480;
        grip.detach();
        const step = () => { const t = time ? Math.min(1, (performance.now() - begun) / time) : 1; pull(from + (to - from) * easeOut(t)); outline(); draw(); if (t < 1) spreading = requestAnimationFrame(step); else mark(); };
        if (from !== to) step();
      },
      picture() {
        const hidden = [frameOf.visible, arrows.visible];
        frameOf.visible = arrows.visible = false;
        stage.render();
        canvas.toBlob((blob) => { if (!blob) return; const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${name}.png`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); });
        [frameOf.visible, arrows.visible] = hidden as [boolean, boolean]; draw();
      },
    };
    return () => { gone = true; api.current = null; [frame, turning, spreading, dance].forEach(cancelAnimationFrame); watch.disconnect(); grip.detach(); grip.dispose(); axis.dispose(); frameOf.dispose(); orbit.dispose(); stage.dispose(); canvas.remove(); };
  }, [name]);
  useEffect(() => api.current?.load(), [model, pcb, circuit, name]);
  useEffect(() => api.current?.mark(), [picked, handle, things]);
  useEffect(() => api.current?.spread(), [apart]);
  useEffect(() => api.current?.bend(), [angles, joint]);
  useEffect(() => api.current?.play(), [playing]);

  return (
    <div ref={host} className="absolute inset-0 overflow-hidden bg-background">
      {state !== 'ready' && <p role="status" className="absolute inset-0 grid place-content-center px-6 text-center text-sm text-muted-foreground">{state === 'loading' ? 'Building the model…' : 'The 3D view needs WebGL, which this browser isn’t offering.'}</p>}
      <ToolBar label="3D tools" className="top-3 left-1/2 -translate-x-1/2">
        {children}
        <Tool icon={IconZoomScanFilled} label="Fit it all" onClick={() => api.current?.fit()} />
        <Tool icon={IconCameraFilled} label="Save a picture" onClick={() => api.current?.picture()} />
      </ToolBar>
    </div>
  );
}
