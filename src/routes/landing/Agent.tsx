import { useEffect, useRef, useState } from 'react';
import { COPPER } from '@/editor/copper';
import { PartArt } from '@/editor/PartArt';
import { still } from '@/lib/motion';
import type { Point } from '@/model/geometry';
import { edgeLine, HOLE, mountingHoles, type Pcb, readBoard, silkscreen, trackR, VIA_R } from '@/model/pcb';
import { type Circuit, MM } from '@/model/types';
import made from './weather-pcb.json';
import weather from './weather.json';

const CIRCUIT = weather as Circuit, PCB = made as unknown as Pcb, PARTS = PCB.parts.length, TRACKS = PCB.tracks.length;
const ASK = 'Build me a weather station with a screen, and a light that comes on when it’s too warm. Then make its circuit board.';
const TYPE = 20, PART = 240, TRACK = 150;
/** When the tracks start going on the board, when the parts do, and when it's done, in ms. */
const ROUTE = ASK.length * TYPE + 400, PLACE = ROUTE + TRACKS * TRACK + 400, END = PLACE + PARTS * PART + 300;

const line = (points: Point[]) => `M${points.map((p) => `${p.x} ${p.y}`).join('L')}`;
const spot = ({ a, b }: { a: Point; b: Point }) => `M${a.x} ${a.y}L${b.x + 0.001} ${b.y}`;

const MASK = '#12382a', GAP = '#0b2419', GOLD = '#e2b94f', INK = '#f4f7f2';
const BOARD = readBoard(PCB, CIRCUIT), PRINT = silkscreen(PCB, CIRCUIT).map(line).join('');
/** The weather station's board as it comes from a factory: green, printed in white, with gold pads. Its tracks go on, then its parts. */
function Layout({ parts, tracks }: { parts: number; tracks: number }) {
  const o = PCB.outline, holes = mountingHoles(PCB), here = PCB.tracks.slice(0, tracks), face = line(edgeLine(o));
  const round = (h: Point) => `M${h.x - HOLE.r} ${h.y}a${HOLE.r} ${HOLE.r} 0 1 0 ${HOLE.r * 2} 0a${HOLE.r} ${HOLE.r} 0 1 0 ${-HOLE.r * 2} 0Z`;
  return (
    <svg viewBox={`${o.x - 6} ${o.y - 6} ${o.w + 12} ${o.h + 16}`} role="img" aria-label="The weather station’s circuit board: green, with its tracks drawn and its parts in place" className="mx-auto block max-h-[78svh] w-full select-none">
      <path d={face} transform="translate(0 5)" fill="#081b13" />
      <path d={`${face}Z${holes.map(round).join('')}`} fillRule="evenodd" fill={MASK} />
      {(['bottom', 'top'] as const).map((layer) => (
        <g key={layer} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {here.filter((t) => t.layer === layer).map((t) => (
            <g key={t.id}>
              <path d={line(t.points)} pathLength={1} className="draw" stroke={GAP} strokeWidth={trackR(t) * 2 + 5} />
              <path d={line(t.points)} pathLength={1} className="draw" stroke={COPPER[layer]} strokeWidth={trackR(t) * 2 + 1.4} />
            </g>
          ))}
        </g>
      ))}
      {holes.map((h, i) => <g key={i} fill="none"><circle cx={h.x} cy={h.y} r={HOLE.r + 0.6 * MM} stroke={GOLD} strokeWidth={1.2 * MM} /><circle cx={h.x} cy={h.y} r={HOLE.r + 1.6 * MM} stroke={INK} strokeWidth={1.2} /></g>)}
      {tracks > 0 && PCB.vias.map((v) => <g key={v.id}><circle cx={v.x} cy={v.y} r={VIA_R} fill={GOLD} /><circle cx={v.x} cy={v.y} r={VIA_R / 2} fill="#1d2b22" /></g>)}
      <path d={PRINT} fill="none" stroke={INK} strokeWidth={0.2 * MM} strokeLinecap="round" strokeLinejoin="round" />
      <text x={o.x + o.w - 62} y={o.y + o.h - 16} textAnchor="end" fill={INK} fontSize={11} className="font-mono">WEATHER STATION</text>
      <g strokeLinecap="round">
        {BOARD.pads.map((p) => <g key={p.key}><path d={spot(p)} stroke={GOLD} strokeWidth={p.r * 2} />{p.hole && <path d={spot(p.hole)} stroke="#1d2b22" strokeWidth={p.hole.r * 2} />}</g>)}
      </g>
      {BOARD.parts.slice(0, parts).map((p) => (
        <g key={p.id} className="enter-pop" style={{ animationDuration: '420ms' }}>
          <g transform={`translate(${p.x} ${p.y}) rotate(${p.rot * 90})`}><PartArt type={p.type} options={p.options} /></g>
        </g>
      ))}
    </svg>
  );
}

/** An agent at work: it's asked, and the board is made. Plays once it's scrolled to. */
export function Agent() {
  const ref = useRef<HTMLDivElement>(null), [ms, setMs] = useState(() => (still() ? END : 0));
  useEffect(() => {
    if (still()) return;
    let timer = 0;
    const watch = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return;
      watch.disconnect();
      const begun = performance.now();
      timer = window.setInterval(() => { const at = performance.now() - begun; setMs(Math.min(END, at)); if (at >= END) clearInterval(timer); }, 40);
    }, { threshold: 0.3 });
    watch.observe(ref.current!);
    return () => { watch.disconnect(); clearInterval(timer); };
  }, []);
  const count = (from: number, each: number, most: number) => Math.min(most, Math.max(0, Math.floor((ms - from) / each)));
  return (
    <div ref={ref}>
      <p data-clear className="relative mx-auto max-w-xl rounded-3xl bg-foreground px-6 py-4 text-left text-lg leading-snug text-background">
        <span className="sr-only">{ASK}</span>
        <span aria-hidden className="invisible">{ASK}</span><span aria-hidden className="absolute inset-0 px-6 py-4">{ASK.slice(0, Math.floor(ms / TYPE))}</span>
      </p>
      <div className="mx-auto mt-10 max-w-[960px]"><Layout parts={count(PLACE, PART, PARTS)} tracks={count(ROUTE, TRACK, TRACKS)} /></div>
    </div>
  );
}
