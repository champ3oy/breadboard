import { type MouseEvent, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Simulation } from '@/lib/simulator';
import { cn } from '@/lib/utils';
import { type BoardRun, fromHex, toHex } from '@/model/simulation';

/** Opens the pages a board serves, as a phone on the same Wi-Fi would. */
export function WebPage({ sim, board }: { sim: Simulation; board: BoardRun }) {
  const [path, setPath] = useState('/'), frame = useRef<HTMLIFrameElement>(null), { page } = board;
  const go = (to: string, form?: string) => { setPath(to); sim.visit(to, board.id, form); };
  const from = (to: string) => { const u = new URL(to, new URL(page?.path ?? '/', 'http://board')); return u.host === 'board' ? u.pathname + u.search : undefined; };
  /** The page can't run anything or load anything of its own. What's clicked in it is followed from here. */
  const wire = () => {
    const doc = frame.current?.contentDocument;
    doc?.addEventListener('click', (e) => {
      const at = e.target as Element, link = at.closest('a[href]'), press = at.closest<HTMLButtonElement | HTMLInputElement>('button, input[type=submit]'), form = press?.closest('form');
      if (link) { e.preventDefault(); const to = from(link.getAttribute('href')!); if (to) go(to); }
      if (press && form && press.type === 'submit') {
        e.preventDefault();
        const fields = new URLSearchParams(), data = new FormData(form);
        data.forEach((v, k) => { if (typeof v === 'string') fields.append(k, v); });
        if (press.name) fields.append(press.name, press.value);
        const to = from(form.getAttribute('action') ?? page?.path ?? '/');
        if (to) { if (form.method === 'post') go(to, fields.toString()); else go(`${to.split('?')[0]}?${fields.toString()}`); }
      }
    });
  };
  // A page that sends you on to another one is followed, as a browser would.
  const shown = page && !page.waiting ? page : undefined, html = /html/i.test(shown?.type ?? '');
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2">
      <form className="flex shrink-0 gap-1.5" onSubmit={(e) => { e.preventDefault(); go(path); }}>
        <Input aria-label="Page on the board" value={path} onChange={(e) => setPath(e.target.value)} className="h-8 border-0 bg-muted font-mono text-xs md:text-xs" />
        <Button type="submit" variant="secondary" size="sm" className="h-8">Go</Button>
      </form>
      {!page ? <p className="px-1 text-sm text-muted-foreground">The code serves web pages. Press Go to open one.</p>
        : page.waiting ? <p role="status" className="px-1 text-sm text-muted-foreground">Waiting for the board to answer…</p>
          : html && shown!.body ? <iframe ref={frame} title="The board’s page" sandbox="allow-same-origin" onLoad={wire} className="min-h-0 w-full flex-1 rounded-lg bg-white"
            srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'">${shown!.body}`} />
            : <pre className="min-h-0 flex-1 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap select-text">{shown!.body || `It answered ${shown!.status}, with nothing to show.`}</pre>}
    </div>
  );
}

/** As text if it reads as some, even with the zero that ends a C string. */
const show = (hex: string) => { const text = new TextDecoder().decode(fromHex(hex.replace(/(?<=^(?:..)+)00$/, ''))); return /^[\x20-\x7e]+$/.test(text) ? text : hex.match(/../g)?.join(' ') ?? 'Empty'; };

/** A phone beside the board: joins it over Bluetooth, and reads and writes its values. */
export function Phone({ sim, board }: { sim: Simulation; board: BoardRun }) {
  const radio = board.radio!, [hearing, setHearing] = useState<Set<string>>(new Set()), [drafts, setDrafts] = useState<Record<string, string>>({});
  const act = (what: Parameters<Simulation['phone']>[0], id?: string, hex?: string) => sim.phone(what, id, hex, board.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 text-sm">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate">{radio.joined ? `The phone is connected to ${radio.name}` : radio.found ? `The phone can see ${radio.name}` : 'The phone can’t find the board. The code isn’t advertising.'}</span>
        <Button variant="secondary" size="sm" disabled={!radio.joined && !radio.found} onClick={() => { setHearing(new Set()); act(radio.joined ? 'leave' : 'join'); }}>{radio.joined ? 'Disconnect' : 'Connect'}</Button>
      </div>
      {radio.joined && radio.services.flatMap((s) => s.values).map((v) => {
        const writes = !!(v.can & 34), notifies = !!(v.can & 20), on = hearing.has(v.id);
        return (
          <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="w-24 shrink-0 truncate font-mono text-xs text-muted-foreground" title={v.id}>{v.id.slice(0, 8)}{v.id.length > 8 && `…${v.id.slice(-2)}`}</span>
            <span className={cn('min-w-20 flex-1 truncate select-text', board.values[v.id] === undefined && 'text-muted-foreground')}>{board.values[v.id] === undefined ? (writes && !(v.can & 1) ? 'Takes a value' : 'Not read yet') : show(board.values[v.id]!)}</span>
            {!!(v.can & 1) && <Button variant="secondary" size="sm" onClick={() => act('read', v.id)}>Read</Button>}
            {notifies && <Button variant={on ? 'default' : 'secondary'} size="sm" aria-pressed={on} onClick={() => { act(on ? 'unhear' : 'hear', v.id); setHearing((h) => { const n = new Set(h); if (on) n.delete(v.id); else n.add(v.id); return n; }); }}>{on ? 'Listening' : 'Listen'}</Button>}
            {writes && (
              <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); act('write', v.id, toHex(drafts[v.id] ?? '').slice(0, 1024)); }}>
                <Input aria-label={`Write to ${v.id}`} placeholder="Text to send" value={drafts[v.id] ?? ''} onChange={(e) => setDrafts({ ...drafts, [v.id]: e.target.value })} className="h-8 w-36 border-0 bg-muted text-xs md:text-xs" />
                <Button type="submit" variant="secondary" size="sm" className="h-8">Write</Button>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
