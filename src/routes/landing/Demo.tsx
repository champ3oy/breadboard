import { useEffect, useMemo, useRef, useState } from 'react';
import { PartArt } from '@/editor/PartArt';
import { still } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { colorValue } from '@/model/circuits';
import { findPin, fullBox } from '@/model/geometry';
import { pathOf, routeWires } from '@/model/route';
import type { Circuit, Part } from '@/model/types';
import weather from './weather.json';

const CIRCUIT = weather as Circuit;
const PARTS = CIRCUIT.parts.length, WIRES = CIRCUIT.wires.length;
/** The board first, then what goes around it. */
const ORDER = ['esp', 'oled', 'dht', 'pot', 'led', 'r', 'pull'];

/** What the weather station's screen shows: the same drawing its code makes, in the same 128 × 64 dots. */
let paper: HTMLCanvasElement | undefined;
function screen(t: number): string {
  paper ??= Object.assign(document.createElement('canvas'), { width: 128, height: 64 });
  const g = paper.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, 128, 64);
  g.fillStyle = '#fff';
  g.font = '500 28px "Helvetica Neue", Arial, sans-serif';
  g.fillText(t.toFixed(1), 0, 25);
  g.font = '500 13px "Helvetica Neue", Arial, sans-serif';
  g.fillText('°C', 60, 14);
  g.fillText('48%', 94, 25);
  const past = (i: number) => 22 + 3 * Math.sin(i / 11) + Math.sin(i / 4) + (t - 22) * Math.max(0, (i - 96) / 31); // The last stretch heads for what it is now.
  for (let i = 0; i < 128; i++) g.fillRect(i, Math.round(Math.min(62, Math.max(32, 82 - past(i) * 1.4))), 1, 2);
  const image = g.getImageData(0, 0, 128, 64), d = image.data;
  for (let i = 0; i < d.length; i += 4) { const on = d[i + 3]! > 110; d[i] = 143; d[i + 1] = 211; d[i + 2] = 255; d[i + 3] = on ? 255 : 0; }
  g.putImageData(image, 0, 0);
  return paper.toDataURL();
}

const drawing = () => {
  const routes = routeWires(CIRCUIT, new Map()), boxes = CIRCUIT.parts.map(fullBox), points = [...routes.values()].flatMap((r) => r.points);
  const xs = [...boxes.flatMap((b) => [b.x, b.x + b.w]), ...points.map((p) => p.x)], ys = [...boxes.flatMap((b) => [b.y, b.y + b.h]), ...points.map((p) => p.y)];
  const x = Math.min(...xs) - 12, y = Math.min(...ys) - 12;
  return {
    view: `${x} ${y} ${Math.max(...xs) + 12 - x} ${Math.max(...ys) + 12 - y}`,
    wires: CIRCUIT.wires.map((w) => ({ id: w.id, color: colorValue(w.color), d: pathOf(routes.get(w.id)!.points), ends: [w.from, w.to].map((r) => findPin(CIRCUIT.parts, r)!.at) })),
  };
};

/** The weather station's circuit. Parts pop in and wires draw themselves as they're let in, `late` ms after the last. */
function Wiring({ parts = PARTS, wires = WIRES, late = 0, temperature, knob, running, on, className }: { parts?: number; wires?: number; late?: number; temperature: number; knob: number; running: boolean; on: boolean; className?: string }) {
  const { view, wires: drawn } = useMemo(drawing, []), picture = useMemo(() => screen(temperature), [temperature]);
  const live: Record<string, Record<string, string>> = { pot: { turn: String(knob) }, ...(running && { oled: { screen: picture }, led: { glow: on ? '1' : '0' } }) };
  const wait = (i: number) => ({ animationDelay: `${i * late}ms` });
  return (
    <svg viewBox={view} role="img" aria-label={`An ESP32 wired to a temperature sensor, a screen, a knob and a light.${running ? ` The screen shows ${temperature.toFixed(1)} °C and the light is ${on ? 'on' : 'off'}.` : ''}`} className={cn('mx-auto block w-full overflow-visible select-none', className)}>
      {ORDER.slice(0, parts).map((id, i) => {
        const p = CIRCUIT.parts.find((q) => q.id === id) as Part;
        return (
          <g key={id} className="enter-pop" style={{ ...wait(i), animationDuration: '480ms' }}>
            <g transform={`translate(${p.x} ${p.y}) rotate(${p.rot * 90})`}><PartArt type={p.type} options={{ ...p.options, ...live[id] }} /></g>
          </g>
        );
      })}
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none">
        {drawn.slice(0, wires).map((w, i) => {
          const style = { ...wait(late ? i + PARTS : 0), animationDuration: '700ms' };
          return (
            <g key={w.id}>
              <path d={w.d} pathLength={1} className="draw" style={style} stroke="var(--background)" strokeWidth={6.5} />
              <path d={w.d} pathLength={1} className="draw" style={style} stroke={w.color} strokeWidth={3.6} />
              {w.ends.map((at, j) => <circle key={j} className="enter-pop" style={style} cx={at.x} cy={at.y} r={4.4} fill={w.color} stroke="var(--background)" strokeWidth={1.4} />)}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

const LATE = 85, BUILT = (PARTS + WIRES) * LATE + 700;
/** The circuit wires itself up, then the weather changes and the knob turns, and the light follows. */
export function Demo() {
  const [n, setN] = useState(0), [running, setRunning] = useState(still), box = useRef<HTMLDivElement>(null);
  const temperature = Math.round((22 - 3.4 * Math.cos(n / 16)) * 10) / 10, knob = Math.round(60 + 14 * Math.sin(n / 37)), on = running && temperature > 10 + knob / 5;
  useEffect(() => { const t = setTimeout(() => setRunning(true), still() ? 0 : BUILT); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!running || still()) return;
    let seen = true;
    const watch = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; });
    watch.observe(box.current!);
    const t = setInterval(() => { if (seen) setN((was) => was + 1); }, 120);
    return () => { clearInterval(t); watch.disconnect(); };
  }, [running]);
  return <div ref={box} data-clear><Wiring late={LATE} temperature={temperature} knob={knob} running={running} on={on} className="max-h-[68svh]" /></div>;
}
