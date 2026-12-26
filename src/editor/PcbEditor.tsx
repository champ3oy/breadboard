import { IconArrowAutofitContentFilled, IconArrowBackUp, IconArrowForwardUp, IconArrowGuideFilled, IconArtboardFilled, IconBoxFilled, IconCircleFilled, IconDownloadFilled, IconHexagonFilled, IconRectangleFilled, IconRotateClockwise, IconStack2Filled, IconTrashFilled, IconZoomInFilled, IconZoomOutFilled, IconZoomScanFilled } from '@tabler/icons-react';
import { type CSSProperties, lazy, type PointerEvent as ReactPointerEvent, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { type Live, useHistory, useKeys } from '@/lib/useHistory';
import { EditOnly, Locked } from '@/lib/viewOnly';
import { LEAVE, useLinger } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { autoroute } from '@/model/autoroute';
import { defOf } from '@/model/catalog';
import { type Issue, partNames } from '@/model/checks';
import { newId } from '@/model/circuits';
import { type Box, type Point, snap } from '@/model/geometry';
import { turnOnBoard } from '@/model/footprint';
import { SPOKE_R } from '@/model/fill';
import { fabricationFiles, zip } from '@/model/gerber';
import { netName } from '@/model/nets';
import { cornerOf, polygon, resizeEdge, type Shape, shapeProblem } from '@/model/edge';
import { changeParts, clearanceOf, edgeLine, elbow, footprintBox, footprintShape, growOutline, HOLE, type Layer, mountingHoles, type Pad, type Pcb, printedNames, pruneTracks, readBoard, segmentDistance, setBorder, setCorners, setShape, silkscreen, THIN_R, TRACK_GRID, TRACK_R, type Track, trackR, type Via, VIA_R, parsePcb, syncPcb } from '@/model/pcb';
import { download } from '@/model/store';
import { type Circuit, MM } from '@/model/types';
import { Heading, IssueList } from './Inspector';
import { ShapeIcon } from '@/lib/icons';
import { PartArt } from './PartArt';
import { DetailsPanel, Divider, Tool, ToolBar } from './ToolBar';
import { useViewport, type View } from './useViewport';

const Board3D = lazy(() => import('./Board3D'));

// The colours PCB people know from KiCad. The rest are in index.css, for each theme.
const COPPER: Record<Layer, string> = { top: '#cf2233', bottom: '#4682d8' }, LIT: Record<Layer, string> = { top: 'var(--pcb-top-lit)', bottom: 'var(--pcb-bottom-lit)' };
const PAD: Record<Layer, string> = { top: '#dd3543', bottom: '#5a92e0' }, HOLE_IN: Record<Layer, string> = { top: '#8d1522', bottom: '#2a569b' };
export const SWITCH = 'relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-foreground/20 outline-none transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:bg-background before:transition-transform checked:bg-foreground checked:before:translate-x-4 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50';
const SILK = 'var(--pcb-silk)';
const LAYERS = [['top', 'Top copper', COPPER.top], ['bottom', 'Bottom copper', COPPER.bottom], ['silk', 'Printing', SILK], ['areas', 'Part areas', '#e02fd4'], ['names', 'Net names', 'var(--pcb-mark)'], ['parts', 'Parts', '#8b8d92']] as const;
const SHAPES = [['rectangle', 'Rectangle', IconRectangleFilled], ['round', 'Round', IconCircleFilled], ['hexagon', 'Hexagon', IconHexagonFilled], ['custom', 'Your own shape', ShapeIcon]] as const;
const line = (points: Point[]) => `M${points.map((p) => `${p.x} ${p.y}`).join('L')}`;
/** A track being drawn: finished stretches on other layers, and the corners so far on this one. */
type Draft = { from: Pad; tracks: Track[]; vias: Via[]; points: Point[]; to: Point };
type Gesture = { kind: 'pan'; at: Point; view: View } | { kind: 'move'; at: Point; ids: Set<string>; from: Pcb; moved: boolean } | { kind: 'draw'; at: Point; moved: boolean }
  /** A corner of the edge. `from` is the board before, and `points` its corners, with a new one if it started between two. */
  | { kind: 'corner'; at: Point; index: number; points: Point[]; from: Pcb; added: boolean; moved: boolean };

/** The net's name along the longest straight run of a track, the right way up. */
function TrackName({ track, name }: { track: Track; name: string }) {
  let best = 0, at = 1;
  track.points.slice(1).forEach((b, i) => { const a = track.points[i]!, d = Math.hypot(b.x - a.x, b.y - a.y); if (d > best) { best = d; at = i + 1; } });
  const a = track.points[at - 1], b = track.points[at];
  if (!name || !a || !b || best < name.length * 1.6 + 16) return null;
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90 || angle <= -90) angle += 180;
  return <text transform={`translate(${(a.x + b.x) / 2} ${(a.y + b.y) / 2}) rotate(${angle})`} fill="#fff" fontSize={2.5} textAnchor="middle" dominantBaseline="central">{name}</text>;
}

/** A pad or its hole as a line, to be drawn with round ends. */
const spot = ({ a, b }: { a: Point; b: Point }) => `M${a.x} ${a.y}L${b.x + 0.001} ${b.y}`;
/** Halfway along the side that starts at a corner. */
const middle = (points: Point[], i: number): Point => { const a = points[i]!, b = points[(i + 1) % points.length]!; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

/** A length in millimetres, taken when you leave the box or press Enter. */
export function Size({ label, value, min, onSet }: { label: string; value: number; min: number; onSet: (mm: number) => void }) {
  const shown = Math.round(value * 10) / 10;
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2">
        <input key={value} type="number" min={min} max={400} step={1} defaultValue={shown} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={(e) => { const v = e.target.valueAsNumber; if (v !== shown) onSet(v); }}
          className="h-8 w-20 rounded-lg bg-muted px-2.5 text-right outline-none focus-visible:ring-3 focus-visible:ring-ring/50" /> mm
      </span>
    </label>
  );
}

export function PcbEditor({ name, initial, live, circuit, onSave }: { name: string; initial: Pcb; live: Live; circuit: Circuit; onSave: (pcb: Pcb) => void }) {
  const { value: pcb, preview, commit, undo, redo, canUndo, canRedo } = useHistory(initial, onSave, live, (text) => syncPcb(parsePcb(text), circuit));
  const svg = useRef<SVGSVGElement>(null);
  const { view, setView, viewRef, toWorld, zoomBy, show, reveal, dots } = useViewport(svg);
  const [layer, setLayer] = useState<Layer>('top');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hover, setHover] = useState<Pad | null>(null);
  const [issueId, setIssueId] = useState<string | null>(null);
  const [details, setDetails] = useState(() => window.innerWidth >= 900);
  const [tab, setTab] = useState<'layout' | '3d'>('layout');
  const [layers, setLayers] = useState<Record<(typeof LAYERS)[number][0], boolean>>({ top: true, bottom: true, silk: true, areas: true, names: true, parts: false });
  const [first] = useState(() => new Set(initial.tracks.map((t) => t.id))); // The rest are drawn in as they come.
  const [routing, setRouting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const gesture = useRef<Gesture | null>(null);

  const board = useMemo(() => readBoard(pcb, circuit), [pcb, circuit]);
  const clearance = useMemo(() => clearanceOf(board.parts), [board]), drawR = clearance < 0.18 * MM ? THIN_R : TRACK_R;
  const names = useMemo(() => partNames(circuit.parts), [circuit]);
  const print = useMemo(() => silkscreen(pcb, circuit), [pcb, circuit]);
  const labels = useMemo(() => new Map(board.nets.list.map((n) => [n.id, netName(n)])), [board]);
  const trackNets = useMemo(() => new Map(board.copper.filter((c) => c.kind === 'track').map((c) => [c.id, c.net])), [board]);
  const issue = board.issues.find((i) => i.id === issueId);
  const o = pcb.outline;
  const outline = useRef<Box>(o);
  outline.current = o;
  useLayoutEffect(() => show(outline.current, 1.6, true), [show]);
  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(null), 5000); return () => clearTimeout(t); }, [message]);

  const padAt = (p: Point): Pad | undefined => {
    let best: Pad | undefined, distance = Math.max(2, Math.min(6, 9 / viewRef.current.k - 6));
    for (const pad of board.pads) { const d = segmentDistance(p, p, pad.a, pad.b) - pad.r; if (d < distance) { best = pad; distance = d; } }
    return best;
  };
  const say = (p: Pad) => `${names.get(p.part.id)} ${p.pin.label === '–' ? 'minus' : p.pin.label === '+' ? 'plus' : p.pin.label}`;
  const onGrid = (p: Point): Point => ({ x: Math.round(p.x / TRACK_GRID) * TRACK_GRID, y: Math.round(p.y / TRACK_GRID) * TRACK_GRID });
  const select = (ids: Set<string>) => { setSelected(ids); setIssueId(null); };

  /** Takes the track to a point: onto a pad that finishes it, or a corner to go on from. */
  function extend(d: Draft, at: Point) {
    const pad = padAt(at);
    if (pad?.key === d.from.key) return;
    if (pad?.layer === 'top' && layer === 'bottom') { setMessage(`${say(pad)} is on the top. Press L to go up to it first.`); return; }
    if (pad && pad.net !== d.from.net) { setMessage(`${say(pad)} isn’t joined to ${say(d.from)} in the circuit.`); return; }
    const points = [...d.points, ...elbow(d.points.at(-1)!, pad ? { x: pad.x, y: pad.y } : onGrid(at)).slice(1)];
    if (!pad) { setDraft({ ...d, points, to: at }); return; }
    commit({ ...pcb, tracks: [...pcb.tracks, ...d.tracks, { id: newId(), layer, points, ...(drawR !== TRACK_R && { r: drawR }) }], vias: [...pcb.vias, ...d.vias] });
    setDraft(null);
  }
  function switchLayer(next: Layer = layer === 'top' ? 'bottom' : 'top') {
    setLayers((l) => ({ ...l, [next]: true })); // No drawing on what can't be seen.
    if (next === layer) return;
    if (draft) {
      // Part way, a via carries the track through to the other side.
      const points = [...draft.points, ...elbow(draft.points.at(-1)!, onGrid(draft.to)).slice(1)], end = points.at(-1)!;
      if (points.length > 1) setDraft({ ...draft, tracks: [...draft.tracks, { id: newId(), layer, points, ...(drawR !== TRACK_R && { r: drawR }) }], vias: [...draft.vias, { id: newId(), ...end }], points: [end] });
    }
    setLayer(next);
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button > 1) return;
    (document.activeElement as HTMLElement | null)?.blur();
    svg.current!.setPointerCapture(e.pointerId);
    const at = { x: e.clientX, y: e.clientY }, world = toWorld(e.clientX, e.clientY);
    const pan = () => { gesture.current = { kind: 'pan', at, view: viewRef.current }; };
    if (e.button === 1) return pan();
    if (draft) return extend(draft, world);
    const corner = (e.target as Element).closest('[data-corner]')?.getAttribute('data-corner'), side = (e.target as Element).closest('[data-side]')?.getAttribute('data-side');
    if (o.points && (corner ?? side)) {
      const index = corner ? Number(corner) : Number(side) + 1, points = [...o.points];
      if (!corner) points.splice(index, 0, middle(points, Number(side)));
      select(corner ? new Set([`corner:${index}`]) : new Set());
      gesture.current = { kind: 'corner', at, index, points, from: pcb, added: !corner, moved: false };
      return;
    }
    const pad = padAt(world);
    if (pad) {
      if (!pad.wired) setMessage(`${say(pad)} isn’t wired in the circuit, so it needs no track.`);
      else if (pad.layer === 'top' && layer === 'bottom') setMessage(`${say(pad)} is on the top. Press L to draw there.`);
      else { setDraft({ from: pad, tracks: [], vias: [], points: [{ x: pad.x, y: pad.y }], to: world }); gesture.current = { kind: 'draw', at, moved: false }; select(new Set()); return; }
    }
    const target = e.target as Element;
    const partId = target.closest('[data-part]')?.getAttribute('data-part'), id = partId ?? target.closest('[data-track]')?.getAttribute('data-track');
    if (!id) { if (!e.shiftKey) select(new Set()); return pan(); }
    let ids = selected;
    if (e.shiftKey) { ids = new Set(selected); if (!ids.delete(id)) ids.add(id); select(ids); } else if (!selected.has(id)) { ids = new Set([id]); select(ids); }
    if (partId && ids.has(partId) && !pad) gesture.current = { kind: 'move', at, ids, from: pcb, moved: false };
  }
  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const now = { x: e.clientX, y: e.clientY }, world = toWorld(e.clientX, e.clientY), g = gesture.current;
    if (g?.kind === 'pan') { setView({ ...g.view, x: g.view.x + now.x - g.at.x, y: g.view.y + now.y - g.at.y }); return; }
    if (g && Math.hypot(now.x - g.at.x, now.y - g.at.y) > 4) g.moved = true;
    if (g?.kind === 'move') {
      const k = viewRef.current.k, dx = snap((now.x - g.at.x) / k), dy = snap((now.y - g.at.y) / k);
      if (g.moved) preview(changeParts(g.from, circuit, g.ids, (p) => ({ ...p, x: p.x + dx, y: p.y + dy })));
      return;
    }
    if (g?.kind === 'corner') {
      if (!g.moved) return;
      const k = viewRef.current.k, p = g.points[g.index]!, start = g.from.outline, half = (v: number, zero: number) => zero + Math.round((v - zero) / (MM / 2)) * (MM / 2);
      const points = g.points.map((q, i) => (i === g.index ? { x: half(p.x + (now.x - g.at.x) / k, start.x), y: half(p.y + (now.y - g.at.y) / k, start.y) } : q)), problem = shapeProblem(points, start.r);
      if (problem) return setMessage(problem);
      if (g.added) select(new Set([`corner:${g.index}`]));
      return preview({ ...g.from, outline: polygon('custom', points, start.r) });
    }
    if (draft) setDraft({ ...draft, to: world });
    const pad = padAt(world) ?? null;
    if (pad?.key !== hover?.key) setHover(pad);
  }
  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    gesture.current = null;
    if ((g?.kind === 'move' || g?.kind === 'corner') && g.moved && pcb !== g.from) commit(pcb, g.from);
    if (g?.kind === 'draw' && g.moved && draft) extend(draft, toWorld(e.clientX, e.clientY));
  }

  const chosenParts = board.parts.filter((p) => selected.has(p.id));
  const rotate = () => { if (chosenParts.length) commit(changeParts(pcb, circuit, selected, turnOnBoard)); };
  const remove = () => {
    const corner = o.shape === 'custom' ? o.points!.findIndex((_, i) => selected.has(`corner:${i}`)) : -1;
    if (corner >= 0) {
      const points = o.points!.filter((_, i) => i !== corner), problem = shapeProblem(points, o.r);
      if (problem) return setMessage(problem);
      commit({ ...pcb, outline: polygon('custom', points, o.r) });
      return select(new Set());
    }
    if (pcb.tracks.some((t) => selected.has(t.id))) { commit(pruneTracks({ ...pcb, tracks: pcb.tracks.filter((t) => !selected.has(t.id)) }, circuit)); select(new Set()); } };
  function recut(next: Pcb) {
    setDraft(null);
    // Tracks that ran where the edge or a hole is now are drawn again, if the board was finished.
    const again = !board.missing.length && board.wanted > 0 && next.tracks.length < pcb.tracks.length ? autoroute(next, circuit) : { pcb: next, left: 0 };
    commit(again.pcb);
    if (tab === 'layout') show(again.pcb.outline, 1.6);
    if (again.left) setMessage(`${again.left === 1 ? '1 connection' : `${again.left} connections`} didn’t fit. Move parts apart or make the board bigger, then route again.`);
  }
  function shape(to: Shape | 'rectangle') {
    select(new Set());
    if ((o.shape ?? 'rectangle') !== to) recut(setShape(pcb, circuit, to));
  }
  function route() {
    setRouting(true);
    setDraft(null);
    // A moment for the button to change first: routing a busy board takes a second or two.
    setTimeout(() => {
      const { pcb: next, left } = autoroute(pcb, circuit);
      commit(next);
      setRouting(false);
      setMessage(left ? `${left === 1 ? '1 connection' : `${left} connections`} didn’t fit. Move parts apart or make the board bigger, then route again.` : 'Everything is connected.');
    }, 30);
  }
  const resize = (side: 'w' | 'h', mm: number) => { if (mm >= 10 && mm <= 400) { commit({ ...pcb, outline: resizeEdge(o, side === 'w' ? mm * MM : o.w, side === 'h' ? mm * MM : o.h) }); } };

  useKeys((e, act) => {
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (mod && key === 'z') act(e.shiftKey ? redo : undo);
    else if (mod && key === 'y') act(redo);
    else if (mod || tab === '3d') return;
    else if (key === 'escape') act(() => { if (draft) setDraft(null); else select(new Set()); });
    else if (key === 'delete' || key === 'backspace') act(remove);
    else if (key === 'r') act(rotate);
    else if (key === 'l') act(() => switchLayer());
    else if (key === 'f') act(() => show(o, 1.6));
    else if (key.startsWith('arrow') && chosenParts.length) {
      const step = e.shiftKey ? 40 : 10;
      const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key]!;
      act(() => commit(changeParts(pcb, circuit, selected, (p) => ({ ...p, x: p.x + dx!, y: p.y + dy! }))));
    }
  });
  // An undo can take away what a half-drawn track started from.
  useEffect(() => setDraft(null), [pcb]);

  const lit = draft?.from.net ?? (hover?.wired ? hover.net : undefined);
  const marked = new Set(issue?.pins);
  const connected = board.wanted - board.missing.length;
  const part = chosenParts.length === 1 && selected.size === 1 ? chosenParts[0] : undefined;
  const holes = mountingHoles(pcb);
  const ahead = draft ? [...draft.points, ...elbow(draft.points.at(-1)!, hover && hover.net === draft.from.net ? hover : onGrid(draft.to)).slice(1)] : [];
  const drawFill = (which: Layer) => layers[which] && board.fill && (
    <g opacity={which === layer ? 0.42 : 0.2} className="pointer-events-none">
      <path d={board.fill.loops[which].map((l) => `${line(l.points)}Z`).join('')} fill={lit === board.fill.net ? LIT[which] : COPPER[which]} fillRule="evenodd" />
      <path d={board.fill.spokes.filter((s) => s.layer === which).map((s) => line([s.a, s.b])).join('')} stroke={lit === board.fill.net ? LIT[which] : COPPER[which]} strokeWidth={SPOKE_R * 2} strokeLinecap="round" />
    </g>
  );
  const drawTracks = (which: Layer) => layers[which] && (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={which === layer ? 1 : 0.7}>
      {pcb.tracks.filter((t) => t.layer === which).map((t) => (
        <g key={t.id} data-track={t.id} className="cursor-pointer">
          <path d={line(t.points)} stroke="transparent" strokeWidth={10} />
          {selected.has(t.id) && <path d={line(t.points)} stroke="var(--pcb-mark)" strokeWidth={trackR(t) * 2 + 3} />}
          <path d={line(t.points)} pathLength={1} className={first.has(t.id) ? undefined : 'draw'} stroke={lit && trackNets.get(t.id) === lit ? LIT[which] : COPPER[which]} strokeWidth={trackR(t) * 2} style={{ transition: 'stroke 160ms' }} />
        </g>
      ))}
    </g>
  );

  const [toast, leaving] = useLinger(message ?? (draft ? 'Click to add a corner, or a pad to finish. L goes through to the other side, Esc cancels.' : null), LEAVE);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      <div className="flex min-w-0 flex-1 flex-col">
      <div role="tablist" aria-label="View" className="flex h-10 shrink-0 gap-5 px-4">
        {([['layout', 'Layout', IconArtboardFilled], ['3d', '3D', IconBoxFilled]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setDraft(null); }}
            className={cn('relative flex items-center gap-1.5 text-sm text-muted-foreground transition-colors outline-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:bg-foreground after:transition-transform after:duration-300 hover:text-foreground focus-visible:text-foreground', id === 'layout' ? 'after:origin-right' : 'after:origin-left', tab === id && 'font-medium text-foreground after:scale-x-100')}><Icon className="size-4" /> {label}</button>
        ))}
      </div>
      <div className={cn('relative min-h-0 flex-1 overflow-hidden rounded-xl', tab === '3d' ? 'bg-background' : 'bg-(--pcb-sheet)')}>
        {tab === '3d' && <Suspense fallback={<p role="status" className="absolute inset-0 grid place-content-center text-sm text-muted-foreground">Building the board…</p>}><Board3D name={name} pcb={pcb} circuit={circuit} /></Suspense>}
        <div className={cn('absolute inset-0 transition-[opacity,visibility] duration-300', tab === '3d' && 'invisible opacity-0')}>
        <div className="absolute inset-0" style={{ ...dots, '--grid-dot': 'var(--pcb-dot)' } as CSSProperties}>
          <svg ref={svg} role="application" aria-label="PCB" className="bench size-full outline-none" style={{ cursor: draft || hover?.wired ? 'crosshair' : 'default' }}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setHover(null)}
            onPointerCancel={() => { const g = gesture.current; if ((g?.kind === 'move' || g?.kind === 'corner') && g.moved && pcb !== g.from) commit(pcb, g.from); gesture.current = null; setDraft(null); }}>
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              <path d={line(edgeLine(o))} fill="var(--pcb-board)" stroke="var(--pcb-edge)" strokeWidth={1.4} strokeLinejoin="round" />
              {holes.map((h, i) => (
                <g key={i} fill="none">
                  <circle cx={h.x} cy={h.y} r={HOLE.r + 1.5 * MM} stroke={SILK} strokeWidth={1.2} />
                  <circle cx={h.x} cy={h.y} r={HOLE.r + 0.8 * MM} stroke={COPPER.bottom} strokeWidth={2} />
                  <circle cx={h.x} cy={h.y} r={HOLE.r} fill="#00c2d1" />
                </g>
              ))}
              {board.parts.map((p) => {
                const b = footprintBox(p);
                return (
                  <g key={p.id} data-part={p.id} className="cursor-grab active:cursor-grabbing">
                    <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={selected.has(p.id) ? 'color-mix(in srgb, var(--pcb-mark) 10%, transparent)' : 'transparent'} stroke={selected.has(p.id) ? 'var(--pcb-mark)' : 'none'} strokeWidth={2 / view.k} />
                    {layers.parts && !defOf(p.type).footprint && <g opacity={0.8} transform={`translate(${p.x} ${p.y}) rotate(${p.rot * 90})`}><PartArt type={p.type} options={p.options} /></g>}
                    {layers.areas && <path d={line(footprintShape(p, 2.5))} fill="none" stroke="#e02fd4" strokeWidth={0.7} className="pointer-events-none" />}
                  </g>
                );
              })}
              {drawFill(layer === 'top' ? 'bottom' : 'top')}{drawFill(layer)}
              {layers.silk && <path className="pointer-events-none" d={print.map(line).join('')} fill="none" stroke={SILK} strokeWidth={0.17 * MM} strokeLinecap="round" strokeLinejoin="round" />}
              {drawTracks(layer === 'top' ? 'bottom' : 'top')}
              {drawTracks(layer)}
              <g className="pointer-events-none">
                {[...pcb.vias, ...(draft?.vias ?? [])].map((v) => <g key={v.id}><circle cx={v.x} cy={v.y} r={VIA_R} fill={COPPER[layer]} stroke="#f3f0df" strokeWidth={0.5} /><circle cx={v.x} cy={v.y} r={VIA_R / 2} fill="#e6bd3f" /></g>)}
                {board.pads.map((p, i) => {
                  const number = defOf(p.part.type).pins.indexOf(p.pin) + 1, label = labels.get(p.net) ?? '', on = lit === p.net, size = Math.min(1, p.r / (0.85 * MM));
                  return (
                    <g key={p.key}>
                      <g strokeLinecap="round" opacity={p.layer === 'top' && layer === 'bottom' ? 0.45 : 1}>
                        <path d={spot(p)} stroke="var(--pcb-gap)" strokeWidth={(p.r + clearance) * 2} opacity={0.75} />
                        <path d={spot(p)} stroke={on ? 'var(--pcb-mark)' : p.wired ? PAD[p.layer === 'top' ? 'top' : layer] : 'var(--pcb-idle)'} strokeWidth={p.r * 2} />
                        {p.hole && <path d={spot(p.hole)} stroke={on ? 'var(--pcb-mark-hole)' : p.wired ? HOLE_IN[layer] : 'var(--pcb-idle-hole)'} strokeWidth={p.hole.r * 2} />}
                      </g>
                      {layers.names && view.k > (p.r > 0.7 * MM ? 1.9 : 6) && (
                        <g fill={on ? 'var(--pcb-board)' : '#fff'} textAnchor="middle" opacity={p.wired || on ? 1 : 0.6}>
                          <text x={p.x} y={p.y - 0.2 * size} fontSize={4.6 * size}>{number}</text>
                          {p.wired && <text x={p.x} y={p.y + 3.4 * size} fontSize={Math.min(2.7, 17 / Math.max(1, label.length)) * size}>{label}</text>}
                        </g>
                      )}
                      {marked.has(p.key) && <circle key={i} cx={p.x} cy={p.y} r={p.r + 4} fill="none" stroke={issue!.severity === 'error' ? '#ff5b60' : '#ffc53d'} strokeWidth={2.5} />}
                    </g>
                  );
                })}
                {layers.names && view.k > 2.2 && pcb.tracks.filter((t) => layers[t.layer]).map((t) => <TrackName key={t.id} track={t} name={labels.get(trackNets.get(t.id) ?? '') ?? ''} />)}
                {board.missing.map((m, i) => <path key={i} d={line([m.a, m.b])} stroke={lit === m.net ? 'var(--pcb-mark)' : 'var(--pcb-thin)'} strokeOpacity={lit === m.net ? 1 : 0.65} strokeWidth={1 / Math.min(1, view.k)} />)}
                {draft && (
                  <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={drawR * 2}>
                    <path d={line(ahead)} stroke="var(--pcb-mark)" strokeOpacity={0.16} strokeWidth={(drawR + clearance * 2) * 2} />
                    {draft.tracks.map((t) => <path key={t.id} d={line(t.points)} stroke={COPPER[t.layer]} />)}
                    <path d={line(ahead)} stroke={LIT[layer]} />
                  </g>
                )}
              </g>
              {o.shape === 'custom' && !draft && (
                <g stroke="var(--pcb-mark)" strokeWidth={1.75 / view.k}>
                  {o.points!.map((_, i) => { const m = middle(o.points!, i); return <g key={i} data-side={i} className="cursor-copy"><circle cx={m.x} cy={m.y} r={10 / view.k} fill="transparent" stroke="none" /><circle cx={m.x} cy={m.y} r={3.5 / view.k} fill="var(--pcb-board)" /></g>; })}
                  {o.points!.map((p, i) => <g key={i} data-corner={i} className="cursor-move"><circle cx={p.x} cy={p.y} r={12 / view.k} fill="transparent" stroke="none" /><circle cx={p.x} cy={p.y} r={6 / view.k} fill={selected.has(`corner:${i}`) ? 'var(--pcb-mark)' : 'var(--pcb-board)'} /></g>)}
                </g>
              )}
            </g>
          </svg>
          {hover && (
            <div role="status" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-background" style={{ left: hover.x * view.k + view.x, top: hover.y * view.k + view.y - 14 }}>
              {say(hover)}
            </div>
          )}
        </div>
        <EditOnly><ToolBar label="PCB tools" className="top-3 left-1/2 -translate-x-1/2">
          <Tool icon={IconArrowBackUp} label="Undo — ⌘Z" disabled={!canUndo} onClick={undo} />
          <Tool icon={IconArrowForwardUp} label="Redo — ⇧⌘Z" disabled={!canRedo} onClick={redo} />
          <Divider />
          <Tool icon={IconRotateClockwise} label="Rotate — R" disabled={!chosenParts.length} onClick={rotate} />
          <Tool icon={IconTrashFilled} label="Delete track or corner — ⌫" disabled={!pcb.tracks.some((t) => selected.has(t.id)) && !(o.shape === 'custom' && o.points!.some((_, i) => selected.has(`corner:${i}`)))} onClick={remove} />
          <Divider />
          <div role="radiogroup" aria-label="Layer to draw on" className="flex gap-0.5">
            {(['top', 'bottom'] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={layer === l} title={`Draw on the ${l} — L switches`} onClick={() => switchLayer(l)}
                className={cn('flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50', layer === l && 'bg-background font-medium text-foreground')}>
                <span className="size-2 rounded-full" style={{ background: COPPER[l] }} />{l === 'top' ? 'Top' : 'Bottom'}
              </button>
            ))}
          </div>
        </ToolBar></EditOnly>
        <DropdownMenu>
          <DropdownMenuTrigger className="absolute top-3 left-3 z-10 flex h-10 items-center gap-2 rounded-xl bg-muted px-3 text-sm font-medium outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"><IconStack2Filled className="size-4.5" /><span className="max-[899px]:sr-only">Layers</span></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48 rounded-xl p-1">
            {LAYERS.map(([id, label, color]) => (
              <DropdownMenuCheckboxItem key={id} className="rounded-lg" checked={layers[id]} onSelect={(e) => e.preventDefault()} onCheckedChange={(on) => setLayers({ ...layers, [id]: on })}>
                <span className="size-2.5 rounded-full ring-1 ring-foreground/20" style={{ background: color }} /> {label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <ToolBar label="Zoom" className="bottom-3 left-3">
          <Tool icon={IconZoomOutFilled} label="Zoom out" onClick={() => zoomBy(1 / 1.25)} />
          <Tool icon={IconZoomInFilled} label="Zoom in" onClick={() => zoomBy(1.25)} />
          <Tool icon={IconZoomScanFilled} label="Fit the board — F" onClick={() => show(o, 1.6)} />
        </ToolBar>
        {toast && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-16">
            <p role="status" className={cn('rounded-2xl bg-foreground px-4 py-2 text-sm text-background', leaving ? 'leave' : 'enter')}>{toast}</p>
          </div>
        )}
        </div>
      </div>
      </div>
      <DetailsPanel open={details} onOpen={setDetails} waiting={board.issues.length > 0}>
          {part && (
            <div>
              <p className="font-medium">{names.get(part.id)}</p>
              <p className="text-sm text-muted-foreground">{defOf(part.type).summary}</p>
              {printedNames(circuit.parts).get(part.id) !== names.get(part.id) && <p className="mt-1 text-sm text-muted-foreground">Printed on the board as {printedNames(circuit.parts).get(part.id)}</p>}
              <Locked><Button variant="secondary" size="sm" className="mt-3" onClick={rotate}><IconRotateClockwise /> Rotate</Button></Locked>
              {pcb.stacked?.filter((k) => k.split('+').includes(part.id)).map((k) => {
                const other = k.split('+').find((id) => id !== part.id)!;
                return names.has(other) && <p key={k} className="mt-3 flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Stacked with {names.get(other)}</span><Button variant="secondary" size="sm" onClick={() => commit({ ...pcb, stacked: pcb.stacked!.filter((x) => x !== k) })}>Undo</Button></p>;
              })}
            </div>
          )}
          <div>
            <Heading>Tracks</Heading>
            <p className="text-sm">{board.wanted ? `${connected} of ${board.wanted} ${board.wanted === 1 ? 'connection' : 'connections'} drawn` : 'Nothing is wired in the circuit yet.'}</p>
            <div className="mt-2 flex gap-1.5"><Locked>
              <Button size="sm" disabled={routing || !board.missing.length} onClick={route}><IconArrowGuideFilled /> {routing ? 'Routing…' : 'Route'}</Button>
              <Button variant="secondary" size="sm" disabled={!pcb.tracks.length} onClick={() => { commit({ ...pcb, tracks: [], vias: [] }); select(new Set()); }}><IconTrashFilled /> Clear</Button>
            </Locked></div>
            <label className="mt-3 flex items-center justify-between gap-3 text-sm" title="Copper over the empty parts of both sides, joined to ground"><span className="text-muted-foreground">Fill with ground</span><Locked><input type="checkbox" role="switch" checked={!!pcb.fill} onChange={(e) => commit(pruneTracks({ ...pcb, fill: e.target.checked }, circuit))} className={SWITCH} /></Locked></label>
            {pcb.fill && !board.fill && <p className="mt-1 text-xs text-muted-foreground">Wire a GND pin in the circuit first, so there’s something to join.</p>}
          </div>
          <div aria-live="polite">
            <Heading>Checks</Heading>
            <IssueList issues={board.issues} active={issueId} good={['Ready to export', 'Everything is connected, with room around every track.']}
              action={(i) => (i.stack ? { label: 'They’re stacked', run: () => { setIssueId(null); commit({ ...pcb, stacked: [...(pcb.stacked ?? []), i.stack!] }); } } : undefined)}
              empty={board.parts.length ? undefined : 'Add parts to the circuit and they’ll appear on the board.'}
              onPick={(i: Issue) => {
                setIssueId(i.id === issueId ? null : i.id);
                setSelected(new Set(i.parts));
                const boxes = board.parts.filter((p) => i.parts.includes(p.id)).map(footprintBox);
                boxes.forEach(reveal);
              }} />
          </div>
          <div>
            <Heading>Board</Heading>
            <div className="flex flex-col gap-2 text-sm"><Locked>
              <div role="radiogroup" aria-label="Shape" className="mb-1 flex gap-0.5 rounded-xl bg-muted p-1">
                {SHAPES.map(([id, label, Icon]) => (
                  <button key={id} type="button" role="radio" aria-checked={(o.shape ?? 'rectangle') === id} aria-label={label} title={label} onClick={() => shape(id)}
                    className={cn('grid h-8 flex-1 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50', (o.shape ?? 'rectangle') === id && 'bg-background text-foreground')}><Icon className="size-[18px]" /></button>
                ))}
              </div>
              {o.shape === 'custom' && <p className="mb-1 text-xs text-muted-foreground">Drag a corner to move it, or a small dot to add one. Click a corner and press ⌫ to remove it.</p>}
              <Size label={o.shape === 'round' ? 'Diameter' : 'Width'} value={o.w / MM} min={10} onSet={(v) => resize('w', v)} />
              {o.shape !== 'round' && <Size label="Height" value={o.h / MM} min={10} onSet={(v) => resize('h', v)} />}
              {o.shape !== 'round' && <Size label="Corner radius" value={cornerOf(o) / MM} min={0} onSet={(v) => { if (v >= 0 && v <= 200) { const next = setCorners(pcb, v * MM); const problem = next.outline.points && shapeProblem(next.outline.points, v * MM); if (problem) setMessage(problem); else commit(next); } }} />}
              {o.shape !== 'custom' && <label className="flex items-center justify-between gap-3 py-1"><span className="text-muted-foreground">Border around parts</span><input type="checkbox" role="switch" checked={!pcb.tight} disabled={!board.parts.length} onChange={(e) => recut(setBorder(pcb, circuit, e.target.checked))} className={SWITCH} /></label>}
              {!pcb.tight && <label className="flex items-center justify-between gap-3 py-1"><span className="text-muted-foreground">Mounting holes, 3.2 mm</span><input type="checkbox" checked={pcb.holes} onChange={(e) => commit({ ...pcb, holes: e.target.checked })} className={SWITCH} /></label>}
              <Button variant="secondary" size="sm" className="self-start" disabled={!board.parts.length} onClick={() => commit(growOutline(pcb, circuit, true))}><IconArrowAutofitContentFilled /> Fit to parts</Button>
            </Locked></div>
          </div>
          <div>
            <Heading>Make it</Heading>
            <Button variant="secondary" size="sm" disabled={!board.parts.length} onClick={() => download(`${name}-gerbers.zip`, zip(fabricationFiles(pcb, circuit, name)), 'application/zip')}><IconDownloadFilled /> Gerber files</Button>
            <p className="mt-2 text-xs text-muted-foreground">{board.issues.length ? 'Fix the checks above before you order.' : 'The zip has what a PCB factory asks for. Look it over in their preview before you pay.'}</p>
          </div>
      </DetailsPanel>
    </div>
  );
}
