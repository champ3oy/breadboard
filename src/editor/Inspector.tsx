import { IconAlertTriangleFilled, IconCircleCheckFilled, IconCopyFilled, IconExclamationCircleFilled, IconInfoCircleFilled, IconRotateClockwise, IconTrashFilled } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';
import { isBreadboard } from '@/model/breadboard';
import { defOf } from '@/model/catalog';
import type { Issue } from '@/model/checks';
import { WIRE_COLORS } from '@/model/circuits';
import type { Nets } from '@/model/nets';
import type { Circuit, Part, PinRef, Wire } from '@/model/types';
import { describePin } from './Canvas';
import { PartIcon } from './PartArt';

const LOOK = {
  error: { icon: IconExclamationCircleFilled, className: 'text-destructive', word: 'Problem' },
  warning: { icon: IconAlertTriangleFilled, className: 'text-amber-500', word: 'Warning' },
  note: { icon: IconInfoCircleFilled, className: 'text-muted-foreground', word: 'Note' },
} as const;

const round = (mm: number) => Math.round(mm * 10) / 10;
const Heading = ({ children }: { children: ReactNode }) => <h2 className="mb-1.5 text-xs font-medium text-muted-foreground">{children}</h2>;

export function IssueList({ issues, active, onPick, empty, action, good = ['No wiring problems found', 'This covers voltages, grounds and pin choices, not your code.'] }: {
  issues: Issue[]; active: string | null; onPick: (issue: Issue) => void;
  /** Said instead of the checks, while there's nothing to check. */
  /** A button under a problem that can be settled right there. */
  action?: (issue: Issue) => { label: string; run: () => void } | undefined; empty?: string; good?: [title: string, detail: string];
}) {
  if (empty) return <p className="text-sm text-muted-foreground">{empty}</p>;
  if (!issues.length) {
    return (
      <div className="enter flex gap-2.5 rounded-xl bg-muted p-3">
        <IconCircleCheckFilled className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-500" />
        <div><p className="text-sm font-medium">{good[0]}</p><p className="mt-0.5 text-xs text-muted-foreground">{good[1]}</p></div>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {issues.map((issue) => {
        const { icon: Icon, className, word } = LOOK[issue.severity];
        const fix = action?.(issue);
        return (
          <li key={issue.id} className="enter">
            <button type="button" aria-pressed={active === issue.id} onClick={() => onPick(issue)}
              className={cn('flex w-full gap-2.5 rounded-xl bg-muted p-3 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50', active === issue.id && 'bg-accent')}>
              <Icon aria-label={word} className={cn('mt-0.5 size-4 shrink-0', className)} />
              <span className="min-w-0"><span className="block text-sm font-medium">{issue.title}</span><span className="mt-0.5 block text-xs text-muted-foreground">{issue.detail}</span></span>
            </button>
            {fix && <Button variant="secondary" size="sm" className="mt-1.5" onClick={fix.run}>{fix.label}</Button>}
          </li>
        );
      })}
    </ul>
  );
}

export function PartDetails({ part, name, nets, names, onChange, onRotate, onDuplicate, onDelete }: {
  part: Part; name: string; nets: Nets; names: Map<string, string>;
  onChange: (part: Part) => void; onRotate: () => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const def = defOf(part.type);
  const used = def.pins.filter((p) => nets.wired.has(`${part.id}:${p.id}`));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <PartIcon type={part.type} className="size-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <input key={`${part.id}${part.name ?? ''}`} aria-label="Part name" defaultValue={part.name ?? ''} placeholder={name} maxLength={40}
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (part.name ?? '')) onChange({ ...part, name: v || undefined }); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            className="w-full rounded bg-transparent font-medium outline-none placeholder:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50" />
          <p className="text-xs text-muted-foreground">{def.summary}</p>
        </div>
      </div>
      <div className="flex gap-1">
        <Button variant="secondary" size="sm" onClick={onRotate}><IconRotateClockwise /> Rotate</Button>
        <Button variant="secondary" size="sm" onClick={onDuplicate}><IconCopyFilled /> Duplicate</Button>
        <Button variant="secondary" size="icon-sm" aria-label="Delete part" title="Delete part" onClick={onDelete}><IconTrashFilled /></Button>
      </div>
      {def.options?.map((o) => (
        <label key={o.id} className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">{o.label}</span>
          <span className="w-32"><NativeSelect value={part.options?.[o.id] ?? o.initial} onChange={(e) => onChange({ ...part, options: { ...part.options, [o.id]: e.target.value } })}>
            {o.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </NativeSelect></span>
        </label>
      ))}
      <dl className="flex flex-col gap-1.5 text-sm">
        {[...(def.facts ?? []), ['Size', def.footprint ? `${round(def.footprint.body.w)} × ${round(def.footprint.body.h)} × ${def.footprint.tall} mm` : `${def.size.w} × ${def.size.h}${def.size.tall ? ` × ${def.size.tall}` : ''} mm`] as [string, string]].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="text-right">{v}</dd></div>
        ))}
      </dl>
      {!isBreadboard(part.type) && <div>
        <Heading>{used.length ? 'Connections' : 'Pins'}</Heading>
        <ul className="flex flex-col gap-1 text-sm">
          {(used.length ? used : def.pins.slice(0, 8)).map((p) => {
            const others = nets.of(part.id, p.id).nodes.filter((n) => n.part.id !== part.id && nets.wired.has(n.key));
            return (
              <li key={p.id} className="flex justify-between gap-4">
                <span className="shrink-0 font-mono text-xs leading-5">{p.label}</span>
                <span className="min-w-0 truncate text-right text-muted-foreground" title={others.map((n) => `${names.get(n.part.id)} ${n.pin.label}`).join(', ')}>
                  {used.length ? others.map((n) => `${names.get(n.part.id)} ${n.pin.label}`).join(', ') || '—' : describePin(p)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>}
    </div>
  );
}

export function WireDetails({ wire, circuit, names, onColor, onStraighten, onDelete }: { wire: Wire; circuit: Circuit; names: Map<string, string>; onColor: (color: string) => void; onStraighten: () => void; onDelete: () => void }) {
  const say = (ref: PinRef) => `${names.get(ref.part)} ${defOf(circuit.parts.find((p) => p.id === ref.part)!.type).pins.find((p) => p.id === ref.pin)!.label}`;
  return (
    <div className="flex flex-col gap-4">
      <div><p className="font-medium">Wire</p><p className="text-sm text-muted-foreground">{say(wire.from)} to {say(wire.to)}</p></div>
      <div role="radiogroup" aria-label="Wire colour" className="flex flex-wrap gap-1.5">
        {WIRE_COLORS.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={wire.color === c.id} aria-label={c.name} title={c.name} onClick={() => onColor(c.id)}
            className={cn('size-6 rounded-full outline-offset-2 transition-transform hover:scale-110 active:scale-95', wire.color === c.id && 'outline-2 outline-foreground')} style={{ background: c.value }} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Drag the wire to move it, or drag an end to another pin.</p>
      <div className="flex flex-wrap gap-2">
        {wire.via && <Button variant="secondary" size="sm" onClick={onStraighten}>Reset path</Button>}
        <Button variant="secondary" size="sm" onClick={onDelete}><IconTrashFilled /> Delete wire</Button>
      </div>
    </div>
  );
}

/** With nothing selected: what you'd need to buy. */
export function PartsNeeded({ circuit }: { circuit: Circuit }) {
  const rows = new Map<string, { type: string; label: string; count: number }>();
  for (const p of circuit.parts) {
    const def = defOf(p.type);
    const choice = def.options?.filter((o) => o.id !== 'package' || def.footprints).map((o) => o.choices.find((c) => c.value === (p.options?.[o.id] ?? o.initial))?.label).join(' ');
    const label = choice ? `${def.name}, ${choice}` : def.name;
    const row = rows.get(label) ?? { type: p.type, label, count: 0 };
    row.count++;
    rows.set(label, row);
  }
  return (
    <div>
      <Heading>Parts needed</Heading>
      {rows.size ? (
        <ul className="-mx-2">
          {[...rows.values()].map((r) => (
            <li key={r.label} className="enter flex items-center gap-3 px-2 py-1 text-sm"><PartIcon type={r.type} className="size-6 shrink-0" /><span className="min-w-0 flex-1 truncate">{r.label}</span><span className="text-muted-foreground">{r.count}</span></li>
          ))}
          {circuit.wires.length > 0 && <li className="flex justify-between px-2 py-1 pl-11 text-sm"><span>Jumper wires</span><span className="text-muted-foreground">{circuit.wires.length}</span></li>}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Nothing yet. Add a part from the list.</p>}
    </div>
  );
}

export { Heading };
