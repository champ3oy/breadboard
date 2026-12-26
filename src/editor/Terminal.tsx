import { memo, type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

/** What stands out in compiler output, in the code editor's colours. Tried in this order at each spot. */
const TOKENS: [RegExp, string][] = [
  [/\b(?:fatal )?error(?: during build)?:/i, 'font-medium text-destructive'],
  [/\bwarning:/i, 'font-medium text-amber-700 dark:text-amber-400'],
  [/\bnote:/i, 'font-medium text-sky-700 dark:text-sky-400'],
  [/(?<=^|[\s"'])--?[a-z][\w+-]*/i, 'text-violet-600 dark:text-violet-400'], // -flags
  [/(?:~|\.{1,2})?(?:\/[\w.@+%-]+)+\/?(?::\d+)*/, 'text-sky-700 dark:text-sky-400'], // paths
  [/\b[\w-]+\.(?:ino|cpp|hpp|cc|c|h|o|a|s|elf|bin|csv|json|txt|py)\b(?::\d+)*/i, 'text-sky-700 dark:text-sky-400'], // files
  [/'[^'\s]*'|"[^"\s\\]*"/, 'text-emerald-700 dark:text-emerald-400'],
  [/(?<![\w.:-])\d+(?:\.\d+)*%?(?![\w.])/, 'text-orange-700 dark:text-orange-400'],
];
const ANY = new RegExp(TOKENS.map(([r]) => `(${r.source})`).join('|'), 'gi');

/** One line, coloured. Remembered, because the list grows by the line while a build runs. */
const Line = memo(function Line({ text }: { text: string }) {
  if (/^[\s|]*\^~*\s*$/.test(text)) return <div className="min-h-5 whitespace-pre text-destructive">{text}</div>; // Points at the mistake above.
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(ANY)) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push(<span key={m.index} className={TOKENS[m.slice(1).findIndex((g) => g !== undefined)]![1]}>{m[0]}</span>);
    at = m.index + m[0].length;
  }
  parts.push(text.slice(at));
  return <div className={cn('min-h-5 whitespace-pre', text.startsWith('$ ') && 'font-medium')}>{parts}</div>;
});

/** What a command prints, as it prints it. It keeps to the newest line until you scroll up. */
export function Terminal({ lines, name, running, label = 'Build output' }: { lines: string[]; name: string; running: boolean; label?: string }) {
  const box = useRef<HTMLDivElement>(null), follow = useRef(true);
  useLayoutEffect(() => {
    if (!lines.length) follow.current = true;
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, running]);
  return (
    <div ref={box} role="log" aria-label={label} aria-live="off" tabIndex={0} onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24; }}
      className="min-h-0 flex-1 overflow-auto px-3 pb-3 font-mono text-xs leading-5 outline-none select-text">
      <div className="w-max min-w-full">
        {lines.map((line, i) => <Line key={i} text={line.replace(/\bsketch\.ino\b(?!\.)/g, name)} />)}
        {running && <span aria-hidden className="inline-block h-3.5 w-2 translate-y-0.5 bg-foreground/70 motion-safe:animate-pulse" />}
      </div>
    </div>
  );
}
