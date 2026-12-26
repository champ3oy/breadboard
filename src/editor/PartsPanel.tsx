import { IconSearchFilled } from '@tabler/icons-react';
import { type PointerEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { Input } from '@/components/ui/input';
import { CATALOG, CATEGORIES } from '@/model/catalog';
import type { PartDef } from '@/model/types';
import { PartIcon } from './PartArt';

/** The parts to choose from: click to add one in the middle, or drag it to where it should go. */
export function PartsPanel({ onAdd, onDrop }: { onAdd: (type: string) => void; onDrop: (type: string, clientX: number, clientY: number) => void }) {
  const [query, setQuery] = useState('');
  const [drag, setDrag] = useState<{ def: PartDef; x: number; y: number } | null>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = CATALOG.filter((d) => { const text = `${d.name} ${d.type} ${d.summary} ${d.category} ${d.keywords ?? ''}`.toLowerCase(); return words.every((w) => text.includes(w)); });

  function start(def: PartDef, e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || e.pointerType === 'touch') return; // On touch, a drag scrolls the list and a tap adds.
    const from = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev: globalThis.PointerEvent) => {
      moved ||= Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 5;
      if (moved) setDrag({ def, x: ev.clientX, y: ev.clientY });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      setDrag(null);
    };
    const up = (ev: globalThis.PointerEvent) => {
      stop();
      if (!moved) return;
      // The click that follows a drag would add a second one.
      window.addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
      setTimeout(() => onDrop(def.type, ev.clientX, ev.clientY));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
  }

  return (
    <>
      <div className="relative shrink-0 pr-1 pb-3">
        <IconSearchFilled aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
        <Input type="search" aria-label="Search parts" placeholder="Search parts" value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) onAdd(found[0].type); }} className="pl-8" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1 pb-3">
        {CATEGORIES.map((category) => {
          const defs = found.filter((d) => d.category === category);
          return defs.length > 0 && (
            <section key={category} className="mb-4">
              <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground">{category}</h2>
              <ul>
                {defs.map((d) => (
                  <li key={d.type} className="enter-fade">
                    <button type="button" onPointerDown={(e) => start(d, e)} onClick={() => onAdd(d.type)} title="Click to add, or drag onto the circuit"
                      className="group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                      <PartIcon type={d.type} className="size-9 shrink-0 transition-transform duration-200 ease-out group-hover:scale-110 group-active:scale-95" />
                      <span className="min-w-0"><span className="block truncate text-sm font-medium">{d.name}</span><span className="block truncate text-xs text-muted-foreground">{d.summary}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {!found.length && <p className="px-2 pt-6 pb-2 text-sm text-muted-foreground">No part matches “{query}”.</p>}
      </div>
      {drag && createPortal(
        <div className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 opacity-90" style={{ left: drag.x, top: drag.y }}><PartIcon type={drag.def.type} className="enter-pop size-24" /></div>, document.body)}
    </>
  );
}
