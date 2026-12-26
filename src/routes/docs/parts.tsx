import { IconCheckFilled, IconCopyFilled } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useCopy } from '@/lib/useCopy';
import { cn } from '@/lib/utils';

export const idOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <section id={idOf(name)} className="mt-16 scroll-mt-6"><h2 className="font-heading text-2xl font-medium tracking-tight">{name}</h2>{children}</section>
);
/** A part of any page: its text on the left, and what to copy on the right. */
export const Part = ({ title, code, children }: { title: string; code?: ReactNode; children: ReactNode }) => (
  <Group name={title}>
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4 leading-relaxed text-pretty">{children}</div>
      {code && <div className="flex min-w-0 flex-col gap-4">{code}</div>}
    </div>
  </Group>
);

const COLOURS = { key: 'text-[#0b6a94] dark:text-[#7cc4e8]', string: 'text-[#13744b] dark:text-[#7fcf9f]', literal: 'text-[#9c5410] dark:text-[#e5ac6f]', command: 'text-[#6653c9] dark:text-[#b3a6f7]' };
/** JSON, TOML and shell commands: an address, a key, a string, a flag, a command, then a number or a constant. */
const TOKENS = /(?<url>https?:\/\/[^\s"']+)|(?<key>"(?:[^"\\\n]|\\.)*"(?=\s*:)|^[\w.]+(?= = ))|(?<string>"(?:[^"\\\n]|\\.)*")|(?<flag>(?<=\s)--?[A-Za-z][\w-]*)|(?<command>^(?:claude|codex|gemini|pnpm|cp)\b)|(?<literal>(?<![\w.])-?\d+(?:\.\d+)?\b|\b(?:true|false|null)\b)/gm;
/** Colours code, piece by piece, leaving every character as it was. */
function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let end = 0;
  for (const found of code.matchAll(TOKENS)) {
    const [text] = found, kind = Object.entries(found.groups!).find(([, value]) => value !== undefined)![0];
    out.push(code.slice(end, found.index));
    end = found.index + text.length;
    if (kind === 'url') out.push(text);
    else out.push(<span key={end} className={COLOURS[kind === 'flag' ? 'key' : kind as keyof typeof COLOURS]}>{text}</span>);
  }
  return [...out, code.slice(end)];
}

/** Something to paste elsewhere. What people say to an agent wraps; commands scroll. */
export function Code({ children, label, prompt = false, title }: { children: string; label: string; prompt?: boolean; title: string }) {
  const { state, copy } = useCopy();
  return (
    <div className="relative min-w-0 rounded-xl bg-[#f6f6f6] dark:bg-[#171717]">
      <p className="py-3 pr-12 pl-4 text-[13px] text-muted-foreground">{title}</p>
      <pre tabIndex={prompt ? undefined : 0} aria-label={label} className={cn('max-h-[34rem] overflow-y-auto rounded-b-xl px-4 pb-4', prompt ? 'font-sans text-[15px] leading-relaxed whitespace-pre-wrap' : 'overflow-x-auto font-mono text-[13px]')}>{prompt ? children : highlight(children)}</pre>
      <button type="button" onClick={() => void copy(children)} aria-label={state === 'copied' ? 'Copied' : state === 'failed' ? `Couldn’t copy ${label}` : `Copy ${label}`}
        className="absolute top-2 right-2 grid size-8 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {state === 'copied' ? <IconCheckFilled className="enter-pop size-4" /> : <IconCopyFilled className="size-4" />}
      </button>
      {state === 'failed' && <p role="alert" className="px-4 pb-3 text-xs text-destructive">Your browser blocked copying. Select the text and copy it by hand.</p>}
    </div>
  );
}

export const C = ({ children }: { children: ReactNode }) => <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] [overflow-wrap:anywhere]">{children}</code>;
export const B = ({ children }: { children: ReactNode }) => <strong className="font-medium">{children}</strong>;
export const A = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-medium underline underline-offset-4 hover:text-muted-foreground">{children}</Link>;
export const Steps = ({ children }: { children: ReactNode }) => <ol className="flex list-decimal flex-col gap-2 pl-5 marker:text-muted-foreground">{children}</ol>;
export const Points = ({ children }: { children: ReactNode }) => <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-muted-foreground">{children}</ul>;
