import { IconAlertTriangleFilled } from '@tabler/icons-react';
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Mark, Wordmark } from '@/lib/logo';
import { useSession } from '@/lib/session';
import { Visitor } from '@/lib/shell';
import { cn } from '@/lib/utils';
import { checkCircuit } from '@/model/checks';
import type { Circuit } from '@/model/types';
import { Boards } from './Boards';
import { Agent } from './landing/Agent';
import { Demo } from './landing/Demo';
import { Dots } from './landing/Dots';
import { Shelf } from './landing/Shelf';
import { Story } from './landing/Story';
import weather from './landing/weather.json';

const HUGE = 'font-heading font-medium tracking-[-0.045em] text-balance';
const Start = () => <Button asChild size="lg" className="h-12 rounded-xl px-6 text-base"><Link to="/signup">Start building</Link></Button>;

const CODE = `float t = air.readTemperature();
float limit = map(analogRead(KNOB),
                  0, 4095, 100, 300) / 10.0;

digitalWrite(LIGHT, t > limit);`;
const INK = { word: 'text-[#6653c9] dark:text-[#b3a6f7]', call: 'text-[#0b6a94] dark:text-[#7cc4e8]', number: 'text-[#9c5410] dark:text-[#e5ac6f]' };
const Sketch = () => (
  <pre className="overflow-x-auto rounded-2xl bg-[#f6f6f6]/90 p-5 font-mono text-[13px] leading-[1.75] dark:bg-[#171717]/90"><code>
    {[...CODE.matchAll(/(?<word>\bfloat\b)|(?<call>\b\w+(?=\())|(?<number>\b\d[\d.]*)|[^]/g)].map((m, i) => {
      const kind = Object.entries(m.groups!).find(([, v]) => v)?.[0] as keyof typeof INK | undefined;
      return kind ? <span key={i} className={INK[kind]}>{m[0]}</span> : m[0];
    })}
  </code></pre>
);

/** What breadboard really says when this circuit's light is wired without its resistor. */
function Caught() {
  const found = useMemo(() => {
    const { parts, wires } = weather as Circuit, touches = (w: Circuit['wires'][number]) => w.from.part === 'r' || w.to.part === 'r';
    return checkCircuit({ parts: parts.filter((p) => p.id !== 'r'), wires: [...wires.filter((w) => !touches(w)), { ...wires.find(touches)!, id: 'straight', from: { part: 'esp', pin: '4' }, to: { part: 'led', pin: 'A' } }] }).find((i) => i.severity === 'error');
  }, []);
  return found && (
    <div className="flex gap-3.5 rounded-2xl bg-[#f6f6f6]/90 p-5 dark:bg-[#171717]/90">
      <IconAlertTriangleFilled className="mt-0.5 size-5 shrink-0 text-[#e5484d]" />
      <div><p className="font-medium">{found.title}</p><p className="mt-1 text-sm text-pretty text-muted-foreground">{found.detail}</p></div>
    </div>
  );
}

/** What breadboard is, for someone without an account. Always at /welcome, for those who have one. */
export default function Landing() {
  const account = useSession().state === 'in';
  useEffect(() => { document.title = 'breadboard: build electronics in your browser first'; }, []);
  return (
    <div className="isolate min-h-dvh overflow-x-clip bg-background text-foreground">
      <Dots className="fixed inset-0 -z-10 size-full opacity-55 dark:opacity-50" />
      <div>
        <div className="pb-10 sm:pb-14">
          <header className="flex h-16 items-center justify-between px-4 sm:h-20 sm:px-8">
            <Link data-clear to="/" aria-label="breadboard home" className="flex items-center gap-2 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Mark className="h-5 w-auto" /><Wordmark className="h-[18px] w-auto" /></Link>
            <nav data-clear aria-label="Main" className="flex items-center gap-1.5"><Button asChild variant="ghost"><Link to="/docs">Docs</Link></Button>{account ? <Button asChild variant="secondary"><Link to="/">Your projects</Link></Button> : <Visitor />}</nav>
          </header>
          <section className="px-5 pt-10 pb-12 text-center sm:px-8 sm:pt-[5svh] sm:pb-10">
            <h1 data-clear className={cn(HUGE, 'enter mx-auto max-w-[18ch] text-[40px] leading-[0.98] sm:text-[clamp(46px,min(5.2vw,9svh),84px)]')}>Build the whole device before you buy a single part</h1>
            <p data-clear className="enter mx-auto mt-7 max-w-xl text-lg text-pretty text-muted-foreground sm:text-xl">Wire real parts, write the code and watch it run. Then design the circuit board and the case around it, all in your browser.</p>
            <div className="enter mt-8"><Start /></div>
          </section>
          <div className="mx-auto max-w-[1240px] px-4 sm:px-8"><Demo /></div>
          <p data-clear className="mx-auto mt-6 w-fit px-6 text-center text-sm text-pretty text-muted-foreground">A weather station. The light comes on when it’s warmer than the knob is set to.</p>
        </div>
      </div>
      <Shelf />
      <main>
        <Story chapters={[
          { title: 'Catch mistakes before they cost you a board', text: 'breadboard checks the wiring as you go, and says what’s wrong in plain words: short circuits, wrong voltages, a missing resistor.', extra: <Caught /> },
          { title: 'Run your code without the hardware', text: 'Write ordinary Arduino code for ESP32, Pico, Uno and Nano boards. Press Run, and the parts in your circuit respond.', extra: <Sketch /> },
          { title: 'Turn the circuit into a real board', text: 'Arrange the parts, route the tracks and look at it in 3D. When it’s ready, download the files a factory needs to make it.' },
          { title: 'Print a case that fits', text: 'The case is made around your board, with openings for its screen, knob and USB port. Download it ready for a 3D printer.' },
        ]} />
        <div>
          <section className="px-5 py-20 sm:px-10 sm:py-[14svh]">
            <div className="mx-auto max-w-[1240px] text-center">
              <h2 data-clear className={cn(HUGE, 'mx-auto w-fit text-[36px] leading-none sm:text-[clamp(42px,min(4.4vw,8svh),68px)]')}>Or ask your AI to build it</h2>
              <p data-clear className="mx-auto mt-5 mb-10 max-w-2xl text-lg text-pretty text-muted-foreground sm:mb-[5svh]">Connect Claude Code, Codex or another agent. It wires, codes and lays out the board in your project while you watch, and you can undo its edits. <Link to="/docs/connect" className="text-foreground underline underline-offset-4 hover:text-muted-foreground">How to connect your agent</Link></p>
              <Agent />
            </div>
          </section>
        </div>
      </main>
      <section className="relative grid place-items-center overflow-hidden px-6 py-32 text-center min-[1000px]:min-h-svh">
        <Boards />
        <div data-clear className="relative">
          <h2 className={cn(HUGE, 'mx-auto max-w-[9ch] text-[42px] leading-[0.98] sm:text-[clamp(50px,5.4vw,84px)]')}>What will you build first?</h2>
          <div className="mt-10"><Start /></div>
        </div>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted-foreground sm:px-10">
        <p data-clear className="max-w-md text-pretty">Always check pins and sizes against your real parts before you power anything up or order a board.</p>
        <nav data-clear aria-label="Footer" className="flex gap-5"><Link to="/docs" className="hover:text-foreground">Docs</Link><Link to="/signin" className="hover:text-foreground">Sign in</Link></nav>
      </footer>
    </div>
  );
}
