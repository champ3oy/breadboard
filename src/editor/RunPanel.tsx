import { IconAlertTriangleFilled, IconBellFilled, IconBellXFilled, IconSendFilled, IconXFilled } from '@tabler/icons-react';
import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SLIDE, useLinger } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { useMuted } from '@/lib/speaker';
import { type Simulation, useLook, useSetting, useStatus } from '@/lib/simulator';
import { type Control, controlsOf, KEYS, TOGGLES } from '@/model/simulate';
import { defOf } from '@/model/catalog';
import type { Part } from '@/model/types';
import { Heading } from './Inspector';
import { Phone, WebPage } from './RunExtras';
import { Terminal } from './Terminal';

/** Under the circuit while its code runs: what the code prints, and what went wrong. */
export function RunPanel({ sim, onOpenCode, onInternet }: { sim: Simulation; onOpenCode: (id: string, line?: number) => void; /** Runs it again, with or without the internet. */ onInternet: (on: boolean) => void }) {
  const status = useStatus(sim), [text, setText] = useState(''), [chosen, choose] = useState<string>(), [tab, setTab] = useState<'serial' | 'web' | 'phone'>('serial');
  const muted = useMuted(sim.speaker);
  const [s, leaving] = useLinger(status.phase === 'off' ? null : status, SLIDE);
  if (!s) return null;
  const several = s.boards.length > 1, b = s.boards.find((x) => x.id === chosen) ?? s.boards[0]!;
  const running = s.phase === 'running' && b.phase === 'running', failed = b.phase === 'ended' && !!b.error && !b.serial.length;
  const name = b.sketch.name, view = !running ? 'serial' : tab === 'web' && b.serves ? 'web' : tab === 'phone' && b.radio ? 'phone' : 'serial';
  const error = s.error ?? b.error, problems = several ? s.boards.flatMap((x) => x.problems.map((p) => ({ ...p, sketch: x.sketch.id }))) : b.problems.map((p) => ({ ...p, sketch: b.sketch.id }));
  return (
    <section aria-label="Serial monitor" inert={leaving} className={cn('drawer flex flex-col rounded-xl panel starting:mt-0 starting:h-0 starting:min-h-0 starting:opacity-0', leaving ? 'mt-0 h-0 min-h-0 opacity-0' : cn('mt-2 min-h-44', view === 'web' ? 'h-[58%]' : 'h-[36%]'))}>
      <div className="flex h-9 shrink-0 items-center gap-2 pr-1 pl-3 text-sm">
        <span role="status" className="min-w-0 flex-1 truncate font-medium">
          {s.phase === 'building' ? (several ? `Getting ${s.boards.length} boards ready…` : `Putting ${name} on the ${b.name}…`) : running ? `${name} is running on the ${b.name}` : error ? (error.length < 60 ? error : 'Stopped') : 'Stopped'}
        </span>
        {sim.buzzing.length > 0 && <Button variant="ghost" size="icon-sm" aria-pressed={muted} aria-label={muted ? 'Turn the sound on' : 'Mute'} title={muted ? 'Turn the sound on' : 'Mute'} onClick={() => sim.speaker.mute(!muted)}>{muted ? <IconBellXFilled /> : <IconBellFilled />}</Button>}
        <Button variant="ghost" size="sm" onClick={() => onOpenCode(b.sketch.id)}>Open code</Button>
        {s.phase === 'ended' && <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => sim.close()}><IconXFilled /></Button>}
      </div>
      {(several || (running && (b.serves || b.radio))) && (
        <div className="flex shrink-0 flex-wrap gap-1 px-2 pb-2">
          {several && s.boards.map((x) => <Tab key={x.id} on={x.id === b.id} onClick={() => choose(x.id)}>{x.name}</Tab>)}
          {running && (b.serves || b.radio) && <>
            {several && <span className="w-3" />}
            <Tab on={view === 'serial'} onClick={() => setTab('serial')}>Serial</Tab>
            {b.serves && <Tab on={view === 'web'} onClick={() => setTab('web')}>Web page</Tab>}
            {b.radio && <Tab on={view === 'phone'} onClick={() => setTab('phone')}>Phone</Tab>}
          </>}
        </div>
      )}
      {s.wifi && s.phase !== 'ended' && (
        <div className="flex shrink-0 items-center gap-3 px-3 pb-2 text-sm text-muted-foreground">
          <span className="min-w-0 flex-1">{s.internet ? 'This code can use the internet until you press Stop.' : 'This code uses Wi-Fi. It can’t reach the internet yet.'}</span>
          <Button variant="secondary" size="sm" onClick={() => onInternet(!s.internet)}>{s.internet ? 'Turn off' : 'Let this code use the internet'}</Button>
        </div>
      )}
      <div className="mb-2 max-h-28 shrink-0 overflow-y-auto px-3 text-sm select-text empty:hidden">
        {s.phase === 'ended' && error && error.length >= 60 && <p className="pb-2 text-destructive">{error}</p>}
        {problems.map((p, i) => (
          <button key={i} type="button" title="Go to this line" onClick={() => onOpenCode(p.sketch, p.file === 'sketch.ino' ? p.line : undefined)} className="flex w-full gap-3 rounded-md py-0.5 text-left outline-none hover:underline focus-visible:underline">
            <span className="w-16 shrink-0 truncate font-mono text-xs leading-5 text-muted-foreground">{p.file === 'sketch.ino' ? `Line ${p.line}` : p.file}</span>
            <span className={/error/i.test(p.severity) ? 'text-destructive' : 'text-muted-foreground'}>{p.message}</span>
          </button>
        ))}
        {s.notes.map((n) => <p key={n} className="enter flex gap-2 py-0.5"><IconAlertTriangleFilled aria-label="Note" className="mt-0.5 size-4 shrink-0 text-amber-500" />{n}</p>)}
      </div>
      {view === 'web' ? <WebPage key={b.id} sim={sim} board={b} /> : view === 'phone' ? <Phone key={b.id} sim={sim} board={b} /> : <>
      {running && !b.serial.length ? <p className="min-h-0 flex-1 px-3 pt-1 text-sm text-muted-foreground">What the code prints with Serial.println() shows up here.</p>
        : <Terminal label={s.phase === 'building' || failed ? 'Build output' : 'Serial output'} lines={s.phase === 'building' || failed ? b.build : b.serial} name={name} running={s.phase === 'building'} />}
      {running && (
        <form className="enter-fade flex shrink-0 gap-1.5 p-2 pt-0" onSubmit={(e) => { e.preventDefault(); sim.type(`${text}\n`, b.id); setText(''); }}>
          <Input aria-label="Send to the board" placeholder="Send to the board" value={text} onChange={(e) => setText(e.target.value)} className="h-8 border-0 bg-muted font-mono text-xs md:text-xs" />
          <Button type="submit" variant="secondary" size="icon" aria-label="Send" title="Send"><IconSendFilled /></Button>
        </form>
      )}
      </>}
    </section>
  );
}

const Tab = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => <Button variant={on ? 'secondary' : 'ghost'} size="sm" aria-pressed={on} onClick={onClick} className={on ? undefined : 'text-muted-foreground'}>{children}</Button>;

/** A part's settings while the code runs: how warm it is, how far away the wall is. */
export function LiveControls({ sim, part, name }: { sim: Simulation; part: Part; name: string }) {
  const controls = controlsOf(part.type), toggle = TOGGLES[part.type], { why } = useLook(sim, part.id);
  return (
    <div className="flex flex-col gap-4">
      <p className="font-medium">{name}</p>
      {why && <p className="flex gap-2 text-sm"><IconAlertTriangleFilled aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-500" />It’s not working: {why}.</p>}
      {controls.map((c) => <Slider key={c.key} sim={sim} part={part} control={c} />)}
      {defOf(part.type).screen && <p className="text-sm text-muted-foreground">Touch the screen right on the circuit, by clicking or dragging.</p>}
      {toggle && <Toggle sim={sim} part={part} label={toggle.label} hold={toggle.hold} idle={toggle.idle} on={toggle.on} />}
      {part.type === 'keypad' && <Keys sim={sim} part={part} />}
      {!controls.length && !toggle && !why && part.type !== 'keypad' && <p className="text-sm text-muted-foreground">Nothing to set on this one.</p>}
    </div>
  );
}
function Slider({ sim, part, control: c }: { sim: Simulation; part: Part; control: Control }) {
  const value = useSetting(sim, part, c.key);
  return (
    <label className="block text-sm">
      <span className="flex justify-between"><span className="text-muted-foreground">{c.label}</span><span className="tabular-nums">{value}{/^[%°]/.test(c.unit) ? '' : ' '}{c.unit}</span></span>
      <input type="range" min={c.min} max={c.max} step={c.step} value={value} onChange={(e) => sim.set(part, c.key, Number(e.target.value))} className="mt-1.5 w-full accent-foreground" />
    </label>
  );
}
function Toggle({ sim, part, ...t }: { sim: Simulation; part: Part; label: string; hold: boolean; idle?: string; on?: string }) {
  const key = TOGGLES[part.type]!.key, on = !!useSetting(sim, part, key);
  const press = (v: boolean) => sim.set(part, key, v ? 1 : 0);
  const hold = t.hold ? {
    onPointerDown: () => press(true), onPointerUp: () => press(false), onPointerLeave: () => { if (on) press(false); }, onPointerCancel: () => press(false), onBlur: () => { if (on) press(false); },
    onKeyDown: (e: KeyboardEvent) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press(true); }, onKeyUp: () => press(false),
  } : { onClick: () => press(!on) };
  return <Button variant={on ? 'default' : 'secondary'} aria-pressed={on} className="touch-none" {...hold}>{t.hold ? (on ? 'Pressed' : t.idle ?? 'Hold to press') : on ? t.on : t.idle}</Button>;
}
function Keys({ sim, part }: { sim: Simulation; part: Part }) {
  const down = useSetting(sim, part, 'key'), press = (n: number) => sim.set(part, 'key', n);
  return (
    <div className="grid w-40 grid-cols-4 gap-1.5">
      {[...KEYS].map((k, i) => <Button key={k} variant={down === i + 1 ? 'default' : 'secondary'} size="icon" className="touch-none" onPointerDown={() => press(i + 1)} onPointerUp={() => press(0)} onPointerLeave={() => { if (down === i + 1) press(0); }} onPointerCancel={() => press(0)} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press(i + 1); }} onKeyUp={() => press(0)} onBlur={() => { if (down === i + 1) press(0); }}>{k}</Button>)}
    </div>
  );
}

/** With nothing selected: the parts worth playing with. */
export function LiveParts({ parts, names, onPick }: { parts: Part[]; names: Map<string, string>; onPick: (id: string) => void }) {
  const list = parts.filter((p) => controlsOf(p.type).length || TOGGLES[p.type] || p.type === 'keypad');
  return (
    <div>
      <Heading>While it runs</Heading>
      {list.length ? <ul className="-mx-2">{list.map((p) => (
        <li key={p.id}><button type="button" onClick={() => onPick(p.id)} className="flex w-full justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="truncate">{names.get(p.id)}</span><span className="shrink-0 text-muted-foreground">{controlsOf(p.type)[0]?.label ?? TOGGLES[p.type]?.label ?? 'Keys'}</span>
        </button></li>
      ))}</ul> : <p className="text-sm text-muted-foreground">Add a button, a knob or a sensor to give the code something to react to.</p>}
      <p className="mt-3 text-xs text-muted-foreground">Press buttons and turn knobs right on the circuit. Stop the code to change the wiring.</p>
      {parts.filter((p) => defOf(p.type).board).length > 1 && <p className="mt-2 text-xs text-muted-foreground">Boards share the wires between them, but not to the microsecond: what one does reaches another a few milliseconds late. Serial and I2C between them work. SPI between them doesn’t.</p>}
    </div>
  );
}
