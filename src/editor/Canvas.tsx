import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLingerList } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { alignToHoles, isBreadboard, withRiders } from '@/model/breadboard';
import { defOf } from '@/model/catalog';
import type { Issue } from '@/model/checks';
import { colorValue, pickColor, sameRef, withParts } from '@/model/circuits';
import { blockOn, bodyBox, boundsOf, fingerOn, findPin, fullBox, pinAt, type Point, snap } from '@/model/geometry';
import type { Nets } from '@/model/nets';
import { bendAt, pathOf, type Routes, routeWires, settleBends } from '@/model/route';
import type { Simulation } from '@/lib/simulator';
import type { Circuit, Part, PinRef } from '@/model/types';
import { LiveArt, PartArt } from './PartArt';
import { useViewport, type View } from './useViewport';

export type CanvasHandle = { fit: () => void; zoom: (factor: number) => void; reveal: (ids: string[]) => void; center: () => Point; toWorld: (clientX: number, clientY: number) => Point | null };

type Gesture =
  | { kind: 'pan'; at: Point; view: View; moved: boolean }
  | { kind: 'move'; at: Point; ids: Set<string>; from: Circuit; moved: boolean }
  | { kind: 'bend'; at: Point; id: string; index: number; fresh: boolean; from: Circuit; moved: boolean }
  | { kind: 'end'; at: Point; pin: PinRef; moved: boolean }
  | { kind: 'wire'; at: Point; moved: boolean }
  /** While the code runs: a button held down, or a knob being turned. */
  | { kind: 'press' | 'touch'; at: Point; part: Part; moved: boolean }
  | { kind: 'turn' | 'stick'; at: Point; part: Part; from: number; moved: boolean };

export function Canvas({ circuit, nets, names, issues, selected, focusPins, onSelect, onMove, onMoved, onWire, onRewire, sim, handle }: {
  circuit: Circuit; nets: Nets; names: Map<string, string>; issues: Issue[];
  selected: Set<string>; focusPins: Set<string>;
  onSelect: (ids: Set<string>) => void;
  /** While dragging: not yet a step to undo. */
  onMove: (circuit: Circuit) => void;
  onMoved: (before: Circuit, after: Circuit) => void;
  onWire: (from: PinRef, to: PinRef) => void;
  onRewire: (id: string, end: 'from' | 'to', to: PinRef) => void;
  /** Set while the code runs. The parts come alive, and nothing can be moved or wired. */
  sim?: Simulation;
  handle: RefObject<CanvasHandle | null>;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const { view, setView, viewRef, toWorld, zoomAt, zoomBy, show, reveal, dots } = useViewport(svg);
  const [hover, setHover] = useState<{ pin?: PinRef; wire?: string } | null>(null);
  const [wiring, setWiring] = useState<{ from: PinRef; to: Point; moving?: { id: string; end: 'from' | 'to' } } | null>(null);
  const [panning, setPanning] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());

  const cache = useRef<Routes>(new Map());
  const routes = useMemo(() => routeWires(circuit, cache.current), [circuit.parts, circuit.wires]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { cache.current = routes; }, [routes]);

  const partsRef = useRef(circuit.parts);
  partsRef.current = circuit.parts;
  useLayoutEffect(() => show(boundsOf(partsRef.current), 1.25, true), [show]);
  useImperativeHandle(handle, () => ({
    fit: () => show(boundsOf(partsRef.current), 1.25),
    zoom: zoomBy,
    reveal: (ids) => reveal(boundsOf(partsRef.current.filter((p) => ids.includes(p.id)))),
    center: () => { const r = svg.current!.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); },
    toWorld: (x, y) => { const r = svg.current!.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? toWorld(x, y) : null; },
  }), [show, reveal, toWorld, zoomBy]);

  // Escape drops a wire that isn't connected yet, before it means anything else.
  useEffect(() => {
    if (!wiring) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setWiring(null); gesture.current = null; } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [wiring]);

  const nearestPin = (p: Point, overWire = false): PinRef | undefined => {
    const reach = Math.max(9, Math.min(14, 9 / viewRef.current.k));
    let best: PinRef | undefined, distance = reach;
    for (const part of circuit.parts) for (const pin of defOf(part.type).pins) {
      // A pin in a hole wins over the hole, and between holes there's room to grab the breadboard or a wire across it.
      const at = pinAt(part, pin), d = Math.hypot(at.x - p.x, at.y - p.y) + (isBreadboard(part.type) ? (overWire ? reach - 5 : 2) : 0);
      if (d < distance) { best = { part: part.id, pin: pin.id }; distance = d; }
    }
    return best;
  };

  /** A finger comes off whatever it was on. */
  const letGo = (g: Gesture | null) => {
    if (g?.kind === 'press') sim?.set(g.part, g.part.type === 'keypad' ? 'key' : 'pressed', 0);
    if (g?.kind === 'touch') sim?.set(g.part, 'touched', 0);
    if (g?.kind === 'stick') sim?.put(g.part, { x: 0, y: 0 });
    // A knob or a stick that was clicked rather than moved is pressed in.
    if ((g?.kind === 'stick' || g?.kind === 'turn') && !g.moved && g.part.type !== 'potentiometer' && sim) { const { part } = g; sim.set(part, 'pressed', 1); setTimeout(() => sim.set(part, 'pressed', 0), 150); }
  };
  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button > 1) return;
    (document.activeElement as HTMLElement | null)?.blur();
    svg.current!.setPointerCapture(e.pointerId);
    const at = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, at);
    if (pointers.current.size === 2) { // A pinch takes over from whatever one finger was doing.
      const g = gesture.current;
      letGo(g);
      if ((g?.kind === 'move' || g?.kind === 'bend') && g.moved) onMoved(g.from, circuit);
      gesture.current = null;
      setWiring(null);
      return;
    }
    const world = toWorld(e.clientX, e.clientY);
    const target = e.target as Element;
    if (sim) {
      const part = e.button === 0 ? circuit.parts.find((p) => p.id === target.closest('[data-part]')?.getAttribute('data-part')) : undefined;
      if (e.button === 0) onSelect(new Set(part && !isBreadboard(part.type) ? [part.id] : []));
      const key = part?.type === 'keypad' ? blockOn(part, world) + 1 : 0;
      if (part && key) { sim.set(part, 'key', key); gesture.current = { kind: 'press', at, part, moved: false }; }
      else if (part?.type === 'slide-switch') sim.set(part, 'right', sim.setting(part, 'right') ? 0 : 1);
      else if (part?.type === 'joystick') gesture.current = { kind: 'stick', at, part, from: 0, moved: false };
      else if (part?.type === 'encoder') gesture.current = { kind: 'turn', at, part, from: sim.setting(part, 'clicks'), moved: false };
      else if (part?.type === 'button') { sim.set(part, 'pressed', 1); gesture.current = { kind: 'press', at, part, moved: false }; }
      else if (part && fingerOn(part, world)?.on) { sim.put(part, fingerOn(part, world)!.at); gesture.current = { kind: 'touch', at, part, moved: false }; }
      else if (part?.type === 'potentiometer') gesture.current = { kind: 'turn', at, part, from: sim.setting(part, 'turn'), moved: false };
      else { gesture.current = { kind: 'pan', at, view: viewRef.current, moved: false }; setPanning(true); }
      return;
    }
    const pin = e.button === 0 ? nearestPin(world, !!target.closest('[data-wire]')) : undefined;
    if (wiring && e.button === 0) {
      if (pin) { onWire(wiring.from, pin); }
      setWiring(null);
      gesture.current = null;
      return;
    }
    if (pin) {
      // The end of the selected wire comes off its pin. Any other pin starts a new wire.
      const held = selected.size === 1 ? circuit.wires.find((w) => selected.has(w.id) && (sameRef(w.from, pin) || sameRef(w.to, pin))) : undefined;
      if (held) {
        const end = sameRef(held.from, pin) ? 'from' : 'to';
        setWiring({ from: end === 'from' ? held.to : held.from, to: world, moving: { id: held.id, end } });
        gesture.current = { kind: 'end', at, pin, moved: false };
        return;
      }
      setWiring({ from: pin, to: world });
      gesture.current = { kind: 'wire', at, moved: false };
      return;
    }
    const partId = e.button === 0 ? target.closest('[data-part]')?.getAttribute('data-part') : undefined;
    const wireId = e.button === 0 ? target.closest('[data-wire]')?.getAttribute('data-wire') : undefined;
    const id = partId ?? wireId;
    if (!id) {
      if (e.button === 0 && !e.shiftKey) onSelect(new Set());
      gesture.current = { kind: 'pan', at, view: viewRef.current, moved: false };
      setPanning(true);
      return;
    }
    let ids = selected;
    if (e.shiftKey) { ids = new Set(selected); if (!ids.delete(id)) ids.add(id); onSelect(ids); }
    else if (!selected.has(id)) { ids = new Set([id]); onSelect(ids); }
    if (partId && ids.has(partId)) gesture.current = { kind: 'move', at, ids: withRiders(circuit.parts, ids), from: circuit, moved: false };
    const wire = !partId && !e.shiftKey && circuit.wires.find((w) => w.id === id);
    if (wire) gesture.current = { kind: 'bend', at, id: wire.id, ...bendAt(routes.get(wire.id)?.points ?? [], wire.via ?? [], world), from: circuit, moved: false };
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const now = { x: e.clientX, y: e.clientY };
    const before = pointers.current.get(e.pointerId);
    if (before && pointers.current.size === 2) {
      const still = [...pointers.current].find(([id]) => id !== e.pointerId)![1];
      const was = Math.hypot(before.x - still.x, before.y - still.y), is = Math.hypot(now.x - still.x, now.y - still.y);
      if (was > 0) zoomAt((now.x + still.x) / 2, (now.y + still.y) / 2, is / was);
      setView((v) => ({ ...v, x: v.x + (now.x - before.x) / 2, y: v.y + (now.y - before.y) / 2 }));
      pointers.current.set(e.pointerId, now);
      return;
    }
    if (before) pointers.current.set(e.pointerId, now);
    const g = gesture.current, world = toWorld(e.clientX, e.clientY);
    if (g && Math.hypot(now.x - g.at.x, now.y - g.at.y) > 4) g.moved = true;
    if (g?.kind === 'press') return;
    if (g?.kind === 'touch') { sim?.put(g.part, fingerOn(g.part, world)!.at); return; }
    if (g?.kind === 'stick') {
      const full = 12 * viewRef.current.k * 7.87, [dx, dy] = [(now.x - g.at.x) / full, (now.y - g.at.y) / full], c = [[dx, dy], [dy, -dx], [-dx, -dy], [-dy, dx]][g.part.rot]!, fit = (v: number) => Math.round(Math.min(1, Math.max(-1, v)) * 100);
      sim?.put(g.part, { x: fit(c[0]!), y: fit(c[1]!) });
      return;
    }
    if (g?.kind === 'turn' && g.part.type === 'encoder') {
      const clicks = Math.max(-100, Math.min(100, g.from + Math.round((now.x - g.at.x - (now.y - g.at.y)) / 12)));
      if (clicks !== sim?.setting(g.part, 'clicks')) sim?.set(g.part, 'clicks', clicks);
      return;
    }
    if (g?.kind === 'turn') { sim?.set(g.part, 'turn', Math.round(Math.min(100, Math.max(0, g.from + (now.x - g.at.x - (now.y - g.at.y)) / 2)))); return; }
    if (g?.kind === 'pan') { setView({ ...g.view, x: g.view.x + now.x - g.at.x, y: g.view.y + now.y - g.at.y }); return; }
    if (g?.kind === 'move') {
      if (!g.moved) return;
      const k = viewRef.current.k, dx = snap((now.x - g.at.x) / k), dy = snap((now.y - g.at.y) / k);
      onMove(withParts(g.from, alignToHoles(g.from.parts.map((p) => (g.ids.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p)), g.ids)));
      return;
    }
    if (g?.kind === 'bend') {
      if (!g.moved) return;
      const spot = { x: snap(world.x), y: snap(world.y) };
      const wire = circuit.wires.find((w) => w.id === g.id), now = wire?.via?.[g.index];
      if (wire !== g.from.wires.find((w) => w.id === g.id) && now?.x === spot.x && now.y === spot.y) return;
      onMove({ ...g.from, wires: g.from.wires.map((w) => (w.id === g.id ? { ...w, via: (w.via ?? []).toSpliced(g.index, g.fresh ? 0 : 1, spot) } : w)) });
      return;
    }
    const over = (e.target as Element).closest('[data-wire]')?.getAttribute('data-wire') ?? undefined;
    const pin = nearestPin(world, !!over);
    if (wiring) setWiring({ ...wiring, to: world });
    const wire = pin ? undefined : over;
    setHover((h) => (h?.pin && pin && sameRef(h.pin, pin)) || (h && !pin && !h.pin && h.wire === wire) || (!h && !pin && !wire) ? h : pin || wire ? { pin, wire } : null);
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    gesture.current = null;
    setPanning(false);
    letGo(g);
    if (g?.kind === 'move' && g.moved) onMoved(g.from, circuit);
    if (g?.kind === 'bend' && g.moved) onMoved(g.from, settleBends(circuit, g.id, routes));
    if (g?.kind === 'end' && wiring?.moving) {
      const pin = nearestPin(toWorld(e.clientX, e.clientY));
      if (g.moved && pin) onRewire(wiring.moving.id, wiring.moving.end, pin);
      setWiring(g.moved ? null : { from: g.pin, to: wiring.to });
    }
    // A drag ends on the pin under it. A click leaves the wire in hand, for the next click to place.
    if (g?.kind === 'wire' && g.moved && wiring) {
      const pin = nearestPin(toWorld(e.clientX, e.clientY));
      if (pin) onWire(wiring.from, pin);
      setWiring(null);
    }
  }
  function onPointerCancel(e: ReactPointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    letGo(g);
    if ((g?.kind === 'move' || g?.kind === 'bend') && g.moved) onMoved(g.from, circuit);
    pointers.current.delete(e.pointerId);
    gesture.current = null;
    setPanning(false);
    setWiring(null);
  }

  // What the pointer is on, and everything joined to it.
  const lit = useMemo(() => {
    const ref = hover?.pin ?? circuit.wires.find((w) => w.id === hover?.wire)?.from;
    const node = ref && nets.node(ref.part, ref.pin), net = node && nets.of(ref.part, ref.pin);
    return net && circuit.wires.some((w) => nets.of(w.from.part, w.from.pin) === net) ? net : null;
  }, [hover, nets, circuit.wires]);
  const troubled = useMemo(() => {
    const level = new Map<string, 'error' | 'warning'>();
    for (const i of issues) if (i.severity !== 'note') for (const p of i.pins) if (level.get(p) !== 'error') level.set(p, i.severity);
    return level;
  }, [issues]);

  // Parts and wires that were just added or removed.
  const partsShown = useLingerList(circuit.parts), wiresShown = useLingerList(circuit.wires);
  const paths = useRef(new Map<string, string>());
  for (const w of circuit.wires) { const r = routes.get(w.id); if (r) paths.current.set(w.id, pathOf(r.points)); }

  const from = wiring && findPin(circuit.parts, wiring.from);
  const target = wiring && hover?.pin && !sameRef(hover.pin, wiring.from) ? findPin(circuit.parts, hover.pin) : undefined;
  const end = target?.at ?? wiring?.to;
  const tip = hover?.pin && !panning ? findPin(circuit.parts, hover.pin) : undefined;
  const joined = tip ? nets.of(tip.part.id, tip.pin.id).nodes.filter((n) => n.part.id !== tip.part.id && (isBreadboard(tip.part.type) || nets.wired.has(n.key))) : [];

  return (
    <div className="absolute inset-0 overflow-hidden" style={dots}>
      <svg ref={svg} role="application" aria-label="Circuit" className="bench size-full outline-none"
        style={{ cursor: panning ? 'grabbing' : (hover?.pin || wiring) && !sim ? 'crosshair' : 'default' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onPointerLeave={() => setHover(null)}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {[...partsShown].sort((a, b) => Number(isBreadboard(b.item.type)) - Number(isBreadboard(a.item.type))).map(({ item: part, leaving, fresh }) => {
            const b = fullBox(part), body = bodyBox(part), on = selected.has(part.id) && !leaving;
            return (
              <g key={part.id} data-part={leaving ? undefined : part.id} className={cn(fresh && 'enter-pop', leaving && 'leave', !sim ? 'cursor-grab active:cursor-grabbing' : ['button', 'keypad', 'slide-switch'].includes(part.type) ? 'cursor-pointer' : part.type === 'joystick' ? 'cursor-move' : ['potentiometer', 'encoder'].includes(part.type) ? 'cursor-ew-resize' : undefined)}>
                {on && <rect className="enter-fade" x={b.x - 8} y={b.y - 8} width={b.w + 16} height={b.h + 16} rx={10} fill="none" stroke="var(--foreground)" strokeWidth={2 / view.k} />}
                <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" />
                <g transform={`translate(${part.x} ${part.y}) rotate(${part.rot * 90})`}>{sim ? <LiveArt sim={sim} part={part} /> : <PartArt type={part.type} options={part.options} />}</g>
                {on && <text className="enter-fade" x={body.x + body.w / 2} y={b.y - 16} fill="var(--foreground)" fontSize={12 / Math.min(1, view.k)} fontWeight={500} textAnchor="middle" style={{ fontFamily: 'var(--font-sans)' }}>{names.get(part.id)}</text>}
              </g>
            );
          })}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {wiresShown.map(({ item: wire, leaving, fresh }) => {
              const d = paths.current.get(wire.id);
              if (!d) return null;
              if (leaving) return <path key={wire.id} d={d} stroke={colorValue(wire.color)} strokeWidth={3.6} className="leave-fade" />;
              const on = selected.has(wire.id), bright = lit && nets.of(wire.from.part, wire.from.pin) === lit;
              return (
                <g key={wire.id} data-wire={wire.id} className={sim ? undefined : 'cursor-grab active:cursor-grabbing'} opacity={wiring?.moving?.id === wire.id ? 0.2 : lit && !bright ? 0.3 : 1} style={{ transition: 'opacity 120ms' }}>
                  <path d={d} stroke="transparent" strokeWidth={12} />
                  {on && <path d={d} stroke="var(--foreground)" strokeWidth={9} />}
                  <path d={d} pathLength={1} className={fresh ? 'draw' : undefined} stroke="var(--background)" strokeWidth={6.5} />
                  <path d={d} pathLength={1} className={fresh ? 'draw' : undefined} stroke={colorValue(wire.color)} strokeWidth={bright || on ? 4.5 : 3.6} style={{ transition: 'stroke 160ms, stroke-width 160ms' }} />
                </g>
              );
            })}
          </g>
          <g className="pointer-events-none">
            {circuit.wires.flatMap((w) => [w.from, w.to].map((ref, i) => {
              const at = findPin(circuit.parts, ref)?.at;
              return at && <circle key={`${w.id}${i}`} cx={at.x} cy={at.y} r={4.4} fill={colorValue(w.color)} stroke="var(--background)" strokeWidth={1.4} />;
            }))}
            {/* What a selected wire can be pulled by: its ends, and the bends you gave it. */}
            {circuit.wires.filter((w) => selected.has(w.id)).flatMap((w) => [
              ...[w.from, w.to].flatMap((ref, i) => { const at = findPin(circuit.parts, ref)?.at; return at ? [<circle key={`${w.id}e${i}`} cx={at.x} cy={at.y} r={7} fill="var(--background)" stroke="var(--foreground)" strokeWidth={2.5} />] : []; }),
              ...(w.via ?? []).map((p, i) => <circle key={`${w.id}v${i}`} cx={p.x} cy={p.y} r={5} fill="var(--background)" stroke="var(--foreground)" strokeWidth={2} />),
            ])}
            {[...troubled].map(([key, level]) => {
              const at = nets.node(...(key.split(':') as [string, string])) && findPin(circuit.parts, { part: key.split(':')[0]!, pin: key.slice(key.indexOf(':') + 1) })?.at;
              return at && <circle key={key} cx={at.x} cy={at.y} r={focusPins.has(key) ? 10 : 8.5} fill="none" stroke={level === 'error' ? '#e5484d' : '#e5a50a'} strokeWidth={focusPins.has(key) ? 3.5 : 2} />;
            })}
            {hover?.pin && tip && <circle cx={tip.at.x} cy={tip.at.y} r={9} fill="none" stroke="var(--foreground)" strokeWidth={2} />}
            {from && end && (
              <g>
                <path d={`M${from.at.x} ${from.at.y}L${end.x} ${end.y}`} stroke={colorValue(wiring.moving ? circuit.wires.find((w) => w.id === wiring.moving!.id)?.color ?? 'blue' : hover?.pin && target ? pickColor(circuit, wiring.from, hover.pin) : pickColor(circuit, wiring.from, wiring.from))} strokeWidth={3.6} strokeLinecap="round" strokeDasharray={target ? undefined : '7 7'} />
                <circle cx={from.at.x} cy={from.at.y} r={9} fill="none" stroke="var(--foreground)" strokeWidth={2} />
              </g>
            )}
          </g>
        </g>
      </svg>
      {tip && (
        <div key={`${tip.part.id}:${tip.pin.id}`} role="status" className="enter-fade pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-full rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-background"
          style={{ left: tip.at.x * view.k + view.x, top: tip.at.y * view.k + view.y - 14 }}>
          <span className="font-medium">{names.get(tip.part.id)} · {tip.pin.label === '–' ? 'minus' : tip.pin.label === '+' ? 'plus' : tip.pin.label}</span>
          <span className="block opacity-70">{joined.length ? `Joined to ${joined.slice(0, 3).map((n) => `${names.get(n.part.id)} ${n.pin.label}`).join(', ')}${joined.length > 3 ? ` and ${joined.length - 3} more` : ''}` : describePin(tip.pin)}</span>
        </div>
      )}
    </div>
  );
}

/** What a pin is for, in a few words. */
export function describePin(pin: ReturnType<typeof defOf>['pins'][number]): string {
  switch (pin.kind) {
    case 'ground': return 'Ground';
    case 'power-out': return `Gives ${pin.volts} V`;
    case 'power-io': return `Gives ${pin.volts} V on USB, or takes ${pin.range!.join('–')} V`;
    case 'power-in': return `Needs ${pin.range!.join('–')} V`;
    case 'reserved': return 'Used inside the board';
    case 'nc': return 'Not connected inside';
    case 'passive':
      if (/^[+–][tb]\d/.test(pin.id)) return 'Supply rail, joined along the whole edge';
      if (/^[a-j]\d/.test(pin.id)) return `Joined to ${pin.id < 'f' ? 'a–e' : 'f–j'} in column ${pin.id.slice(1)}`;
      if (pin.role === 'analog') return 'Analog output';
      if (pin.join) return `Joined to the other ${pin.label}`;
      if (pin.id === 'A') return 'The longer leg, toward the supply';
      if (pin.id === 'K') return 'The shorter leg, toward ground';
      return /^\d$/.test(pin.id) ? 'Either way round' : 'Optional';
    case 'out': return pin.role === 'analog' ? 'Analog output' : pin.bidirectional ? 'Data' : 'Output';
    case 'in': return pin.caps?.includes('analog') ? 'Input only, digital or analog' : 'Input';
    case 'io': {
      if (pin.role) return `I2C ${pin.role === 'sda' ? 'data' : 'clock'}`;
      const caps = pin.caps ?? [];
      return ['Input or output', ...(caps.includes('analog') ? ['analog'] : []), ...(caps.includes('sda') && caps.includes('scl') ? ['I2C'] : caps.includes('sda') ? ['SDA'] : caps.includes('scl') ? ['SCL'] : [])].join(', ');
    }
  }
}
