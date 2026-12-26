import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/lib/avatar';
import { useSession } from '@/lib/session';
import type { Role } from '@/model/project';
import { api, joinProject } from '@/model/store';
import { Card } from './Authorize';

type Look = { project: string; by: string; role: Role; already?: string };

/** Where an invite link leads, once signed in. */
export function Join() {
  const { token = '' } = useParams(), navigate = useNavigate(), session = useSession();
  const [invite, setInvite] = useState<Look | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = 'Join a project · breadboard';
    let on = true;
    api<Look>('POST', 'invites/look', { token }).then((i) => { if (!on) return; if (i.already) navigate(`/p/${i.already}`, { replace: true }); else setInvite(i); }, (e: Error) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, [token, navigate]);
  const join = async () => {
    setBusy(true); setError(null);
    try { navigate(`/p/${await joinProject(token)}`, { replace: true }); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  if (!invite) return error && <Card><h1 className="font-heading text-xl font-medium tracking-tight">You can’t join with this link</h1><p role="alert" className="mt-2 text-sm text-muted-foreground">{error}</p><Button asChild variant="secondary" className="mt-6"><Link to="/">Go to your projects</Link></Button></Card>;
  return (
    <Card>
      <UserAvatar name={invite.by} className="size-12" />
      <h1 className="mt-5 font-heading text-2xl font-medium tracking-tight text-balance [overflow-wrap:anywhere]">{invite.by} invited you to {invite.project}</h1>
      <p className="mt-2 text-sm text-pretty text-muted-foreground">{invite.role === 'edit' ? 'You can edit its circuits, code and PCBs, and so can agents you connect.' : 'You can look around, run it and download it, but not change it.'}</p>
      {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
      <div className="mt-6 flex flex-col gap-2">
        <Button className="h-10" disabled={busy} onClick={() => void join()}>{busy ? 'Joining…' : 'Join'}</Button>
        <Button asChild variant="ghost" className="h-10"><Link to="/">Not now</Link></Button>
      </div>
      {session.state === 'in' && <p className="mt-5 truncate text-center text-xs text-muted-foreground">Signed in as {session.user.email}</p>}
    </Card>
  );
}
