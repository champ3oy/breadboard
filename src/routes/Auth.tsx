import { IconEyeFilled } from '@tabler/icons-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Mark, Wordmark } from '@/lib/logo';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { signIn, signUp } from '@/model/store';
import { Boards } from './Boards';

export const FIELD = 'flex flex-col gap-1.5 text-sm font-medium', BOX = 'h-10 px-3 font-normal';

/** The page around signing in, and what goes with it. */
export const AuthPage = ({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) => (
  <main className="relative flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12 text-foreground">
    <Boards />
    <div className="enter relative w-full max-w-[340px]">
      <div role="img" aria-label="breadboard" className="mb-10 flex items-center gap-2"><Mark className="h-5 w-auto" /><Wordmark className="h-[18px] w-auto" /></div>
      <h1 className="font-heading text-2xl font-medium tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-pretty text-muted-foreground">{intro}</p>
      {children}
    </div>
  </main>
);

/** A password with a way to see it. `fresh` when it's being chosen. */
export function PasswordField({ fresh }: { fresh: boolean }) {
  const [reveal, setReveal] = useState(false);
  return (
    <div className={FIELD}>
      <label htmlFor="password">Password</label>
      <span className="relative">
        <Input id="password" name="password" type={reveal ? 'text' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} required minLength={fresh ? 10 : undefined} maxLength={200} aria-describedby={fresh ? 'password-hint' : undefined} className={cn(BOX, 'pr-10')} />
        <button type="button" aria-label="Show password" aria-pressed={reveal} onClick={() => setReveal(!reveal)} className={cn('absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50', reveal && 'text-foreground')}><IconEyeFilled className="size-4" /></button>
      </span>
      {fresh && <span id="password-hint" className="text-xs font-normal text-muted-foreground">At least 10 characters.</span>}
    </div>
  );
}

export function Auth({ mode }: { mode: 'signin' | 'signup' }) {
  const session = useSession(), location = useLocation();
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const signup = mode === 'signup', state = location.state as { from?: string; note?: string } | null;
  useEffect(() => { document.title = `${signup ? 'Sign up' : 'Sign in'} · breadboard`; setError(null); }, [signup]);
  if (session.state === 'in') return <Navigate to={state?.from?.startsWith('/') ? state.from : '/'} replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget), get = (k: string) => String(form.get(k) ?? '');
    setBusy(true);
    setError(null);
    try {
      if (signup) await signUp({ name: get('name'), email: get('email'), password: get('password') });
      else await signIn({ email: get('email'), password: get('password') });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <AuthPage key={mode} title={signup ? 'Create your account' : 'Welcome back'}
      intro={state?.note ?? (state?.from?.startsWith('/join/') ? 'You’re invited to a project. ' + (signup ? 'Create an account to join it.' : 'Sign in to join it, or create an account.') : signup ? 'Your projects are saved to it, and AIs you choose can work on them.' : 'Sign in to your projects.')}>
        <form onSubmit={(e) => void submit(e)} className="mt-7 flex flex-col gap-4">
          {signup && <label className={FIELD}>Name<Input name="name" autoComplete="name" required maxLength={100} autoFocus className={BOX} /></label>}
          <label className={FIELD}>Email<Input name="email" type="email" autoComplete="email" required maxLength={200} autoFocus={!signup} className={BOX} /></label>
          <PasswordField fresh={signup} />
          {error && <p role="alert" className="enter text-sm text-destructive">{error}</p>}
          {!signup && <Link to="/forgot" className="self-start text-sm text-muted-foreground hover:text-foreground hover:underline">Forgot password?</Link>}
          <Button type="submit" disabled={busy} className="mt-1 h-10">{signup ? (busy ? 'Creating…' : 'Create account') : busy ? 'Signing in…' : 'Sign in'}</Button>
        </form>
        <p className="mt-6 text-sm text-muted-foreground">
          {signup ? 'Already have an account? ' : 'New here? '}
          <Link to={signup ? '/signin' : '/signup'} state={state} className="font-medium text-foreground hover:underline">{signup ? 'Sign in' : 'Create an account'}</Link>
        </p>
    </AuthPage>
  );
}
