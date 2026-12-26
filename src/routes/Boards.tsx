import { useEffect, useState } from 'react';
import { dither } from '@/lib/inks';
import { autoroute } from '@/model/autoroute';
import { blankCircuit } from '@/model/circuits';
import { type CircuitChange, editCircuit } from '@/model/edit';
import { blankPcb, syncPcb } from '@/model/pcb';

/** Parts by type, and the pins to join. Made into real boards, with real tracks, by the same code as in the editors. */
type Recipe = { parts: Record<string, string>; wires: [string, string][] };
const RECIPES: Recipe[] = [
  { parts: { esp: 'esp32-devkit', air: 'bme280', led: 'led', r: 'resistor' }, wires: [['air.VCC', 'esp.3V3'], ['air.GND', 'esp.GND'], ['air.SDA', 'esp.21'], ['air.SCL', 'esp.22'], ['esp.23', 'r.1'], ['r.2', 'led.A'], ['led.K', 'esp.GND']] },
  { parts: { pico: 'pico', knob: 'potentiometer', b: 'button' }, wires: [['knob.1', 'pico.GND'], ['knob.OUT', 'pico.GP26'], ['knob.3', 'pico.3V3'], ['b.A', 'pico.GP15'], ['b.B', 'pico.GND']] },
  { parts: { eye: 'hc-sr04', led: 'led', r: 'resistor', b: 'button' }, wires: [['eye.TRIG', 'b.A'], ['eye.GND', 'led.K'], ['r.2', 'led.A'], ['eye.VCC', 'r.1']] },
  { parts: { screen: 'oled', b: 'button', c: 'button', k: 'potentiometer' }, wires: [['screen.GND', 'b.B'], ['b.B', 'c.B'], ['screen.VCC', 'k.3'], ['k.1', 'c.B']] },
  { parts: { uno: 'arduino-uno', led: 'led', r: 'resistor' }, wires: [['uno.13', 'r.1'], ['r.2', 'led.A'], ['led.K', 'uno.GND']] },
  { parts: { esp: 'esp32-devkit', screen: 'oled', tilt: 'mpu6050' }, wires: ['screen', 'tilt'].flatMap((d): [string, string][] => [[`${d}.VCC`, 'esp.3V3'], [`${d}.GND`, 'esp.GND'], [`${d}.SDA`, 'esp.21'], [`${d}.SCL`, 'esp.22']]) },
];
/** Middle of each board: across from the middle of the window, and down from the top, in hundredths of it. `from` is where it's seen from. */
const PLACES = [
  { x: -34, y: 17, size: 288, from: [-0.45, 1, 0.6], tilt: -8 },
  { x: 43, y: 52, size: 240, from: [0.5, 1, 0.75], tilt: 6 },
  { x: -43, y: 52, size: 224, from: [0.55, 1, 0.5], tilt: 9 },
  { x: 34, y: 16, size: 256, from: [-0.6, 1, 0.45], tilt: 7 },
  { x: -33, y: 86, size: 288, from: [-0.25, 1, 0.8], tilt: 5 },
  { x: 34, y: 87, size: 304, from: [0.4, 1, 0.6], tilt: -7 },
] as const;

type Shots = { dots: string; photo: string };
type From = readonly [number, number, number];
const taken = new Map<string, Promise<Shots | null>>();
async function shoot(i: number, size: number, from: From): Promise<Shots | null> {
  const { still } = await import('@/three/stage');
  const { parts, wires } = RECIPES[i]!;
  const changes: CircuitChange[] = [...Object.entries(parts).map(([id, type]) => ({ op: 'add_part' as const, id, type })), ...wires.map(([a, b]) => ({ op: 'connect' as const, from: a, to: b }))];
  const circuit = editCircuit(blankCircuit(), changes), { pcb } = autoroute(syncPcb(blankPcb('sign-in'), circuit), circuit);
  const photo = await still(pcb, circuit, size * 2, size * 2, from);
  return { photo: photo.toDataURL('image/webp', 0.9), dots: dither(photo, size / 2, size / 2).toDataURL() };
}

/** Pictures of a board, once they're made. */
function useShots(i: number, size: number, from: From) {
  const [shots, setShots] = useState<Shots | null>(null);
  useEffect(() => {
    let on = true;
    const key = `${i} ${size}`;
    if (!taken.has(key)) taken.set(key, shoot(i, size, from).catch(() => null)); // Without WebGL there's just the words.
    void taken.get(key)!.then((s) => { if (on) setShots(s); });
    return () => { on = false; };
  }, [i, size, from]);
  return shots;
}
const PICTURE = 'absolute inset-0 size-full transition-opacity duration-300';
const Pictures = ({ dots, photo }: Shots) => (
  <>
    <img src={dots} alt="" draggable={false} className={`${PICTURE} [image-rendering:pixelated] group-hover:opacity-0`} />
    <img src={photo} alt="" draggable={false} className={`${PICTURE} opacity-0 group-hover:opacity-100`} />
  </>
);

function Board({ i }: { i: number }) {
  const { x, y, size, tilt, from } = PLACES[i]!, shots = useShots(i, size, from);
  if (!shots) return null;
  return (
    <div className="enter-pop absolute" style={{ width: size, height: size, left: `calc(50% + ${x}vw - ${size / 2}px)`, top: `calc(${y}% - ${size / 2}px)`, animationDuration: '600ms' }}>
      <div className="group size-full motion-safe:animate-[bb-float_7s_ease-in-out_infinite_alternate]" style={{ rotate: `${tilt}deg`, animationDelay: `${i * -2.3}s` }}>
        <Pictures {...shots} />
      </div>
    </div>
  );
}

const WIDE = '(min-width: 1000px) and (min-height: 600px)';
/** Boards floating around the sign-in form, where there's room. They turn real under the pointer. */
export function Boards() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE), check = () => setWide(query.matches);
    query.addEventListener('change', check);
    return () => query.removeEventListener('change', check);
  }, []);
  return wide && <div aria-hidden className="absolute inset-0 overflow-hidden">{PLACES.map((_, i) => <Board key={i} i={i} />)}</div>;
}

const EMPTY = { projects: 5, project: 0, missing: 1 }, FRONT: From = [-0.4, 1, 0.62];
/** One board above the words, for a page with nothing on it. Its room is kept while it's made, so that nothing jumps. */
export function EmptyBoard({ of }: { of: keyof typeof EMPTY }) {
  const shots = useShots(EMPTY[of], 208, FRONT);
  return (
    <div aria-hidden className="size-52 max-h-[34vh] max-w-[34vh] shrink-0">
      {shots && <div className="enter-pop size-full"><div className="group relative size-full motion-safe:animate-[bb-float_7s_ease-in-out_infinite_alternate]"><Pictures {...shots} /></div></div>}
    </div>
  );
}
