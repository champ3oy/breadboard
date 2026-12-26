import { familyOf } from './boards.ts';
import { defOf, pinNumber } from './catalog.ts';
import { buildNets, type Net, type Nets } from './nets.ts';
import { CONVERTERS } from './modules.ts';
import type { Circuit, Part, PartDef } from './types.ts';

/**
 * The electricity around a board while its code runs. The code itself runs elsewhere (server/simulator.ts) and says
 * what it does to each pin. This works out what that does to the parts, and what the board's pins then feel.
 */

/** What the code has set a pin to. `duty` is the share of the time it's high; `hz` is there for a steady pulse. */
export type PinState = { mode: 'in' | 'out' | 'up' | 'down'; duty: number; hz?: number };
/** Settings you can change while it runs, by part and then by name. */
export type Controls = Map<string, Record<string, number>>;

export type Control = { key: string; label: string; min: number; max: number; step: number; unit: string; initial: number };
const CLIMATE: Control[] = [
  { key: 'celsius', label: 'Temperature', min: -20, max: 60, step: 0.5, unit: '°C', initial: 21.5 },
  { key: 'humidity', label: 'Humidity', min: 0, max: 100, step: 1, unit: '%', initial: 48 },
];
const CONTROLS: Record<string, Control[]> = {
  'bme280-chip': [...CLIMATE, { key: 'pressure', label: 'Pressure', min: 950, max: 1050, step: 1, unit: 'hPa', initial: 1013 }],
  bme280: [...CLIMATE, { key: 'pressure', label: 'Pressure', min: 950, max: 1050, step: 1, unit: 'hPa', initial: 1013 }],
  dht22: CLIMATE,
  mpu6050: [
    { key: 'roll', label: 'Tilt sideways', min: -90, max: 90, step: 1, unit: '°', initial: 0 },
    { key: 'pitch', label: 'Tilt forward', min: -90, max: 90, step: 1, unit: '°', initial: 0 },
  ],
  'hc-sr04': [{ key: 'cm', label: 'Distance', min: 2, max: 400, step: 1, unit: 'cm', initial: 100 }],
  'waveshare-s3-amoled-175': [
    { key: 'roll', label: 'Tilt sideways', min: -90, max: 90, step: 1, unit: '°', initial: 0 },
    { key: 'pitch', label: 'Tilt forward', min: -90, max: 90, step: 1, unit: '°', initial: 0 },
  ],
  potentiometer: [{ key: 'turn', label: 'Knob', min: 0, max: 100, step: 1, unit: '%', initial: 50 }],
  ds18b20: [{ key: 'celsius', label: 'Temperature', min: -55, max: 125, step: 0.5, unit: '°C', initial: 21.5 }],
  ds3231: [{ key: 'celsius', label: 'Temperature', min: -40, max: 85, step: 0.5, unit: '°C', initial: 21.5 }],
  ldr: [{ key: 'lux', label: 'Light', min: 0, max: 1000, step: 5, unit: 'lux', initial: 300 }],
  joystick: [
    { key: 'x', label: 'Left and right', min: -100, max: 100, step: 1, unit: '%', initial: 0 },
    { key: 'y', label: 'Up and down', min: -100, max: 100, step: 1, unit: '%', initial: 0 },
  ],
  encoder: [{ key: 'clicks', label: 'Turned by', min: -100, max: 100, step: 1, unit: 'clicks', initial: 0 }],
  soil: [{ key: 'wet', label: 'Moisture', min: 0, max: 100, step: 1, unit: '%', initial: 40 }],
};
export const controlsOf = (type: string): Control[] => CONTROLS[type] ?? [];
/** Parts you press or set off, rather than set to a number. */
export const TOGGLES: Record<string, { key: string; label: string; hold: boolean; idle?: string; on?: string }> = {
  'waveshare-s3-amoled-175': { key: 'pressed', label: 'BOOT button', hold: true, idle: 'Hold the BOOT button' },
  button: { key: 'pressed', label: 'Press', hold: true },
  pir: { key: 'moving', label: 'Movement', hold: false, idle: 'Nobody’s moving', on: 'Someone’s moving' },
  encoder: { key: 'pressed', label: 'Press', hold: true },
  joystick: { key: 'pressed', label: 'Press', hold: true },
  'slide-switch': { key: 'right', label: 'Position', hold: false, idle: 'At the 1 side', on: 'At the 2 side' },
  rc522: { key: 'near', label: 'Card', hold: false, idle: 'No card near', on: 'A card is near' },
  microsd: { key: 'out', label: 'Card', hold: false, idle: 'The card is in', on: 'The card is out' },
};
export const settingOf = (controls: Controls, part: Part, key: string): number => controls.get(part.id)?.[key] ?? controlsOf(part.type).find((c) => c.key === key)?.initial ?? 0;

/** The keys of a keypad, by the number its `key` setting has. 0 is no key. */
export const KEYS = '123A456B789C*0#D';
export const logicOf = (board: string) => (familyOf(board) === 'uno' ? 5 : 3.3);

// ---------------------------------------------------------------- Modules the code talks to

/** What the code reaches through pins. `a`, `b`, `address` and `more` are what the simulated chip is told, in its own order. `why` says what keeps it from answering. */
export type Device = { id: number; part: Part; board: string; kind: string; a: number; b: number; address: number; more?: number[]; why?: string };
/** Which pins each kind of module is reached by. A question mark means it can do without. Numbers are passed on as they are. */
const REACH: Record<string, [kind: string, ...pins: (string | number)[]]> = {
  dht22: ['climate', 'DATA'], 'hc-sr04': ['sonar', 'TRIG', 'ECHO'],
  st7789: ['st7789', 'CLK', 'DIN', -1, 'CS', 'DC', 'RST?', 'BL?'], rc522: ['rc522', 'SCK', 'MOSI', 'MISO', 'SDA', 'RST?'], microsd: ['sd', 'SCK', 'MOSI', 'MISO', 'CS'],
  tm1637: ['tm1637', 'CLK', 'DIO'], stepper: ['stepper', 'IN1', 'IN2', 'IN3', 'IN4'], encoder: ['encoder', 'CLK', 'DT'],
  keypad: ['keypad', 'R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4?'],
};
/** The I2C modules that answer, and what each is called where it runs. */
const ANSWERS: Record<string, string> = { oled: 'screen', bme280: 'bme280', 'bme280-chip': 'bme280', mpu6050: 'mpu6050', lcd1602: 'lcd1602', ds3231: 'ds3231' };
/** Whether the simulator can't act a part out: someone's own part, or a chip that only matters on a real board. */
export const silent = (type: string) => type.startsWith('own:') || type === 'ch340c' || (!!defOf(type).i2c && !ANSWERS[type]);
/** How many lights there are on each strip. */
export const LIGHTS: Record<string, number> = { 'ws2812-strip': 8, 'ws2812-ring': 16, 'ws2812b-chip': 1 };

function boardPinOn(net: Net | undefined, board: Part): number | undefined {
  for (const n of net?.nodes ?? []) if (n.part.id === board.id) { const p = pinNumber(board.type, n.pin.id); if (p !== undefined) return p; }
  return undefined;
}
/** The nets a signal carries on to: through a resistor or a level shifter. */
function beyond(nets: Nets, net: Net): Net[] {
  return net.nodes.flatMap((n) => {
    const other = n.part.type === 'resistor' ? (n.pin.id === '1' ? '2' : '1') : n.part.type === 'level-shifter' && /^[LH]V\d$/.test(n.pin.id) ? `${n.pin.id[0] === 'L' ? 'H' : 'L'}${n.pin.id.slice(1)}` : undefined;
    if (!other) return [];
    const far = nets.of(n.part.id, other);
    return far.nodes.some((m) => m.pin.kind === 'ground' || m.pin.kind.startsWith('power')) ? [] : [far];
  });
}
/** The board pin a module's pin reaches, straight or through a resistor, such as a voltage divider's, or a level shifter. */
function reaches(nets: Nets, part: Part, pin: string, board: Part): number | undefined {
  const start = nets.of(part.id, pin);
  return [start, ...beyond(nets, start)].map((net) => boardPinOn(net, board)).find((p) => p !== undefined);
}
/** Modules in a chain, where each one's DOUT feeds the next: the first of them, and how far along this one is. */
function chain(nets: Nets, part: Part, passed = 0): { head: Part; before: Part[] } {
  const feeder = nets.of(part.id, 'DIN').nodes.find((n) => n.part.id !== part.id && n.pin.id === 'DOUT')?.part;
  if (!feeder || passed > 20) return { head: part, before: [] };
  const c = chain(nets, feeder, passed + 1);
  return { head: c.head, before: [...c.before, feeder] };
}

export function devicesOf(circuit: Circuit, nets: Nets, board: Part): Device[] {
  const list: Device[] = [];
  const add = (part: Part, kind: string, pins: (string | number)[], from: Part = part) => {
    const missing = pins.filter((p): p is string => typeof p === 'string' && !p.endsWith('?') && reaches(nets, from, p, board) === undefined);
    const at = pins.map((p) => (typeof p === 'number' ? p : reaches(nets, from, p.replace('?', ''), board) ?? -1)), [a = -1, b = -1, address = 0, ...more] = at;
    list.push({ id: list.length + 1, part, board: board.id, kind, a, b, address, ...(more.length && { more }), ...(missing.length && { why: `${missing.join(' and ')} ${missing.length > 1 ? 'don’t' : 'doesn’t'} reach a pin on the board` }) });
  };
  for (const c of defOf(board.type).onboard ?? []) list.push({ id: list.length + 1, part: board, board: board.id, ...c });
  let sensors = 0;
  for (const part of circuit.parts) {
    const { i2c } = defOf(part.type), known = REACH[part.type];
    if (i2c && ANSWERS[part.type]) {
      const alt = i2c.altPin && nets.of(part.id, i2c.altPin).nodes.some((n) => n.part.id !== part.id && n.pin.kind.startsWith('power') || n.part.id === part.id && n.pin.kind === 'power-in');
      add(part, ANSWERS[part.type]!, ['SDA', 'SCL', alt ? i2c.altAddress! : i2c.address]);
    } else if (known) add(part, known[0], known.slice(1));
    else if (part.type === 'ds18b20') add(part, 'ds18b20', ['DQ', ++sensors]);
    else if (LIGHTS[part.type]) { const { head, before } = chain(nets, part); add(part, 'pixels', ['DIN', LIGHTS[part.type]!, before.reduce((n, p) => n + (LIGHTS[p.type] ?? 0), 0)], head); }
    else if (part.type === 'max7219') { const { head, before } = chain(nets, part); add(part, 'max7219', ['CLK', 'DIN', -1, 'CS', before.length], head); }
  }
  return list;
}

/** What a module's settings are called where it runs. */
export function readingsOf({ part, kind }: Pick<Device, 'part' | 'kind'>, controls: Controls): [key: string, value: number][] {
  if (kind === 'amoled' || kind === 'pcf85063') return [];
  if (kind === 'touch') return ['x', 'y', 'touched'].map((k) => [k, settingOf(controls, part, k)]);
  if (kind === 'mpu6050' || kind === 'qmi8658') {
    const [r, p] = ['roll', 'pitch'].map((k) => settingOf(controls, part, k) * Math.PI / 180) as [number, number];
    return [['ax', -Math.sin(p)], ['ay', Math.sin(r) * Math.cos(p)], ['az', Math.cos(r) * Math.cos(p)]];
  }
  if (kind === 'keypad') return [['key', settingOf(controls, part, 'key')]];
  if (kind === 'rc522' || kind === 'sd') return [[TOGGLES[part.type]!.key, settingOf(controls, part, TOGGLES[part.type]!.key)]];
  return controlsOf(part.type).map((c) => [c.key, settingOf(controls, part, c.key)]);
}

// ---------------------------------------------------------------- Solving the circuit

/** Forward voltage of each colour of LED. */
const DROP: Record<string, number> = { red: 1.9, yellow: 2, green: 2.1, blue: 3, white: 3 };
const LEAK = 1e-9, PULL = 45_000, DRIVE = 25;
const INNER: Record<string, number> = { lipo: 0.15, aa: 0.5, '9v': 2, 'psu-5v': 0.05 };

export type Solution = {
  /** Current through each LED in mA, averaged over a pulse, and the most it reaches. An RGB LED has one for each colour, as `id:R`. */
  leds: Map<string, { mA: number; peak: number }>;
  /** Whether each part that needs a supply has the right one. */
  powered: Map<string, boolean>;
  /** The average voltage across each motor and buzzer. */
  across: Map<string, number>;
  /** The share of the time a relay is pulled in. */
  pulled: Map<string, number>;
  /** What the circuit does to each wired board pin, seen without the pin's own pull-up. `ohms` below zero: nothing holds it. */
  pins: Map<number, { volts: number; ohms: number }>;
};
export type BoardPins = Map<string, Map<number, PinState>>;
export type Solved = Omit<Solution, 'pins'> & { pins: Map<string, Solution['pins']> };

type Branch = { a: number; b: number; ohms: number; volts?: number };

/** Inverts a square matrix in place of a library. Nodes always leak a little to ground, so there's an answer. */
function invert(m: Float64Array[], n: number): Float64Array[] {
  const inv = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n); r[i] = 1; return r; });
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    [m[c], m[p]] = [m[p]!, m[c]!];
    [inv[c], inv[p]] = [inv[p]!, inv[c]!];
    const d = m[c]![c]!;
    for (let k = 0; k < n; k++) { m[c]![k]! /= d; inv[c]![k]! /= d; }
    for (let r = 0; r < n; r++) {
      const f = m[r]![c]!;
      if (r === c || !f) continue;
      for (let k = 0; k < n; k++) { m[r]![k]! -= f * m[c]![k]!; inv[r]![k]! -= f * inv[c]![k]!; }
    }
  }
  return inv;
}

/**
 * Something that changes what it does with the voltages around it: a light, a transistor, a relay. `decide` looks at the
 * voltages and says which state that puts it in, and `branches` is what it is while it's in that state.
 */
type Element = { part: Part; decide: (v: (node: number) => number, controls: Controls) => number; branches: (state: number, controls: Controls) => Branch[]; amps?: (state: number, v: (node: number) => number) => number; key?: string };

/** Prepares a circuit with one board, then solves it for whatever the pins and settings are. */
export function solver(circuit: Circuit, board: Part, nets = buildNets(circuit)) {
  const solve = circuitSolver(circuit, [board], nets);
  return (pins: Map<number, PinState>, controls: Controls): Solution => { const s = solve(new Map([[board.id, pins]]), controls); return { ...s, pins: s.pins.get(board.id)! }; };
}

/** The same for any number of boards, which share the wires between them. */
export function circuitSolver(circuit: Circuit, boards: Part[], nets = buildNets(circuit)) {
  const index = new Map<string, number>();
  const at = (part: Part, pin: string) => { const id = nets.of(part.id, pin).id; let i = index.get(id); if (i === undefined) index.set(id, i = index.size); return i; };
  const groundOf = (part: Part) => { const g = defOf(part.type).pins.find((p) => p.kind === 'ground'); return g ? at(part, g.id) : -1; };
  const wired = (part: Part, pin: string) => nets.wired.has(`${part.id}:${pin}`);

  const fixed: Branch[] = [], elements: Element[] = [], loads: { part: Part; vcc: number; gnd: number; range: [number, number] }[] = [], outs: { part: Part; node: number; gnd: number }[] = [];
  const spans: { part: Part; a: number; b: number }[] = [];
  const own: { board: Part; pin: number; node: number; zero: number; logic: number }[] = []; // The boards' pin numbers, and the nets they're on.
  /** A light, or anything else that lets current through one way once there's enough voltage. */
  const junction = (part: Part, a: number, k: number, drop: number, ohms: number, key?: string) => elements.push({
    part, key, decide: (v) => Number(v(a) - v(k) > drop), branches: (on) => (on ? [{ a, b: k, ohms, volts: drop }] : []), amps: (on, v) => (on ? (v(a) - v(k) - drop) / ohms : 0),
  });
  const contact = (part: Part, pairs: (pressed: number, controls: Controls) => [string, string][], key: string) => elements.push({ part, decide: (_, c) => settingOf(c, part, key), branches: (s, c) => pairs(s, c).map(([a, b]) => ({ a: at(part, a), b: at(part, b), ohms: 0.1 })) });
  /** One output of a motor driver: joined to its supply, to ground, or to nothing. */
  const bridge = (part: Part, out: string, supply: string, ohms: number, loss: number, want: (v: (pin: string) => number) => number) => {
    if (!wired(part, out)) return;
    const o = at(part, out), vm = at(part, supply), g = groundOf(part);
    elements.push({ part, decide: (v) => (v(vm) - v(g) < 2.5 ? 0 : want((pin) => (wired(part, pin) ? v(at(part, pin)) - v(g) : -1))), branches: (s) => (s === 1 ? [{ a: o, b: vm, ohms, volts: -loss }] : s === 2 ? [{ a: o, b: g, ohms, volts: loss }] : []) });
  };

  for (const part of circuit.parts) {
    const def = defOf(part.type), gnd = groundOf(part), converts = CONVERTERS[part.type], running = boards.some((b) => b.id === part.id);
    for (const p of def.pins) {
      if (!nets.wired.has(`${part.id}:${p.id}`)) continue;
      if ((p.kind === 'power-out' || p.kind === 'power-io') && typeof p.volts === 'number' && converts?.to !== p.id) fixed.push({ a: at(part, p.id), b: gnd, ohms: INNER[part.type] ?? 0.3, volts: p.volts });
      if (running && (p.kind === 'io' || p.kind === 'in')) { const n = pinNumber(part.type, p.id); if (n !== undefined) own.push({ board: part, pin: n, node: at(part, p.id), zero: gnd, logic: logicOf(part.type) }); }
    }
    if (def.board) continue;
    const rail = def.pins.find((p) => p.kind === 'power-in' && wired(part, p.id)) ?? def.pins.find((p) => p.kind === 'power-in');
    const vcc = rail ? at(part, rail.id) : -1;
    if (rail) {
      loads.push({ part, vcc, gnd, range: rail.range! });
      fixed.push({ a: vcc, b: gnd, ohms: 10_000 });
    }
    if (converts) { // Its output follows its input, once there's enough of it.
      const from = at(part, converts.from), to = at(part, converts.to), [min] = def.pins.find((p) => p.id === converts.from)!.range!;
      elements.push({ part, decide: (v) => { const got = v(from) - v(gnd); return got < min * 0.92 ? 0 : Math.round(Math.max(0, converts.gives(part, got)) * 50) / 50; }, branches: (volts) => (volts ? [{ a: to, b: gnd, ohms: 0.2, volts }] : []) });
    }
    // Every net gets its number now, since what looks them up later runs while the voltages are worked out.
    if (!def.i2c && !REACH[part.type]) for (const p of def.pins) at(part, p.id);
    const pin = (id: string) => at(part, id);
    switch (part.type) {
      case 'resistor': fixed.push({ a: pin('1'), b: pin('2'), ohms: Number(part.options?.ohms ?? 220) || 220 }); break;
      case 'led': junction(part, pin('A'), pin('K'), DROP[part.options?.color ?? 'red'] ?? 1.9, 12, part.id); break;
      case 'rgb-led': for (const [c, drop] of [['R', 1.9], ['G', 3], ['B', 3]] as const) junction(part, pin(c), pin('K'), drop, 12, `${part.id}:${c}`); break;
      case 'ss14': junction(part, pin('A'), pin('K'), 0.4, 0.1); break;
      case 'diode': junction(part, pin('A'), pin('K'), part.options?.kind === '1n5819' ? 0.3 : 0.7, 0.2); break;
      case 'button': contact(part, (on) => (on ? [['A', 'B']] : []), 'pressed'); break;
      case 'slide-switch': contact(part, (right) => [[right ? '2' : '1', 'COM']], 'right'); break;
      case 'ao3400a': elements.push({ part, decide: (v) => Number(v(pin('G')) - v(pin('S')) > 1.5), branches: (on) => (on ? [{ a: pin('D'), b: pin('S'), ohms: 0.05 }] : []) }); break;
      case 'npn': case 'mmbt3904': // Current into the base opens the way from collector to emitter.
        junction(part, pin('B'), pin('E'), 0.68, 5);
        elements.push({ part, decide: (v) => Number(v(pin('B')) - v(pin('E')) > 0.66), branches: (on) => (on ? [{ a: pin('C'), b: pin('E'), ohms: 0.8 }] : []) });
        break;
      case 'mosfet': if (wired(part, 'OUT–')) elements.push({ part, decide: (v) => Number(v(pin('PWM')) - v(gnd) > 2.2), branches: (on) => (on ? [{ a: pin('OUT–'), b: gnd, ohms: 0.05 }] : []) }); break;
      case 'relay': elements.push({
        part, key: part.id,
        decide: (v) => { if (v(vcc) - v(gnd) < 4 || !wired(part, 'IN')) return 0; const high = v(pin('IN')) - v(gnd) > 1.8; return Number(high === (part.options?.trigger !== 'low')); },
        branches: (on) => [{ a: pin('COM'), b: pin(on ? 'NO' : 'NC'), ohms: 0.1 }],
      });
        // Its input rests where the module keeps it, so an unused pin leaves it off.
        fixed.push({ a: pin('IN'), b: part.options?.trigger === 'low' ? vcc : gnd, ohms: 10_000 });
        break;
      case 'l298n': for (const [out, i, en] of [['OUT1', 'IN1', 'ENA'], ['OUT2', 'IN2', 'ENA'], ['OUT3', 'IN3', 'ENB'], ['OUT4', 'IN4', 'ENB']] as const) bridge(part, out, '12V', 0.5, 0.9, (v) => (wired(part, en) && v(en) < 1.5 ? 0 : v(i) > 1.5 ? 1 : 2)); break;
      case 'drv8833': for (const [out, i, other] of [['OUT1', 'IN1', 'IN2'], ['OUT2', 'IN2', 'IN1'], ['OUT3', 'IN3', 'IN4'], ['OUT4', 'IN4', 'IN3']] as const) bridge(part, out, 'VCC', 0.4, 0, (v) => { const a = v(i) > 1.5, b = v(other) > 1.5; return (wired(part, 'EEP') && v('EEP') < 0.8) || (!a && !b) ? 0 : a && !b ? 1 : 2; }); break;
      case 'level-shifter': for (const n of [1, 2, 3, 4]) if (wired(part, `LV${n}`) || wired(part, `HV${n}`)) {
        const l = pin(`LV${n}`), h = pin(`HV${n}`), lv = pin('LV'), hv = pin('HV');
        fixed.push({ a: l, b: lv, ohms: 10_000 }, { a: h, b: hv, ohms: 10_000 });
        elements.push({ part, decide: (v) => Number(v(lv) - v(gnd) > 1.5 && Math.min(v(l), v(h)) - v(gnd) < (v(lv) - v(gnd)) * 0.4), branches: (on) => (on ? [{ a: l, b: h, ohms: 4 }] : []) });
      } break;
      case 'tp4056': fixed.push({ a: pin('B+'), b: pin('OUT+'), ohms: 0.1 }); break;
      case 'dc-motor': case 'buzzer': case 'buzzer-active':
        fixed.push({ a: pin('1'), b: pin('2'), ohms: part.type === 'dc-motor' ? 25 : part.type === 'buzzer' ? 1000 : 200 });
        spans.push({ part, a: pin('1'), b: pin('2') });
        break;
      case 'potentiometer': case 'joystick': case 'ldr': elements.push({ // Resistance that you set.
        part, decide: (_, c) => settingOf(c, part, 'turn') + settingOf(c, part, 'lux') + settingOf(c, part, 'x') * 1e3 + settingOf(c, part, 'y') * 1e6 + settingOf(c, part, 'pressed') / 2,
        branches: (_, c) => {
          const split = (a: number, mid: number, b: number, share: number) => [{ a, b: mid, ohms: Math.max(5, 10_000 * share) }, { a: mid, b, ohms: Math.max(5, 10_000 * (1 - share)) }];
          if (part.type === 'potentiometer') return split(pin('1'), pin('OUT'), pin('3'), settingOf(c, part, 'turn') / 100);
          if (part.type === 'ldr') return [{ a: pin('1'), b: pin('2'), ohms: 15_000 * (10 / Math.max(0.05, settingOf(c, part, 'lux'))) ** 0.7 }];
          return [...(['x', 'y'] as const).flatMap((k) => split(gnd, pin(k === 'x' ? 'VRx' : 'VRy'), vcc, (settingOf(c, part, k) + 100) / 200)), ...(settingOf(c, part, 'pressed') ? [{ a: pin('SW'), b: gnd, ohms: 0.1 }] : [])];
        },
      }); break;
      case 'encoder': if (wired(part, 'SW')) { fixed.push({ a: pin('SW'), b: vcc, ohms: 10_000 }); contact(part, (on) => (on ? [['SW', 'GND']] : []), 'pressed'); } break;
      case 'pir': case 'soil': outs.push({ part, node: pin(part.type === 'pir' ? 'OUT' : 'AOUT'), gnd }); break;
    }
  }
  const n = index.size, zero = boards[0] ? groundOf(boards[0]) : -1;

  /** One moment: every pin is plainly high, low or listening. */
  function moment(high: (o: (typeof own)[number]) => boolean | undefined, pins: BoardPins, controls: Controls, alive: Set<string>) {
    const branches = [...fixed];
    for (const o of own) {
      const mode = pins.get(o.board.id)?.get(o.pin)?.mode, h = high(o);
      if (h !== undefined) branches.push({ a: o.node, b: o.zero, ohms: DRIVE, volts: h ? o.logic : 0 });
      else if (mode === 'up' || mode === 'down') branches.push({ a: o.node, b: o.zero, ohms: PULL, volts: mode === 'up' ? o.logic : 0 });
    }
    for (const o of outs) if (alive.has(o.part.id)) branches.push({ a: o.node, b: o.gnd, ohms: 200, volts: o.part.type === 'pir' ? (settingOf(controls, o.part, 'moving') ? 3.3 : 0) : 2.8 - 1.6 * settingOf(controls, o.part, 'wet') / 100 });
    // Each element is in some state. Try, look at the voltages that gives, and change the ones that disagree.
    const read = (node: number) => (node < 0 ? 0 : volts[node]!);
    let volts = new Float64Array(n), inverse: Float64Array[] = [], states = elements.map((e) => (e.amps ? 0 : e.decide(read, controls)));
    for (let tries = 0; tries < 16; tries++) {
      const g = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n); r[i] = LEAK; return r; }), amps = new Float64Array(n);
      const stamp = ({ a, b, ohms, volts: v = 0 }: Branch) => {
        const y = 1 / ohms;
        if (a >= 0) { g[a]![a]! += y; amps[a]! += y * v; }
        if (b >= 0) { g[b]![b]! += y; amps[b]! -= y * v; }
        if (a >= 0 && b >= 0) { g[a]![b]! -= y; g[b]![a]! -= y; }
      };
      branches.forEach(stamp);
      elements.forEach((e, i) => e.branches(states[i]!, controls).forEach(stamp));
      if (zero >= 0) g[zero]![zero]! += 1e3; // Voltages are measured from the first board's ground.
      inverse = invert(g, n);
      volts = Float64Array.from(inverse, (row) => row.reduce((sum, r, i) => sum + r * amps[i]!, 0));
      const next = elements.map((e) => e.decide(read, controls));
      if (next.every((v, i) => v === states[i])) break;
      states = next;
    }
    return { volts, inverse, states, amps: elements.map((e, i) => e.amps?.(states[i]!, read) ?? 0) };
  }

  return (pins: BoardPins, controls: Controls): Solved => {
    const driving = (o: (typeof own)[number]) => { const s = pins.get(o.board.id)?.get(o.pin); return s?.mode === 'out' ? s : undefined; };
    // Pins that switch quickly start their pulses together, so a pulse is a few stretches in which nothing changes.
    const edges = [...new Set([0, 1, ...own.flatMap((o) => { const s = driving(o); return s ? [Math.min(1, Math.max(0, s.duty))] : []; })])].sort((a, b) => a - b);
    let alive = new Set<string>();
    const solution: Solved = { leds: new Map(elements.flatMap((e) => (e.key && e.amps ? [[e.key, { mA: 0, peak: 0 }]] : []))), powered: new Map(), across: new Map(), pulled: new Map(), pins: new Map(boards.map((b) => [b.id, new Map()])) };
    const totals = new Float64Array(n);
    let inverse: Float64Array[] = [];
    // First find out what has power, since that decides what the sensors put out.
    for (const pass of outs.length ? [0, 1] : [1]) {
      totals.fill(0);
      for (let i = 1; i < edges.length; i++) {
        const share = edges[i]! - edges[i - 1]!;
        const m = moment((o) => { const s = driving(o); return s && s.duty > edges[i - 1]!; }, pins, controls, alive);
        inverse = m.inverse;
        for (let k = 0; k < n; k++) totals[k]! += m.volts[k]! * share;
        if (pass) elements.forEach((e, j) => {
          if (!e.key) return;
          if (!e.amps) { solution.pulled.set(e.key, (solution.pulled.get(e.key) ?? 0) + m.states[j]! * share); return; }
          const s = solution.leds.get(e.key)!, mA = m.amps[j]! * 1000;
          s.mA += mA * share; s.peak = Math.max(s.peak, mA);
        });
      }
      for (const l of loads) { const v = totals[l.vcc]! - totals[l.gnd]!; solution.powered.set(l.part.id, v > l.range[0] * 0.92 && v < l.range[1] * 1.08); }
      alive = new Set([...solution.powered].filter(([, ok]) => ok).map(([id]) => id));
    }
    for (const s of spans) solution.across.set(s.part.id, totals[s.a]! - totals[s.b]!);
    for (const o of own) {
      const mode = pins.get(o.board.id)?.get(o.pin)?.mode;
      if (mode === 'out') continue;
      // Take the pin's own pull-up back out: the board adds it itself, the moment the code turns it on.
      const pull = mode === 'up' || mode === 'down' ? 1 / PULL : 0, base = o.zero < 0 ? 0 : totals[o.zero]!;
      const y = 1 / inverse[o.node]![o.node]! - pull, amps = (totals[o.node]! - base) / inverse[o.node]![o.node]! - (mode === 'up' ? pull * o.logic : 0);
      solution.pins.get(o.board.id)!.set(o.pin, y < 1e-7 ? { volts: 0, ohms: -1 } : { volts: amps / y, ohms: 1 / y });
    }
    return solution;
  };
}

/** For a pin of one of the boards: the pins it's joined to, on other boards or its own. */
export function sharing(nets: Nets, boards: Part[]): (board: string, pin: number) => { board: string; pin: number }[] {
  const joined = new Map<string, { board: string; pin: number }[]>();
  for (const b of boards) for (const p of defOf(b.type).pins) {
    const n = pinNumber(b.type, p.id);
    if (n === undefined || !nets.wired.has(`${b.id}:${p.id}`)) continue;
    const start = nets.of(b.id, p.id), found = new Map<string, { board: string; pin: number }>();
    for (const net of [start, ...beyond(nets, start)]) for (const o of net.nodes) {
      const pin = boards.some((x) => x.id === o.part.id) && !(o.part.id === b.id && o.pin.id === p.id) ? pinNumber(o.part.type, o.pin.id) : undefined;
      if (pin !== undefined) found.set(`${o.part.id} ${pin}`, { board: o.part.id, pin });
    }
    joined.set(`${b.id} ${n}`, [...found.values()]);
  }
  return (board, pin) => joined.get(`${board} ${pin}`) ?? [];
}

/** How bright an LED looks, 0 to 1. Eyes notice the first few milliamps far more than the last. */
export const glow = (mA: number) => (mA < 0.02 ? 0 : Math.min(1, (mA / 12) ** 0.45));
/** Where a servo turns to for the pulse it's given, or nothing if there's no pulse to follow. */
export function servoAngle(pin: PinState | undefined): number | undefined {
  if (!pin?.hz || pin.hz < 40 || pin.hz > 400) return undefined;
  const us = pin.duty / pin.hz * 1e6;
  return us < 400 || us > 2700 ? undefined : Math.min(180, Math.max(0, (us - 544) / (2400 - 544) * 180));
}
/** The board pin that drives a servo. */
export const servoPin = (nets: Nets, part: Part, board: Part) => reaches(nets, part, 'SIG', board);

/** The board pin whose steady pulse a buzzer sounds with: straight, through a resistor, or through a transistor. */
export function sounding(nets: Nets, part: Part, board: Part): number | undefined {
  for (const lead of ['1', '2']) {
    const direct = reaches(nets, part, lead, board);
    if (direct !== undefined) return direct;
    for (const n of nets.of(part.id, lead).nodes) {
      const gate = (n.part.type === 'npn' || n.part.type === 'mmbt3904') && n.pin.id === 'C' ? 'B' : n.part.type === 'ao3400a' && n.pin.id === 'D' ? 'G' : n.part.type === 'mosfet' && n.pin.id === 'OUT–' ? 'PWM' : undefined;
      const pin = gate === undefined ? undefined : reaches(nets, n.part, gate, board);
      if (pin !== undefined) return pin;
    }
  }
  return undefined;
}
