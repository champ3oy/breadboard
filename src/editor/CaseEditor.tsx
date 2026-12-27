import { IconArrowBackUp, IconArrowForwardUp, IconDownloadFilled, IconPackageFilled } from '@tabler/icons-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type Live, useHistory, useKeys } from '@/lib/useHistory';
import { Locked } from '@/lib/viewOnly';
import { type Case, LIMITS, parseCase, type Plan, planCase } from '@/model/case';
import { type Design, PLASTIC } from '@/model/design';
import type { Pcb } from '@/model/pcb';
import { download } from '@/model/store';
import type { Circuit } from '@/model/types';
import { Heading } from './Inspector';
import { Size, SWITCH } from './PcbEditor';
import { DetailsPanel, Divider, Tool, ToolBar } from './ToolBar';

const Board3D = lazy(() => import('./Board3D'));

/** A box to print for a PCB. The board decides its shape and openings; here you decide how it fits. */
export function CaseEditor({ name, initial, live, pcb, circuit, onSave }: { name: string; initial: Case; live: Live; pcb: Pcb; circuit: Circuit; onSave: (c: Case) => void }) {
  const { value: c, commit, undo, redo, canUndo, canRedo } = useHistory(initial, onSave, live, parseCase);
  const [open, setOpen] = useState(true), [details, setDetails] = useState(() => window.innerWidth >= 900), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null);
  // Making the shape finds more than planning it does: its true size, and what doesn't fit.
  const [made, setMade] = useState<{ of: Case; plan: Plan } | null>(null), quick = useMemo(() => planCase(c, pcb, circuit), [c, pcb, circuit]), plan = made?.of === c ? made.plan : quick;
  const make = useCallback(async (p: Pcb, q: Circuit) => {
    try { return await (await import('@/three/case')).showCase(c, p, q, (plan) => setMade({ of: c, plan })); } catch (e) { setProblem((e as Error).message); throw e; }
  }, [c]);
  const design = c.design ?? {}, shapes = design.shapes ?? [], wheels = design.wheels ?? [];
  const redesign = (d: Design) => { const { design: _, ...rest } = c; commit(Object.keys(d).length ? { ...rest, design: d } : rest); };
  useEffect(() => { if (!problem) return; const t = setTimeout(() => setProblem(null), 5000); return () => clearTimeout(t); }, [problem]);
  useKeys((e, act) => {
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (mod && key === 'z') act(e.shiftKey ? redo : undo);
    else if (mod && key === 'y') act(redo);
    else if (!mod && key === 'l') act(() => setOpen((o) => !o));
  });
  const set = (key: keyof typeof LIMITS) => (v: number) => { const [low, high] = LIMITS[key]; if (v >= low && v <= high) commit({ ...c, [key]: v }); else setProblem(`That can be ${low} to ${high} mm.`); };
  async function save() {
    setBusy(true);
    try { const { data } = await (await import('@/three/case')).printFiles(c, pcb, circuit, name); download(`${name}-case.zip`, data, 'application/zip'); } catch { setProblem('The files couldn’t be made. Try a thicker wall, or fewer openings.'); }
    setBusy(false);
  }
  const mm = (v: number) => Math.round(v * 10) / 10, notes = [...plan.openings.flatMap((o) => (o.on && o.note ? [`${o.name}: ${o.note}`] : [])), ...plan.notes];

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-background">
        <Suspense fallback={<p role="status" className="absolute inset-0 grid place-content-center text-sm text-muted-foreground">Building the case…</p>}>
          <Board3D name={name} pcb={pcb} circuit={circuit} make={make} open={open} inside="Show the board"><Tool icon={IconPackageFilled} label="Lift the lid — L" on={open} onClick={() => setOpen(!open)} /></Board3D>
        </Suspense>
        <ToolBar label="Undo and redo" className="bottom-3 left-3"><Tool icon={IconArrowBackUp} label="Undo — ⌘Z" disabled={!canUndo} onClick={undo} /><Divider /><Tool icon={IconArrowForwardUp} label="Redo — ⇧⌘Z" disabled={!canRedo} onClick={redo} /></ToolBar>
        {problem && <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-16"><p role="status" className="enter rounded-2xl bg-foreground px-4 py-2 text-sm text-background">{problem}</p></div>}
      </div>
      <DetailsPanel open={details} onOpen={setDetails} waiting={notes.length > 0}>
        <div>
          <Heading>Openings</Heading>
          {plan.openings.length ? <Locked><ul className="flex flex-col gap-1 text-sm">
            {plan.openings.map((o) => (
              <li key={o.key}><label className="flex items-center justify-between gap-3 py-1"><span className="min-w-0"><span className="block truncate">{o.what}</span><span className="block truncate text-xs text-muted-foreground">{o.name}</span></span>
                <input type="checkbox" role="switch" checked={o.on} onChange={(e) => commit({ ...c, off: e.target.checked ? c.off.filter((k) => k !== o.key) : [...c.off, o.key] })} className={SWITCH} /></label></li>
            ))}
          </ul></Locked> : <p className="text-sm text-muted-foreground">Nothing on this board needs one.</p>}
        </div>
        {notes.length > 0 && <div><Heading>Good to know</Heading><ul className="flex flex-col gap-1.5">{notes.map((n) => <li key={n} className="enter rounded-xl bg-muted p-3 text-xs text-muted-foreground">{n}</li>)}</ul></div>}
        <div>
          <Heading>Fit</Heading>
          <Locked><div className="flex flex-col gap-2 text-sm">
            <Size label="Walls" value={c.wall} min={LIMITS.wall[0]} onSet={set('wall')} />
            <Size label="Room around" value={c.gap} min={LIMITS.gap[0]} onSet={set('gap')} />
            <Size label="Room below" value={c.under} min={LIMITS.under[0]} onSet={set('under')} />
            <Size label="Room above" value={plan.ceiling} min={LIMITS.above[0]} onSet={(v) => { if (v < plan.least) setProblem(`The parts need at least ${plan.least} mm.`); set('above')(Math.max(v, plan.least)); }} />
            <label className="flex items-center justify-between gap-3 py-1"><span className="text-muted-foreground">Air slots in the floor</span><input type="checkbox" role="switch" checked={c.vents} onChange={(e) => commit({ ...c, vents: e.target.checked })} className={SWITCH} /></label>
          </div></Locked>
          <p className="mt-2 text-xs text-muted-foreground">{mm(plan.size.w)} × {mm(plan.size.h)} × {mm(plan.size.tall)} mm on the outside. The lid snaps on. {plan.screws ? 'The board is held by M3 screws, 6 mm long.' : plan.loose ? '' : 'The board clips in, as it has no mounting holes.'}</p>
        </div>
        <div>
          <Heading>Design</Heading>
          <Locked><div className="flex flex-col gap-1 text-sm">
            <label className="flex items-center justify-between gap-3 py-1"><span className="text-muted-foreground">Colour here</span><input type="color" value={design.color ?? PLASTIC} onChange={(e) => redesign({ ...design, color: e.target.value })} className="h-6 w-10 cursor-pointer rounded-md bg-transparent" /></label>
            {shapes.map((s) => (
              <label key={s.id} className="enter flex items-center justify-between gap-3 py-1"><span className="min-w-0"><span className="block truncate">{s.name ?? s.id}</span><span className="block truncate text-xs text-muted-foreground">{s.do === 'cut' ? 'Cut from' : 'Added to'} the {s.on.replace('inside_', 'inside of the ')}</span></span>
                <input type="checkbox" role="switch" checked={!s.off} onChange={(e) => redesign({ ...design, shapes: shapes.map((o) => { const { off: _, ...on } = o; return o.id !== s.id ? o : e.target.checked ? on : { ...o, off: true }; }) })} className={SWITCH} /></label>
            ))}
            {wheels.map((w) => (
              <label key={w.id} className="enter flex items-center justify-between gap-3 py-1"><span className="min-w-0"><span className="block truncate">{w.name ?? w.id}</span><span className="block truncate text-xs text-muted-foreground">{mm(w.size)} mm, {w.motor ? 'turned by a motor' : 'free to spin'}</span></span>
                <input type="checkbox" role="switch" checked={!w.off} onChange={(e) => redesign({ ...design, wheels: wheels.map((o) => { const { off: _, ...on } = o; return o.id !== w.id ? o : e.target.checked ? on : { ...o, off: true }; }) })} className={SWITCH} /></label>
            ))}
            {c.design && <Button size="sm" variant="secondary" className="mt-1 self-start" onClick={() => redesign({})}>Back to a plain box</Button>}
          </div></Locked>
          <p className="mt-2 text-xs text-muted-foreground">Ask a connected agent to redesign it: its shape, edges, grilles, feet, wheels, text or a logo.</p>
        </div>
        <div>
          <Heading>Print it</Heading>
          <Button size="sm" disabled={busy} onClick={save}><IconDownloadFilled /> {busy ? 'Making…' : 'STL files'}</Button>
          <p className="mt-2 text-xs text-muted-foreground">Every part is already lying the right way up. Print the lid first and try it on your real board: sizes here are approximate.</p>
        </div>
      </DetailsPanel>
    </div>
  );
}
