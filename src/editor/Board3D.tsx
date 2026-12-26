import { IconCameraFilled, IconExchangeFilled, IconZoomScanFilled } from '@tabler/icons-react';
import { ComponentsIcon } from '@/lib/icons';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Spherical } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { easeOut, still } from '@/lib/motion';
import type { Pcb } from '@/model/pcb';
import type { Circuit } from '@/model/types';
import { type Built, buildBoard } from '@/three/board';
import { createStage, VIEWS } from '@/three/stage';
import { Tool, ToolBar } from './ToolBar';

/** How far a lid is lifted, in mm. */
const RAISED = 22;
type Api = { load: (pcb: Pcb, circuit: Circuit) => void; look: (side: 'top' | 'bottom') => void; parts: (on: boolean) => void; picture: () => void; lift: (open: boolean) => void };

/** The board as it would come out: drag to turn it, scroll to come closer. */
export default function Board3D({ name, pcb, circuit, make = buildBoard, open = false, inside = 'Show the parts', children }: {
  name: string; pcb: Pcb; circuit: Circuit;
  /** What to show, if not just the board. */
  make?: (pcb: Pcb, circuit: Circuit) => Promise<Built>;
  /** Whether the lid is lifted, on something that has one. */
  open?: boolean; inside?: string; children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null), api = useRef<Api>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [side, setSide] = useState<'top' | 'bottom'>('top');
  const [parts, setParts] = useState(true);
  const wanted = useRef(parts);
  wanted.current = parts;
  const lifted = useRef(open), maker = useRef(make);
  lifted.current = open;
  maker.current = make;

  useEffect(() => {
    // A fresh canvas each time: a graphics context can't be opened again once it's let go.
    const canvas = document.createElement('canvas');
    canvas.className = 'enter-fade absolute inset-0 size-full outline-none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D view of the board');
    host.current!.prepend(canvas);
    let stage: ReturnType<typeof createStage>;
    try { stage = createStage(canvas); } catch { canvas.remove(); setState('failed'); return; }
    const controls = new OrbitControls(stage.camera, canvas);
    controls.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    controls.dampingFactor = 0.09;
    let frame = 0, gone = false, latest = 0, framed = false;
    // Drawn only when something moves.
    const draw = () => { frame ||= requestAnimationFrame(() => { frame = 0; controls.update(); stage.render(); }); };
    controls.addEventListener('change', draw);
    let turn = 0, lifting = 0;
    /** Swings round to a side of the board. The first time it comes in from a little further off. */
    const look = (to: 'top' | 'bottom', arriving = false) => {
      cancelAnimationFrame(turn);
      const start = stage.camera.position.clone().sub(controls.target);
      controls.target.set(0, 0, 0);
      stage.frame(VIEWS[to]);
      const end = new Spherical().setFromVector3(stage.camera.position), from = new Spherical().setFromVector3(start);
      if (arriving) from.set(end.radius * 1.35, end.phi * 0.7, end.theta - 0.7);
      const angle = Math.atan2(Math.sin(end.theta - from.theta), Math.cos(end.theta - from.theta)), begun = performance.now(), time = still() ? 0 : arriving ? 900 : 620;
      const step = () => {
        const t = time ? Math.min(1, (performance.now() - begun) / time) : 1, e = easeOut(t);
        stage.camera.position.setFromSpherical(new Spherical(from.radius + (end.radius - from.radius) * e, from.phi + (end.phi - from.phi) * e, from.theta + angle * e));
        stage.camera.lookAt(0, 0, 0);
        controls.update();
        draw();
        if (t < 1) turn = requestAnimationFrame(step);
      };
      step();
    };
    controls.addEventListener('start', () => cancelAnimationFrame(turn)); // Taking hold of the board stops it.
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width && height) { stage.resize(width, height, Math.min(2, devicePixelRatio)); draw(); }
    });
    watch.observe(host.current!);
    const room = host.current!.getBoundingClientRect();
    stage.resize(room.width || 1, room.height || 1, Math.min(2, devicePixelRatio));
    api.current = {
      load(nextPcb, nextCircuit) {
        const mine = ++latest;
        maker.current(nextPcb, nextCircuit).then((built) => {
          if (gone || mine !== latest) { built.dispose(); return; }
          built.parts.visible = wanted.current;
          if (built.lid) built.lid.position.y = lifted.current ? RAISED : 0;
          stage.set(built);
          controls.minDistance = 12;
          controls.maxDistance = Math.hypot(built.size.w, built.size.h) * 6;
          if (!framed) { framed = true; look('top', true); } else draw();
          setState('ready');
        }, () => { if (!gone) setState('failed'); });
      },
      look,
      lift(open) {
        cancelAnimationFrame(lifting);
        const lid = stage.built?.lid, from = lid?.position.y ?? 0, to = open ? RAISED : 0, begun = performance.now(), time = still() ? 0 : 420;
        const step = () => { if (!lid || lid !== stage.built?.lid) return; const t = time ? Math.min(1, (performance.now() - begun) / time) : 1; lid.position.y = from + (to - from) * easeOut(t); draw(); if (t < 1) lifting = requestAnimationFrame(step); };
        step();
      },
      parts(on) { if (stage.built) { stage.built.parts.visible = on; draw(); } },
      picture() {
        stage.render();
        canvas.toBlob((blob) => {
          if (!blob) return;
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = `${name}.png`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        });
      },
    };
    return () => { gone = true; api.current = null; cancelAnimationFrame(frame); cancelAnimationFrame(turn); cancelAnimationFrame(lifting); watch.disconnect(); controls.dispose(); stage.dispose(); canvas.remove(); };
  }, [name]);
  useEffect(() => api.current?.load(pcb, circuit), [pcb, circuit, name, make]);
  useEffect(() => api.current?.lift(open), [open]);

  return (
    <div ref={host} className="absolute inset-0 overflow-hidden bg-background">
      {state !== 'ready' && <p role="status" className="absolute inset-0 grid place-content-center px-6 text-center text-sm text-muted-foreground">{state === 'loading' ? 'Building the board…' : 'The 3D view needs WebGL, which this browser isn’t offering.'}</p>}
      <ToolBar label="3D tools" className="top-3 left-1/2 -translate-x-1/2">
        <Tool icon={IconExchangeFilled} label={side === 'top' ? 'See the bottom' : 'See the top'} on={side === 'bottom'} onClick={() => { const next = side === 'top' ? 'bottom' : 'top'; setSide(next); api.current?.look(next); }} />
        <Tool icon={IconZoomScanFilled} label="Fit the board" onClick={() => api.current?.look(side)} />
        <Tool icon={ComponentsIcon} label={inside} on={parts} onClick={() => { setParts(!parts); api.current?.parts(!parts); }} />
        {children}
        <Tool icon={IconCameraFilled} label="Save a picture" onClick={() => api.current?.picture()} />
      </ToolBar>
    </div>
  );
}
