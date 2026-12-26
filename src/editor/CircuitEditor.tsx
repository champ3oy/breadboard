import { IconArrowBackUp, IconArrowForwardUp, IconCopyFilled, IconPlayerPlayFilled, IconPlayerStopFilled, IconRotateClockwise, IconTrashFilled, IconZoomInFilled, IconZoomOutFilled, IconZoomScanFilled } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { isBoard, Simulation, type Sketch, usePhase } from '@/lib/simulator';
import { type Live, useHistory, useKeys } from '@/lib/useHistory';
import { EditOnly, Locked, useViewOnly } from '@/lib/viewOnly';
import { alignToHoles, rotateParts, seats, withRiders } from '@/model/breadboard';
import { defOf } from '@/model/catalog';
import { checkCircuit, type Issue, partNames } from '@/model/checks';
import { addWire, duplicateParts, newPart, parseCircuit, removeItems, rewire, withParts } from '@/model/circuits';
import { fullBox, localBox, snap } from '@/model/geometry';
import { TOGGLES } from '@/model/simulate';
import { buildNets } from '@/model/nets';
import type { Circuit, Part } from '@/model/types';
import { Canvas, type CanvasHandle } from './Canvas';
import { Heading, IssueList, PartDetails, PartsNeeded, WireDetails } from './Inspector';
import { PartsPanel } from './PartsPanel';
import { LiveControls, LiveParts, RunPanel } from './RunPanel';
import { DetailsPanel, Divider, Tool, ToolBar } from './ToolBar';

/** `side` is the space under the file tree, where the parts to choose from go. */
export function CircuitEditor({ initial, live: incoming, side, onSave, sketches, readSketch, autorun, onOpenCode, onNewCode }: {
  initial: Circuit; live: Live; side: HTMLElement | null; onSave: (circuit: Circuit) => void;
  /** The project's code that a board can run, nearest first. */
  sketches: { id: string; path: string }[]; readSketch: (id: string) => Sketch;
  /** Start running as soon as it's open. */
  autorun: boolean;
  onOpenCode: (id: string, line?: number) => void; onNewCode: () => void;
}) {
  const locked = useViewOnly();
  const [sim] = useState(() => new Simulation());
  const { value: circuit, preview, commit, undo, redo, canUndo, canRedo } = useHistory(initial, onSave, incoming, (text) => {
    sim.stop();
    const next = parseCircuit(text), here = new Set(latest.current.map((p) => p.id));
    if (next.parts.some((p) => !here.has(p.id))) setTimeout(() => canvas.current?.fit()); // New parts may be out of sight.
    return next;
  });
  const latest = useRef(circuit.parts);
  latest.current = circuit.parts;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [issueId, setIssueId] = useState<string | null>(null);
  const [details, setDetails] = useState(() => window.innerWidth >= 900);
  const canvas = useRef<CanvasHandle>(null);

  const { parts, wires } = circuit;
  const nets = useMemo(() => buildNets({ parts, wires }), [parts, wires]);
  const names = useMemo(() => partNames(parts), [parts]);
  const issues = useMemo(() => checkCircuit({ parts, wires }), [parts, wires]);
  const issue = issues.find((i) => i.id === issueId);
  const focusPins = useMemo(() => new Set(issue?.pins), [issue]);

  const select = (ids: Set<string>) => { setSelected(ids); setIssueId(null); };
  const pick = (next: Issue) => {
    if (next.id === issueId) { setIssueId(null); return; }
    setIssueId(next.id);
    setSelected(new Set());
    canvas.current?.reveal(next.parts);
  };

  function add(type: string, at?: { x: number; y: number }) {
    sim.stop(); // The wiring can only change while nothing runs.
    const b = localBox(defOf(type));
    const place = (p: { x: number; y: number }) => newPart(type, snap(p.x - b.x - b.w / 2), snap(p.y - b.y - b.h / 2));
    let part = place(at ?? canvas.current!.center());
    // Without a chosen spot, step aside until it isn't on top of another part.
    const clear = (p: Part) => { const a = fullBox(p); return parts.every((q) => { const o = fullBox(q); return a.x + a.w + 20 < o.x || o.x + o.w + 20 < a.x || a.y + a.h + 20 < o.y || o.y + o.h + 20 < a.y; }); };
    if (!at) {
      const c = canvas.current!.center();
      for (let ring = 1; ring < 60 && !clear(part); ring++) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
          part = place({ x: c.x + dx * ring * 40, y: c.y + dy * ring * 40 });
          if (clear(part)) break;
        }
      }
    }
    commit({ ...circuit, parts: alignToHoles([...parts, part], new Set([part.id])) });
    select(new Set([part.id]));
    if (!at) requestAnimationFrame(() => canvas.current?.reveal([part.id]));
  }

  const remove = () => { if (selected.size) { commit(removeItems(circuit, selected)); select(new Set()); } };
  const rotate = () => { if (parts.some((p) => selected.has(p.id))) commit(withParts(circuit, rotateParts(parts, selected))); };
  const duplicate = () => { const d = duplicateParts(circuit, selected); if (d.ids.length) { commit(d.circuit); select(new Set(d.ids)); } };

  useKeys((e, act) => {
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (mod && key === 'enter') { act(live ? () => sim.stop() : run); return; }
    if (live && (mod || !['escape', 'f'].includes(key))) return;
    if (mod && key === 'z') act(e.shiftKey ? redo : undo);
    else if (mod && key === 'y') act(redo);
    else if (mod && key === 'd') act(duplicate);
    else if (mod && key === 'a') act(() => select(new Set(parts.map((p) => p.id))));
    else if (mod) return;
    else if (key === 'delete' || key === 'backspace') act(remove);
    else if (key === 'escape') act(() => select(new Set()));
    else if (key === 'r') act(rotate);
    else if (key === 'f') act(() => canvas.current?.fit());
    else if (key.startsWith('arrow') && !(e.target as HTMLElement).closest('[role=radiogroup]') && parts.some((p) => selected.has(p.id))) {
      const ids = withRiders(parts, selected);
      // In a breadboard, a step is a whole hole.
      const step = e.shiftKey ? 40 : seats(parts).some((s) => ids.has(s.part.id)) ? 20 : 10;
      const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key]!;
      act(() => commit(withParts(circuit, alignToHoles(parts.map((p) => (ids.has(p.id) ? { ...p, x: p.x + dx!, y: p.y + dy! } : p)), ids))));
    }
  });

  // Running the code: every board that has some chosen for it. If none has, the one that's selected, or the first.
  const phase = usePhase(sim), live = phase === 'building' || phase === 'running';
  const boards = parts.filter(isBoard), codeOf = (p: Part) => sketches.find((s) => s.id === p.options?.code) ?? sketches[0];
  const assigned = boards.filter((p) => sketches.some((s) => s.id === p.options?.code));
  const board = assigned.find((p) => selected.has(p.id)) ?? assigned[0] ?? boards.find((p) => selected.has(p.id)) ?? boards[0];
  const shownCode = (p: Part) => (assigned.includes(p) || (!assigned.length && p === board) ? codeOf(p)?.id : undefined);
  function run(internet = false) {
    const code = board && codeOf(board);
    if (!board) return;
    if (!code) { onNewCode(); return; }
    void sim.start({ parts, wires }, board, readSketch(code.id), { others: assigned.filter((p) => p !== board).map((p) => ({ board: p, sketch: readSketch(codeOf(p)!.id) })), internet });
    canvas.current?.fit(); // It keeps fitting while the panel under it opens.
  }
  useEffect(() => { if (autorun) run(); return () => sim.close(); }, [sim]); // eslint-disable-line react-hooks/exhaustive-deps

  const only = selected.size === 1 ? [...selected][0] : undefined;
  const part = parts.find((p) => p.id === only), wire = wires.find((w) => w.id === only);
  const about = part ? issues.filter((i) => i.parts.includes(part.id)) : issues;
  const problems = issues.filter((i) => i.severity !== 'note').length;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      {side && !locked && createPortal(<PartsPanel onAdd={(type) => add(type)} onDrop={(type, x, y) => { const at = canvas.current?.toWorld(x, y); if (at) add(type, at); }} />, side)}
      <div className="flex min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-background">
        <Canvas sim={live ? sim : undefined} handle={canvas} circuit={circuit} nets={nets} names={names} issues={issues} selected={selected} focusPins={focusPins} onSelect={select}
          onMove={preview} onMoved={(before, after) => commit(after, before)} onRewire={(id, end, to) => commit(rewire(circuit, id, end, to))}
          onWire={(a, b) => { const next = addWire(circuit, a, b); commit(next); if (next !== circuit) setSelected(new Set()); }} />
        {!parts.length && (
          <div className="enter-fade pointer-events-none absolute inset-0 grid place-content-center px-6 text-center">
            <h2 className="font-heading text-xl font-medium tracking-tight">Start with a board</h2>
            <p className="mt-1 text-sm text-muted-foreground">Add one from the parts list, then drag from pin to pin to wire it up.</p>
          </div>
        )}
        <ToolBar key={live ? 'live' : 'edit'} label="Circuit tools" className="top-3 left-1/2 -translate-x-1/2">
          {live ? <Button size="sm" className="h-8" title="Stop — ⌘↵" onClick={() => sim.stop()}><IconPlayerStopFilled /> Stop</Button> : <>
          <Button size="sm" className="h-8" disabled={!board} title={board ? 'Run the code in this circuit — ⌘↵' : 'Add a board first'} onClick={() => run()}><IconPlayerPlayFilled /> Run</Button>
          <EditOnly>
          <Divider />
          <Tool icon={IconArrowBackUp} label="Undo — ⌘Z" disabled={!canUndo} onClick={undo} />
          <Tool icon={IconArrowForwardUp} label="Redo — ⇧⌘Z" disabled={!canRedo} onClick={redo} />
          <Divider />
          <Tool icon={IconRotateClockwise} label="Rotate — R" disabled={!parts.some((p) => selected.has(p.id))} onClick={rotate} />
          <Tool icon={IconCopyFilled} label="Duplicate — ⌘D" disabled={!parts.some((p) => selected.has(p.id))} onClick={duplicate} />
          <Tool icon={IconTrashFilled} label="Delete — ⌫" disabled={!selected.size} onClick={remove} />
          </EditOnly>
          </>}
        </ToolBar>
        <ToolBar label="Zoom" className="bottom-3 left-3">
          <Tool icon={IconZoomOutFilled} label="Zoom out" onClick={() => canvas.current?.zoom(1 / 1.25)} />
          <Tool icon={IconZoomInFilled} label="Zoom in" onClick={() => canvas.current?.zoom(1.25)} />
          <Tool icon={IconZoomScanFilled} label="Fit everything — F" onClick={() => canvas.current?.fit()} />
        </ToolBar>
      </div>
      <RunPanel sim={sim} onOpenCode={onOpenCode} onInternet={run} />
      </div>
      <DetailsPanel open={details} onOpen={setDetails} waiting={problems > 0}>
          <div key={`${live} ${only ?? selected.size}`} className="enter flex flex-col gap-7 empty:hidden">
          {live ? (part && (!isBoard(part) || TOGGLES[part.type]) ? <LiveControls key={part.id} sim={sim} part={part} name={names.get(part.id)!} /> : <LiveParts parts={parts} names={names} onPick={(id) => select(new Set([id]))} />) : <>
          {part && isBoard(part) && <BoardCode sketches={sketches} chosen={shownCode(part)} optional={boards.length > 1} onNew={onNewCode} onOpen={onOpenCode} onChoose={(code) => commit({ ...circuit, parts: parts.map((p) => (p.id === part.id ? { ...p, options: code ? { ...p.options, code } : Object.fromEntries(Object.entries(p.options ?? {}).filter(([k]) => k !== 'code')) } : p)) })} />}
          <Locked>{part ? <PartDetails part={part} name={names.get(part.id)!} nets={nets} names={names} onRotate={rotate} onDuplicate={duplicate} onDelete={remove} onChange={(next) => commit({ ...circuit, parts: parts.map((p) => (p.id === next.id ? next : p)) })} />
            : wire ? <WireDetails wire={wire} circuit={circuit} names={names} onDelete={remove} onStraighten={() => commit({ ...circuit, wires: wires.map((w) => (w.id === wire.id ? { ...w, via: undefined } : w)) })} onColor={(color) => commit({ ...circuit, wires: wires.map((w) => (w.id === wire.id ? { ...w, color } : w)) })} />
              : selected.size > 1 ? <p className="text-sm font-medium">{selected.size} selected</p> : null}</Locked>
          </>}
          </div>
          {!live && <>
          <div aria-live="polite">
            <Heading>{part ? 'Checks for this part' : 'Checks'}</Heading>
            <IssueList issues={about} active={issueId} onPick={pick} empty={wires.length ? undefined : locked ? 'Nothing is wired yet.' : 'Join two pins and the wiring is checked as you go.'} />
          </div>
          {!part && !wire && selected.size < 2 && <PartsNeeded circuit={circuit} />}
          </>}
      </DetailsPanel>
    </div>
  );
}

/** Which of the project's code a board runs. */
function BoardCode({ sketches, chosen, optional, onChoose, onOpen, onNew }: { sketches: { id: string; path: string }[]; chosen?: string; /** With several boards, some can go without. */ optional: boolean; onChoose: (id: string) => void; onOpen: (id: string) => void; onNew: () => void }) {
  return (
    <div>
      <Heading>Code on this board</Heading>
      {sketches.length ? (
        <div className="flex gap-1.5">
          <Locked><NativeSelect aria-label="Code on this board" value={chosen ?? ''} onChange={(e) => onChoose(e.target.value)}>{optional && <option value="">None</option>}{sketches.map((s) => <option key={s.id} value={s.id}>{s.path}</option>)}</NativeSelect></Locked>
          {chosen && <Button variant="secondary" onClick={() => onOpen(chosen)}>Open</Button>}
        </div>
      ) : <Locked><Button variant="secondary" size="sm" onClick={onNew}>Write some code</Button></Locked>}
    </div>
  );
}
