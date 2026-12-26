import { type CSSProperties, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { easeOut, still } from '@/lib/motion';
import type { Box, Point } from '@/model/geometry';

export type View = { x: number; y: number; k: number };
const MIN = 0.2, MAX = 10;
const clampZoom = (k: number) => Math.min(MAX, Math.max(MIN, k));

/** Panning and zooming for a drawing: scroll pans, pinch or ⌘-scroll zooms. */
export function useViewport(svg: RefObject<SVGSVGElement | null>) {
  const [view, put] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const glide = useRef<{ frame: number; to: () => View } | null>(null);
  const halt = useCallback(() => { if (glide.current) cancelAnimationFrame(glide.current.frame); glide.current = null; }, []);
  /** Anything done by hand takes over from a view that's still moving. */
  const setView = useCallback((next: View | ((v: View) => View)) => { halt(); put(next); }, [halt]);
  /** Moves there smoothly. Where "there" is gets asked every frame, since the sheet itself may be changing size. */
  const glideTo = useCallback((to: () => View) => {
    halt();
    if (still()) { put(to()); return; }
    const from = viewRef.current, begun = performance.now(), run = { frame: 0, to };
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - begun) / 380), end = to(), k = from.k * (end.k / from.k) ** easeOut(t);
      // While zooming, following the zoom keeps the point it's about in place.
      const share = Math.abs(end.k - from.k) > 1e-6 ? (k - from.k) / (end.k - from.k) : easeOut(t);
      put(t === 1 ? end : { k, x: from.x + (end.x - from.x) * share, y: from.y + (end.y - from.y) * share });
      if (t < 1) run.frame = requestAnimationFrame(step); else glide.current = null;
    };
    run.frame = requestAnimationFrame(step);
    glide.current = run;
  }, [halt]);
  useEffect(() => halt, [halt]);
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const r = svg.current!.getBoundingClientRect(), v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  }, [svg]);
  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => setView((v) => {
    const r = svg.current!.getBoundingClientRect(), k = clampZoom(v.k * factor), px = clientX - r.left, py = clientY - r.top;
    return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
  }), [svg, setView]);
  const zoomBy = useCallback((factor: number) => {
    // Pressed again on the way, it goes on from where it was heading.
    const v = glide.current?.to() ?? viewRef.current, r = svg.current!.getBoundingClientRect(), k = clampZoom(v.k * factor), cx = r.width / 2, cy = r.height / 2;
    const end = { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    glideTo(() => end);
  }, [svg, glideTo]);
  const viewOf = useCallback((b: Box | null, maxZoom: number): View => {
    const r = svg.current!.getBoundingClientRect();
    if (!b) return { x: r.width / 2, y: r.height / 2, k: 1 };
    const pad = Math.min(70, r.width / 8);
    const k = clampZoom(Math.min(maxZoom, (r.width - pad * 2) / b.w, Math.max(40, r.height - pad * 2) / b.h));
    return { k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k };
  }, [svg]);
  /** `jump` is for the first look, when there's nothing to move from. */
  const show = useCallback((b: Box | null, maxZoom: number, jump = false) => { if (jump) setView(viewOf(b, maxZoom)); else glideTo(() => viewOf(b, maxZoom)); }, [viewOf, setView, glideTo]);
  /** Moves the view only when some of this is out of sight. */
  const reveal = useCallback((b: Box | null) => {
    if (!b) return;
    const r = svg.current!.getBoundingClientRect(), v = viewRef.current, l = b.x * v.k + v.x, t = b.y * v.k + v.y;
    if (l < 0 || t < 0 || l + b.w * v.k > r.width || t + b.h * v.k > r.height) show(b, v.k);
  }, [svg, show]);
  // React's own wheel listener can't stop the page from zooming.
  useEffect(() => {
    const el = svg.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01));
      else setView((v) => ({ ...v, x: v.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', halt, true);
    return () => { el.removeEventListener('wheel', onWheel); el.removeEventListener('pointerdown', halt, true); };
  }, [svg, zoomAt, setView, halt]);
  const grid = view.k < 0.45 ? 40 : 20;
  const dots: CSSProperties = { backgroundImage: 'radial-gradient(circle, var(--grid-dot) 1px, transparent 1.4px)', backgroundSize: `${grid * view.k}px ${grid * view.k}px`, backgroundPosition: `${view.x - (grid * view.k) / 2}px ${view.y - (grid * view.k) / 2}px` };
  return { view, setView, viewRef, toWorld, zoomAt, zoomBy, show, reveal, dots };
}
