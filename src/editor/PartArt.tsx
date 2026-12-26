import { memo, type ReactNode, useMemo } from 'react';
import { type Simulation, useLook } from '@/lib/simulator';
import { defOf } from '@/model/catalog';
import { localBox } from '@/model/geometry';
import { type Block, MM, type Part, PITCH, type Pin } from '@/model/types';

const GOLD = '#d9b45b', SILVER = '#c9ccd1', CHIP = '#1d1e22', INK = '#f4f4f5';
const LED_COLORS: Record<string, string> = { red: '#e5484d', yellow: '#f0b429', green: '#30a46c', blue: '#3e8ef7', white: '#e9ecf1' };
const BANDS = ['#1d1e22', '#7a4a24', '#d13b3b', '#ee7d27', '#e9c22e', '#3f9a56', '#3a6fd0', '#8453b8', '#8b8d92', '#f5f5f5'];

/** Pin labels, printed on the board beside each hole. */
function Labels({ pins, color = INK, size = 8 }: { pins: Pin[]; color?: string; size?: number }) {
  return pins.map((p) => {
    const x = p.x * PITCH, y = p.y * PITCH;
    if (p.side === 'left' || p.side === 'right') {
      const s = p.side === 'left' ? 1 : -1;
      return <text key={p.id} x={x + s * 10} y={y} fill={color} fontSize={size} textAnchor={s > 0 ? 'start' : 'end'} dominantBaseline="central">{p.label}</text>;
    }
    const s = p.side === 'top' ? 1 : -1;
    return <text key={p.id} transform={`translate(${x} ${y + s * 10}) rotate(-90)`} fill={color} fontSize={size} textAnchor={s > 0 ? 'end' : 'start'} dominantBaseline="central">{p.label}</text>;
  });
}

const Pads = ({ pins, square = false }: { pins: Pin[]; square?: boolean }) => pins.map((p) => (square
  ? <rect key={p.id} x={p.x * PITCH - 5} y={p.y * PITCH - 5} width={10} height={10} rx={2} fill="#2b2c31" stroke="#54565d" strokeWidth={1} />
  : <circle key={p.id} cx={p.x * PITCH} cy={p.y * PITCH} r={4.6} fill="#26272b" stroke={GOLD} strokeWidth={2.4} />));

const Chip = ({ x, y, w, h, label }: { x: number; y: number; w: number; h: number; label?: string }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2} fill={CHIP} />
    {label && <text x={x + w / 2} y={y + h / 2} fill="#9a9ca3" fontSize={7} textAnchor="middle" dominantBaseline="central">{label}</text>}
  </g>
);

/** Something on a board that's described by a list, in its place. */
function OnBoard({ block: o, x, y }: { block: Block; x: number; y: number }) {
  const at = { x: x + o.x * MM, y: y + o.y * MM, width: o.w * MM, height: o.h * MM, rx: 2 };
  const fill = { metal: SILVER, chip: CHIP, button: SILVER, light: INK, antenna: '#c8553d' }[o.look];
  return (
    <g>
      <rect {...at} fill={fill} />
      {o.look === 'button' && <circle cx={at.x + at.width / 2} cy={at.y + at.height / 2} r={Math.min(at.width, at.height) * 0.3} fill={CHIP} />}
      {o.label && <text x={at.x + at.width / 2} y={at.y + at.height / 2} fill={o.look === 'chip' ? '#c9ccd1' : '#55575e'} fontSize={o.look === 'chip' ? 11 : 17} fontWeight={600} textAnchor="middle" dominantBaseline="central">{o.label}</text>}
    </g>
  );
}

const hexBytes = (hex = '') => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));
/** An LED at a small part of its power still looks bright. */
const lit = (r: number, g: number, b: number) => `rgb(${[r, g, b].map((v) => Math.round(255 * (v / 255) ** 0.45)).join(' ')})`;
/** The seven strokes of a digit, a to g. */
const STROKES = ['M.7 0H3.8', 'M4.3 .5V3.5', 'M4.1 4.5V7.5', 'M.3 8H3.4', 'M0 4.5V7.5', 'M.3 .5V3.5', 'M.5 4H3.7'];

/** What a module shows while the code runs, over the drawing of it, in mm from its corner. */
function Showing({ type, options: o }: { type: string; options: Record<string, string> }): ReactNode {
  const data = hexBytes(o.data), blocks = defOf(type).blocks!, live = o.data !== undefined;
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
      const v = Number(o.volts ?? 0), on = Math.abs(v) >= 0.5;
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

/** The part from above, in its own coordinates and to scale. */
function draw(type: string, options: Record<string, string>): ReactNode {
  const def = defOf(type), { pins } = def, b = localBox(def);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const board = (fill: string, r = 4) => <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={r} fill={fill} />;
  const hole = (x: number, y: number, r = 1.5 * MM) => <circle cx={x} cy={y} r={r} fill="var(--background)" stroke={GOLD} strokeWidth={1.6} />;

  if (def.blocks) return (
    <>
      {board(def.color!)}
      {def.blocks.map((o, i) => <OnBoard key={i} block={o} x={b.x} y={b.y} />)}
      <g transform={`translate(${b.x} ${b.y}) scale(${MM})`}><Showing type={type} options={options} /></g>
      <Pads pins={pins} /><Labels pins={pins} size={7} />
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
    case 'esp32-devkit': return (
      <>
        {board('#26272c')}
        <rect x={cx - 9 * MM} y={b.y} width={18 * MM} height={6 * MM} fill="#17181b" />
        <path d={`M${cx - 7 * MM} ${b.y + 5 * MM}v${-3.6 * MM}h${2.4 * MM}v${2.4 * MM}h${2.4 * MM}v${-2.4 * MM}h${2.4 * MM}v${2.4 * MM}h${2.4 * MM}v${-2.4 * MM}h${3.6 * MM}`} fill="none" stroke={GOLD} strokeWidth={2} />
        <rect x={cx - 8 * MM} y={b.y + 6.5 * MM} width={16 * MM} height={18 * MM} rx={2} fill={SILVER} />
        <text x={cx} y={b.y + 13.5 * MM} fill="#55575e" fontSize={11} fontWeight={600} textAnchor="middle">ESP32</text>
        <text x={cx} y={b.y + 16 * MM} fill="#74767d" fontSize={7} textAnchor="middle">WROOM-32</text>
        <Chip x={cx - 18} y={b.y + 30 * MM} w={36} h={36} label="USB" />
        <rect x={cx - 4 * MM} y={b.y + b.h - 5.4 * MM} width={8 * MM} height={6 * MM} rx={2} fill={SILVER} />
        {[-1, 1].map((s) => <g key={s}><rect x={cx + s * 7 * MM - 9} y={b.y + 44 * MM} width={18} height={14} rx={2} fill={SILVER} /><circle cx={cx + s * 7 * MM} cy={b.y + 44 * MM + 7} r={4} fill={CHIP} /></g>)}
        <Pads pins={pins} /><Labels pins={pins} />
      </>
    );
    case 'pico': case 'pico-w': return (
      <>
        {board('#1f7a4d')}
        <rect x={cx - 4 * MM} y={b.y - 1.3 * MM} width={8 * MM} height={5.6 * MM} rx={2} fill={SILVER} />
        <Chip x={cx - 3.5 * MM} y={cy - 3.5 * MM} w={7 * MM} h={7 * MM} label="RP2040" />
        {type === 'pico-w' && <><rect x={cx - 5 * MM} y={cy + 6 * MM} width={10 * MM} height={10 * MM} rx={2} fill={SILVER} /><text x={cx} y={cy + 11 * MM} fill="#55575e" fontSize={8} fontWeight={600} textAnchor="middle" dominantBaseline="central">Pico W</text></>}
        <rect x={cx - 2 * MM} y={b.y + 10 * MM} width={4 * MM} height={3.4 * MM} rx={2} fill={INK} />
        <Pads pins={pins} /><Labels pins={pins} size={7} />
      </>
    );
    case 'arduino-uno': return (
      <>
        {board('#0f7f8c', 6)}
        <rect x={b.x - 6 * MM} y={b.y + 9.5 * MM} width={16 * MM} height={12 * MM} rx={2} fill={SILVER} />
        <rect x={b.x - 1.8 * MM} y={b.y + 41 * MM} width={13.5 * MM} height={9 * MM} rx={2} fill={CHIP} />
        <text x={b.x + 33 * MM} y={b.y + 21 * MM} fill={INK} fontSize={22} fontWeight={700} textAnchor="middle">UNO</text>
        <text x={b.x + 33 * MM} y={b.y + 24.5 * MM} fill={INK} fontSize={8} textAnchor="middle" opacity={0.8}>ARDUINO R3</text>
        <Chip x={b.x + 29 * MM} y={b.y + 32 * MM} w={35 * MM} h={7 * MM} label="ATMEGA328P" />
        <rect x={b.x + 5 * MM} y={b.y + 2.4 * MM} width={6 * MM} height={5 * MM} rx={2} fill={SILVER} /><circle cx={b.x + 8 * MM} cy={b.y + 4.9 * MM} r={6} fill="#d13b3b" />
        <Pads pins={pins} square /><Labels pins={pins} />
      </>
    );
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
    case 'bme280': return (
      <>
        {board('#6b4aa8')}
        <rect x={cx + 4} y={b.y + 9} width={2.5 * MM} height={2.5 * MM} rx={2} fill={SILVER} /><circle cx={cx + 9} cy={b.y + 14} r={1.6} fill={CHIP} />
        <text x={b.x + 8} y={b.y + 21} fill={INK} fontSize={9} fontWeight={600}>BME280</text>
        <Pads pins={pins} /><Labels pins={pins} size={7} />
      </>
    );
    case 'mpu6050': return (
      <>
        {board('#2d62b8')}
        {hole(b.x + 3 * MM, b.y + 3 * MM)}{hole(b.x + b.w - 3 * MM, b.y + 3 * MM)}
        <Chip x={cx - 2 * MM} y={b.y + 4 * MM} w={4 * MM} h={4 * MM} />
        <text x={cx} y={b.y + 18} fill={INK} fontSize={8} fontWeight={600} textAnchor="middle">MPU-6050</text>
        <Pads pins={pins} /><Labels pins={pins} size={7} />
      </>
    );
    case 'dht22': return (
      <>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={5} fill="#eceef1" stroke="#c9ccd1" />
        {Array.from({ length: 6 }, (_, r) => Array.from({ length: 3 }, (_, c) => <rect key={`${r}${c}`} x={b.x + 14 + c * 32} y={b.y + 16 + r * 17} width={26} height={8} rx={3} fill="#a9adb5" />))}
        <text x={cx} y={b.y + 138} fill="#55575e" fontSize={11} fontWeight={600} textAnchor="middle">DHT22</text>
        {pins.map((p) => <rect key={p.id} x={p.x * PITCH - 1.8} y={b.y + b.h} width={3.6} height={-(b.y + b.h) + 4} fill={SILVER} />)}
        <Pads pins={pins} />
        <Labels pins={pins.map((p) => ({ ...p, y: p.y - 0.75 }))} color="#55575e" size={7} />
      </>
    );
    case 'hc-sr04': return (
      <>
        {board('#2563b0')}
        {[-1, 1].map((s) => (
          <g key={s}>
            <circle cx={cx + s * 13 * MM} cy={cy} r={8 * MM} fill={SILVER} /><circle cx={cx + s * 13 * MM} cy={cy} r={6.4 * MM} fill="#3b3d43" />
            <circle cx={cx + s * 13 * MM} cy={cy} r={4.6 * MM} fill="none" stroke="#62656d" strokeWidth={1.5} strokeDasharray="3 3" />
          </g>
        ))}
        <text x={cx} y={b.y + 16} fill={INK} fontSize={8} fontWeight={600} textAnchor="middle">HC-SR04</text>
        <Pads pins={pins} /><Labels pins={pins} />
      </>
    );
    case 'pir': return (
      <>
        {board('#23804f')}
        <circle cx={cx} cy={cy - 8} r={10 * MM} fill="#f3f4f6" stroke="#d3d6db" strokeWidth={1.5} />
        {[7.2, 4.4, 1.8].map((r) => <circle key={r} cx={cx} cy={cy - 8} r={r * MM} fill="none" stroke="#d3d6db" strokeWidth={1.5} />)}
        <Pads pins={pins} />
        <Labels pins={[{ ...pins[0]!, side: 'right' }, { ...pins[2]!, side: 'left' }]} size={7} />
      </>
    );
    case 'soil': return (
      <>
        <path d={`M${b.x + 4} ${b.y}H${b.x + b.w - 4}Q${b.x + b.w} ${b.y} ${b.x + b.w} ${b.y + 4}V${b.y + b.h - 60}L${cx} ${b.y + b.h}L${b.x} ${b.y + b.h - 60}V${b.y + 4}Q${b.x} ${b.y} ${b.x + 4} ${b.y}Z`} fill="#26272c" />
        <path d={`M${b.x + 8} ${b.y + 32 * MM}H${b.x + b.w - 8}V${b.y + b.h - 62}L${cx} ${b.y + b.h - 10}L${b.x + 8} ${b.y + b.h - 62}Z`} fill="#33353b" />
        <path d={`M${b.x} ${b.y + 30 * MM}H${b.x + b.w}`} stroke={INK} strokeWidth={1.5} />
        <Chip x={cx - 14} y={b.y + 14 * MM} w={28} h={20} />
        <text x={cx} y={b.y + 60 * MM} fill="#a5a8af" fontSize={9} textAnchor="middle">SOIL</text>
        <Pads pins={pins} /><Labels pins={pins} />
      </>
    );
    case 'oled': return (
      <>
        {board('#1f4e9c')}
        {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => <g key={`${x}${y}`}>{hole(b.x + (x ? b.w - 2.2 * MM : 2.2 * MM), b.y + (y ? b.h - 2.2 * MM : 2.2 * MM), 1.1 * MM)}</g>)}
        <rect x={b.x + 3} y={b.y + 6.2 * MM} width={b.w - 6} height={16 * MM} rx={2} fill="#0c0d10" />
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
    case 'servo': return (
      <>
        <rect x={b.x - 4} y={cy - 5 * MM} width={b.w + 8} height={10 * MM} rx={3} fill="#2c62b4" />
        <rect x={b.x + 14} y={b.y} width={b.w - 28} height={b.h} rx={4} fill="#3b7bdc" />
        <circle cx={b.x + b.w * 0.68} cy={cy} r={5 * MM} fill="#3370cc" />
        <g transform={`translate(${b.x + b.w * 0.68} ${cy})`}><g style={options.angle === undefined ? undefined : { transform: `rotate(${Number(options.angle) - 90}deg)`, transition: 'transform 150ms linear' }}><rect x={-6} y={-44} width={12} height={88} rx={6} fill="#f3f4f6" />{options.angle !== undefined && <circle cy={-36} r={3} fill="#9a9ca3" />}</g></g><circle cx={b.x + b.w * 0.68} cy={cy} r={8} fill={SILVER} />
        {['#7a4a24', '#d13b3b', '#ee7d27'].map((c, i) => <path key={c} d={`M0 ${i * PITCH}H${b.x + 16}`} stroke={c} strokeWidth={4} />)}
        <Pads pins={pins} square />
        {pins.map((p) => <text key={p.id} x={b.x + 18} y={p.y * PITCH} fill={INK} fontSize={8} dominantBaseline="central">{p.label}</text>)}
      </>
    );
    case 'resistor': {
      const ohms = options.ohms ?? '220';
      const colors = [BANDS[Number(ohms[0])]!, BANDS[Number(ohms[1])]!, BANDS[ohms.length - 2]!, GOLD];
      return (
        <>
          <path d={`M0 0H${4 * PITCH}`} stroke={SILVER} strokeWidth={3} />
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={8} fill="#e6cfa4" stroke="#c9ad78" />
          {colors.map((c, i) => <rect key={i} x={b.x + 7 + i * 9 + (i === 3 ? 3 : 0)} y={b.y + 0.5} width={4.5} height={b.h - 1} fill={c} />)}
          <Pads pins={pins} />
        </>
      );
    }
    case 'capacitor': return (
      <>
        <path d={`M0 0V-10M${PITCH} 0V-10`} stroke={SILVER} strokeWidth={3} />
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={12} fill={options.farads === '100n' ? '#d9903b' : '#2b3a63'} />
        <text x={cx} y={cy} fill={INK} fontSize={10} fontWeight={600} textAnchor="middle" dominantBaseline="central">{{ '100n': '104', '1u': '1µ', '10u': '10µ' }[options.farads ?? '100n']}</text>
        <Pads pins={pins} />
      </>
    );
    case 'button': return (
      <>
        {pins.map((p) => <path key={p.id} d={`M${p.x * PITCH} ${p.y * PITCH}H${cx}`} stroke={SILVER} strokeWidth={4} />)}
        {board('#3b3d43', 3)}
        <circle cx={cx} cy={cy} r={(options.pressed ? 1.45 : 1.75) * MM} fill={options.pressed ? '#000' : '#17181b'} stroke={options.pressed ? '#3e8ef7' : '#5a5d65'} strokeWidth={options.pressed ? 3 : 1.5} />
        <Pads pins={pins} />
      </>
    );
    case 'potentiometer': return (
      <>
        {pins.map((p) => <path key={p.id} d={`M${p.x * PITCH} 0V${b.y + b.h - 4}`} stroke={SILVER} strokeWidth={3} />)}
        {board('#2d62b8')}
        <circle cx={cx} cy={cy} r={3.6 * MM} fill="#e9ebee" /><path transform={`rotate(${options.turn === undefined ? 45 : Number(options.turn) * 2.7 - 135} ${cx} ${cy})`} d={`M${cx} ${cy}V${cy - 22.6}`} stroke="#55575e" strokeWidth={4} strokeLinecap="round" />
        <Pads pins={pins} />
      </>
    );
    default: { // Power sources.
      const look = ({ lipo: ['#c3c8d0', '#3b3d43', '3.7 V'], aa: ['#2b2c31', INK, '4.5 V'], '9v': ['#2b2c31', INK, '9 V'], 'psu-5v': ['#eceef1', '#3b3d43', '5 V'] } as Record<string, [string, string, string]>)[type]!;
      return (
        <>
          <path d={`M0 0H${b.x + 6}`} stroke="#d13b3b" strokeWidth={4} /><path d={`M0 ${PITCH}H${b.x + 6}`} stroke="var(--wire-black)" strokeWidth={4} />
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill={look[0]} stroke="#00000022" />
          {type === 'aa' && [0, 1, 2].map((i) => <g key={i}><rect x={b.x + 10} y={b.y + 12 + i * 148} width={b.w - 24} height={132} rx={10} fill={i % 2 ? '#c8872f' : '#d99a3e'} /><rect x={b.x + (i % 2 ? 10 : b.w - 74)} y={b.y + 12 + i * 148} width={60} height={132} rx={10} fill="#3b3d43" /></g>)}
          {type === '9v' && <rect x={b.x} y={b.y} width={90} height={b.h} rx={6} fill="#d99a3e" />}
          {type === 'lipo' && <rect x={b.x} y={b.y} width={26} height={b.h} rx={6} fill="#d99a3e" />}
          <text x={type === '9v' ? cx + 45 : cx + (type === 'lipo' ? 12 : 0)} y={cy} fill={look[1]} fontSize={type === 'aa' || type === '9v' ? 34 : 24} fontWeight={700} textAnchor="middle" dominantBaseline="central">{look[2]}</text>
          <Pads pins={pins} />
        </>
      );
    }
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
  const x = Math.min(b.x, ...xs) - 10, y = Math.min(b.y, ...ys) - 10;
  const w = Math.max(b.x + b.w, ...xs) + 10 - x, h = Math.max(b.y + b.h, ...ys) + 10 - y;
  return <svg viewBox={`${x} ${y} ${w} ${h}`} className={className} aria-hidden><PartArt type={type} /></svg>;
}
