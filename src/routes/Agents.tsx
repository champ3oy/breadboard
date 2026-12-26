import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { AgentMark } from '@/lib/agent-logos';
import { timeAgo, useNow } from '@/lib/relativeTime';
import { Shell } from '@/lib/shell';
import { useCopy } from '@/lib/useCopy';
import { cn } from '@/lib/utils';
import { api } from '@/model/store';
import { AGENTS, OTHER } from './docs/agents';
import { idOf } from './docs/parts';

type Agent = { id: string; name: string; createdAt: string; usedAt: string | null };
const CHOICES = [...AGENTS, OTHER];

const markOf = (name: string) => CHOICES.find((c) => c.mark && name.toLowerCase().includes(c.mark.toLowerCase()))?.mark ?? '';
const row = 'flex items-center gap-3.5 py-2.5';

/** The agents that are in, and one thing to copy for each that could be. */
export function Agents() {
  const now = useNow(), { state, copy } = useCopy();
  const [agents, setAgents] = useState<Agent[] | null>(null), [failed, setFailed] = useState(false), [leaving, setLeaving] = useState<Agent | null>(null), [picked, setPicked] = useState<{ name: string; ok: boolean } | null>(null);
  const load = useCallback(async () => { try { setAgents((await api<{ agents: Agent[] }>('GET', 'account/agents')).agents); setFailed(false); } catch { setFailed(true); } }, []);
  // Agents are allowed in another tab, so look for new ones while this one can be seen.
  useEffect(() => {
    document.title = 'Connect Agents · breadboard';
    const look = () => { if (!document.hidden) void load(); };
    look();
    const every = setInterval(look, 3000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', look); };
  }, [load]);
  return (
    <Shell crumb={<span className="text-foreground">Connect Agents</span>}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="enter mx-auto w-full max-w-[600px] px-5 pt-10 pb-16 sm:px-8 md:pt-16">
          <h1 className="font-heading text-3xl font-medium tracking-tight">Connect Agents</h1>
          <p className="mt-2 text-muted-foreground">Let an agent build in your projects. <Link to="/docs/connect" className="text-foreground underline underline-offset-4 hover:text-muted-foreground">Learn more</Link></p>
          {failed && <p role="alert" className="mt-6 text-sm text-destructive">Couldn’t check your agents. Trying again…</p>}

          {!!agents?.length && (
            <ul aria-label="Connected" className="enter mt-8 flex flex-col">
              {agents.map((a) => (
                <li key={a.id} className={cn(row, 'enter')}>
                  <AgentMark name={markOf(a.name)} className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className="shrink-0 text-sm text-muted-foreground max-sm:hidden">{a.usedAt ? `Used ${timeAgo(new Date(a.usedAt), now)}` : 'Connected'}</span>
                  <Button size="sm" variant="ghost" aria-label={`Disconnect ${a.name}`} className="text-muted-foreground hover:text-destructive" onClick={() => setLeaving(a)}>Disconnect</Button>
                </li>
              ))}
            </ul>
          )}

          {!!agents?.length && <h2 className="mt-10 text-sm text-muted-foreground">Add another</h2>}
          <ul aria-label="Add an agent" className={cn('flex flex-col', agents?.length ? 'mt-2' : 'mt-8')}>
            {CHOICES.map((c) => {
              const on = picked?.name === c.name;
              return (
                <li key={c.name}>
                  <div className={row}>
                    <AgentMark name={c.mark} className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <Button size="sm" variant="secondary" aria-label={`Copy ${c.copy} for ${c.name}`} onClick={() => void copy(c.steps[0]!.code!.text).then((ok) => setPicked({ name: c.name, ok }))}>{on && state === 'copied' ? 'Copied' : `Copy ${c.copy}`}</Button>
                  </div>
                  {on && <p role="status" className="enter pb-2.5 pl-[34px] text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{!picked.ok ? <>Your browser blocked copying. <Link to={`/docs/connect#${idOf(AGENTS.includes(c) ? c.name : 'The address')}`} className="text-foreground underline underline-offset-4">Copy it from the docs</Link></> : c.next}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <Leave agent={leaving} onClose={() => setLeaving(null)} onDone={load} />
    </Shell>
  );
}

/** It has to be allowed again to come back, so this asks first. */
function Leave({ agent, onClose, onDone }: { agent: Agent | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [name, setName] = useState('');
  useEffect(() => { setError(null); if (agent) setName(agent.name); }, [agent]);
  const leave = async () => {
    setBusy(true); setError(null);
    try { await api('DELETE', `account/agents/${agent!.id}`); await onDone(); onClose(); } catch { setError('Couldn’t disconnect it. Try again.'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!agent} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle className="pr-6 leading-snug">Disconnect {name}?</DialogTitle>
        <DialogDescription>It loses access to your projects right away. What it made stays. To come back, it has to sign in again.</DialogDescription>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="destructive" onClick={() => void leave()} disabled={busy}>{busy ? 'Disconnecting…' : 'Disconnect'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
