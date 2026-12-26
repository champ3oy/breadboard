import { IconChevronRightFilled } from '@tabler/icons-react';
import { Fragment, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { NativeSelect } from '@/components/ui/native-select';
import { Shell } from '@/lib/shell';
import { cn } from '@/lib/utils';
import { CONTENT } from './docs/content';
import { DOCS_PAGES, SECTIONS } from './docs/pages';
import { idOf } from './docs/parts';

/** How to use breadboard, laid out as Milkbox's docs are: a menu beside one page of text. Open to anyone. */
export default function Docs() {
  const { page = '' } = useParams(), { hash, key } = useLocation(), navigate = useNavigate(), sheet = useRef<HTMLDivElement>(null);
  const at = DOCS_PAGES.findIndex((p) => p.slug === page), current = DOCS_PAGES[at], next = DOCS_PAGES[at + 1];
  // The sheet scrolls, not the window, so neither a new page nor a #part moves it by itself.
  useEffect(() => {
    const part = hash && document.getElementById(hash.slice(1));
    if (part) part.scrollIntoView(); else sheet.current?.scrollTo(0, 0);
  }, [page, hash, key]);
  useEffect(() => { if (current) document.title = `${current.name} · breadboard docs`; }, [current]);
  if (!current) return <Navigate to="/docs" replace />;
  const Content = CONTENT[current.slug];
  return (
    <Shell crumb={<span className="text-foreground">Docs</span>}>
      <div ref={sheet} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] px-5 pt-6 pb-28 sm:px-8 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-12 md:pt-14 lg:gap-20">
          <nav aria-label="Docs" className="sticky top-14 hidden max-h-[calc(100dvh-9rem)] flex-col gap-2.5 self-start overflow-y-auto text-[15px] md:flex">
            {DOCS_PAGES.map(({ path, name, slug }) => (
              <Fragment key={path}>
                <Link to={path} aria-current={slug === page ? 'page' : undefined} className={cn('w-fit hover:text-foreground', slug === page ? 'font-medium' : 'text-muted-foreground')}>{name}</Link>
                {slug === page && <div className="enter mb-1 ml-3 flex flex-col gap-1.5 text-[13px] leading-snug text-muted-foreground">{SECTIONS[slug].map((part) => <Link key={part} to={`#${idOf(part)}`} className="w-fit hover:text-foreground">{part}</Link>)}</div>}
              </Fragment>
            ))}
          </nav>
          <div className="mb-8 md:hidden"><NativeSelect aria-label="Docs page" value={current.path} onChange={(e) => void navigate(e.target.value)}>
            {DOCS_PAGES.map(({ path, name }) => <option key={path} value={path}>{name}</option>)}
          </NativeSelect></div>
          <article key={page} className="enter min-w-0">
            <h1 className="font-heading text-4xl leading-tight font-medium tracking-tight sm:text-5xl">{current.name}</h1>
            <p className="mt-4 text-lg text-pretty text-muted-foreground">{current.intro}</p>
            <Content />
            {next && <Link to={next.path} className="group mt-20 flex w-fit items-center gap-2 font-medium"><span className="text-muted-foreground">Next</span>{next.name}<IconChevronRightFilled className="size-4 transition-transform group-hover:translate-x-0.5" /></Link>}
          </article>
        </div>
      </div>
    </Shell>
  );
}
