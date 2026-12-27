import { memo, type ReactNode, useMemo } from 'react';
import { type Simulation, useLook } from '@/lib/simulator';
import { defOf } from '@/model/catalog';
import { localBox } from '@/model/geometry';
import { MM, type Part, PITCH, type Pin } from '@/model/types';
import { chipFace, FACES } from './partFaces';
import { Board, BODY as CHIP, EDGE, GOLD, INK, Lead, PALE, SHADE, STEEL as SILVER, T, Tact, Trimmer } from './partKit';

const LED_COLORS: Record<string, string> = { red: '#e5484d', yellow: '#f0b429', green: '#30a46c', blue: '#3e8ef7', white: '#e9ecf1' };
const BANDS = ['#1d1e22', '#7a4a24', '#d13b3b', '#ee7d27', '#e9c22e', '#3f9a56', '#3a6fd0', '#8453b8', '#8b8d92', '#f5f5f5'];

/** Pin labels, printed on the board beside each hole. */
type Body = { x: number; y: number; w: number; h: number };
function Labels({ pins, color = INK, size = 8, body: b, past }: { pins: Pin[]; color?: string; size?: number; body?: Body; past?: (p: Pin) => number }) {
  return pins.map((p) => {
    // On a pin that sticks out, the name starts where the board does.
    const x = b ? Math.min(b.x + b.w + 5, Math.max(b.x - 5, p.x * PITCH)) : p.x * PITCH, y = b ? Math.min(b.y + b.h + 5, Math.max(b.y - 5, p.y * PITCH)) : p.y * PITCH;
    if (p.side === 'left' || p.side === 'right') {
      const s = p.side === 'left' ? 1 : -1;
      return <text key={p.id} x={x + s * (10 + (past?.(p) ?? 0) * MM)} y={y} fill={color} fontSize={size} textAnchor={s > 0 ? 'start' : 'end'} dominantBaseline="central">{p.label}</text>;
    }
    const s = p.side === 'top' ? 1 : -1;
    return <text key={p.id} transform={`translate(${x} ${y + s * (10 + (past?.(p) ?? 0) * MM)}) rotate(-90)`} fill={color} fontSize={size} textAnchor={s > 0 ? 'end' : 'start'} dominantBaseline="central">{p.label}</text>;
  });
}

const Pads = ({ pins, square = false }: { pins: Pin[]; square?: boolean }) => pins.map((p) => (square
  ? <rect key={p.id} x={p.x * PITCH - 5} y={p.y * PITCH - 5} width={10} height={10} rx={2} fill="#2b2c31" stroke="#54565d" strokeWidth={1} />
  : <circle key={p.id} cx={p.x * PITCH} cy={p.y * PITCH} r={4.6} fill="#26272b" stroke={GOLD} strokeWidth={2.4} />));

/** Pins that stick out past the body, as they do on a header. */
const Prongs = ({ pins, body: b }: { pins: Pin[]; body: Body }) => pins.map((p) => {
  const x = p.x * PITCH, y = p.y * PITCH, to = { x: Math.min(b.x + b.w - 3, Math.max(b.x + 3, x)), y: Math.min(b.y + b.h - 3, Math.max(b.y + 3, y)) };
  return (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) && <g key={p.id}><path d={`M${x} ${y}L${to.x} ${to.y}`} stroke="#9a7a2e" strokeWidth={5.4} /><path d={`M${x} ${y}L${to.x} ${to.y}`} stroke={GOLD} strokeWidth={3.6} /></g>;
});

const hexBytes = (hex = '') => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));
/** An LED at a small part of its power still looks bright. */
const lit = (r: number, g: number, b: number) => `rgb(${[r, g, b].map((v) => Math.round(255 * (v / 255) ** 0.45)).join(' ')})`;
/** The seven strokes of a digit, a to g. */
const STROKES = ['M.7 0H3.8', 'M4.3 .5V3.5', 'M4.1 4.5V7.5', 'M.3 8H3.4', 'M0 4.5V7.5', 'M.3 .5V3.5', 'M.5 4H3.7'];

/** What a module shows while the code runs, over the drawing of it, in mm from its corner. */
function Showing({ type, options: o }: { type: string; options: Record<string, string> }): ReactNode {
  const data = hexBytes(o.data), blocks = defOf(type).blocks ?? [], live = o.data !== undefined;
  switch (type) {
    case 'ws2812-strip': case 'ws2812-ring': case 'ws2812b-chip': return live && Array.from({ length: data.length / 3 }, (_, i) => {
      const at = blocks[i] ?? { x: 0, y: 0, w: 5, h: 5 }, [r, g, b] = data.slice(i * 3) as [number, number, number], cx = at.x + at.w / 2, cy = at.y + at.h / 2;
      return !!(r || g || b) && <g key={i} fill={lit(r, g, b)}><circle cx={cx} cy={cy} r={4.6} opacity={0.28} /><rect x={at.x + 0.4} y={at.y + 0.4} width={at.w - 0.8} height={at.h - 0.8} rx={0.8} /></g>;
    });
    case 'rgb-led': {
      const [r, g, b] = [o.red, o.green, o.blue].map((v) => Number(v ?? 0) * 255) as [number, number, number], top = Math.max(r, g, b);
      return top > 5 && <g fill={`rgb(${r / top * 255} ${g / top * 255} ${b / top * 255})`} opacity={0.35 + 0.65 * top / 255}><circle cx={4.3} cy={4.3} r={6.5} opacity={0.3} /><circle cx={4.3} cy={4.3} r={3.2} /></g>;
    }
    case 'tm1637': return (
      <g fill="none" stroke="#ff5147" strokeWidth={0.9} strokeLinecap="round">
        {[0, 1, 2, 3].map((d) => <g key={d} transform={`translate(${8.7 + d * 6.7 + (d > 1 ? 0.6 : 0)} 8)`}>{STROKES.map((s, i) => <path key={i} d={s} opacity={(data[d] ?? 0) >> i & 1 ? 1 : 0.1} />)}</g>)}
        {!!((data[1] ?? 0) & 128) && <path d="M21.4 10.4v.01M21.4 13.6v.01" />}
      </g>
    );
    case 'max7219': return Array.from({ length: 64 }, (_, i) => <circle key={i} cx={11 + i % 8 * 4} cy={2 + Math.floor(i / 8) * 4} r={1.5} fill={(data[i >> 3] ?? 0) >> (7 - i % 8) & 1 ? '#ff5147' : '#3a3c42'} />);
    case 'lcd1602': {
      const on = Number(o.light ?? 0) > 0;
      return (
        <>
          <rect x={6.5} y={8} width={67} height={20} rx={0.8} fill={on ? '#2f62d9' : '#1c2f66'} />
          {data.slice(0, 32).map((c, i) => {
            const x = 8 + i % 16 * 4.02, y = 9.4 + Math.floor(i / 16) * 9;
            if (c < 16) return data.slice(32 + (c & 7) * 8, 40 + (c & 7) * 8).flatMap((row, r) => [0, 1, 2, 3, 4].map((k) => !!(row >> (4 - k) & 1) && <rect key={`${i}.${r}.${k}`} x={x + k * 0.66} y={y + r * 0.95} width={0.6} height={0.88} fill={INK} />));
            return c !== 32 && <text key={i} x={x + 1.65} y={y + 6.6} fill={on ? INK : '#8fa3dd'} fontSize={6.6} fontWeight={500} textAnchor="middle" style={{ fontFamily: 'var(--font-mono)' }}>{c === 0xdf ? '°' : c === 0x7e ? '→' : c === 0x7f ? '←' : c === 0xff ? '█' : String.fromCharCode(c)}</text>;
          })}
        </>
      );
    }
    case 'st7789': return !!o.screen && <image href={o.screen} x={9} y={3.2} width={24.6} height={24.6} />;
    case 'relay': return o.on && <circle cx={9.8} cy={2.8} r={1.7} fill="#ff5147" />;
    case 'dc-motor': {
      if (o.volts === undefined) return null;
      const v = Number(o.volts), on = Math.abs(v) >= 0.5;
      return <g transform="translate(13.5 10)"><g className={on ? 'animate-spin motion-reduce:animate-none' : undefined} style={{ transformBox: 'fill-box', transformOrigin: 'center', animationDuration: on ? `${Math.max(0.25, 3 / Math.abs(v)).toFixed(2)}s` : undefined, animationDirection: v < 0 ? 'reverse' : undefined }}><circle r={5.5} fill="#8b8d92" /><path d="M-4.4 0H4.4" stroke={INK} strokeWidth={1.4} strokeLinecap="round" /></g></g>;
    }
    case 'stepper': {
      const steps = live ? new DataView(Uint8Array.from(data).buffer).getInt32(0, true) : 0;
      return <g transform={`translate(50 16) rotate(${steps * 360 / 4096})`}><circle r={6} fill="#8b8d92" /><path d="M0 0V-4.6" stroke={INK} strokeWidth={1.6} strokeLinecap="round" /></g>;
    }
    case 'buzzer': case 'buzzer-active': return Number(o.hz ?? 0) > 0 && <g className="animate-pulse motion-reduce:animate-none" fill="none" stroke="#3e8ef7" strokeWidth={0.7}><circle cx={6} cy={6} r={3.4} /><circle cx={6} cy={6} r={5} opacity={0.6} /></g>;
    case 'encoder': return <g transform={`translate(15.5 9.5) rotate(${Number(o.clicks ?? 0) * 18})`}><circle r={5.4} fill={CHIP} stroke={o.pressed ? '#3e8ef7' : '#5a5d65'} strokeWidth={o.pressed ? 0.8 : 0.3} /><path d="M0 -1.5V-4.4" stroke={INK} strokeWidth={0.9} strokeLinecap="round" /></g>;
    case 'joystick': return <g transform={`translate(${19.5 + Number(o.x ?? 0) * 0.045} ${13 + Number(o.y ?? 0) * 0.045})`}><circle r={7.5} fill={CHIP} stroke={o.pressed ? '#3e8ef7' : '#5a5d65'} strokeWidth={o.pressed ? 0.9 : 0.4} /><circle r={4.6} fill="#2b2c31" /></g>;
    case 'slide-switch': return <rect x={Number(o.right ?? 0) ? 4.4 : 2.6} y={1.4} width={1.6} height={1.6} rx={0.3} fill={INK} style={{ transition: 'x 120ms' }} />;
    case 'keypad': { const at = blocks[Number(o.key ?? 0) - 1]; return at && <rect x={at.x} y={at.y} width={at.w} height={at.h} rx={0.6} fill="#3e8ef7" opacity={0.45} />; }
    case 'microsd': return Number(o.out ?? 0) > 0 && <><rect x={25} y={4.5} width={15} height={15} rx={0.4} fill="#4a4c53" /><text x={32.5} y={12} fill={INK} fontSize={2.6} textAnchor="middle" dominantBaseline="central">No card</text></>;
    case 'rc522': return Number(o.near ?? 0) > 0 && <><rect x={18} y={6} width={43} height={27} rx={2.5} fill="#eceef1" opacity={0.94} /><text x={39.5} y={19.5} fill="#3b3d43" fontSize={5} fontWeight={600} textAnchor="middle" dominantBaseline="central">Card</text></>;
    default: return null;
  }
}

/** Loose parts too small to have names by their pins. */
const BARE = new Set(['ds18b20', 'ldr', 'npn', 'diode', 'rgb-led', 'buzzer', 'buzzer-active', 'slide-switch', 'dc-motor', 'keypad']);
/** Names of screw terminals go past the screws, this many mm further in. */
const PAST: Record<string, (p: Pin) => number> = {
  l298n: (p) => (p.side === 'bottom' ? (p.x < 5 ? 5.2 : 0) : 4.6),
  relay: (p) => (p.side === 'right' ? 4 : 0),
};
const LARGE = new Set(['esp32-devkit', 'arduino-uno', 'hc-sr04', 'soil']);
/** The part from above, in its own coordinates and to scale. */
function draw(type: string, options: Record<string, string>): ReactNode {
  const def = defOf(type), { pins } = def, b = localBox(def);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const w = b.w / MM, h = b.h / MM;
  /** Something drawn in mm from the body's corner. */
  const mm = (inside: ReactNode) => <g transform={`translate(${b.x} ${b.y}) scale(${MM})`}>{inside}</g>;
  const face = def.footprint ? chipFace : FACES[type];
  if (face) return (
    <>
      <Prongs pins={pins} body={b} />
      {type === 'dht22' && pins.map((p) => <rect key={p.id} x={p.x * PITCH - 1.8} y={b.y + b.h} width={3.6} height={-(b.y + b.h) + 4} fill={SILVER} />)}
      {mm(<>{face(w, h, def)}<Showing type={type} options={options} /></>)}
      <Pads pins={pins} square={type === 'arduino-uno'} />
      {type === 'dht22' ? <Labels pins={pins.map((p) => ({ ...p, y: p.y - 0.75 }))} color="#55575e" size={7} />
        : type === 'pir' ? <Labels pins={[{ ...pins[0]!, side: 'right' }, { ...pins[2]!, side: 'left' }]} size={7} />
          : !BARE.has(type) && <Labels pins={pins} size={LARGE.has(type) ? 8 : 7} body={b} past={PAST[type]} color={def.look === 'metal' || type === 'jst-battery' ? '#4b4e56' : undefined} />}
    </>
  );

  if (def.screen) {
    const r = def.screen.mm / 2 * MM, live = options.screen !== undefined;
    return (
      <>
        <circle cx={cx} cy={cy} r={b.w / 2} fill="#0c0d10" /><circle cx={cx} cy={cy} r={b.w / 2 - 1.5} fill="none" stroke="#3b3d43" strokeWidth={1.5} />
        <clipPath id="round-screen"><circle cx={cx} cy={cy} r={r} /></clipPath>
        {live ? options.screen && <image href={options.screen} x={cx - r} y={cy - r} width={r * 2} height={r * 2} clipPath="url(#round-screen)" /> : <>
          <circle cx={cx} cy={cy} r={r - 6} fill="none" stroke="#26272c" strokeWidth={7} />
          <path d={`M${cx} ${cy - r + 6}A${r - 6} ${r - 6} 0 0 1 ${cx + r - 6} ${cy}`} fill="none" stroke="#8fd3ff" strokeWidth={7} strokeLinecap="round" />
          <text x={cx} y={cy} fill={INK} fontSize={78} fontWeight={600} style={{ fontFamily: 'var(--font-sans)' }} textAnchor="middle" dominantBaseline="central">10:09</text>
          <Pads pins={pins} square /><Labels pins={pins.filter((p) => p.y === 0)} size={8} />
          {pins.filter((p) => p.y > 0).map((p, i) => <text key={p.id} x={p.x * PITCH + (i ? 9 : -9)} y={p.y * PITCH} fill={INK} fontSize={8} textAnchor={i ? 'start' : 'end'} dominantBaseline="central">{p.label}</text>)}
        </>}
      </>
    );
  }

  switch (type) {
    case 'breadboard-half': case 'breadboard-full': {
      const columns = pins.filter((p) => p.id.startsWith('a')), right = columns.at(-1)!.x * PITCH;
      const square = (p: Pin) => `M${p.x * PITCH - 3} ${p.y * PITCH - 3}h6v6h-6z`;
      return (
        <>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill="#f3f2ec" stroke="#d9d7cd" />
          <rect x={b.x} y={5.5 * PITCH - 9} width={b.w} height={18} fill="#dddbd1" />
          {[-2.3, 13.3].map((y) => <path key={y} d={`M${b.x} ${y * PITCH}H${b.x + b.w}`} stroke="#d9d7cd" strokeWidth={1.5} />)}
          {([[-4.6, '#e5484d'], [-2.6, '#3a6fd0'], [13.6, '#e5484d'], [15.6, '#3a6fd0']] as const).map(([y, c]) => <path key={y} d={`M-10 ${y * PITCH}H${right + 10}`} stroke={c} strokeWidth={1.6} />)}
          <path d={pins.map(square).join('')} fill="#33343a" />
          {columns.filter((_, i) => i === 0 || (i + 1) % 5 === 0).map((p) => [-0.85, 11.85].map((y) => <text key={`${p.id}${y}`} x={p.x * PITCH} y={y * PITCH} fill="#85837a" fontSize={9} textAnchor="middle" dominantBaseline="central">{p.id.slice(1)}</text>))}
          {pins.filter((p) => /^[a-j]1$/.test(p.id)).map((p) => [-15, right + 15].map((x) => <text key={`${p.id}${x}`} x={x} y={p.y * PITCH} fill="#85837a" fontSize={9} textAnchor="middle" dominantBaseline="central">{p.id[0]}</text>))}
        </>
      );
    }
    case 'oled': return (
      <>
        {mm(<>
          <Board x={0} y={0} w={w} h={h} c="#17408a" holes={[[2.2, 2.2], [w - 2.2, 2.2], [2.2, h - 2.2], [w - 2.2, h - 2.2]]} hole={1.1} />
          <rect x={0.35} y={5.6} width={w - 0.7} height={17.4} rx={0.4} fill="#08090b" /><rect x={1.2} y={6.4} width={w - 2.4} height={13.4} rx={0.2} fill="#101216" /><path d={`M${w * 0.55} 6.4H${w * 0.78}L${w * 0.5} 19.8H${w * 0.27}Z`} fill="#fff" fillOpacity={0.045} />
          <rect x={w / 2 - 6} y={22.6} width={12} height={3.2} fill="#c98a3a" fillOpacity={0.85} />{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${w / 2 - 5 + i * 1.25} 22.8V25.6`} stroke="#7a4c17" strokeWidth={0.3} />)}
          <T x={w / 2 - 6.2} y={26.9} s={0.8} a="start">0.96″ 128 × 64</T>
        </>)}
        {options.screen === undefined ? <>
          <text x={b.x + 14} y={b.y + 12.5 * MM} fill="#8fd3ff" fontSize={15} fontWeight={600}>21.4°C</text>
          <text x={b.x + 14} y={b.y + 17.5 * MM} fill="#8fd3ff" fontSize={10}>48% RH</text>
        </> : options.screen && <image href={options.screen} x={b.x + 7} y={b.y + 14.2 * MM - (b.w - 14) / 4} width={b.w - 14} height={(b.w - 14) / 2} style={{ imageRendering: 'pixelated' }} />}
        <Pads pins={pins} />
        {pins.map((p) => <text key={p.id} x={p.x * PITCH} y={17} fill={INK} fontSize={7} textAnchor="middle" dominantBaseline="central">{p.label}</text>)}
      </>
    );
    case 'led': {
      const c = LED_COLORS[options.color ?? 'red'] ?? LED_COLORS.red!, glow = Number(options.glow ?? 0);
      return (
        <>
          {glow > 0 && <>
            <radialGradient id={`glow-${options.color}`}><stop offset="0" stopColor={c} stopOpacity={0.75} /><stop offset="0.35" stopColor={c} stopOpacity={0.35} /><stop offset="1" stopColor={c} stopOpacity={0} /></radialGradient>
            <circle cx={cx} cy={b.y + 24} r={78} fill={`url(#glow-${options.color})`} opacity={glow} />
          </>}
          <path d={`M0 0V${b.y + b.h - 4}M${PITCH} 0V${b.y + b.h - 4}`} stroke={SILVER} strokeWidth={3} />
          <path d={`M${b.x + 3} ${b.y + b.h - 6}V${b.y + 20}A20 20 0 0 1 ${b.x + b.w - 3} ${b.y + 20}V${b.y + b.h - 6}Z`} fill={c} stroke="#00000022" />
          <rect x={b.x} y={b.y + b.h - 9} width={b.w} height={9} rx={2} fill={c} stroke="#00000022" />
          {options.glow !== undefined && <path d={`M${b.x + 3} ${b.y + b.h - 6}V${b.y + 20}A20 20 0 0 1 ${b.x + b.w - 3} ${b.y + 20}V${b.y + b.h - 6}Z`} fill={glow > 0 ? '#fff' : '#000'} opacity={glow > 0 ? glow * 0.55 : 0.28} />}
          <path d={`M${b.x + 11} ${b.y + 36}V${b.y + 22}A12 12 0 0 1 ${b.x + 18} ${b.y + 11}`} fill="none" stroke="#fff" strokeOpacity={0.6} strokeWidth={3} strokeLinecap="round" />
          <Pads pins={pins} />
          <text x={-11} y={-2} fill="var(--muted-foreground)" fontSize={11} textAnchor="middle">–</text><text x={31} y={-2} fill="var(--muted-foreground)" fontSize={11} textAnchor="middle">+</text>
        </>
      );
    }
    case 'servo': {
      const x = b.w * 0.68 / MM, y = h / 2;
      return (
        <>
          {['#7a4a24', '#d13b3b', '#ee7d27'].map((c, i) => <Lead key={c} d={`M0 ${i * PITCH}H${b.x + 6}Q${b.x + 14} ${i * PITCH} ${b.x + 20} ${cy + (i - 1) * 9}`} c={c} w={7} />)}
          <rect x={-8} y={-9} width={17} height={2 * PITCH + 18} rx={2.5} fill="#17181b" /><path d={`M-6 -7H7`} stroke="#fff" strokeOpacity={0.2} strokeWidth={1.4} />
          {mm(<>
            <path d={`M-4.6 1.4H${w + 4.6}V${h - 1.4}H-4.6Z`} transform={`translate(${w / 2} 0) scale(.86 1) translate(${-w / 2} 0)`} fill="#1c4f9f" />
            <rect x={-2.2} y={1.2} width={w + 4.4} height={h - 2.4} rx={0.5} fill="#2560b8" />{[-1.1, w + 1.1].map((q) => <g key={q}><circle cx={q} cy={y} r={0.85} fill="var(--background)" stroke="#16438a" strokeWidth={0.25} /></g>)}
            <rect x={0.6} y={0} width={w - 1.2} height={h} rx={0.5} fill="#2f72d2" /><path d={`M.9 ${h - 0.3}V.3H${w - 0.9}`} fill="none" stroke="#fff" strokeOpacity={0.4} strokeWidth={0.3} /><rect x={1.5} y={0.9} width={w - 3} height={h - 1.8} rx={0.3} fill="none" stroke="#1c4f9f" strokeWidth={0.2} />
            {[1.4, w - 1.4].flatMap((q) => [1.1, h - 1.1].map((r) => <circle key={`${q}${r}`} cx={q} cy={r} r={0.5} fill="#1c4f9f" />))}
            <T x={6.2} y={2} s={1.3} b>SG90</T>{pins.map((p, i) => <T key={p.id} x={1.6} y={3.56 + i * 2.54} s={1} a="start">{p.label}</T>)}
            <circle cx={x} cy={y} r={5.9} fill="#2766c2" /><circle cx={x - 5.6} cy={y} r={2.6} fill="#2766c2" /><circle cx={x} cy={y} r={5.9} fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.25} />
          </>)}
          <g transform={`translate(${b.x + b.w * 0.68} ${cy})`}><g style={options.angle === undefined ? undefined : { transform: `rotate(${Number(options.angle) - 90}deg)`, transition: 'transform 150ms linear' }}>
            <path d="M-15 -46a15 15 0 0 1 0 0M-10 -44A10 10 0 0 1 10 -44L17 0L10 44A10 10 0 0 1 -10 44L-17 0Z" fill="#f4f5f6" stroke="#c4c8ce" strokeWidth={1.6} />
            {[-40, -31, 31, 40].map((q) => <circle key={q} cy={q} r={2} fill={q === -40 && options.angle !== undefined ? '#e5484d' : '#8b8d92'} />)}
          </g><circle r={11} fill="#e3e5e8" stroke="#c4c8ce" strokeWidth={1.4} /><circle r={6} fill={SHADE} /><path d="M-4 0H4M0 -4V4" stroke="#4a4d55" strokeWidth={1.8} /></g>
          <Pads pins={pins} square />
        </>
      );
    }
    case 'resistor': {
      const ohms = options.ohms ?? '220', colors = [BANDS[Number(ohms[0])]!, BANDS[Number(ohms[1])]!, BANDS[ohms.length - 2]!, GOLD];
      const shape = `M${b.x + 6} ${b.y}Q${b.x + 12} ${b.y} ${b.x + 14} ${b.y + 2.4}H${b.x + b.w - 14}Q${b.x + b.w - 12} ${b.y} ${b.x + b.w - 6} ${b.y}Q${b.x + b.w} ${b.y} ${b.x + b.w} ${cy}Q${b.x + b.w} ${b.y + b.h} ${b.x + b.w - 6} ${b.y + b.h}Q${b.x + b.w - 12} ${b.y + b.h} ${b.x + b.w - 14} ${b.y + b.h - 2.4}H${b.x + 14}Q${b.x + 12} ${b.y + b.h} ${b.x + 6} ${b.y + b.h}Q${b.x} ${b.y + b.h} ${b.x} ${cy}Q${b.x} ${b.y} ${b.x + 6} ${b.y}Z`;
      return (
        <>
          <Lead d={`M0 0H${4 * PITCH}`} c={SHADE} w={3.4} />
          <path d={shape} fill="#dcc08d" stroke="#b99a62" strokeWidth={0.8} />
          {colors.map((c, i) => { const x = [5, 15.5, 23.5, 39.5][i]!, end = i === 0 || i === 3; return <rect key={i} x={b.x + x} y={b.y + (end ? 0.4 : 2.6)} width={4.6} height={b.h - (end ? 0.8 : 5.2)} fill={c} />; })}
          <path d={`M${b.x + 6} ${b.y + 5}H${b.x + b.w - 6}`} stroke="#fff" strokeOpacity={0.45} strokeWidth={2} strokeLinecap="round" />
          <Pads pins={pins} />
        </>
      );
    }
    case 'capacitor': return (
      <>
        <Lead d={`M0 0V-14M${PITCH} 0V-14`} c={SHADE} w={3.2} />
        {(options.farads ?? '100n') === '100n' ? <>
          <path d={`M${cx - 15} ${cy + 14}Q${b.x - 2} ${cy + 8} ${b.x} ${cy - 4}Q${b.x + 3} ${b.y} ${cx} ${b.y}Q${b.x + b.w - 3} ${b.y} ${b.x + b.w} ${cy - 4}Q${b.x + b.w + 2} ${cy + 8} ${cx + 15} ${cy + 14}L${cx + 12} ${b.y + b.h}H${cx + 7}L${cx + 4} ${cy + 17}H${cx - 4}L${cx - 7} ${b.y + b.h}H${cx - 12}Z`} fill="#d58a35" />
          <path d={`M${b.x + 6} ${cy - 5}Q${b.x + 9} ${b.y + 5} ${cx - 2} ${b.y + 5}`} fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={2.6} strokeLinecap="round" /><text x={cx} y={cy - 1} fill="#5c3208" fontSize={10} fontWeight={700} textAnchor="middle" dominantBaseline="central">104</text>
        </> : <>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={4} fill="#1d2c5c" /><rect x={b.x} y={b.y} width={b.w} height={5} rx={2.5} fill={PALE} /><rect x={b.x + 2} y={b.y + 7} width={9} height={b.h - 9} fill="#dfe3ee" />
          {[14, 24, 34].map((q) => <path key={q} d={`M${b.x + 4} ${b.y + q}H${b.x + 9}`} stroke="#1d2c5c" strokeWidth={1.8} />)}<path d={`M${b.x + b.w - 5} ${b.y + 8}V${b.y + b.h - 4}`} stroke="#fff" strokeOpacity={0.3} strokeWidth={2.4} strokeLinecap="round" />
          <text x={cx + 5} y={cy + 1} fill={INK} fontSize={9.5} fontWeight={700} textAnchor="middle" dominantBaseline="central">{options.farads === '1u' ? '1µ' : '10µ'}</text>
        </>}
        <Pads pins={pins} />
      </>
    );
    case 'button': return (
      <>
        {pins.map((p) => <path key={p.id} d={`M${p.x * PITCH} ${p.y * PITCH}H${cx}`} stroke={SHADE} strokeWidth={5} />)}
        {mm(<><Tact x={0} y={0} w={w} h={h} c={options.pressed ? '#000' : EDGE} />{options.pressed && <circle cx={w / 2} cy={h / 2} r={w * 0.31} fill="none" stroke="#3e8ef7" strokeWidth={0.4} />}</>)}
        <Pads pins={pins} />
      </>
    );
    case 'potentiometer': return (
      <>
        {pins.map((p) => <path key={p.id} d={`M${p.x * PITCH} 0V${b.y + b.h - 4}`} stroke={SHADE} strokeWidth={4} />)}
        {mm(<><Trimmer x={0} y={0} w={w} h={h} /><circle cx={w / 2} cy={h / 2} r={3.9} fill="#1a4896" /></>)}
        <circle cx={cx} cy={cy} r={3.6 * MM} fill="#d5d8dd" /><circle cx={cx} cy={cy} r={3.1 * MM} fill="#f1f2f4" />
        <g transform={`rotate(${options.turn === undefined ? 45 : Number(options.turn) * 2.7 - 135} ${cx} ${cy})`}>{Array.from({ length: 12 }, (_, i) => <path key={i} transform={`rotate(${i * 30} ${cx} ${cy})`} d={`M${cx} ${cy - 25}V${cy - 28}`} stroke="#a2a5ad" strokeWidth={2} />)}<path d={`M${cx} ${cy}V${cy - 22.6}`} stroke="#3b3d43" strokeWidth={4} strokeLinecap="round" /></g>
        <Pads pins={pins} />
      </>
    );
    default: return ( // Power sources.
      <>
        <Lead d={`M0 0H${b.x - 2}C${b.x + 10} 0 ${b.x} ${type === 'aa' ? 6 : 2} ${b.x + 12} ${type === 'aa' ? 6 : 2}`} c="#d13b3b" w={5} /><Lead d={`M0 ${PITCH}H${b.x + 12}`} c="var(--wire-black)" w={5} />
        {mm(type === 'lipo' ? <>
          <rect width={w} height={h} rx={1.1} fill="#aab0ba" /><rect x={0.3} y={0.3} width={w - 0.6} height={h - 0.6} rx={0.9} fill="#ced2d9" /><path d={`M4 .9H${w - 1}M4 ${h - 0.9}H${w - 1}`} stroke="#aab0ba" strokeWidth={0.3} />
          <rect x={0} y={0.6} width={4} height={h - 1.2} rx={0.5} fill="#d99a3e" /><path d={`M1.3 .8V${h - 0.8}M2.7 .8V${h - 0.8}`} stroke="#fff" strokeOpacity={0.25} strokeWidth={0.3} />
          <T x={w / 2 + 2} y={h * 0.32} s={3.2} c="#33363c" b>Li-Po 3.7 V</T><T x={w / 2 + 2} y={h * 0.47} s={2.1} c="#4b4e56">500 mAh  1.85 Wh</T><T x={w / 2 + 2} y={h * 0.62} s={1.4} c="#6a6d75">Rechargeable. Don’t bend or pierce</T><T x={w - 4} y={h - 4} s={2} c="#6a6d75" b>CE</T><path d={`M4.6 1.6L10 .7`} stroke="#fff" strokeOpacity={0.6} strokeWidth={0.5} strokeLinecap="round" />
        </> : type === '9v' ? <>
          <rect width={w} height={h} rx={1} fill="#17181b" /><rect width={11.4} height={h} rx={1} fill="#c98a3a" /><rect x={10.4} width={1} height={h} fill="#8a5a1d" /><rect x={0} y={1.8} width={w} height={2.2} fill="#fff" fillOpacity={0.16} />
          <rect x={-2.4} y={4.4} width={2.6} height={5.4} rx={0.6} fill={SILVER} /><rect x={-2.4} y={h - 10.6} width={2.6} height={7} rx={0.6} fill={PALE} /><T x={5.4} y={7} s={3.4} b>+</T><T x={5.4} y={h - 7} s={3.4} b>–</T>
          <T x={30} y={h / 2 - 2} s={7} b>9 V</T><T x={30} y={h / 2 + 4.4} s={2}>ALKALINE  6LR61</T>
        </> : type === 'aa' ? <>
          <rect width={w} height={h} rx={1.6} fill="#1a1b1f" /><rect x={0.4} y={0.4} width={w - 0.8} height={h - 0.8} rx={1.3} fill="none" stroke="#fff" strokeOpacity={0.16} strokeWidth={0.35} />
          {[0, 1, 2].map((i) => { const y = 2 + i * 18.8, flip = i % 2; return (
            <g key={i}>
              <rect x={1.6} y={y - 0.4} width={w - 3.2} height={17.2} rx={1} fill="#0c0d0f" />
              {Array.from({ length: 5 }, (_, n) => <path key={n} d={`M${(flip ? w - 4.6 : 2) + n * 0.6} ${y + 3}V${y + 13.4}`} stroke={n % 2 ? SHADE : SILVER} strokeWidth={0.5} />)}
              <g transform={flip ? `translate(${w} 0) scale(-1 1)` : undefined}><rect x={41.4} y={y + 5.8} width={3} height={4.8} rx={0.5} fill={PALE} /><rect x={5} y={y + 1} width={36.6} height={14.4} rx={1} fill="#2a2c32" /><rect x={28.6} y={y + 1} width={13} height={14.4} rx={1} fill="#c98a3a" /><rect x={5} y={y + 2.6} width={36.6} height={2.2} fill="#fff" fillOpacity={0.22} /></g>
              <T x={flip ? 31 : 17} y={y + 9} s={3.6} b>AA</T><T x={flip ? 23 : 25} y={y + 9.2} s={1.5}>1.5 V</T><T x={flip ? 12.6 : 35.2} y={y + 9} s={4} c="#3d2506" b>+</T>
            </g>
          ); })}
        </> : <>
          <Board x={0} y={0} w={w} h={h} r={1.4} c="#e6e8eb" /><rect x={0.4} y={0.4} width={w - 0.8} height={h - 0.8} rx={1.2} fill="none" stroke="#c4c8ce" strokeWidth={0.4} /><path d={`M1.6 1.6H${w - 1.6}`} stroke="#fff" strokeWidth={0.6} strokeLinecap="round" />
          <T x={w / 2} y={h / 2 - 1.6} s={3.8} c="#33363c" b>5 V</T><T x={w / 2} y={h / 2 + 2.6} s={1.6} c="#6a6d75">DC supply  3 A</T><circle cx={w - 3} cy={3.2} r={0.8} fill="#30a46c" /><path d={`M3 ${h - 3}h4M3 ${h - 1.9}h4`} stroke="#b9bdc4" strokeWidth={0.5} />
        </>)}
        <Pads pins={pins} />
      </>
    );
  }
}

export const PartArt = memo(function PartArt({ type, options }: { type: string; options?: Record<string, string> }) {
  const def = defOf(type);
  return <>{draw(type, { ...Object.fromEntries((def.options ?? []).map((o) => [o.id, o.initial])), ...options })}</>;
});

/** The part as it is while the code runs. */
export function LiveArt({ sim, part }: { sim: Simulation; part: Part }) {
  const look = useLook(sim, part.id);
  const options = useMemo(() => ({ ...part.options, ...Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => [k, String(v)])) }), [part.options, look]);
  return <PartArt type={part.type} options={options} />;
}

/** A part on its own, fitted to its box: for the parts list. */
export function PartIcon({ type, className }: { type: string; className?: string }) {
  const def = defOf(type), b = localBox(def);
  const xs = def.pins.map((p) => p.x * PITCH), ys = def.pins.map((p) => p.y * PITCH);
  const wide = type === 'servo' ? 20 : 0, x = Math.min(b.x, ...xs) - 10, y = Math.min(b.y, ...ys) - 10;
  const w = Math.max(b.x + b.w, ...xs) + 10 + wide - x, h = Math.max(b.y + b.h, ...ys) + 10 - y;
  return <svg viewBox={`${x} ${y} ${w} ${h}`} className={className} aria-hidden><PartArt type={type} /></svg>;
}
