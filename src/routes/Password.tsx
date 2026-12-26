import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, start } from '@/model/store';
import { AuthPage, BOX, FIELD, PasswordField } from './Auth';

const back = <p className="mt-6 text-sm text-muted-foreground"><Link to="/signin" className="font-medium text-foreground hover:underline">Back to sign in</Link></p>;

/** Asks for a link by email, or says how to do without when no email can be sent. */
export function Forgot() {
  const [canEmail, setCanEmail] = useState<boolean>(), [sent, setSent] = useState<string>(), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Forgot password · breadboard'; api<{ email: boolean }>('GET', 'account/forgot').then((a) => setCanEmail(a.email), (e: Error) => setError(e.message)); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setBusy(true); setError(null);
    try { await api('POST', 'account/forgot', { email }); setSent(email); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }
  if (sent) return <AuthPage title="Check your email" intro={<>If there’s an account for <span className="text-foreground [overflow-wrap:anywhere]">{sent}</span>, a link is on its way. It works once, for an hour.</>}>{back}</AuthPage>;
  if (canEmail === false) {
    return (
      <AuthPage title="Forgot your password?" intro="Email isn’t set up here, so no link can be sent. On the computer that runs breadboard, open a terminal in its folder and run this with your own address:">
        <code className="mt-4 block rounded-lg bg-muted px-3 py-2.5 font-mono text-[13px] select-all [overflow-wrap:anywhere]">pnpm reset-password you@example.com</code>
        {back}
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Forgot your password?" intro="We’ll email you a link to set a new one.">
      <form onSubmit={(e) => void submit(e)} className="mt-7 flex flex-col gap-4">
        <label className={FIELD}>Email<Input name="email" type="email" autoComplete="email" required maxLength={200} autoFocus className={BOX} /></label>
        {error && <p role="alert" className="enter text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy || !canEmail} className="mt-1 h-10">{busy ? 'Sending…' : 'Send link'}</Button>
      </form>
      {back}
    </AuthPage>
  );
}

/** Where the emailed link leads. */
export function Reset() {
  const { token = '' } = useParams(), navigate = useNavigate();
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'New password · breadboard'; }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password'));
    setBusy(true); setError(null);
    try {
      await api('POST', 'account/reset', { token, password });
      await start(); // This browser is signed out now too.
      navigate('/signin', { replace: true, state: { note: 'Your password is changed. Sign in with the new one.' } });
    } catch (x) { setError((x as Error).message); setBusy(false); }
  }
  return (
    <AuthPage title="Set a new password" intro="You’ll be signed out everywhere, and your agents will have to sign in again.">
      <form onSubmit={(e) => void submit(e)} className="mt-7 flex flex-col gap-4">
        <PasswordField fresh />
        {error && <p role="alert" className="enter text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy} className="mt-1 h-10">{busy ? 'Saving…' : 'Save password'}</Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground"><Link to="/forgot" className="font-medium text-foreground hover:underline">Ask for a new link</Link></p>
    </AuthPage>
  );
}
