import { IconLinkFilled, IconXFilled } from '@tabler/icons-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { UserAvatar } from '@/lib/avatar';
import { useSession } from '@/lib/session';
import { useCopy } from '@/lib/useCopy';
import type { Project, Role } from '@/model/project';
import { api, leaveProject } from '@/model/store';
import { HERE } from '@/lib/utils';

type Person = { id: string; name: string; email?: string };
type People = { owner: Person; members: (Person & { role: Role })[]; invites: { id: string; role: Role; email: string | null; expiresAt: number }[]; /** Whether invites can be emailed. */ email: boolean };
const CAN: Record<Role, string> = { edit: 'Can edit', view: 'Can view' };
/** Opened by an address that means "this computer" on every computer. */
const daysLeft = (until: number) => { const n = Math.max(1, Math.ceil((until - Date.now()) / 86_400_000)); return `${n} ${n === 1 ? 'day' : 'days'} left`; };

/** Who's on a project. Its owner invites people and decides what they may do; the others can leave. */
export function Share({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="secondary" size="sm" className="h-8">{project.shared ? 'People' : 'Share'}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-[440px]"><Inside project={project} /></DialogContent>
    </Dialog>
  );
}

function Inside({ project }: { project: Project }) {
  const session = useSession(), me = session.state === 'in' ? session.user.id : '', mine = !project.shared, path = `projects/${project.id}`;
  const { state, copy } = useCopy();
  const [people, setPeople] = useState<People | null>(null), [error, setError] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('edit'), [link, setLink] = useState<string | null>(null), [busy, setBusy] = useState(false), [leaving, setLeaving] = useState(false);
  const load = useCallback(async () => { try { setPeople(await api<People>('GET', `${path}/people`)); } catch (e) { setError((e as Error).message); } }, [path]);
  // People join from their own browsers, so look again while this is open.
  useEffect(() => { void load(); const every = setInterval(() => { if (!document.hidden) void load(); }, 4000); return () => clearInterval(every); }, [load]);
  /** Does something, then shows how things are now. */
  const act = async (run: () => Promise<unknown>) => { setBusy(true); setError(null); setNote(null); try { await run(); } catch (e) { setError((e as Error).message); } await load(); setBusy(false); };
  const makeLink = () => act(async () => { const made = await api<{ link: string }>('POST', `${path}/invites`, { role }); setLink(made.link); await copy(made.link); });
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, email = String(new FormData(form).get('email')).trim();
    void act(async () => { const { sent } = await api<{ sent: string }>('POST', `${path}/invites`, { role, email }); form.reset(); setNote(`Sent to ${sent}.`); });
  };
  if (leaving) return <LeaveProject project={project} onClose={() => setLeaving(false)} />;
  const row = 'enter flex min-h-9 items-center gap-3', x = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4';
  const who = (p: Person) => <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.name}{p.id === me && ' (you)'}</span>{p.email && <span className="block truncate text-xs text-muted-foreground">{p.email}</span>}</span>;
  return (
    <>
      <DialogTitle className="truncate pr-8 leading-snug">{mine ? 'Share' : 'People on'} {project.name}</DialogTitle>
      <DialogDescription className="sr-only">Who is on this project, and what they can do.</DialogDescription>
      {people && (
        <ul aria-label="People" className="-mr-2 flex max-h-[40dvh] flex-col gap-2 overflow-y-auto pr-2">
          <li className={row}><UserAvatar name={people.owner.name} />{who(people.owner)}<span className="text-sm text-muted-foreground">Owner</span></li>
          {people.members.map((m) => (
            <li key={m.id} className={row}>
              <UserAvatar name={m.name} />{who(m)}
              {mine ? <>
                <span className="w-[112px] shrink-0"><NativeSelect aria-label={`What ${m.name} can do`} value={m.role} disabled={busy} onChange={(e) => void act(() => api('PATCH', `${path}/people/${m.id}`, { role: e.target.value }))}><option value="edit">{CAN.edit}</option><option value="view">{CAN.view}</option></NativeSelect></span>
                <button type="button" aria-label={`Remove ${m.name}`} title="Remove. Open invites stop working too." disabled={busy} className={x} onClick={() => void act(async () => { await api('DELETE', `${path}/people/${m.id}`); setLink(null); })}><IconXFilled /></button>
              </> : <span className="text-sm text-muted-foreground">{CAN[m.role]}</span>}
            </li>
          ))}
          {people.invites.map((i) => (
            <li key={i.id} className={row}>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><IconLinkFilled className="size-4" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm">{i.email ?? 'Invite link'}</span><span className="block text-xs text-muted-foreground">{CAN[i.role]}, {daysLeft(i.expiresAt)}</span></span>
              <button type="button" aria-label={`Turn off the invite ${i.email ? `for ${i.email}` : 'link'}`} title="Turn off" disabled={busy} className={x} onClick={() => void act(async () => { await api('DELETE', `${path}/invites/${i.id}`); setLink(null); })}><IconXFilled /></button>
            </li>
          ))}
        </ul>
      )}
      {mine && people && (
        <div className="flex flex-col gap-3 rounded-xl bg-muted p-3">
          <div className="flex items-center gap-2">
            <span className="flex-1 pl-1 text-sm font-medium">Invite people</span>
            <span className="w-[112px]"><NativeSelect aria-label="What they can do" className="bg-background" value={role} onChange={(e) => { setRole(e.target.value as Role); setLink(null); }}><option value="edit">{CAN.edit}</option><option value="view">{CAN.view}</option></NativeSelect></span>
            <Button size="sm" className="h-8" disabled={busy} onClick={() => void (link ? copy(link) : makeLink())}>{link && state === 'copied' ? 'Copied' : 'Copy link'}</Button>
          </div>
          {link && <Input aria-label="Invite link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="enter bg-background font-mono text-xs" />}
          {people.email && <form onSubmit={send} className="flex gap-2"><Input name="email" type="email" required maxLength={200} aria-label="Email address" placeholder="or email it to someone" className="bg-background" /><Button type="submit" size="sm" variant="secondary" className="h-8 bg-background" disabled={busy}>Send</Button></form>}
          <p className="px-1 text-xs text-pretty text-muted-foreground">{HERE ? <>Links work for 7 days, but only on this computer for now. <Link to="/docs/people" className="text-foreground underline underline-offset-4">Why?</Link></> : 'Links work for 7 days, for anyone who has them.'}</p>
        </div>
      )}
      {note && <p role="status" className="enter text-sm text-muted-foreground">{note}</p>}
      {error && <p role="alert" className="enter text-sm text-destructive">{error}</p>}
      {!mine && <DialogFooter><Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setLeaving(true)}>Leave project</Button></DialogFooter>}
    </>
  );
}

/** Asks first, as only the owner can bring them back. Goes inside a dialog. */
export function LeaveProject({ project, onClose }: { project: Project; onClose: () => void }) {
  const navigate = useNavigate(), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const leave = async () => { setBusy(true); setError(null); try { await leaveProject(project.id); onClose(); navigate('/'); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return (
    <>
      <DialogTitle className="pr-8 leading-snug">Leave {project.name}?</DialogTitle>
      <DialogDescription>It goes from your projects, and what you made in it stays. To come back, you’d need a new invite{project.shared && ` from ${project.shared.by}`}.</DialogDescription>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="destructive" disabled={busy} onClick={() => void leave()}>Leave</Button></DialogFooter>
    </>
  );
}
