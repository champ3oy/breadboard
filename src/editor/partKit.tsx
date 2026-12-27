import type { ReactNode } from 'react';

/** What parts are drawn from. Everything is in mm, seen from above, with flat colours only: the same drawings are laid on the 3D parts. */
export const GOLD = '#d9b45b', STEEL = '#c3c7cd', PALE = '#dde0e5', SHADE = '#8f949c', BODY = '#1a1b1f', EDGE = '#34363c', INK = '#f4f4f5', MARK = '#a2a5ad';
type At = { x: number; y: number };
type Box = At & { w: number; h: number };
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

export const T = ({ x, y, s = 1, c = INK, b, a = 'middle', turn, children }: At & { s?: number; c?: string; b?: boolean; a?: 'start' | 'middle' | 'end'; turn?: number; children: ReactNode }) => (
  <text x={x} y={y} fill={c} fontSize={s} fontWeight={b ? 700 : 500} textAnchor={a} dominantBaseline="central" transform={turn ? `rotate(${turn} ${x} ${y})` : undefined}>{children}</text>
);
/** A board: its edge, a lighter rim, and holes for screws. */
export function Board({ x, y, w, h, c, r = 0.8, holes = [], hole = 1.5, children }: Box & { c: string; r?: number; holes?: [number, number][]; hole?: number; children?: ReactNode }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={r} fill={c} />
      <rect x={x + 0.25} y={y + 0.25} width={w - 0.5} height={h - 0.5} rx={Math.max(0, r - 0.2)} fill="none" stroke="#fff" strokeOpacity={0.14} strokeWidth={0.22} />
      {holes.map(([a, b]) => <Hole key={`${a} ${b}`} x={x + a} y={y + b} r={hole} />)}
      {children}
    </g>
  );
}
export const Hole = ({ x, y, r = 1.5 }: At & { r?: number }) => <circle cx={x} cy={y} r={r + 0.2} fill="var(--background)" stroke={GOLD} strokeWidth={0.45} />;
/** Copper under the paint. */
export const Trace = ({ d, w = 0.35 }: { d: string; w?: number }) => <path d={d} fill="none" stroke="#fff" strokeOpacity={0.13} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />;
export const Vias = ({ at }: { at: [number, number][] }) => <>{at.map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={0.28} fill="#00000055" stroke={GOLD} strokeOpacity={0.75} strokeWidth={0.16} />)}</>;

/** A metal lid, pressed from one sheet. */
export function Can({ x, y, w, h, title, sub, small }: Box & { title?: string; sub?: string; small?: string[] }) {
  const s = Math.min(w / Math.max(4, (title?.length ?? 4) * 0.72), h * 0.16);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={0.6} fill={SHADE} />
      <rect x={x + 0.2} y={y + 0.2} width={w - 0.4} height={h - 0.4} rx={0.5} fill={STEEL} />
      <path d={`M${x + 0.5} ${y + h - 0.6}V${y + 0.9}Q${x + 0.5} ${y + 0.5} ${x + 0.9} ${y + 0.5}H${x + w - 0.6}`} fill="none" stroke="#fff" strokeOpacity={0.75} strokeWidth={0.3} />
      <rect x={x + 0.9} y={y + 0.9} width={w - 1.8} height={h - 1.8} rx={0.3} fill={PALE} />
      {title && <T x={x + w / 2} y={y + h * (sub || small ? 0.3 : 0.5)} s={s} c="#4b4e56" b>{title}</T>}
      {sub && <T x={x + w / 2} y={y + h * 0.3 + s * 1.15} s={s * 0.62} c="#6a6d75">{sub}</T>}
      {small?.map((t, i) => <T key={t} x={x + w / 2} y={y + h * 0.68 + i * 1.35} s={0.95} c="#7a7d85">{t}</T>)}
      <circle cx={x + 1.8} cy={y + h - 1.8} r={0.4} fill={SHADE} />
    </g>
  );
}
/** A radio's aerial, etched on the board. */
export const Aerial = ({ x, y, w, h }: Box) => {
  const n = 3, s = w / (n * 2 + 1);
  return <path d={`M${x} ${y + h}V${y}${times(n, () => `h${s}v${h * 0.62}h${s}v${-h * 0.62}`).join('')}h${s}`} fill="none" stroke={GOLD} strokeWidth={0.55} strokeLinejoin="round" />;
};
/** Half holes along a module's edges, soldered to the board under it. */
export const Notches = ({ x, y, n, step, down = true }: At & { n: number; step: number; down?: boolean }) => <>{times(n, (i) => <rect key={i} x={down ? x - 0.55 : x + i * step - 0.4} y={down ? y + i * step - 0.4 : y - 0.55} width={down ? 1.1 : 0.8} height={down ? 0.8 : 1.1} rx={0.15} fill={GOLD} />)}</>;

const Face = ({ x, y, w, h, label, c = BODY, s }: Box & { label?: string; c?: string; s?: number }) => {
  const tall = h > w * 1.25, long = tall ? h : w, short = tall ? w : h;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={0.25} fill={c} />
      <path d={`M${x + 0.2} ${y + h - 0.2}V${y + 0.2}H${x + w - 0.2}`} fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.2} />
      <circle cx={x + Math.min(0.75, w * 0.2)} cy={y + Math.min(0.75, h * 0.2)} r={Math.min(0.32, w * 0.09)} fill="#4a4d55" />
      {label && <T x={x + w / 2} y={y + h / 2} s={s ?? Math.min(short * 0.34, long / label.length * 1.35, 2)} c={MARK} turn={tall ? -90 : undefined}>{label}</T>}
    </g>
  );
};
/** A chip with legs on two sides. */
export function Soic({ x, y, w, h, n, label, sides = 'lr', leg = 0.75, c }: Box & { n: number; label?: string; sides?: 'lr' | 'tb'; leg?: number; c?: string }) {
  const lr = sides === 'lr', step = (lr ? h : w) / n, wide = Math.min(0.55, step * 0.5);
  return (
    <g>
      {times(n, (i) => (lr
        ? <path key={i} d={`M${x - leg} ${y + step * (i + 0.5)}H${x + w + leg}`} stroke={STEEL} strokeWidth={wide} />
        : <path key={i} d={`M${x + step * (i + 0.5)} ${y - leg}V${y + h + leg}`} stroke={STEEL} strokeWidth={wide} />))}
      <Face x={x} y={y} w={w} h={h} label={label} c={c} />
    </g>
  );
}
/** A chip with contacts on all four sides. */
export function Qfn({ x, y, w, h = w, n = 8, label, leg = 0.3 }: Omit<Box, 'h'> & { h?: number; n?: number; label?: string; leg?: number }) {
  const a = w / (n + 1), b = h / (n + 1), t = Math.min(a, b) * 0.5;
  return (
    <g>
      {times(n, (i) => <path key={i} d={`M${x + a * (i + 1)} ${y - leg}V${y + h + leg}M${x - leg} ${y + b * (i + 1)}H${x + w + leg}`} stroke={STEEL} strokeWidth={t} />)}
      <Face x={x} y={y} w={w} h={h} label={label} />
    </g>
  );
}
/** Three legs and a wide tab. */
export const Sot = ({ x, y, label, s = 1, down = true }: At & { label?: string; s?: number; down?: boolean }) => (
  <g transform={`translate(${x} ${y}) scale(${s} ${down ? s : -s})`}>
    <rect x={1.7} y={-1.6} width={3.1} height={2} rx={0.2} fill={STEEL} />
    {[1, 3.25, 5.5].map((q) => <rect key={q} x={q - 0.35} y={3} width={0.7} height={2} rx={0.15} fill={STEEL} />)}
    <rect width={6.5} height={3.5} rx={0.25} fill={BODY} /><path d="M.2 3.3V.2H6.3" fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.2} />
    {label && <g transform={down ? undefined : 'translate(0 3.5) scale(1 -1)'}><T x={3.25} y={1.8} s={1.05} c={MARK}>{label}</T></g>}
  </g>
);
/** The tiny ones: a resistor, a capacitor, a diode, a light or a transistor, 1.6 mm long unless it's told otherwise. */
export function Smd({ x, y, k = 'r', up, s = 1, c, label }: At & { k?: 'r' | 'c' | 'd' | 'led' | 't'; up?: boolean; s?: number; c?: string; label?: string }) {
  const inside = k === 't'
    ? <><path d="M.35 1.9V-.4M1.45 1.9V-.4" transform="translate(0 .4)" stroke={STEEL} strokeWidth={0.4} /><path d="M.9 -.5V.6" stroke={STEEL} strokeWidth={0.4} /><rect x={0} y={0} width={1.8} height={1.4} rx={0.12} fill={BODY} /></>
    : k === 'd' ? <><rect x={-0.35} y={0.25} width={3.1} height={0.7} fill={STEEL} /><rect width={2.4} height={1.2} rx={0.12} fill={BODY} /><rect x={0.25} width={0.35} height={1.2} fill={MARK} /></>
      : <><rect width={1.7} height={0.85} rx={0.08} fill={PALE} /><rect x={0.35} width={1} height={0.85} fill={c ?? (k === 'r' ? '#202126' : k === 'c' ? '#b48a5c' : '#f3efdc')} />{k === 'led' && <circle cx={0.85} cy={0.42} r={0.28} fill={c ? '#fff' : '#e8c23a'} fillOpacity={0.7} />}{label && <T x={0.85} y={0.45} s={0.42}>{label}</T>}</>;
  return <g transform={`translate(${x} ${y})${up ? ' rotate(90)' : ''} scale(${s})`}>{inside}</g>;
}
/** A row of small ones. */
export const Row = ({ x, y, n, step = 1.4, k, up, down }: At & { n: number; step?: number; k?: 'r' | 'c' | 'd' | 'led' | 't'; up?: boolean; down?: boolean }) => <>{times(n, (i) => <Smd key={i} x={x + (down ? 0 : i * step)} y={y + (down ? i * step : 0)} k={k} up={up} />)}</>;
export const Tantalum = ({ x, y, up, label = '106C' }: At & { up?: boolean; label?: string }) => (
  <g transform={`translate(${x} ${y})${up ? ' rotate(90)' : ''}`}><rect x={-0.3} y={0.5} width={4.1} height={1.1} fill={PALE} /><rect width={3.5} height={2.1} rx={0.2} fill="#e0a02e" /><rect x={0.3} width={0.55} height={2.1} fill="#7b4a17" /><T x={2.15} y={1.1} s={0.8} c="#5c3a10">{label}</T></g>
);
export function Tact({ x, y, w = 4, h = w, c = BODY }: At & { w?: number; h?: number; c?: string }) {
  const r = Math.min(w, h), mx = x + w / 2, my = y + h / 2;
  return (
    <g>
      {[-1, 1].flatMap((a) => [-1, 1].map((b) => <rect key={`${a}${b}`} x={mx + a * (w / 2 + 0.15) - 0.35} y={my + b * h * 0.28 - 0.3} width={0.7} height={0.6} fill={PALE} />))}
      <rect x={x} y={y} width={w} height={h} rx={0.35} fill={SHADE} /><rect x={x + 0.18} y={y + 0.18} width={w - 0.36} height={h - 0.36} rx={0.25} fill={STEEL} />
      {[-1, 1].flatMap((a) => [-1, 1].map((b) => <circle key={`${a} ${b}`} cx={mx + a * (w / 2 - r * 0.13)} cy={my + b * (h / 2 - r * 0.13)} r={r * 0.055} fill={SHADE} />))}
      <circle cx={mx} cy={my} r={r * 0.31} fill="#0d0e10" /><circle cx={mx} cy={my} r={r * 0.25} fill={c} /><path d={`M${mx - r * 0.15} ${my - r * 0.06}A${r * 0.17} ${r * 0.17} 0 0 1 ${mx + r * 0.02} ${my - r * 0.17}`} stroke="#fff" strokeOpacity={0.35} strokeWidth={r * 0.04} fill="none" strokeLinecap="round" />
    </g>
  );
}
/** A USB socket's shell. `face` is the way the cable comes from. */
export function Usb({ x, y, w, h, face = 'up', c }: Box & { face?: 'up' | 'down' | 'left' | 'right'; c?: boolean }) {
  const turn = { up: 0, right: 90, down: 180, left: 270 }[face], side = turn % 180, W = side ? h : w, H = side ? w : h;
  return (
    <g transform={`translate(${x + w / 2} ${y + h / 2}) rotate(${turn}) translate(${-W / 2} ${-H / 2})`}>
      <rect x={-0.55} y={H * 0.32} width={W + 1.1} height={H * 0.16} rx={0.2} fill={SHADE} /><rect x={-0.55} y={H * 0.76} width={W + 1.1} height={H * 0.16} rx={0.2} fill={SHADE} />
      <rect width={W} height={H} rx={c ? 0.9 : 0.5} fill={SHADE} /><rect x={0.18} y={0.18} width={W - 0.36} height={H - 0.36} rx={c ? 0.75 : 0.4} fill={STEEL} />
      <path d={`M.2 0H${W - 0.2}V.75H.2Z`} fill="#f1f2f4" /><rect x={W * 0.1} y={1.2} width={W * 0.8} height={H * 0.3} rx={0.3} fill={PALE} />
      {[0.26, 0.74].map((q) => <path key={q} d={`M${W * q - W * 0.07} ${H * 0.55}h${W * 0.14}v${H * 0.2}h${-W * 0.14}`} fill="none" stroke={SHADE} strokeWidth={0.28} />)}
      <path d={`M${W / 2} ${H * 0.52}V${H}`} stroke={SHADE} strokeWidth={0.2} />
    </g>
  );
}
export const Crystal = ({ x, y, w = 4.6, h = 2, label }: At & { w?: number; h?: number; label?: string }) => <g><rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) / 2} fill={SHADE} /><rect x={x + 0.25} y={y + 0.25} width={w - 0.5} height={h - 0.5} rx={Math.min(w, h) / 2 - 0.25} fill={PALE} />{label && <T x={x + w / 2} y={y + h / 2} s={0.75} c="#6a6d75">{label}</T>}</g>;
/** An electrolytic capacitor on end: the dark side is minus. */
export const Elco = ({ x, y, r, label }: At & { r: number; label?: string }) => (
  <g><rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={r * 0.3} fill="#17181b" /><circle cx={x} cy={y} r={r * 0.95} fill={SHADE} /><circle cx={x} cy={y} r={r * 0.86} fill={PALE} /><path d={`M${x - r * 0.62} ${y - r * 0.6}A${r * 0.86} ${r * 0.86} 0 0 0 ${x - r * 0.62} ${y + r * 0.6}Z`} fill="#2b2d33" />{label && <T x={x + r * 0.15} y={y} s={r * 0.42} c="#4b4e56">{label}</T>}</g>
);
/** A blue trimmer with a brass screw. */
export const Trimmer = ({ x, y, w = 6.5, h = w, long }: At & { w?: number; h?: number; long?: boolean }) => {
  const r = long ? Math.min(w, h) * 0.24 : Math.min(w, h) * 0.32, cx = long ? x + r + 0.6 : x + w / 2, cy = y + h / 2;
  return <g><rect x={x} y={y} width={w} height={h} rx={0.35} fill="#1f56b3" /><path d={`M${x + 0.2} ${y + h - 0.2}V${y + 0.2}H${x + w - 0.2}`} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.2} /><circle cx={cx} cy={cy} r={r} fill="#9a7a2e" /><circle cx={cx} cy={cy} r={r * 0.86} fill={GOLD} /><path d={`M${cx - r * 0.55} ${cy - r * 0.55}L${cx + r * 0.55} ${cy + r * 0.55}`} stroke="#6d5418" strokeWidth={r * 0.28} />{long && <T x={x + w * 0.66} y={cy} s={h * 0.32}>W103</T>}</g>;
};
/** Screw terminals in a row. `mouth` is the side the wires go in. */
export function Terminals({ x, y, w, h, n, c = '#2460b4', mouth = 'right' }: Box & { n: number; c?: string; mouth?: 'left' | 'right' | 'up' | 'down' }) {
  const down = mouth === 'left' || mouth === 'right', step = (down ? h : w) / n, r = Math.min(step * 0.34, (down ? w : h) * 0.27);
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={0.3} fill={c} /><path d={`M${x + 0.2} ${y + h - 0.2}V${y + 0.2}H${x + w - 0.2}`} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={0.25} />
      {times(n, (i) => {
        const cx = down ? x + w * (mouth === 'right' ? 0.42 : 0.58) : x + step * (i + 0.5), cy = down ? y + step * (i + 0.5) : y + h * (mouth === 'down' ? 0.42 : 0.58);
        const slot = mouth === 'right' ? [x + w - 1.1, cy - step * 0.3, 1.1, step * 0.6] : mouth === 'left' ? [x, cy - step * 0.3, 1.1, step * 0.6] : mouth === 'down' ? [cx - step * 0.3, y + h - 1.1, step * 0.6, 1.1] : [cx - step * 0.3, y, step * 0.6, 1.1];
        return <g key={i}>{i > 0 && <path d={down ? `M${x} ${y + step * i}H${x + w}` : `M${x + step * i} ${y}V${y + h}`} stroke="#000" strokeOpacity={0.25} strokeWidth={0.25} />}<rect x={slot[0]} y={slot[1]} width={slot[2]} height={slot[3]} fill="#0d0e10" fillOpacity={0.75} /><circle cx={cx} cy={cy} r={r * 1.18} fill="#000" fillOpacity={0.35} /><circle cx={cx} cy={cy} r={r} fill={STEEL} /><path d={`M${cx - r * 0.7} ${cy + r * 0.35}L${cx + r * 0.7} ${cy - r * 0.35}`} stroke="#5a5d65" strokeWidth={r * 0.3} /></g>;
      })}
    </g>
  );
}
/** A coil under a square cover. */
export const Coil = ({ x, y, w, h = w, label }: At & { w: number; h?: number; label?: string }) => <g><rect x={x - 0.4} y={y + h * 0.3} width={w + 0.8} height={h * 0.4} fill={PALE} /><rect x={x} y={y} width={w} height={h} rx={0.9} fill="#2b2d32" /><circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) * 0.4} fill="#3b3e45" /><circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) * 0.4} fill="none" stroke="#54575f" strokeWidth={0.25} />{label && <T x={x + w / 2} y={y + h / 2} s={w * 0.28}>{label}</T>}</g>;
/** The black strip that pins stand in. */
export const Strip = ({ x, y, w, h }: Box) => <g><rect x={x} y={y} width={w} height={h} rx={0.25} fill="#141518" /><path d={`M${x + 0.2} ${y + 0.2}H${x + w - 0.2}`} stroke="#fff" strokeOpacity={0.18} strokeWidth={0.2} /></g>;
/** One light with its own chip in it. */
export const Pixel = ({ x, y, w = 5 }: At & { w?: number }) => <g>{[0.18, 0.62].flatMap((q) => [-0.3, w - 0.5].map((d) => <rect key={`${q}${d}`} x={x + d} y={y + w * q} width={0.8} height={w * 0.2} fill={STEEL} />))}<rect x={x} y={y} width={w} height={w} rx={0.35} fill="#f2f1ec" /><circle cx={x + w / 2} cy={y + w / 2} r={w * 0.41} fill="#d9d6c8" /><circle cx={x + w / 2} cy={y + w / 2} r={w * 0.36} fill="#ebe6cd" /><rect x={x + w * 0.4} y={y + w * 0.3} width={w * 0.22} height={w * 0.3} fill="#4a4c53" /><path d={`M${x + w * 0.3} ${y + w * 0.68}H${x + w * 0.7}`} stroke={GOLD} strokeWidth={w * 0.05} /><path d={`M${x + w} ${y + w * 0.78}V${y + w}H${x + w * 0.78}Z`} fill="#bdbab0" /></g>;
/** Colour along a wire, with a lighter line where the light falls. */
export const Lead = ({ d, c, w = 1 }: { d: string; c: string; w?: number }) => <><path d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" /><path d={d} fill="none" stroke="#fff" strokeOpacity={0.28} strokeWidth={w * 0.25} strokeLinecap="round" /></>;
