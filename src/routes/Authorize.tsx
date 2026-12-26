import { IconCaretLeftRightFilled, IconFolderFilled, IconPlayerPlayFilled, IconShieldCheckFilled } from '@tabler/icons-react';
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Mark } from '@/lib/logo';
import { AgentRobot } from '@/lib/robot';
import { useSession } from '@/lib/session';
import { api } from '@/model/store';

type App = { name: string; local: boolean; returnsTo: string };
export const Card = ({ children }: { children: ReactNode }) => <main className="flex min-h-dvh items-center justify-center bg-sidebar p-4 text-foreground"><div className="enter w-full max-w-[400px] rounded-2xl bg-background p-8">{children}</div></main>;
const Point = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => <li className="flex items-start gap-3"><span className="mt-px text-muted-foreground [&_svg]:size-4.5">{icon}</span><span className="text-pretty">{children}</span></li>;

/** Where an agent sends someone to be let in, as Milkbox asks it. */
export function Authorize() {
  const session = useSession(), { search } = useLocation(), ask = useMemo(() => Object.fromEntries(new URLSearchParams(search)), [search]);
  const [app, setApp] = useState<App | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [done, setDone] = useState<'allowed' | 'refused' | null>(null);
  useEffect(() => { document.title = 'Connect an agent · breadboard'; let on = true; api<App>('POST', 'authorize', { ask }).then((a) => { if (on) setApp(a); }, (e: Error) => { if (on) setError(e.message); }); return () => { on = false; }; }, [ask]);
  const answer = async (allow: boolean, name?: string) => {
    setBusy(true); setError(null);
    try {
      const { redirect } = await api<{ redirect: string }>('POST', 'authorize', { ask, allow, name });
      setDone(allow ? 'allowed' : 'refused'); // An app's own address leaves this page where it is.
      window.location.assign(redirect);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  if (!app) return error && <Card><h1 className="font-heading text-xl font-medium tracking-tight">This can’t be connected</h1><p role="alert" className="mt-2 text-sm text-muted-foreground">{error}</p><Button asChild variant="secondary" className="mt-6"><Link to="/">Go to your projects</Link></Button></Card>;
  if (done) return <Card><AgentRobot name={app.name} className="enter-pop h-14 w-[52px]" /><h1 className="mt-5 font-heading text-xl font-medium tracking-tight">{done === 'allowed' ? `${app.name} is being connected` : 'Nothing was connected'}</h1><p className="mt-2 text-sm text-muted-foreground">You can close this and go back to {app.name}.</p></Card>;
  return (
    <Card>
      <div className="flex items-center gap-3 text-muted-foreground">
        <span className="grid size-12 place-items-center rounded-xl bg-muted"><AgentRobot name={app.name} /></span><IconCaretLeftRightFilled aria-hidden className="size-4" /><span className="grid size-12 place-items-center rounded-xl bg-muted text-foreground"><Mark className="h-5 w-auto" /></span>
      </div>
      <h1 className="mt-6 font-heading text-2xl font-medium tracking-tight [overflow-wrap:anywhere]">Connect {app.name}?</h1>
      {session.state === 'in' && <p className="mt-1 truncate text-sm text-muted-foreground">to breadboard as {session.user.email}</p>}
      <ul className="mt-6 flex flex-col gap-3 text-sm">
        <Point icon={<IconFolderFilled />}>It can read and change whatever you can, in your projects and those shared with you, and delete files</Point>
        <Point icon={<IconPlayerPlayFilled />}>It can run code in the simulator, but not upload to a real board</Point>
        <Point icon={<IconShieldCheckFilled />}>You can disconnect it any time under Connect Agents</Point>
      </ul>
      <form className="mt-6 flex flex-col gap-4" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void answer(true, String(new FormData(e.currentTarget).get('name'))); }}>
        <label className="flex flex-col gap-1.5 text-sm font-medium">Name it<Input name="name" required maxLength={60} defaultValue={app.name} autoComplete="off" className="h-10 px-3 font-normal" /></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-col gap-2"><Button type="submit" disabled={busy} className="h-10">Allow</Button><Button type="button" variant="ghost" disabled={busy} className="h-10" onClick={() => void answer(false)}>Cancel</Button></div>
      </form>
      <p className="mt-5 text-center text-xs text-pretty text-muted-foreground">Only allow this if you just started it yourself. You’ll go back to {app.local ? `an app on this computer (${app.returnsTo})` : app.returnsTo}.</p>
    </Card>
  );
}
