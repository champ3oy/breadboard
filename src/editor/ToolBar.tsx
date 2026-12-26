import { IconXFilled } from '@tabler/icons-react';
import { createPortal } from 'react-dom';
import { useSlots } from '@/lib/slots';
import type { ComponentType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const Divider = () => <span aria-hidden className="mx-1 h-5 w-px bg-foreground/10" />;

export function Tool({ icon: Icon, label, on, ...props }: { icon: ComponentType<{ className?: string; stroke?: number }>; label: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on} {...props}
      className={cn('relative grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition outline-none hover:bg-background/60 active:scale-90 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40', on && 'bg-background text-foreground hover:bg-background')}>
      <Icon className="size-[18px]" stroke={2.5} />
    </button>
  );
}

/** A row of tools floating over the drawing. */
export const ToolBar = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <div role="toolbar" aria-label={label} className={cn('enter-fade absolute z-10 flex items-center gap-0.5 rounded-xl bg-muted p-1', className)}>{children}</div>
);

/**
 * The panel at the right of an editor, as Milkbox does its comments: beside the sheet, on the app's background, and over
 * the bottom half of a narrow window. Closed, it leaves a handle on the edge, whose dot turns amber
 * if something needs a look.
 */
export function DetailsPanel({ open, onOpen, waiting = false, children }: { open: boolean; onOpen: (open: boolean) => void; waiting?: boolean; children: ReactNode }) {
  const { side } = useSlots();
  // Always there, so closing can be animated too.
  return <>
    {side && createPortal(
    <>
      <button type="button" aria-label="Open details" title="Details" inert={open} onClick={() => onOpen(true)}
        className={cn('group absolute top-1/2 right-0 z-10 h-[116px] w-[25px] -translate-y-1/2 outline-none transition-[translate,opacity] duration-300 motion-reduce:transition-none', open ? 'translate-x-full opacity-0' : 'delay-150')}>
        <svg aria-hidden viewBox="0 0 17 116" className="absolute inset-y-0 left-0 h-full w-[17px] fill-sidebar"><path d="M17 0C17 13 0 11 0 26V90C0 105 17 103 17 116Z" /></svg>
        <span className={cn('absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full transition-transform group-hover:scale-150 group-focus-visible:scale-150 motion-reduce:transition-none', waiting ? 'bg-amber-400' : 'bg-muted-foreground')} />
      </button>
      <aside aria-label="Details" inert={!open}
        className={cn('side-panel overflow-hidden max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:h-[60dvh] md:shrink-0', open ? 'md:w-[300px]' : 'invisible max-md:translate-y-full md:w-0')}>
        <div className={cn('side-panel-body panel flex h-full flex-col [--ash:var(--sidebar)] max-md:rounded-t-2xl max-md:border-t md:w-[300px]', !open && 'md:translate-x-6 md:opacity-0')}>
          <div className="flex shrink-0 items-center py-4 pr-3 pl-5">
            <h2 className="flex-1 text-[15px] font-semibold">Details</h2>
            <button type="button" aria-label="Close details" onClick={() => onOpen(false)} className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"><IconXFilled className="size-[18px]" /></button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto pr-3 pb-6 pl-5">{children}</div>
        </div>
      </aside>
    </>, side)}
  </>;
}
