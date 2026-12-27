import type { ReactNode } from 'react';
import type { PartDef } from '@/model/types';
import { Aerial, Board, BODY, Can, Coil, Crystal, EDGE, Elco, GOLD, Hole, INK, Lead, MARK, Notches, PALE, Pixel, Qfn, Row, SHADE, Smd, Soic, Sot, STEEL, Strip, T, Tact, Tantalum, Terminals, Trace, Trimmer, Usb, Vias } from './partKit';

/** What each part looks like, in mm from the corner of its body. What it shows while code runs is drawn over this, and pins and their names after that. */
type Face = (w: number, h: number, def: PartDef) => ReactNode;

/** The small boards share a layout, so only what differs is given. */
const xiao = (name: string, s3 = false): Face => (w, h) => (
  <>
    <Board x={0} y={0} w={w} h={h} r={2} c="#17181b" />
    <Trace d="M3 9H4.6M3 14H4.6M13.2 9.5H15M13.2 13H15" /><Usb x={4.6} y={-1.3} w={8.6} h={7.3} c />
    <Can x={4.9} y={7.2} w={8} h={9.6} title={name} sub="Seeed XIAO" small={['FCC ID Z4T']} />
    <Tact x={4} y={18} w={2.6} h={2} /><Tact x={11.2} y={18} w={2.6} h={2} /><Smd x={7.4} y={17.5} k="led" /><Smd x={9.3} y={17.5} k="r" />{s3 && <rect x={7.3} y={18.8} width={3.2} height={1.7} rx={0.2} fill={PALE} />}<T x={5.3} y={17.4} s={0.6}>R</T><T x={12.5} y={17.4} s={0.6}>B</T>
  </>
);
const zero = (chip: string, pico = false): Face => (w, h) => (
  <>
    <Board x={0} y={0} w={w} h={h} r={1.2} c="#164a93" /><Vias at={[[5, 19], [13, 19], [5.2, 10.9], [12.9, 10.9]]} />
    <Usb x={4.7} y={-1.3} w={8.6} h={7.3} c />
    {pico ? <>
      <Qfn x={7} y={7.6} w={4} n={9} label="RP" /><Tact x={4.4} y={12.4} w={2.6} h={3.2} /><Tact x={11} y={12.4} w={2.6} h={3.2} /><Pixel x={8} y={13} w={2} />
      <Row x={5} y={7.7} n={3} step={1.1} down k="c" /><Row x={11.6} y={7.7} n={3} step={1.1} down k="c" />
    </> : <>
      <Tact x={4.2} y={7.3} w={2.4} h={3.2} /><Tact x={11.4} y={7.3} w={2.4} h={3.2} /><Pixel x={8} y={7.6} w={2} /><Qfn x={6} y={11.2} w={6} n={9} label={chip} />
      <Row x={4.6} y={18.2} n={3} step={2} k="c" /><Smd x={11} y={18.2} /><rect x={5.8} y={20.8} width={6.4} height={1.8} rx={0.15} fill="#c4472f" /><rect x={5.8} y={20.8} width={0.7} height={1.8} fill={PALE} /><rect x={11.5} y={20.8} width={0.7} height={1.8} fill={PALE} />
    </>}
  </>
);
const pico = (wifi: boolean): Face => (w, h) => (
  <>
    <Board x={0} y={0} w={w} h={h} r={1} c="#12724a" holes={[[4.8, 2], [w - 4.8, 2], [4.8, h - 2], [w - 4.8, h - 2]]} hole={0.95} />
    <Trace d={`M6 22V14H7M${w - 6} 22V15H${w - 7.4}M8 ${h / 2 + 4}V${h - 6}M13 ${h / 2 + 4}V${h - 6}M${w / 2} 17V21`} /><Vias at={[[6.2, 24], [14.6, 24], [6.2, 29.4], [14.6, 29.4]]} />
    <Usb x={w / 2 - 4} y={-1.3} w={8} h={5.6} />
    <Tact x={w / 2 - 2} y={10} w={4} h={3.4} c="#e9e9e6" /><Smd x={5.6} y={5.4} k="led" c="#5fbf6c" /><Soic x={6.4} y={15.4} w={3.4} h={3} n={4} leg={0.5} /><Crystal x={11.6} y={16.2} w={3} h={2} />
    <Row x={5.4} y={9.4} n={3} step={1.3} down k="c" /><Row x={13.8} y={9.4} n={3} step={1.3} down />
    <Qfn x={w / 2 - 3.5} y={h / 2 - 3.5} w={7} n={13} label="RP2040" />
    <Row x={w / 2 - 3.6} y={h / 2 + 4.3} n={5} step={1.6} k="c" />
    {wifi ? <><Can x={w / 2 - 5} y={h / 2 + 6} w={10} h={10} title="Pico W" sub="2022" /><path d={`M${w / 2 - 4} ${h - 1}V${h - 6}h8v5`} fill="none" stroke={GOLD} strokeWidth={0.4} strokeOpacity={0.7} /></> : <><T x={w / 2} y={h - 11} s={1.05} b>Raspberry Pi</T><T x={w / 2} y={h - 9.2} s={1.5} b>Pico</T><T x={w / 2} y={h - 7.4} s={0.8}>© 2020</T></>}
    {[-2.54, 0, 2.54].map((x) => <circle key={x} cx={w / 2 + x} cy={h - 2} r={0.7} fill="#26272b" stroke={GOLD} strokeWidth={0.35} />)}
  </>
);
const header = (def: PartDef, h: number) => { // The strips along an Uno's edges.
  const rows = Map.groupBy(def.pins, (p) => p.side);
  return [...rows].flatMap(([side, pins]) => { const xs = pins.map((p) => (p.x - def.offset.x) * 2.54).sort((a, b) => a - b), y = side === 'top' ? 2.54 : h - 2.54, runs: number[][] = []; for (const x of xs) { const last = runs.at(-1); if (last && x - last.at(-1)! < 3) last.push(x); else runs.push([x]); } return runs.map((r) => <Strip key={`${side}${r[0]}`} x={r[0]! - 1.27} y={y - 1.25} w={r.at(-1)! - r[0]! + 2.54} h={2.5} />); });
};
const blue = '#164a93';

export const FACES: Record<string, Face> = {
  'esp32-devkit': (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} r={1.2} c="#1d1e22" />
      <rect x={w / 2 - 9} y={0} width={18} height={25.5} rx={0.4} fill="#111214" /><Notches x={w / 2 - 9} y={8} n={13} step={1.27} /><Notches x={w / 2 + 9} y={8} n={13} step={1.27} /><Notches x={w / 2 - 5.7} y={25.5} n={10} step={1.27} down={false} />
      <Aerial x={w / 2 - 7} y={1.2} w={14} h={4} />
      <Can x={w / 2 - 8} y={6.5} w={16} h={18} title="ESP32" sub="WROOM-32" small={['FCC ID 2AC7Z-ESPWROOM32', 'CE   R 205-000519']} />
      <Trace d={`M7 27V32H9M${w - 7} 27V34H${w - 9}M${w / 2} 34.6V48M8 40V46M${w - 8} 40V46`} /><Vias at={[[7.4, 28.6], [20.6, 28.2], [9, 38.6], [18.8, 38.8], [14, 45]]} />
      <Sot x={16.3} y={29.6} s={0.62} label="1117" /><Tantalum x={7.4} y={29.6} /><Row x={7.4} y={33} n={2} step={1.2} down k="c" /><Row x={17} y={35.8} n={3} step={1.1} down />
      <Qfn x={w / 2 - 2.29} y={30} w={4.57} n={7} label="CP2102" />
      <Smd x={9.2} y={37} k="t" /><Smd x={12.2} y={37} k="t" /><Smd x={8} y={41.4} k="led" c="#e2574c" /><Smd x={18.4} y={41.4} k="led" c="#4b8bf0" /><Smd x={12.3} y={41} k="d" />
      {([[-1, 'EN'], [1, 'BOOT']] as const).map(([s, name]) => <g key={name}><Tact x={w / 2 + s * 7 - 1.4} y={43.6} w={2.8} h={2.8} /><T x={w / 2 + s * 7} y={47.4} s={0.95}>{name}</T></g>)}
      <Usb x={w / 2 - 4} y={h - 5.4} w={8} h={6} face="down" />
    </>
  ),
  'xiao-esp32c3': xiao('ESP32-C3'), 'xiao-esp32s3': xiao('ESP32-S3', true), 'xiao-esp32c6': xiao('ESP32-C6'),
  'esp32c3-supermini': (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} r={0.9} c="#17181b" /><Trace d="M5 18.6H13M9 17.4V19.8" /><Vias at={[[5.2, 11], [12.8, 11], [5.2, 18], [12.8, 18]]} />
      <Usb x={4.7} y={-1.3} w={8.6} h={7.3} c /><Tact x={4.2} y={7.3} w={3.8} h={2.8} /><Tact x={10} y={7.3} w={3.8} h={2.8} /><T x={6.1} y={10.7} s={0.7}>BOOT</T><T x={11.9} y={10.7} s={0.7}>RST</T>
      <Qfn x={6.2} y={11.6} w={5.6} n={8} label="C3" /><Smd x={9.42} y={7.8} k="led" c="#4b8bf0" up /><Row x={5.6} y={18.2} n={2} step={2} k="c" /><Crystal x={10} y={17.9} w={2.6} h={1.5} />
      <rect x={5.8} y={19.8} width={6.4} height={2} rx={0.15} fill="#c4472f" /><rect x={5.8} y={19.8} width={0.7} height={2} fill={PALE} /><rect x={11.5} y={19.8} width={0.7} height={2} fill={PALE} />
    </>
  ),
  'waveshare-c3-zero': zero('C3'), 'waveshare-s3-zero': zero('S3'), 'waveshare-c6-zero': zero('C6'), 'waveshare-rp2040-zero': zero('RP', true),
  pico: pico(false), 'pico-w': pico(true),
  'arduino-uno': (w, h, def) => (
    <>
      <path d={`M1.5 0H${w - 4.5}L${w - 2} 2.5V${h - 14}L${w} ${h - 12}V${h - 3}L${w - 2.4} ${h}H1.5Q0 ${h} 0 ${h - 1.5}V1.5Q0 0 1.5 0Z`} fill="#0b7a86" /><path d={`M1.6 .4H${w - 4.7}`} stroke="#fff" strokeOpacity={0.2} strokeWidth={0.3} />
      {[[15.2, 2.6], [w - 2.9, 17.8], [w - 2.9, h - 7.6], [14, h - 2.6]].map(([x, y]) => <Hole key={`${x} ${y}`} x={x!} y={y!} r={1.4} />)}
      <Trace d="M12 24H22V30H28M14 27H20V34H28M24 8V16M30 6V13M36 6V11M42 6V12M50 6V14M30 40V44M36 40V45M42 40V46M48 40V45M54 40V46" /><Vias at={[[21, 26], [24, 28], [26, 12], [47, 12], [55, 15], [24, 37], [62, 42]]} />
      {header(def, h)}
      <Usb x={-6} y={9.5} w={16} h={12} face="left" /><rect x={-1.8} y={41} width={13.5} height={9} rx={0.5} fill={BODY} /><rect x={-1.8} y={41} width={3} height={9} rx={0.4} fill="#0d0e10" /><path d="M1.4 41.3H11.3" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.25} />
      <Soic x={14.6} y={15.4} w={5} h={5} n={7} sides="lr" label="16U2" /><Crystal x={14} y={22.6} w={6} h={2.4} label="16.000" />
      <Elco x={16.6} y={34.6} r={2.7} label="47" /><Elco x={16.6} y={41.4} r={2.7} label="47" /><Sot x={20.8} y={38} s={0.85} label="1117" /><Smd x={12.4} y={29} k="d" s={1.3} />
      <Soic x={29} y={32.4} w={35} h={6.4} n={14} sides="tb" leg={0.9} label="ATMEGA328P-PU" /><path d="M29 34.6a1 1 0 0 1 0 2" fill="#0a0b0c" />
      <T x={33} y={19.5} s={4.6} b>UNO</T><T x={33} y={23.6} s={1.5}>ARDUINO  R3</T><path d="M47 18.5c-4-5-8 5 0 0s4 5 0 0" transform="translate(4 1.6)" fill="none" stroke={INK} strokeWidth={0.8} />
      <Tact x={5} y={2.4} w={6} h={5} c="#d13b3b" />
      <Smd x={25} y={12} k="led" c="#f0b429" /><T x={27.6} y={12.4} s={0.9} a="start">L</T><Smd x={25} y={25.5} k="led" c="#f0b429" /><Smd x={25} y={28} k="led" c="#f0b429" /><T x={24.4} y={26} s={0.8} a="end">TX</T><T x={24.4} y={28.5} s={0.8} a="end">RX</T><Smd x={56} y={24.6} k="led" c="#53b567" /><T x={55.4} y={25} s={0.9} a="end">ON</T>
      <Row x={40} y={28} n={5} step={2.2} k="c" /><Row x={21} y={9} n={2} step={2.2} />
      {[0, 1, 2].flatMap((c) => [0, 1].map((r) => <g key={`${c}${r}`}><rect x={61.6 + r * 2.54} y={24 + c * 2.54} width={2.4} height={2.4} rx={0.2} fill="#141518" /><rect x={62.4 + r * 2.54} y={24.8 + c * 2.54} width={0.8} height={0.8} fill={GOLD} /></g>))}
    </>
  ),
  'arduino-nano': (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} r={0.8} c="#0b7a86" /><Trace d="M9 7.5V12M6 18V21M12 18V21M9 28.6V34" /><Vias at={[[5.4, 18.6], [12.8, 18.6], [5.4, 30], [12.8, 30]]} />
      <Usb x={5} y={-1.5} w={8} h={8.5} /><Row x={5} y={8.6} n={4} step={2.1} k="led" /><Tact x={7} y={13} w={4} h={3} c="#e9e9e6" /><T x={9} y={17} s={0.8}>RST</T>
      <Qfn x={5.5} y={21} w={7} n={8} label="328P" leg={0.6} /><Crystal x={6.8} y={30} w={4.4} h={1.9} label="16.0" /><Row x={5} y={18.8} n={2} step={5.8} k="c" />
      <T x={9} y={34.4} s={1.5} b>NANO</T><Row x={5.4} y={36.4} n={4} step={2} />
      {[0, 1, 2].flatMap((c) => [0, 1].map((r) => <g key={`${c}${r}`}><rect x={5.2 + c * 2.54} y={39 + r * 2.54} width={2.4} height={2.4} rx={0.2} fill="#141518" /><rect x={6 + c * 2.54} y={39.8 + r * 2.54} width={0.8} height={0.8} fill={GOLD} /></g>))}
    </>
  ),
  bme280: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#5a3a9a" holes={[[2.6, 2.6], [w - 2.6, 2.6]]} hole={1.2} /><Trace d={`M4 6V7.4M7 5V7.4M${w / 2 + 2} 4V7`} />
      <Can x={w / 2 + 0.5} y={1.1} w={2.5} h={2.5} /><circle cx={w / 2 + 1.1} cy={1.8} r={0.25} fill={BODY} /><T x={6.6} y={5.2} s={1.15} b>BME280</T><Row x={4.9} y={1.4} n={2} step={1.2} down />
    </>
  ),
  mpu6050: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#1f55ad" holes={[[3, 3], [w - 3, 3]]} hole={1.5} /><Trace d={`M6 8V10.6M9 8.4V10.6M12 8V10.6M15 8V10.6`} /><Qfn x={w / 2 - 2} y={4} w={4} n={6} label="6050" />
      <T x={w / 2} y={1.6} s={1.1} b>MPU-6050</T><Row x={6} y={4.4} n={3} step={1.3} down k="c" /><Smd x={13.6} y={4.2} k="led" c="#53b567" /><Row x={13.6} y={5.7} n={2} step={1.3} down /><Smd x={4} y={7.2} k="t" s={0.75} />
      <path d={`M${w - 4.2} 9.2h2.4m-.7-.6l.7.6-.7.6`} fill="none" stroke={INK} strokeWidth={0.22} /><T x={w - 4.9} y={9.2} s={0.8}>X</T>
    </>
  ),
  dht22: (w, h) => (
    <>
      <path d={`M1 3.2V1Q1 0 2 0H${w - 2}Q${w - 1} 0 ${w - 1} 1V3.2H${w}V${h - 0.6}Q${w} ${h} ${w - 0.6} ${h}H.6Q0 ${h} 0 ${h - 0.6}V3.2Z`} fill="#e9ebee" stroke="#c4c8ce" strokeWidth={0.2} /><circle cx={w / 2} cy={1.7} r={1.05} fill="var(--background)" stroke="#c4c8ce" strokeWidth={0.2} />
      {Array.from({ length: 6 }, (_, r) => Array.from({ length: 4 }, (_, c) => <rect key={`${r}${c}`} x={1.7 + c * 3.05} y={4.4 + r * 2.1} width={2.5} height={1.15} rx={0.35} fill="#4a4d55" />))}
      <path d={`M.5 17.4H${w - 0.5}`} stroke="#c4c8ce" strokeWidth={0.25} /><T x={w / 2} y={19.4} s={1.7} c="#4b4e56" b>DHT22</T>
    </>
  ),
  'hc-sr04': (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#1c57a8" holes={[[1.8, 1.8], [w - 1.8, 1.8], [1.8, h - 1.8], [w - 1.8, h - 1.8]]} hole={0.9} />
      {[-1, 1].map((s) => { const x = w / 2 + s * 13; return <g key={s}><circle cx={x} cy={h / 2} r={8} fill={SHADE} /><circle cx={x} cy={h / 2} r={7.7} fill={STEEL} /><circle cx={x} cy={h / 2} r={6.9} fill={PALE} /><circle cx={x} cy={h / 2} r={6.4} fill="#2b2d33" />{[5.4, 4.3, 3.2, 2.1, 1].map((r) => <circle key={r} cx={x} cy={h / 2} r={r} fill="none" stroke="#6b6e76" strokeWidth={0.22} strokeDasharray="0.35 0.25" />)}<path d={`M${x - 4.8} ${h / 2 - 4.6}A6.7 6.7 0 0 1 ${x} ${h / 2 - 6.65}`} fill="none" stroke="#fff" strokeOpacity={0.8} strokeWidth={0.4} strokeLinecap="round" /></g>; })}
      <T x={w / 2} y={1.7} s={1.15} b>HC-SR04</T><Crystal x={w / 2 - 4.2} y={3.6} w={8.4} h={3.4} label="4.000" /><Smd x={w / 2 - 0.9} y={8.6} k="t" /><Row x={w / 2 - 3.6} y={11.4} n={2} step={1.3} down /><Row x={w / 2 + 1.9} y={11.4} n={2} step={1.3} down k="c" /><T x={9.4} y={h - 1.1} s={1}>T</T><T x={w - 9.4} y={h - 1.1} s={1}>R</T>
    </>
  ),
  pir: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#1c7a49" holes={[[2.4, h / 2 - 1], [w - 2.4, h / 2 - 1]]} hole={1} />
      <g transform={`translate(${w / 2} ${h / 2 - 1.8}) scale(.84) translate(${-w / 2} ${1 - h / 2})`}>
      <rect x={w / 2 - 11.5} y={h / 2 - 12.5} width={23} height={23} rx={1.2} fill="#e4e6e9" /><circle cx={w / 2} cy={h / 2 - 1} r={11} fill="#f4f5f6" stroke="#cfd2d7" strokeWidth={0.25} />
      {[[0, 0], ...Array.from({ length: 6 }, (_, i) => [4.1, i * 60]), ...Array.from({ length: 12 }, (_, i) => [7.9, i * 30 + 15])].map(([r, a], i) => <circle key={i} cx={w / 2 + r! * Math.cos(a! * Math.PI / 180)} cy={h / 2 - 1 + r! * Math.sin(a! * Math.PI / 180)} r={2} fill="#fff" stroke="#d6d9dd" strokeWidth={0.2} />)}
      <path d={`M${w / 2 - 7.4} ${h / 2 - 6.4}A9.2 9.2 0 0 1 ${w / 2 - 1} ${h / 2 - 10.1}`} fill="none" stroke="#fff" strokeWidth={0.7} strokeLinecap="round" />
      </g>
    </>
  ),
  soil: (w, h) => (
    <>
      <path d={`M.6 0H${w - 0.6}Q${w} 0 ${w} .6V${h - 7.6}L${w / 2} ${h}L0 ${h - 7.6}V.6Q0 0 .6 0Z`} fill="#1a1b1f" /><path d={`M1.2 32H${w - 1.2}V${h - 8}L${w / 2} ${h - 1.6}L1.2 ${h - 8}Z`} fill="#26282d" />
      <path d={`M3 34V${h - 9}M${w - 3} 34V${h - 9}M${w / 2} 34V${h - 6}`} stroke="#3a3d44" strokeWidth={2.2} strokeLinecap="round" /><path d={`M0 30H${w}`} stroke={INK} strokeWidth={0.25} />
      <Soic x={w / 2 - 2} y={13} w={4} h={3.6} n={4} label="555" /><Smd x={5} y={18.6} k="t" /><Row x={13} y={12.6} n={4} step={1.6} down /><Row x={5} y={12.6} n={3} step={1.6} down k="c" /><Vias at={[[9, 20], [12, 21.4], [14.6, 20]]} /><T x={w / 2} y={25} s={1.3} b>Soil moisture</T><T x={w / 2} y={27} s={0.9}>v1.2</T>
    </>
  ),
  relay: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c={blue} /><Trace d="M4 6H8M4 9H7V12M10.8 9H14" />
      <Smd x={8.9} y={2.4} k="led" s={1.05} c="#e2574c" /><T x={9.8} y={4.4} s={0.75}>PWR</T><Smd x={8.6} y={6} k="t" s={1.2} /><Smd x={8.9} y={9.4} k="d" /><Smd x={8.9} y={11.9} label="102" /><Smd x={8.9} y={13.6} k="led" c="#53b567" /><Row x={12.6} y={9} n={3} step={1.7} down />
      <rect x={16} y={1.2} width={19} height={15} rx={0.4} fill="#1b62c4" /><path d="M16.3 15.9V1.5H34.7" fill="none" stroke="#fff" strokeOpacity={0.4} strokeWidth={0.3} /><rect x={17} y={2.2} width={17} height={13} rx={0.3} fill="none" stroke="#fff" strokeOpacity={0.18} strokeWidth={0.2} />
      <T x={25.5} y={4.4} s={1.9} b>SONGLE</T><T x={25.5} y={7.4} s={1.15}>SRD-05VDC-SL-C</T><T x={25.5} y={10} s={1}>10A 250VAC</T><T x={25.5} y={12} s={1}>10A 30VDC</T>
      <Terminals x={37} y={1} w={5.5} h={15.5} n={3} />
    </>
  ),
  l298n: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} r={1} c="#a01f27" holes={[[3, 3], [w - 3, 3]]} hole={1.5} /><Trace d="M14 24V30H8M18 24V34M22 24V33M26 24V34M30 24V30H36" w={0.8} />
      <g><rect x={11.5} y={1} width={20} height={12} rx={0.4} fill="#0f1012" />{Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${12.6 + i * 2.55} 1.2V12.8`} stroke="#33363c" strokeWidth={1} />)}</g>
      <Soic x={13} y={14} w={17} h={5} n={8} sides="tb" leg={1.1} label="L298N" />
      <Elco x={8} y={28.6} r={3.4} label="220" /><Elco x={35} y={28.6} r={3.4} label="220" /><Soic x={18.4} y={27} w={6} h={4} n={3} sides="tb" label="78M05" />
      {[0, 1, 2, 3].map((i) => <g key={i}><Smd x={12.2 + (i % 2) * 15.6} y={21.4 + Math.floor(i / 2) * 1.8} k="d" /></g>)}<Smd x={27} y={27.4} k="led" c="#e2574c" />
      <Terminals x={0.3} y={14} w={7} h={10.4} n={2} mouth="left" /><Terminals x={w - 7.3} y={14} w={7} h={10.4} n={2} mouth="right" /><Terminals x={4} y={34.5} w={16.5} h={7.5} n={3} mouth="down" />
      <Strip x={23.5} y={h - 3.9} w={16.2} h={2.7} />
    </>
  ),
  drv8833: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#4e3080" /><Trace d="M5 4V6M8 4V5M13 4V6M5 10V12M13 10V12" /><Soic x={6.9} y={5.2} w={4.4} h={5.6} n={8} leg={0.6} label="8833" />
      <Row x={13.4} y={5.4} n={4} step={1.4} down k="c" /><Row x={3.6} y={5.4} n={4} step={1.4} down />
    </>
  ),
  'dc-motor': (w, h) => (
    <>
      {[8.7, 11.24].map((y) => <g key={y}><rect x={-1.6} y={y - 0.75} width={2.4} height={1.5} rx={0.2} fill="#c9854f" /></g>)}
      <rect x={28} y={h / 2 - 0.95} width={w - 28} height={1.9} rx={0.4} fill={SHADE} /><path d={`M28.4 ${h / 2 - 0.45}H${w - 0.4}`} stroke="#fff" strokeOpacity={0.8} strokeWidth={0.35} /><rect x={26.6} y={h / 2 - 2.6} width={2} height={5.2} rx={0.4} fill={STEEL} />
      <rect x={3.4} y={0} width={23.8} height={h} rx={1.6} fill="#54575f" /><rect x={3.4} y={1.6} width={23.8} height={3.6} fill="#8b8f98" /><rect x={3.4} y={2.2} width={23.8} height={1.1} fill="#c3c7cd" /><rect x={3.4} y={h - 4} width={23.8} height={2.6} fill="#3a3d44" />
      {[4.6, 23.6].map((x) => <g key={x}><rect x={x} y={5.6} width={0.8} height={3} rx={0.3} fill="#17181b" /><rect x={x} y={h - 8.4} width={0.8} height={3} rx={0.3} fill="#17181b" /></g>)}
      <rect x={0} y={0.5} width={4} height={h - 1} rx={0.8} fill="#e8c91f" /><path d={`M.5 1.2V${h - 1.2}`} stroke="#fff" strokeOpacity={0.45} strokeWidth={0.35} /><rect x={0} y={h / 2 - 3.4} width={1.1} height={6.8} rx={0.3} fill="#c4a512" />
    </>
  ),
  stepper: (w, h) => (
    <>
      <Board x={0} y={0} w={31} h={h} c="#1f6b40" holes={[[2.6, 2.6], [28.4, 2.6], [2.6, h - 2.6], [28.4, h - 2.6]]} hole={1.4} /><Trace d="M10 9H13M10 13H13M10 17H13M10 21H13M21 11H25M21 15H25M21 19H25" />
      <Soic x={13} y={8} w={8} h={19} n={8} leg={1} label="ULN2003AN" /><T x={17} y={4.4} s={1.1} b>28BYJ-48 driver</T>
      {['A', 'B', 'C', 'D'].map((t, i) => <g key={t}><Smd x={8} y={9.2 + i * 3.6} k="led" c="#e2574c" s={1.1} /><T x={7.2} y={9.7 + i * 3.6} s={0.8}>{t}</T></g>)}
      <rect x={24.4} y={8.6} width={5.4} height={15} rx={0.5} fill="#f1f1ee" stroke="#d5d6d3" strokeWidth={0.2} />
      {['#3b7bdc', '#e58bb0', '#e9c22e', '#ee7d27', '#d13b3b'].map((c, i) => <Lead key={c} d={`M27.6 ${11 + i * 2.5}C32 ${11 + i * 2.5} 32 ${13 + i * 1.4} 37 ${13.2 + i * 1.4}`} c={c} w={0.95} />)}
      <rect x={46} y={0.4} width={8} height={h - 0.8} rx={3.4} fill={SHADE} /><Hole x={50} y={2.8} r={1.2} /><Hole x={50} y={h - 2.8} r={1.2} /><circle cx={50} cy={16} r={14} fill={SHADE} /><circle cx={50} cy={16} r={13.6} fill={STEEL} /><circle cx={50} cy={16} r={12.4} fill={PALE} /><rect x={36} y={11.6} width={4} height={8.8} rx={0.6} fill="#2f6fd0" />
      <path d="M41.4 9.4A11 11 0 0 1 50 5" fill="none" stroke="#fff" strokeWidth={0.6} strokeLinecap="round" /><T x={50} y={25.4} s={1.2} c="#6a6d75">28BYJ-48  5V</T>
    </>
  ),
  'ws2812-strip': (w, h, def) => <><Board x={0} y={0} w={w} h={h} r={0.6} c="#17181b" />{def.blocks!.map((b, i) => <g key={i}><Pixel x={b.x} y={b.y} />{i < 7 && <Smd x={b.x + 5.35} y={8.5} k="c" s={0.6} />}</g>)}<Trace d={`M1 1.2H${w - 1}M1 ${h - 1}H${w - 1}`} w={0.8} /></>,
  'ws2812-ring': (w, _, def) => <><path d={`M${w / 2} 0a${w / 2} ${w / 2} 0 1 0 .01 0ZM${w / 2} 7.2a${w / 2 - 7.2} ${w / 2 - 7.2} 0 1 1 -.01 0Z`} fill="#17181b" fillRule="evenodd" /><circle cx={w / 2} cy={w / 2} r={w / 2 - 0.3} fill="none" stroke="#fff" strokeOpacity={0.14} strokeWidth={0.25} />{def.blocks!.map((b, i) => <g key={i} transform={`rotate(${i * 22.5} ${b.x + 2.5} ${b.y + 2.5})`}><Pixel x={b.x} y={b.y} /></g>)}</>,
  'rgb-led': () => <><circle cx={4.3} cy={4.3} r={4.3} fill="#e3e6ea" /><path d="M1.5 7.6A4.3 4.3 0 0 0 7.1 7.6Z" fill="#cdd1d7" /><circle cx={4.3} cy={4.3} r={3.5} fill="#f4f6f8" /><path d="M2.6 5.6V3.4H3.8L4.3 4.2L4.8 3.4H6V5.6" fill="none" stroke={SHADE} strokeWidth={0.4} />{(['#e5484d', '#30a46c', '#3e8ef7'] as const).map((c, i) => <circle key={c} cx={3.5 + i * 0.8} cy={3.1} r={0.32} fill={c} />)}<path d="M1.8 4A2.7 2.7 0 0 1 3.4 1.9" fill="none" stroke="#fff" strokeWidth={0.6} strokeLinecap="round" /></>,
  buzzer: () => <><circle cx={6} cy={6} r={6} fill="#101113" /><circle cx={6} cy={6} r={5.7} fill="#212328" /><circle cx={6} cy={6} r={4.4} fill="none" stroke="#33363c" strokeWidth={0.3} /><circle cx={6} cy={6} r={1.2} fill="#050506" stroke="#41444b" strokeWidth={0.25} /><path d="M1.6 4.2A4.9 4.9 0 0 1 4.4 1.4" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.4} strokeLinecap="round" /><T x={3} y={8.4} s={1.8}>+</T></>,
  lcd1602: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} c="#1c7a49" holes={[[2.4, 2.4], [w - 2.4, 2.4], [2.4, h - 2.4], [w - 2.4, h - 2.4]]} hole={1.3} />
      {Array.from({ length: 16 }, (_, i) => <circle key={i} cx={8 + i * 2.54} cy={2.4} r={0.65} fill="#26272b" stroke={GOLD} strokeWidth={0.35} />)}<T x={62} y={2.6} s={1.3} b>LCD 1602 I²C</T>
      <rect x={4.5} y={5.5} width={71} height={25} rx={0.8} fill="#0f1012" /><path d="M4.8 30.2V5.8H75.2" fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.3} />{[10, 30, 50, 70].flatMap((x) => [5.1, 30.1].map((y) => <rect key={`${x}${y}`} x={x - 1.4} y={y} width={2.8} height={0.8} fill={SHADE} />))}
      <rect x={6.5} y={8} width={67} height={20} rx={0.8} fill="#2350b8" /><path d="M7 27.4V8.5H73" fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.3} />
      {Array.from({ length: 32 }, (_, i) => <rect key={i} x={8 + i % 16 * 4.02} y={9.4 + Math.floor(i / 16) * 9} width={3.25} height={7.6} fill="#fff" fillOpacity={0.05} />)}
    </>
  ),
  tm1637: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} holes={[[2.3, 2.3], [w - 2.3, 2.3], [2.3, h - 2.3], [w - 2.3, h - 2.3]]} hole={1.1} /><rect x={6} y={5} width={30} height={14} rx={0.4} fill="#0c0d0f" /><path d="M6.3 18.7V5.3H35.7" fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.25} /><rect x={7} y={6} width={28} height={12} rx={0.3} fill="#151619" /><T x={w / 2} y={2.6} s={1.3} b>TM1637</T><Row x={8} y={20.6} n={5} step={2.4} /><Smd x={30} y={20.6} k="led" c="#e2574c" /></>,
  max7219: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} /><rect x={9} y={0} width={32} height={32} rx={0.4} fill="#0f1012" /><path d="M9.3 31.7V.3H40.7" fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.3} /><Smd x={5.2} y={2.4} k="c" /><Smd x={5.2} y={4.4} /><Smd x={5.2} y={26.4} k="c" /><Smd x={43.4} y={2.4} /><Smd x={43.4} y={26.4} k="c" /></>,
  st7789: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} holes={[[w - 3, 3], [w - 3, h - 3]]} hole={1.3} /><rect x={8} y={1.6} width={29} height={27.8} rx={0.8} fill="#0c0d10" /><rect x={9} y={3.2} width={24.6} height={24.6} fill="#1a1c21" /><path d="M9 27.8L20 3.2H27L16 27.8Z" fill="#fff" fillOpacity={0.05} /><rect x={35} y={10} width={5.4} height={11} fill="#c98a3a" fillOpacity={0.85} />{Array.from({ length: 7 }, (_, i) => <path key={i} d={`M35.4 ${11.2 + i * 1.45}H40`} stroke="#7a4c17" strokeWidth={0.35} />)}<T x={42.4} y={15.5} s={1.1} turn={90} b>1.3″ IPS</T></>,
  keypad: (w, h, def) => (
    <>
      <rect width={w} height={h} rx={2.4} fill="#1c1d21" /><rect x={0.6} y={0.6} width={w - 1.2} height={h - 1.2} rx={2} fill="none" stroke="#e9eaec" strokeWidth={0.5} />
      {def.blocks!.map((b) => { const red = /[ABCD*#]/.test(b.label!), c = red ? '#c93a3a' : '#2c64c0'; return <g key={b.label}><rect x={b.x} y={b.y} width={b.w} height={b.h} rx={2} fill={c} stroke="#e9eaec" strokeWidth={0.5} /><rect x={b.x + 0.9} y={b.y + 0.9} width={b.w - 1.8} height={b.h - 1.8} rx={1.4} fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={0.3} /><T x={b.x + b.w / 2} y={b.y + b.h / 2} s={6} b>{b.label}</T></g>; })}
      <rect x={23} y={h} width={23} height={3.4} fill="#c9ccd1" />
    </>
  ),
  encoder: (w, h) => <><Board x={0} y={0} w={w} h={h} c="#17181b" holes={[[w - 2.2, 2.2], [w - 2.2, h - 2.2]]} hole={1.2} /><Row x={4.4} y={2.6} n={3} step={1.8} down /><rect x={8.2} y={6} width={14.6} height={1.6} fill={SHADE} /><rect x={8.2} y={11.6} width={14.6} height={1.6} fill={SHADE} /><rect x={9} y={3} width={13} height={13} rx={0.6} fill={STEEL} /><rect x={9.7} y={3.7} width={11.6} height={11.6} rx={0.4} fill={PALE} /><circle cx={15.5} cy={9.5} r={5.4} fill={BODY} /><T x={15.5} y={17.6} s={1} b>KY-040</T></>,
  joystick: (w, h) => <><Board x={0} y={0} w={w} h={h} c="#17181b" holes={[[w - 2.6, 2.6], [w - 2.6, h - 2.6], [7, 2.4], [7, h - 2.4]]} hole={1.3} /><rect x={9} y={2.5} width={21} height={21} rx={1} fill="#26282d" /><path d="M9.3 23.2V2.8H29.7" fill="none" stroke="#fff" strokeOpacity={0.2} strokeWidth={0.25} /><rect x={29.6} y={8} width={4.6} height={10} rx={0.4} fill="#2f6b46" /><rect x={14} y={0.8} width={11} height={3.4} rx={0.4} fill="#2f6b46" /><circle cx={19.5} cy={13} r={9.8} fill="#0d0e10" /><T x={36.4} y={h / 2} s={1.1} turn={90} b>Joystick</T></>,
  'slide-switch': (w, h) => <><rect width={w} height={h} rx={0.35} fill={SHADE} /><rect x={0.2} y={0.2} width={w - 0.4} height={h - 0.4} rx={0.25} fill={STEEL} /><path d={`M.4 .5H${w - 0.4}`} stroke="#fff" strokeOpacity={0.8} strokeWidth={0.2} /><rect x={2.1} y={1.05} width={4.4} height={2.3} rx={0.2} fill="#0d0e10" /></>,
  microsd: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} holes={[[8, 2.4], [8, h - 2.4]]} hole={1.1} /><Trace d="M4 6H12M4 9H13M19 11H25M19 13H25" /><Soic x={13.6} y={9} w={4} h={6} n={7} leg={0.7} label="125A" /><Sot x={12.6} y={17} s={0.6} label="3.3" /><Row x={13} y={3} n={4} step={2.4} /><rect x={24.4} y={3.9} width={16.2} height={16.2} rx={0.6} fill={SHADE} /><Can x={25} y={4.5} w={15} h={15} /><path d="M27 15.6H38M27 17H38" stroke={SHADE} strokeWidth={0.3} /><T x={32.5} y={10.6} s={2} c="#5a5d65" b>microSD</T></>,
  rc522: (w, h) => (
    <>
      <Board x={0} y={0} w={w} h={h} r={1} c={blue} holes={[[6.6, 3], [6.6, h - 3], [w - 3.2, 8], [w - 3.2, h - 8]]} hole={1.5} />
      {[0, 1.3, 2.6, 3.9].map((d) => <rect key={d} x={22 + d} y={3 + d} width={35 - d * 2} height={33 - d * 2} rx={2} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={0.55} />)}
      <Qfn x={9} y={15} w={6} n={8} label="RC522" /><Crystal x={9} y={23} w={7} h={2.8} label="27.12" /><Row x={17.4} y={12} n={6} step={1.8} down k="c" /><Row x={10} y={11.6} n={3} step={2.2} /><Smd x={10} y={28.6} k="led" c="#e2574c" /><T x={39.5} y={h / 2 - 1.4} s={2.6} b>RFID-RC522</T><T x={39.5} y={h / 2 + 1.8} s={1.3}>13.56 MHz</T>
    </>
  ),
  ds18b20: () => <><path d="M.3 3.2V2.6A2.3 2.3 0 0 1 4.9 2.6V3.2Q4.9 4.6 4.5 4.6H.7Q.3 4.6 .3 3.2Z" fill={BODY} /><path d="M.7 2.6A1.95 1.95 0 0 1 2.6 .7" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.25} strokeLinecap="round" /><path d="M.7 4.4H4.5" stroke={EDGE} strokeWidth={0.3} /><T x={2.6} y={2.6} s={0.82} c={MARK}>18B20</T></>,
  ldr: (w, h) => <><rect width={w} height={h} rx={h / 2} fill="#c79a55" /><rect x={0.2} y={0.2} width={w - 0.4} height={h - 0.4} rx={h / 2} fill="#edd3a0" /><path d="M1 1.1H4.1V1.75H1V2.4H4.1V3.05H1" fill="none" stroke="#b4402c" strokeWidth={0.4} strokeLinejoin="round" /><circle cx={0.75} cy={h / 2} r={0.32} fill={SHADE} /><circle cx={w - 0.75} cy={h / 2} r={0.32} fill={SHADE} /></>,
  ds3231: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} holes={[[6.4, 2.4], [6.4, h - 2.4]]} hole={1.2} /><Trace d="M4 9H8M4 12H8M20 10H22" /><Soic x={9.6} y={6} w={8.8} h={8} n={8} leg={0.8} label="DS3231" /><Soic x={10.6} y={16.6} w={5} h={3.2} n={4} sides="tb" leg={0.5} label="24C32" /><Row x={10} y={2.4} n={4} step={2.3} /><circle cx={29.5} cy={11} r={9.8} fill={SHADE} /><circle cx={29.5} cy={11} r={9.4} fill={PALE} /><circle cx={29.5} cy={11} r={8.2} fill="none" stroke={STEEL} strokeWidth={0.4} /><T x={29.5} y={9} s={2.4} c="#6a6d75" b>+</T><T x={29.5} y={12} s={1.7} c="#6a6d75" b>CR2032</T><T x={29.5} y={14.2} s={1.1} c="#6a6d75">3V</T><rect x={27.4} y={0} width={4.2} height={2.6} rx={0.3} fill={STEEL} /></>,
  npn: () => <><path d="M.3 3.6V2.5A2.3 2.3 0 0 1 4.9 2.5V3.6Q4.9 3.9 4.6 3.9H.6Q.3 3.9 .3 3.6Z" fill={BODY} /><path d="M.7 2.5A1.95 1.95 0 0 1 2.6 .6" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.25} strokeLinecap="round" /><T x={2.6} y={2} s={0.8} c={MARK}>2N</T><T x={2.6} y={2.95} s={0.8} c={MARK}>2222</T></>,
  mosfet: (w, h) => <><Board x={0} y={0} w={w} h={h} c="#17181b" holes={[[4, 2.4], [4, h - 2.4]]} hole={1.1} /><Trace d="M12.6 6H22M12.6 11H22" w={1.2} />{[1.6, 9].map((y) => <Sot key={y} x={7} y={y + 1} s={0.92} label="D4184" />)}<Row x={15} y={3} n={2} step={2.4} /><Smd x={18} y={13.4} k="led" c="#e2574c" /><Smd x={15} y={13.4} label="103" /><T x={18} y={8.5} s={1.2} b>MOSFET</T><Terminals x={23} y={0.6} w={10.4} h={15.8} n={4} c="#3b8a50" /></>,
  diode: (w, h) => <><path d={`M-2.4 ${h / 2}H${w + 2.4}`} stroke={STEEL} strokeWidth={0.7} /><rect width={w} height={h} rx={0.35} fill={BODY} /><path d={`M.3 .45H${w - 0.3}`} stroke="#fff" strokeOpacity={0.3} strokeWidth={0.3} strokeLinecap="round" /><rect x={4} width={0.75} height={h} fill={PALE} /></>,
  'level-shifter': (w, h) => <><Board x={0} y={0} w={w} h={h} r={0.6} c="#b01f28" />{[2.6, 5.5, 8.4, 11.3].map((x) => <Smd key={x} x={x} y={5} k="t" s={0.95} />)}{[1.6, 4.6, 7.5, 10.4, 13].map((x) => <Smd key={x} x={x + 0.4} y={7.2} up s={0.7} label="103" />)}</>,
  tp4056: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} /><Usb x={-1} y={4.6} w={7.5} h={8} face="left" c /><Soic x={11.8} y={5.4} w={5} h={4.4} n={4} sides="tb" leg={0.9} label="4056" /><Soic x={18.4} y={6} w={2.2} h={3} n={3} leg={0.5} label="01A" /><Smd x={8} y={2.6} k="led" c="#e2574c" /><Smd x={10.6} y={2.6} k="led" c="#4b8bf0" /><Row x={8} y={12.6} n={4} step={2.4} k="c" /><Smd x={18.4} y={12.6} label="122" /><Smd x={8.2} y={6} up label="R4" /></>,
  mt3608: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} /><Trace d="M4 3H8M4 14H12M28 3H32M20 14H32" w={1.1} /><Coil x={7} y={5} w={7} label="220" /><Trimmer x={17} y={1} w={10} h={5} long /><Soic x={18.4} y={9} w={2.4} h={3} n={3} leg={0.7} label="B628" /><Smd x={23} y={9.4} k="d" s={1.5} /><Smd x={15.4} y={8} k="c" up s={1.2} /><Smd x={28.8} y={8} k="c" up s={1.2} /><Row x={22.8} y={13} n={2} step={2.4} /><T x={11} y={14.6} s={1.1} b>MT3608</T></>,
  ams1117: (w, h) => <><Board x={0} y={0} w={w} h={h} c={blue} holes={[[w - 3, h / 2]]} hole={1.3} /><Trace d="M4 5.6H9M15.6 5.6H19" w={1} /><Sot x={9} y={3.2} label="AMS1117" /><Tantalum x={5} y={4} up label="10" /><Tantalum x={19.4} y={4} up label="10" /><Smd x={6.6} y={8.8} k="led" c="#e2574c" /></>,
};
FACES['buzzer-active'] = (w, h, d) => <>{FACES.buzzer!(w, h, d)}<circle cx={6} cy={6} r={3} fill="#eceef1" /><path d="M4 6H8" stroke="#b9bcc2" strokeWidth={0.4} /></>;

/** A bare chip in a circuit: its body with a leg to every pin, so there's room to wire it. */
export function chipFace(w: number, h: number, def: PartDef): ReactNode {
  const legs = def.pins.filter((p) => !p.hidden).map((p) => ({ x: (p.x - def.offset.x) * 2.54, y: (p.y - def.offset.y) * 2.54, side: p.side })), name = def.blocks?.[0]?.label ?? '', shown = legs.filter((p, i) => legs.findIndex((q) => q.x === p.x && q.y === p.y) === i);
  const inside = 2.3, low = Math.min(h / 2 - 0.9, 0.5), body = { x: inside, y: low, w: w - inside * 2, h: h - low * 2 };
  return (
    <>
      {shown.map((p, i) => <path key={i} d={p.side === 'left' ? `M${p.x} ${p.y}H${inside + 0.5}` : p.side === 'right' ? `M${p.x} ${p.y}H${w - inside - 0.5}` : `M${p.x} ${p.y}V${h / 2}`} stroke={STEEL} strokeWidth={0.9} />)}
      {def.look === 'can' ? <><rect {...{ x: body.x, y: body.y, width: body.w, height: body.h }} rx={0.4} fill="#111214" /><Aerial x={body.x + 3.4} y={body.y + 0.8} w={body.w - 6.8} h={3} /><Can x={body.x + 2.6} y={body.y + 4.6} w={body.w - 5.2} h={body.h - 5.6} title={name} sub="WROOM" /></>
        : def.look === 'metal' ? <Can x={body.x} y={body.y} w={body.w} h={body.h} />
          : <><rect x={body.x} y={body.y} width={body.w} height={body.h} rx={0.35} fill={def.type === 'jst-battery' ? '#f1f1ee' : BODY} /><path d={`M${body.x + 0.3} ${body.y + body.h - 0.3}V${body.y + 0.3}H${body.x + body.w - 0.3}`} fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={0.25} />{h > 3 && <circle cx={body.x + 1} cy={body.y + 1} r={0.4} fill="#4a4d55" />}</>}
      {def.look !== 'can' && <T x={w / 2} y={h / 2} s={Math.min(1.7, body.h * 0.5)} c={def.look === 'metal' || def.type === 'jst-battery' ? '#4b4e56' : MARK} b>{name}</T>}
    </>
  );
}
