import { IconBookFilled, IconLayoutSidebarFilled, IconMoonFilled, IconSparklesFilled, IconSquareRoundedArrowRightFilled, IconSunFilled } from '@tabler/icons-react';
import { type ReactNode, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { signOut } from '@/model/store';
import { UserAvatar } from './avatar';
import { Mark, Wordmark } from './logo';
import { still } from './motion';
import { cn } from '@/lib/utils';
import { useSaveTrouble, useSession } from './session';
import { SlotsContext } from './slots';
import { setThemePref } from './theme';

/** Which theme is on, and a way to the other that fades the whole page. */
function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const toggle = () => {
    const change = () => { setThemePref(dark ? 'light' : 'dark'); setDark(!dark); };
    if (still() || !document.startViewTransition) change(); else document.startViewTransition(() => flushSync(change));
  };
  return { dark, toggle };
}

/** For someone reading the docs without an account, who has no menu to find these in. */
export function Visitor() {
  const { dark, toggle } = useTheme(), label = dark ? 'Use light theme' : 'Use dark theme';
  return (
    <>
      <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={toggle}>{dark ? <IconSunFilled className="enter-pop" /> : <IconMoonFilled className="enter-pop" />}</Button>
      <Button asChild variant="secondary"><Link to="/signin">Sign in</Link></Button>
    </>
  );
}

/** Milkbox's round picture at the top right, and the menu it opens. */
function ProfileMenu({ user }: { user: { name: string; email: string } }) {
  const navigate = useNavigate(), { dark, toggle } = useTheme(), [error, setError] = useState<string | null>(null);
  const name = user.name.trim() || user.email, item = 'gap-2.5 rounded-lg px-2.5 py-2';
  return (
    <DropdownMenu onOpenChange={() => setError(null)}>
      <DropdownMenuTrigger aria-label={`Account: ${name}`} className="mx-0.5 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><UserAvatar name={name} /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5">
        <div className="flex items-center gap-2.5 px-2.5 py-2">
          <UserAvatar name={name} />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{user.email}</span></span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={item} onSelect={() => navigate('/agents')}><IconSparklesFilled /> Connect Agents</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => navigate('/docs')}><IconBookFilled /> Docs</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={toggle}>{dark ? <IconSunFilled /> : <IconMoonFilled />} {dark ? 'Light theme' : 'Dark theme'}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={item} onSelect={(e) => { e.preventDefault(); void signOut().catch((x: Error) => setError(x.message)); }}><IconSquareRoundedArrowRightFilled /> Sign out</DropdownMenuItem>
        {error && <p role="alert" className="px-2.5 py-1.5 text-xs text-destructive">{error}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const Home = ({ className, full }: { className?: string; full?: boolean }) => (
  <Link to="/" aria-label="breadboard home" className={cn('inline-flex items-center gap-[7px] rounded-md px-1 py-1.5 text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50', className)}><Mark className="h-[17px] w-auto" /><Wordmark className={cn('h-4 w-auto', !full && 'max-sm:hidden')} /></Link>
);

/**
 * What stands at the left of the sheet, on the surround: a strip of icons that is always there, and a panel that can be
 * closed. In a narrow window both cover part of the sheet instead, and a button in the header brings them out.
 */
export type Sidebar = { open: boolean; onOpen: (open: boolean) => void; rail: ReactNode; children: ReactNode };

/** Milkbox's shell: a grey surround with one rounded sheet on it, and a three-part header. */
export function Shell({ sidebar, crumb, actions, children }: { sidebar?: Sidebar; crumb?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const [side, setSide] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ side }), [side]);
  const trouble = useSaveTrouble(), session = useSession();
  const label = sidebar?.open ? 'Hide sidebar' : 'Show sidebar';
  return (
    <SlotsContext value={slots}>
    {/* Clipped, not hidden: hidden can still be scrolled, and the code editor would do that to follow its cursor. */}
    <div className="relative flex h-dvh overflow-clip bg-sidebar p-2 text-foreground">
      {sidebar && (
        <>
          <div aria-hidden onClick={() => sidebar.onOpen(false)} className={cn('fixed inset-0 z-30 bg-black/20 transition-opacity duration-300 min-[900px]:hidden', !sidebar.open && 'pointer-events-none opacity-0')} />
          <aside aria-label="Project"
            className={cn('side-panel panel flex shrink-0 flex-col overflow-hidden [--ash:var(--sidebar)] max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:left-0 max-[899px]:z-40 max-[899px]:w-[272px] max-[899px]:p-2', sidebar.open ? 'min-[900px]:w-[264px]' : 'max-[899px]:invisible max-[899px]:-translate-x-full min-[900px]:w-12')}>
            <div inert={!sidebar.open} className={cn('side-panel-body flex h-14 w-[256px] shrink-0 items-center px-2', !sidebar.open && 'min-[900px]:opacity-0')}><Home full /></div>
            <div className="flex min-h-0 flex-1">
              <nav aria-label="Panels" className="relative flex w-10 shrink-0 flex-col items-center gap-1">{sidebar.rail}</nav>
              <div inert={!sidebar.open} className={cn('side-panel-body flex w-[208px] shrink-0 flex-col pl-2', !sidebar.open && 'min-[900px]:-translate-x-4 min-[900px]:opacity-0')}>{sidebar.children}</div>
            </div>
          </aside>
        </>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background">
        <header className="grid h-14 shrink-0 grid-cols-[auto_1fr_auto] items-center gap-4 px-4 sm:grid-cols-[1fr_auto_1fr]">
          <div className="flex items-center gap-1">
            {sidebar && <Button variant="ghost" size="icon" aria-label={label} title={label} aria-expanded={sidebar.open} onClick={() => sidebar.onOpen(!sidebar.open)} className="-ml-1 min-[900px]:hidden"><IconLayoutSidebarFilled /></Button>}
            <Home className={cn('enter-fade', sidebar?.open && 'min-[900px]:hidden')} />
          </div>
          {crumb ? (
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[15px] text-muted-foreground">
              <Link to="/" className="hover:text-foreground max-sm:hidden">Projects</Link><span className="text-muted-foreground/50 max-sm:hidden">/</span>{crumb}
            </nav>
          ) : <div />}
          <div className="flex items-center gap-1.5 justify-self-end">{trouble && <span role="alert" className="enter-fade text-sm text-destructive">{trouble}</span>}{actions}{session.state === 'in' ? <ProfileMenu user={session.user} /> : <Visitor />}</div>
        </header>
        {/* Once the slots exist, so a drawing is fitted to the space left beside its panel. */}
        {side && children}
      </div>
      <div ref={setSide} className="contents" />
    </div>
    </SlotsContext>
  );
}
