import { IconArrowBackUp, IconArrowForwardUp, IconComponentsFilled, IconCopyFilled, IconDirectionArrowsFilled, IconDownloadFilled, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlusFilled, IconTransformFilled, IconTrashFilled } from '@tabler/icons-react';
import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ComponentsIcon } from '@/lib/icons';
import { type Live, useHistory, useKeys } from '@/lib/useHistory';
import { cn } from '@/lib/utils';
import { Locked, useViewOnly } from '@/lib/viewOnly';
import { STOCK, type Stock } from '@/model/bodies';
import { above, type Angles, type Joint, settled } from '@/model/joints';
import { COLORS, type Copy, type MadeModel, type Model, parseModel, type Piece, placesOf, readModel, type Step, type Thing, type XYZ } from '@/model/model3d';
import type { Pcb } from '@/model/pcb';
import { NEW_SHAPES, PRESETS } from '@/model/presets';
import { TEMPLATES } from '@/model/templates';
import { download } from '@/model/store';
import type { Circuit } from '@/model/types';
import { Heading } from './Inspector';
import type { Handle, Picked } from './Model3D';
import { SWITCH } from './PcbEditor';
import { DetailsPanel, Divider, Tool, ToolBar } from './ToolBar';

const Model3D = lazy(() => import('./Model3D'));
const FIELD = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none h-8 w-full min-w-0 rounded-lg bg-muted px-2 text-right text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
const round = (v: number) => Math.round(v * 100) / 100;

/** A number, taken when you leave the box or press Enter. */
const Num = ({ label, value, onSet, step = 1 }: { label: string; value: number; onSet: (v: number) => void; step?: number }) => (
  <input key={value} aria-label={label} type="number" step={step} defaultValue={round(value)} className={FIELD} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={(e) => { const v = e.target.valueAsNumber; if (Number.isFinite(v) && v !== round(value)) onSet(v); else e.target.value = String(round(value)); }} />
);
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-center gap-2 text-sm"><span className="w-16 shrink-0 text-muted-foreground">{label}</span>{children}</div>;
const Three = ({ label, value, names = ['right', 'back', 'up'], onSet, step }: { label: string; value: XYZ; names?: string[]; onSet: (v: XYZ) => void; step?: number }) => (
  <Row label={label}>{value.map((v, i) => <Num key={names[i]} label={`${label}, ${names[i]}`} value={v} step={step} onSet={(n) => onSet(value.map((o, j) => (j === i ? n : o)) as XYZ)} />)}</Row>
);
const KIND: Record<Step['kind'], string> = { box: 'Box', cylinder: 'Cylinder', ball: 'Ball', outline: 'Drawn shape', lathe: 'Turned shape', bar: 'Bar', text: 'Text', gear: 'Gear', screw_hole: 'Screw hole', hull: 'Smooth body' };
type Key = 'd' | 'd2' | 'h' | 'round' | 'soft' | 'twist' | 'degrees' | 'teeth' | 'module' | 'screw';
const FIELDS: Record<Step['kind'], [Key, string, number][]> = {
  box: [['round', 'Corners', 0], ['soft', 'Soft edges', 0]], cylinder: [['d', 'Across', 10], ['h', 'Height', 10]], ball: [['d', 'Across', 10]], outline: [['h', 'Height', 5], ['round', 'Corners', 0], ['twist', 'Twist °', 0]], lathe: [['degrees', 'Turn °', 360]],
  bar: [['d', 'Thick', 5]], text: [['d', 'Letters', 8], ['h', 'Depth', 1]], gear: [['teeth', 'Teeth', 20], ['module', 'Tooth size', 1], ['h', 'Height', 5]], screw_hole: [['screw', 'Screw M', 3], ['h', 'Deep', 10]], hull: [],
};
const Add = ({ label, children }: { label: string; children: ReactNode }) => (
  <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={label} title={label} className="grid size-7 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"><IconPlusFilled className="size-4" /></button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="max-h-96 w-56 rounded-xl p-1">{children}</DropdownMenuContent></DropdownMenu>
);

/** Anything to print, made of any number of pieces, with the real electronics in it to see that it all fits. */
export function ModelEditor({ name, initial, live, pcb, circuit, onSave }: { name: string; initial: Model; live: Live; pcb?: Pcb; circuit?: Circuit; onSave: (m: Model) => void }) {
  const { value: m, commit, undo, redo, canUndo, canRedo } = useHistory(initial, onSave, live, parseModel), locked = useViewOnly();
  const [picked, setPicked] = useState<Picked>(null), [handle, setHandle] = useState<Exclude<Handle, null>>('move'), [things, setThings] = useState(true), [apart, setApart] = useState(false), [open, setOpen] = useState<number | null>(null);
  const [details, setDetails] = useState(() => window.innerWidth >= 900), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [made, setMade] = useState<{ of: Model; made: MadeModel } | null>(null);
  const [angles, setAngles] = useState<Angles>({}), [playing, setPlaying] = useState(false), [joint, setJoint] = useState<string | null>(null);
  useEffect(() => { if (!problem) return; const t = setTimeout(() => setProblem(null), 5000); return () => clearTimeout(t); }, [problem]);
  const piece = m.pieces.find((p) => p.id === picked?.id), thing = m.things.find((t) => t.id === picked?.id), on = piece ?? thing, copy = on && picked!.copy < placesOf(on).length ? picked!.copy : 0;
  const pick = (p: Picked) => { setPicked(p); setOpen(null); if (p) setDetails((d) => d || window.innerWidth >= 900); };
  /** Checked before it's kept, so that a number that can't be is explained instead. */
  const set = (next: Model) => { try { commit(readModel(next)); return true; } catch (e) { setProblem((e as Error).message); return false; } };
  const change = (id: string, how: <T extends Piece | Thing>(x: T) => T) => set({ ...m, pieces: m.pieces.map((p) => (p.id === id ? how(p) : p)), things: m.things.map((t) => (t.id === id ? how(t) : t)) });
  const setJoints = (joints: Joint[]) => set({ ...m, joints }), setOne = (j: Joint) => setJoints(m.joints.map((x) => (x.id === j.id ? j : x)));
  const place = (id: string, n: number, to: Copy) => change(id, (x) => (n ? { ...x, copies: x.copies!.map((c, i) => (i === n - 1 ? { ...c, ...to } : c)) } : { ...x, ...to }));
  const free = (base: string) => { const taken = new Set([...m.pieces, ...m.things].map((x) => x.id)); for (let n = 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!taken.has(id)) return id; } };
  /** New ones go beside what's there, not into it. */
  const beside = (wide = 60): XYZ => (made && (m.pieces.length || m.things.length) ? [Math.round(made.made.box.max[0] + wide / 2 + 10), 0, 0] : [0, 0, 0]);
  const addPiece = (p: (typeof PRESETS)[number]) => { const id = free(p.id); if (set({ ...m, pieces: [...m.pieces, { id, ...p.piece(), at: beside() }] })) pick({ id, copy: 0 }); };
  const addThing = (base: string, what: Partial<Thing>) => { const id = free(base); if (set({ ...m, things: [...m.things, { id, ...what, at: beside() }] })) pick({ id, copy: 0 }); };
  const addWhole = (t: (typeof TEMPLATES)[number]) => { if (set({ ...m, ...t.make() })) pick(null); };
  /** On the picked servo's shaft, or in the middle of what's picked. */
  const addJoint = () => {
    const where = on ? placesOf(on)[copy]! : {}, servo = thing && (thing.stock === 'servo' || circuit?.parts.find((p) => p.id === thing.part)?.type === 'servo'), taken = new Set(m.joints.map((j) => j.id));
    let n = 1; while (taken.has(`joint-${n}`)) n++;
    // A bought servo gets the horn that turns on it.
    const horn = thing?.stock === 'servo' ? free('horn') : null, things = horn ? [...m.things, { id: horn, stock: 'servo-horn' as const, at: settled([-5.5, 0, 0], where), turn: where.turn ?? [0, 0, 0] as XYZ }] : m.things;
    if (set({ ...m, things, joints: [...m.joints, { id: `joint-${n}`, name: `Joint ${n}`, at: settled(servo ? [-5.5, 0, 0] : [0, 0, 0], where), axis: settled([0, 0, 1], where, true), min: -90, max: 90, moves: horn ? [horn] : [] }] })) setJoint(`joint-${n}`);
  };
  /** Without one copy, the ones after it count one lower in the joints too. */
  const without = (id: string, n: number) => m.joints.map((j) => ({ ...j, moves: j.moves.flatMap((k) => { const [who, i] = k.split(':'); return who !== id || !i ? [k] : Number(i) === n + 1 ? [] : [`${id}:${Number(i) > n + 1 ? Number(i) - 1 : i}`]; }) }));
  const remove = () => {
    if (!on) return;
    if (on.copies?.length) { // Only the one that's picked.
      const [first, ...rest] = placesOf(on).filter((_, i) => i !== copy), { at: _, turn: __, copies: ___, ...bare } = on;
      if (!first!.mirror) { const less = { ...bare, ...first, ...(rest.length && { copies: rest }) } as never; set({ ...m, pieces: m.pieces.map((p) => (p.id === on.id ? less : p)), things: m.things.map((t) => (t.id === on.id ? less : t)), joints: without(on.id, copy) }); return pick(null); }
    }
    set({ ...m, pieces: m.pieces.filter((p) => p.id !== on.id), things: m.things.filter((t) => t.id !== on.id) }); pick(null);
  };
  const duplicate = () => { if (!on) return; const from = placesOf(on)[copy]!, at = from.at ?? [0, 0, 0]; if (change(on.id, (x) => ({ ...x, copies: [...(x.copies ?? []), { ...from, at: [at[0] + 20, at[1], at[2]] }] }))) pick({ id: on.id, copy: placesOf(on).length }); };
  useKeys((e, act) => {
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (mod && key === 'z') act(e.shiftKey ? redo : undo);
    else if (mod && key === 'y') act(redo);
    else if (mod && key === 'd') act(duplicate);
    else if (mod) return;
    else if (key === 'm') act(() => setHandle('move'));
    else if (key === 'r') act(() => setHandle('turn'));
    else if (key === 'a') act(() => setApart((a) => !a));
    else if (key === 'p' && m.joints.length) act(() => setPlaying((v) => !v));
    else if (key === 'escape') act(() => { pick(null); setJoint(null); });
    else if ((key === 'backspace' || key === 'delete') && on) act(remove);
  });
  async function save(only?: string) {
    setBusy(true);
    try { const f = await (await import('@/three/model')).modelFiles(m, pcb, circuit, only); download(f.name ?? `${name}-3d.zip`, f.data, f.type); } catch { setProblem('The files couldn’t be made. Check the notes, then try again.'); }
    setBusy(false);
  }
  const info = (id: string) => made?.made.pieces.find((p) => p.id === id), notes = made?.of === m ? made.made.notes : [], missing = made?.made.missing ?? [];
  const partName = (t: Thing) => made?.made.things.find((x) => x.id === t.id)?.name ?? t.name ?? (t.pcb ? 'PCB' : t.stock ? STOCK[t.stock].name : t.id);
  const steps = piece?.steps ?? [], setStep = (i: number, s: Step | null) => change(piece!.id, (x) => ({ ...x, steps: s ? steps.map((o, j) => (j === i ? s : o)) : steps.filter((_, j) => j !== i) }));
  const line = (x: Piece | Thing, label: string, about: string, dot?: string) => (
    <li key={x.id} className={cn('group flex items-center gap-2 rounded-lg px-2 py-1.5', picked?.id === x.id && 'bg-accent')}>
      <button type="button" onClick={() => pick({ id: x.id, copy: 0 })} className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none focus-visible:underline">
        {dot && <span aria-hidden className="size-3 shrink-0 rounded-full ring-1 ring-foreground/10" style={{ background: dot }} />}
        <span className={cn('min-w-0', x.off && 'opacity-40')}><span className="block truncate text-sm">{label}</span><span className="block truncate text-xs text-muted-foreground">{about}</span></span>
      </button>
      <input type="checkbox" role="switch" aria-label={`Show ${label}`} disabled={locked} checked={!x.off} onChange={(e) => change(x.id, ({ off: _, ...o }) => (e.target.checked ? o : { ...o, off: true }) as never)} className={cn(SWITCH, 'scale-90')} />
    </li>
  );
  const whole = TEMPLATES.map((t) => <DropdownMenuItem key={t.id} className="rounded-lg" onSelect={() => addWhole(t)}>{t.label}</DropdownMenuItem>);
  const pieceMenu = <>{!m.pieces.length && <><DropdownMenuLabel className="text-xs text-muted-foreground">Something whole</DropdownMenuLabel>{whole}<DropdownMenuSeparator /><DropdownMenuLabel className="text-xs text-muted-foreground">One piece</DropdownMenuLabel></>}{PRESETS.map((p) => <DropdownMenuItem key={p.id} className="rounded-lg" onSelect={() => addPiece(p)}>{p.label}</DropdownMenuItem>)}</>;
  /** Everything a joint could carry, each copy by itself. */
  const loads = [...m.pieces.map((p) => ({ x: p as Piece | Thing, label: p.name ?? p.id })), ...m.things.map((t) => ({ x: t as Piece | Thing, label: partName(t) }))].flatMap(({ x, label }) => placesOf(x).map((_, i, all) => ({ key: all.length > 1 ? `${x.id}:${i + 1}` : x.id, whole: x.id, label: all.length > 1 ? `${label} ${i + 1}` : label })));
  const carriesIt = (j: Joint, l: (typeof loads)[number]) => j.moves.includes(l.key) || j.moves.includes(l.whole);
  /** Something is on one joint at a time, so taking it here takes it off the others. */
  const carry = (j: Joint, l: (typeof loads)[number], yes: boolean) => setJoints(m.joints.map((x) => { const each = x.moves.flatMap((k) => (k === l.whole && k !== l.key ? loads.filter((o) => o.whole === k).map((o) => o.key) : [k])).filter((k) => k !== l.key); return { ...x, moves: x.id === j.id && yes ? [...each, l.key] : each }; }));
  const bent = playing || Object.values(angles).some(Boolean);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-background">
        <Suspense fallback={<p role="status" className="absolute inset-0 grid place-content-center text-sm text-muted-foreground">Building the model…</p>}>
          <Model3D name={name} model={m} pcb={pcb} circuit={circuit} picked={on ? { id: on.id, copy } : null} onPick={pick} handle={locked ? null : handle} things={things} apart={apart} angles={angles} playing={playing} joint={joint} onMade={(x, of) => setMade({ of, made: x })} onFail={setProblem} onPlace={(p, to) => place(p.id, p.copy, to)}>
            {!locked && <><Tool icon={IconDirectionArrowsFilled} label="Move — M" on={handle === 'move'} onClick={() => setHandle('move')} /><Tool icon={IconTransformFilled} label="Turn — R" on={handle === 'turn'} onClick={() => setHandle('turn')} /><Divider /></>}
            <Tool icon={IconComponentsFilled} label="Pull it apart — A" on={apart} onClick={() => setApart(!apart)} />
            {m.joints.length > 0 && <Tool icon={playing ? IconPlayerPauseFilled : IconPlayerPlayFilled} label={playing ? 'Stop moving — P' : 'Move its joints — P'} on={playing} onClick={() => setPlaying(!playing)} />}
            <Tool icon={ComponentsIcon} label="Show the real parts" on={things} onClick={() => setThings(!things)} />
          </Model3D>
        </Suspense>
        {!m.pieces.length && !m.things.length && (
          <div className="enter pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-3 bg-background px-6 text-center">
            <p className="text-lg font-medium">Make anything you can print</p>
            <p className="max-w-sm text-sm text-muted-foreground">A body, a bracket, a gear, a whole robot. Start here, or ask your agent for one.</p>
            {!locked && <div className="pointer-events-auto flex flex-wrap justify-center gap-2">{TEMPLATES.map((t) => <Button key={t.id} variant="secondary" onClick={() => addWhole(t)}>{t.label}</Button>)}<DropdownMenu><DropdownMenuTrigger asChild><Button><IconPlusFilled /> Add a piece</Button></DropdownMenuTrigger><DropdownMenuContent className="max-h-96 w-56 rounded-xl p-1">{pieceMenu}</DropdownMenuContent></DropdownMenu></div>}
          </div>
        )}
        <ToolBar label="Undo and redo" className="bottom-3 left-3"><Tool icon={IconArrowBackUp} label="Undo — ⌘Z" disabled={!canUndo} onClick={undo} /><Divider /><Tool icon={IconArrowForwardUp} label="Redo — ⇧⌘Z" disabled={!canRedo} onClick={redo} /></ToolBar>
        {problem && <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-16"><p role="status" className="enter rounded-2xl bg-foreground px-4 py-2 text-sm text-background">{problem}</p></div>}
      </div>
      <DetailsPanel open={details} onOpen={setDetails} waiting={notes.length > 0}>
        {on && (
          <div key={on.id} className="enter flex flex-col gap-3">
            <div className="flex items-center gap-1">
              <input key={on.name} aria-label="Name" disabled={locked} defaultValue={piece ? piece.name ?? piece.id : partName(thing!)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== (piece ? piece.name ?? piece.id : partName(thing!))) change(on.id, (x) => ({ ...x, name: v })); }} className="h-8 min-w-0 flex-1 rounded-lg bg-transparent text-[15px] font-medium outline-none focus:bg-muted focus:px-2" />
              {!locked && <><Tool icon={IconCopyFilled} label="Add a copy — ⌘D" onClick={duplicate} /><Tool icon={IconTrashFilled} label={on.copies?.length ? 'Delete this copy — ⌫' : 'Delete — ⌫'} onClick={remove} /></>}
            </div>
            {piece && info(piece.id) && <p className="-mt-2 text-xs text-muted-foreground">{info(piece.id)!.size.join(' × ')} mm, {info(piece.id)!.cm3} cm³{info(piece.id)!.count > 1 ? ` · print ${info(piece.id)!.count}` : ''}</p>}
            <Locked><div className="flex flex-col gap-2">
              <Three label="Place" value={placesOf(on)[copy]!.at ?? [0, 0, 0]} onSet={(at) => place(on.id, copy, { at })} />
              <Three label="Turn °" value={placesOf(on)[copy]!.turn ?? [0, 0, 0]} names={['about right', 'about back', 'about up']} step={15} onSet={(turn) => place(on.id, copy, { turn })} />
              {thing?.stock === 'standoff' || thing?.stock === 'screw' ? <Row label="Length"><Num label="Length" value={thing.length ?? 20} onSet={(length) => change(thing.id, (x) => ({ ...x, length }))} /></Row> : null}
              {piece && <Row label="Colour"><div className="flex flex-1 items-center gap-1.5">{COLORS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={(piece.color ?? COLORS[0]) === c} onClick={() => change(piece.id, (x) => ({ ...x, color: c }))} style={{ background: c }} className="size-5 shrink-0 rounded-full ring-1 ring-foreground/10 outline-none focus-visible:ring-3 aria-pressed:ring-2 aria-pressed:ring-foreground" />)}
                <input type="color" aria-label="Another colour" value={piece.color ?? COLORS[0]} onChange={(e) => change(piece.id, (x) => ({ ...x, color: e.target.value }))} className="ml-auto h-6 w-7 shrink-0 cursor-pointer rounded-md bg-transparent" /></div></Row>}
            </div></Locked>
            {piece && <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-sm text-muted-foreground">Shapes, in order</span>{!locked && <Add label="Add a shape">{NEW_SHAPES.map((s) => <DropdownMenuItem key={s.id} className="rounded-lg" onSelect={() => { if (change(piece.id, (x) => ({ ...x, steps: [...steps, s.step] }))) setOpen(steps.length); }}>{s.label}</DropdownMenuItem>)}</Add>}</div>
              <Locked><ul className="flex flex-col gap-1">
                {steps.map((s, i) => (
                  <li key={i} className="rounded-xl bg-muted/60 text-sm">
                    <div className="flex items-center gap-2 px-3 py-1.5">
                      <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className={cn('min-w-0 flex-1 truncate text-left outline-none focus-visible:underline', s.off && 'opacity-40')}>{KIND[s.kind]} <span className="text-xs text-muted-foreground">{s.kind === 'screw_hole' ? `M${s.screw}` : s.do === 'cut' ? 'cut out' : s.do === 'keep' ? 'keep only this' : ''}{s.mirror || s.repeat || s.around ? ' · repeated' : ''}</span></button>
                      <input type="checkbox" role="switch" aria-label={`Use ${KIND[s.kind]}`} checked={!s.off} onChange={(e) => { const { off: _, ...o } = s; setStep(i, e.target.checked ? o : { ...o, off: true }); }} className={cn(SWITCH, 'scale-90')} />
                    </div>
                    {open === i && <div className="enter flex flex-col gap-2 px-3 pb-3 [&_input[type=number]]:bg-background [&_input[type=text]]:bg-background">
                      {s.size && <Three label="Size" value={s.size} names={['wide', 'deep', 'high']} onSet={(size) => setStep(i, { ...s, size })} />}
                      {s.kind === 'text' && <Row label="Text"><input key={s.text} type="text" aria-label="Text" defaultValue={s.text} onBlur={(e) => { if (e.target.value !== s.text) setStep(i, { ...s, text: e.target.value }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={cn(FIELD, 'text-left')} /></Row>}
                      {FIELDS[s.kind].map(([key, label, usual]) => <Row key={key} label={label}><Num label={label} value={s[key] ?? usual} step={key === 'module' ? 0.25 : 1} onSet={(v) => setStep(i, { ...s, [key]: v, ...(key === 'd' && s.d2 === s.d && { d2: v }) })} /></Row>)}
                      <Three label="Place" value={s.at ?? [0, 0, 0]} onSet={(at) => setStep(i, { ...s, at })} />
                      <Three label="Turn °" value={s.turn ?? [0, 0, 0]} step={15} names={['about right', 'about back', 'about up']} onSet={(turn) => setStep(i, { ...s, turn })} />
                      <div className="flex gap-1">{s.kind !== 'screw_hole' && (['add', 'cut'] as const).map((d) => <Button key={d} size="sm" variant={(s.do ?? 'add') === d ? 'default' : 'secondary'} onClick={() => setStep(i, { ...s, do: d })}>{d === 'add' ? 'Add' : 'Cut out'}</Button>)}<Button size="sm" variant="ghost" className="ml-auto" onClick={() => { setOpen(null); setStep(i, null); }}>Remove</Button></div>
                    </div>}
                  </li>
                ))}
              </ul></Locked>
              <Button size="sm" variant="secondary" className="mt-3" disabled={busy} onClick={() => save(piece.id)}><IconDownloadFilled /> STL of this piece</Button>
            </div>}
          </div>
        )}
        {notes.length > 0 && <div><Heading>Good to know</Heading><ul className="flex flex-col gap-1.5">{notes.map((n) => <li key={n} className="enter rounded-xl bg-muted p-3 text-xs text-muted-foreground">{n}</li>)}</ul></div>}
        <div>
          <div className="flex items-start justify-between"><Heading>Pieces to print</Heading>{!locked && <Add label="Add a piece">{pieceMenu}</Add>}</div>
          {m.pieces.length ? <ul className="-mx-2 flex flex-col">{m.pieces.map((p) => line(p, p.name ?? p.id, p.off ? 'Left out' : info(p.id) ? `${info(p.id)!.size.map(Math.round).join(' × ')} mm${info(p.id)!.count > 1 ? `, ${info(p.id)!.count} of them` : ''}` : 'Empty', p.color ?? COLORS[0]))}</ul> : <p className="text-sm text-muted-foreground">None yet.</p>}
        </div>
        <div>
          <div className="flex items-start justify-between"><Heading>Real parts</Heading>{!locked && <Add label="Add a real part">
            {pcb && !m.things.some((t) => t.pcb) && <DropdownMenuItem className="rounded-lg" onSelect={() => addThing('pcb', { pcb: true })}>The PCB</DropdownMenuItem>}
            {missing.length > 0 && <><DropdownMenuLabel className="text-xs text-muted-foreground">From your circuit</DropdownMenuLabel>{missing.map((p) => <DropdownMenuItem key={p.id} className="rounded-lg" onSelect={() => addThing(p.id, { part: p.id })}>{p.name}</DropdownMenuItem>)}<DropdownMenuSeparator /></>}
            <DropdownMenuLabel className="text-xs text-muted-foreground">To buy</DropdownMenuLabel>{(Object.keys(STOCK) as Stock[]).map((k) => <DropdownMenuItem key={k} className="rounded-lg" onSelect={() => addThing(k, { stock: k })}>{STOCK[k].name}</DropdownMenuItem>)}
          </Add>}</div>
          {m.things.length > 0 && <ul className="-mx-2 flex flex-col">{m.things.map((t) => line(t, partName(t), t.stock ? `To buy${placesOf(t).length > 1 ? `, ${placesOf(t).length} of them` : ''}` : t.pcb ? 'Your board' : 'From your circuit'))}</ul>}
          {missing.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Not placed yet: {missing.map((p) => p.name).join(', ')}.</p>}
        </div>
        {(m.joints.length > 0 || (!locked && m.pieces.length > 0)) && <div>
          <div className="flex items-start justify-between"><Heading>Joints</Heading><div className="flex">{bent && <button type="button" className="h-7 rounded-lg px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => { setPlaying(false); setAngles({}); }}>Back to 0°</button>}{!locked && <button type="button" aria-label="Add a joint" title="Add a joint" onClick={addJoint} className="grid size-7 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"><IconPlusFilled className="size-4" /></button>}</div></div>
          {m.joints.length ? <ul className="-mx-2 flex flex-col gap-0.5">{m.joints.map((j) => {
            const label = j.name ?? j.id, carries = loads.filter((l) => carriesIt(j, l)), mine = above(m.joints, j.id), under = m.joints.filter((x) => !mine.has(x.id));
            return (
              <li key={j.id} className={cn('rounded-xl px-2 py-1.5', joint === j.id && 'bg-muted/60')}>
                <button type="button" aria-expanded={joint === j.id} onClick={() => setJoint(joint === j.id ? null : j.id)} className="flex w-full items-baseline gap-2 text-left text-sm outline-none focus-visible:underline"><span className="min-w-0 flex-1 truncate">{label}</span><span className="text-xs text-muted-foreground tabular-nums">{playing ? 'moving' : `${Math.round(angles[j.id] ?? 0)}°`}</span></button>
                <input type="range" aria-label={`Turn ${label}`} min={j.min} max={j.max} value={Math.min(j.max, Math.max(j.min, angles[j.id] ?? 0))} onChange={(e) => { setPlaying(false); setAngles({ ...angles, [j.id]: Number(e.target.value) }); }} className="mt-1 w-full accent-foreground" />
                {joint === j.id && <Locked><div className="enter flex flex-col gap-2 pt-1 pb-1.5 [&_input]:bg-background">
                  <Row label="Name"><input key={j.name} type="text" aria-label="Joint name" defaultValue={label} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== label) setOne({ ...j, name: v }); }} className={cn(FIELD, 'text-left')} /></Row>
                  <Three label="Place" value={j.at} onSet={(at) => setOne({ ...j, at })} />
                  <Three label="Points" value={j.axis} step={0.1} onSet={(axis) => setOne({ ...j, axis })} />
                  <Row label="Turns °"><Num label="Lowest angle" value={j.min} step={5} onSet={(min) => setOne({ ...j, min })} /><Num label="Highest angle" value={j.max} step={5} onSet={(max) => setOne({ ...j, max })} /></Row>
                  {under.length > 0 && <Row label="Sits on"><select aria-label="Sits on" value={j.on ?? ''} onChange={(e) => { const { on: _, ...rest } = j; setOne(e.target.value ? { ...rest, on: e.target.value } : rest); }} className="h-8 w-full min-w-0 rounded-lg bg-background px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><option value="">Nothing that moves</option>{under.map((x) => <option key={x.id} value={x.id}>{x.name ?? x.id}</option>)}</select></Row>}
                  <Row label="Moves"><DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="h-8 min-w-0 flex-1 truncate rounded-lg bg-background px-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{carries.map((l) => l.label).join(', ') || 'Choose what it moves'}</button></DropdownMenuTrigger><DropdownMenuContent align="end" className="max-h-80 w-56 rounded-xl p-1">{loads.map((l) => <DropdownMenuCheckboxItem key={l.key} className="rounded-lg" checked={carriesIt(j, l)} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => carry(j, l, v === true)}>{l.label}</DropdownMenuCheckboxItem>)}</DropdownMenuContent></DropdownMenu></Row>
                  <Button size="sm" variant="ghost" className="self-end" onClick={() => { setJoint(null); setAngles(({ [j.id]: _, ...rest }) => rest); setJoints(m.joints.filter((x) => x.id !== j.id)); }}>Remove</Button>
                </div></Locked>}
              </li>
            );
          })}</ul> : <p className="text-sm text-muted-foreground">Pick a servo, then add a joint to turn what’s on it.</p>}
          {bent && !locked && <p className="mt-1 text-xs text-muted-foreground">Go back to 0° to move pieces by hand.</p>}
        </div>}
        <div>
          <Heading>Print it</Heading>
          <Button size="sm" disabled={busy || !m.pieces.some((p) => !p.off && p.steps.length)} onClick={() => save()}><IconDownloadFilled /> {busy ? 'Making…' : 'All STL files'}</Button>
          <p className="mt-2 text-xs text-muted-foreground">Measure your real parts first: the sizes here are typical ones. Print the smallest piece that has to fit, and try it.</p>
        </div>
      </DetailsPanel>
    </div>
  );
}
