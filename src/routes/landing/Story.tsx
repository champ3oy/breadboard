import { type ReactNode, useEffect, useRef, useState } from 'react';
import { still } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { Scene } from './scene';

export type Chapter = { title: string; text: string; extra?: ReactNode };

/** One device coming together as you scroll: the scene stays put, and the words go by. */
export function Story({ chapters }: { chapters: Chapter[] }) {
  const section = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState(0), [state, setState] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const last = chapters.length - 1;
  useEffect(() => {
    const el = section.current!, sheet = canvas.current!, calm = still(), pointer = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
    let scene: Scene | undefined, frame = 0, gone = false, seen = false, asked = false, shown: number | undefined;
    const where = () => {
      const r = el.getBoundingClientRect(), p = Math.min(1, Math.max(0, -r.top / (r.height - window.innerHeight))) * last, i = Math.min(last - 1, Math.floor(p)), f = p - i;
      return i + Math.min(1, Math.max(0, (f - 0.18) / 0.64)); // It rests at each stop for a while.
    };
    const size = () => scene?.resize(sheet.clientWidth, sheet.clientHeight);
    const tick = (now: number) => {
      const goal = where();
      shown = shown === undefined || calm ? goal : shown + (goal - shown) * 0.12;
      pointer.x += (aim.x - pointer.x) * 0.06;
      pointer.y += (aim.y - pointer.y) * 0.06;
      scene!.draw(shown, calm ? 0 : now / 1000, pointer);
      frame = requestAnimationFrame(tick);
    };
    const play = () => { cancelAnimationFrame(frame); if (scene && seen) frame = requestAnimationFrame(tick); };
    const load = async () => {
      try {
        const made = await (await import('./scene')).createScene(sheet);
        if (gone) { made.dispose(); return; }
        scene = made;
        size();
        setState('ready');
        play();
      } catch { if (!gone) setState('failed'); } // Without WebGL there's still a picture.
    };
    const watch = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; if (seen && !asked) { asked = true; void load(); } play(); }, { rootMargin: '900px 0px' });
    watch.observe(el);
    const resized = new ResizeObserver(size);
    resized.observe(sheet);
    // On a phone the words are under the scene, so they wait until it has arrived.
    const onScroll = () => setAt(window.innerWidth < 900 && el.getBoundingClientRect().top > window.innerHeight * 0.3 ? -1 : Math.round(where()));
    const onMove = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !calm) { aim.x = e.clientX / window.innerWidth - 0.5; aim.y = e.clientY / window.innerHeight - 0.5; } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onMove);
    onScroll();
    return () => { gone = true; cancelAnimationFrame(frame); watch.disconnect(); resized.disconnect(); window.removeEventListener('scroll', onScroll); window.removeEventListener('pointermove', onMove); scene?.dispose(); };
  }, [last]);
  return (
    <section ref={section} aria-label="How it works" className="relative">
      <div aria-hidden className="sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvas} className={cn('size-full transition-opacity duration-700', state !== 'ready' && 'opacity-0')} />
        {state === 'failed' && <img src="/landing/board.webp" alt="" className="absolute top-[8%] right-[4%] w-[88%] min-[900px]:top-1/4 min-[900px]:w-1/2" />}
      </div>
      <div className="relative -mt-[100svh]">
        {chapters.map(({ title, text, extra }, i) => (
          <div key={title} className={cn('mx-auto flex max-w-[1360px] items-end px-5 pb-[7svh] sm:px-10 min-[900px]:items-center min-[900px]:pb-0', i === last ? 'h-svh' : 'h-[165svh] [&>div]:sticky [&>div]:bottom-[7svh] min-[900px]:items-start min-[900px]:[&>div]:top-0 min-[900px]:[&>div]:bottom-auto min-[900px]:[&>div]:h-svh')}>
            <div className={cn('flex w-full flex-col justify-end transition-[opacity,translate] duration-500 min-[900px]:max-w-[430px] min-[900px]:justify-center', at !== i && 'pointer-events-none translate-y-4 opacity-0')}>
              <div data-clear={at === i || undefined}>
              <h2 className="font-heading text-[30px] leading-[1.05] font-medium tracking-[-0.035em] text-balance sm:text-4xl min-[900px]:text-[44px]">{title}</h2>
              <p className="mt-4 text-pretty text-muted-foreground sm:text-lg min-[900px]:mt-5">{text}</p>
              {extra && <div className="mt-6 min-[900px]:mt-8">{extra}</div>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
