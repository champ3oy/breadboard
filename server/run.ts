import { crc32, deflateSync } from 'node:zlib';
import { partNames } from '../src/model/checks.ts';
import { defOf } from '../src/model/catalog.ts';
import { controlsOf, KEYS, LIGHTS, TOGGLES } from '../src/model/simulate.ts';
import { fromHex, type Host, SimulationCore, type Sketch, toHex } from '../src/model/simulation.ts';
import type { Circuit, Part } from '../src/model/types.ts';
import { findPart } from '../src/model/edit.ts';
import type { Reply } from './network.ts';
import { runHere, sendLines } from './simulator.ts';

/** The screen as a PNG, four times its size so it can be read. */
function png(bits: Uint8Array): Buffer {
  const S = 4, W = 128 * S, H = 64 * S, rows = Buffer.alloc((W + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = Math.floor(y / S) * 128 + Math.floor(x / S);
    if (bits[i >> 3]! >> (7 - (i & 7)) & 1) rows[y * (W + 1) + 1 + x] = 255;
  }
  return pack(W, H, 0, rows);
}
/** `kind`: 0 is greyscale, 2 is colour. A byte for each value. */
export function pack(W: number, H: number, kind: number, rows: Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(W);
  head.writeUInt32BE(H, 4);
  head[8] = 8;
  head[9] = kind;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A colour screen as a PNG. What's outside the glass of a round one is grey, so nobody relies on it. */
function colours(pixels: Uint16Array, size: number, light: number, square: boolean): Buffer {
  const rows = Buffer.alloc((size * 3 + 1) * size), r = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = light ? pixels[y * size + x]! : 0, at = y * (size * 3 + 1) + 1 + x * 3, seen = square || Math.hypot(x + 0.5 - r, y + 0.5 - r) <= r;
    rows[at] = seen ? (p >> 11) * 255 / 31 : 128; rows[at + 1] = seen ? (p >> 5 & 63) * 255 / 63 : 128; rows[at + 2] = seen ? (p & 31) * 255 / 31 : 128;
  }
  return pack(size, size, 2, rows);
}

/** Something done to the circuit while its code runs. */
export type Input = { at: number; part?: string; set?: Record<string, number>; press?: number; touch?: [x: number, y: number]; serial?: string; key?: string; board?: string; visit?: string; phone?: PhoneStep };
/** Something done on a phone that's near the board. Values are text, or bytes in hex. */
export type PhoneStep = { do: 'join' | 'leave' | 'read' | 'write' | 'hear'; id?: string; text?: string; hex?: string };
/** Another board in the circuit, and the code it runs. */
export type Extra = { others?: { board: Part; sketch: Sketch }[]; replies?: Reply[] };
type Step = { at: number; part?: Part; values?: Record<string, number>; act?: (sim: SimulationCore) => void };

/** What a part can be told while it runs, for a message or a description. */
export const inputsOf = (type: string) => [...controlsOf(type).map((c) => `${c.key} (${c.min} to ${c.max}${c.unit ? ` ${c.unit}` : ''}, starts at ${c.initial})`), ...(TOGGLES[type] ? [`${TOGGLES[type].key} (0 or 1)`] : []), ...(type === 'keypad' ? ['key (use the input’s key: one of 0 to 9, A to D, * or #)'] : [])];

/** How far a stepper has turned, in degrees. */
const turnedBy = (hex: string) => Math.round(new DataView(fromHex(hex).buffer).getInt32(0, true) * 360 / 4096);
/** What a display says, in words. */
function shown(type: string, hex: string, light: number): string | undefined {
  const d = fromHex(hex);
  if (LIGHTS[type]) { const lit = Array.from({ length: d.length / 3 }, (_, i) => hex.slice(i * 6, i * 6 + 6)); return lit.every((c) => c === '000000') ? 'dark' : lit.every((c) => c === lit[0]) ? `all #${lit[0]}` : lit.map((c) => (c === '000000' ? '·' : `#${c}`)).join(' '); }
  if (type === 'lcd1602') return `${light ? '' : '(backlight off) '}“${[0, 16].map((at) => [...d.subarray(at, at + 16)].map((c) => (c < 16 ? '▯' : c === 0xdf ? '°' : String.fromCharCode(c))).join('').trimEnd()).join('” / “')}”`;
  if (type === 'tm1637') return `“${[...d.subarray(0, 4)].map((v) => ({ 0: ' ', 0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4', 0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x6f: '9', 0x40: '-' } as Record<number, string>)[v & 127] ?? `[${(v & 127).toString(16)}]`).map((c, i) => c + (d[i]! & 128 ? (i === 1 ? ':' : '.') : '')).join('')}”`;
  if (type === 'max7219') return `rows ${[...d].map((v) => v.toString(2).padStart(8, '0').replaceAll('0', '·').replaceAll('1', '#')).join(' ')}`;
  if (type === 'stepper') return `turned ${turnedBy(hex)}°`;
  return undefined;
}

/** Checked before anything is built, so that a typing mistake doesn't cost a run. */
function plan(circuit: Circuit, inputs: Input[]) {
  return inputs.flatMap((input): Step[] => {
    const { at, serial, visit, phone, board } = input;
    if (serial !== undefined) return [{ at, act: (sim) => sim.type(serial, board) }];
    if (visit !== undefined) return [{ at, act: (sim) => sim.visit(visit, board) }];
    if (phone) {
      if (phone.do !== 'join' && phone.do !== 'leave' && !/^[\da-f-]{4,36}$/i.test(phone.id ?? '')) throw new Error(`To ${phone.do}, the phone needs the id of a characteristic.`);
      if (phone.hex !== undefined && !/^([\da-f]{2})*$/i.test(phone.hex)) throw new Error('hex has to be pairs of hex digits.');
      return [{ at, act: (sim) => sim.phone(phone.do, phone.id?.toLowerCase(), phone.do === 'write' ? phone.hex?.toLowerCase() ?? toHex(phone.text ?? '').slice(0, 1024) : undefined, board) }];
    }
    if (!input.part) throw new Error('An input needs a part with set, press or key, or else serial, visit or phone.');
    const part = findPart(circuit, input.part), known = [...controlsOf(part.type).map((c) => c.key), ...(TOGGLES[part.type] ? [TOGGLES[part.type]!.key] : [])];
    if (input.key !== undefined) {
      const n = KEYS.indexOf(input.key.toUpperCase()) + 1;
      if (part.type !== 'keypad' || !n || input.key.length !== 1) throw new Error(part.type === 'keypad' ? 'The keypad has the keys 0 to 9, A to D, * and #.' : `${input.part} has no keys.`);
      return [{ at, part, values: { key: n } }, { at: at + (input.press ?? 0.15), part, values: { key: 0 } }];
    }
    if (input.touch) {
      const { screen } = defOf(part.type);
      if (!screen) throw new Error(`${input.part} has no touch screen.`);
      if (input.touch.some((v) => v < 0 || v >= screen.pixels)) throw new Error(`The screen runs from 0 to ${screen.pixels - 1} both ways.`);
      return [{ at: input.at, part, values: { x: input.touch[0], y: input.touch[1], touched: 1 } }, { at: input.at + (input.press ?? 0.15), part, values: { touched: 0 } }];
    }
    if (input.press !== undefined) {
      if (TOGGLES[part.type]?.key !== 'pressed') throw new Error(`${input.part} isn’t a button. ${known.length ? `Use set with: ${inputsOf(part.type).join(', ')}.` : 'It has nothing to change while it runs.'}`);
      return [{ at: input.at, part, values: { pressed: 1 } }, { at: input.at + input.press, part, values: { pressed: 0 } }];
    }
    return Object.entries(input.set ?? {}).map(([key, value]) => {
      if (!known.includes(key)) throw new Error(`${input.part} has no setting “${key}”. ${known.length ? `It has: ${inputsOf(part.type).join(', ')}.` : 'It has nothing to change while it runs.'}`);
      const c = controlsOf(part.type).find((x) => x.key === key);
      return { at: input.at, part, values: { [key]: c ? Math.min(c.max, Math.max(c.min, value)) : Number(!!value) } };
    });
  }).sort((a, b) => a.at - b.at);
}

let turn: Promise<unknown> = Promise.resolve();
/** Runs code in its circuit for a while, and says what could be seen. One at a time. */
export function runCircuit(circuit: Circuit, board: Part, sketch: Sketch, seconds: number, inputs: Input[], signal: AbortSignal, extra: Extra = {}) {
  const mine = turn.then(() => watch(circuit, board, sketch, seconds, inputs, signal, extra));
  turn = mine.catch(() => undefined);
  return mine;
}

async function watch(circuit: Circuit, board: Part, sketch: Sketch, seconds: number, inputs: Input[], signal: AbortSignal, { others = [], replies = [] }: Extra) {
  const steps = plan(circuit, inputs), names = partNames(circuit.parts);
  let screen: (() => Buffer) | undefined, drawn = 0;
  const host: Host = {
    run: async (job, stop) => runHere(job, stop, replies),
    send: async (run, lines) => { sendLines(run, lines); },
    picture: (bits) => { screen = () => png(bits); return String(++drawn); },
    panel: (pixels, size, light, square) => { screen = () => colours(pixels, size, light, square); return String(++drawn); },
  };
  const sim = new SimulationCore(host), events: string[] = [], last = new Map<string, string>(), moves = new Map<string, number>();
  let begun = 0, missed = 0;
  const pages: object[] = [], opened = new Map<string, object>(), heard = new Map<string, string>();
  /** What someone watching would notice. LEDs count as on or off: every step of a fade would be too much. */
  const seen = (p: Part): string | undefined => {
    const look = sim.look(p.id);
    if (p.type === 'led' && look.glow !== undefined) return look.glow > 0.15 ? 'on' : 'off';
    if (p.type === 'servo' && look.angle !== undefined) return `at ${Math.round(look.angle)}°`;
    if (p.type === 'rgb-led' && look.red !== undefined) return (['red', 'green', 'blue'] as const).filter((c) => look[c]! > 0.15).join(' + ') || 'off';
    if (p.type === 'relay' && look.on !== undefined) return look.on ? 'on' : 'off';
    if (p.type === 'dc-motor' && look.volts !== undefined) return Math.abs(look.volts) < 0.5 ? 'still' : `turning ${look.volts > 0 ? 'forwards' : 'backwards'} at ${Math.abs(look.volts).toFixed(0)} V`;
    if (p.type.startsWith('buzzer') && look.hz !== undefined) return look.hz ? `sounding at ${look.hz} Hz` : 'silent';
    // A motor that's turning would fill the list, so only its larger moves are told.
    if (p.type === 'stepper' && look.data && begun && sim.status.phase === 'running') { const now = turnedBy(look.data), was = moves.get(p.id) ?? 0; if (Math.abs(now - was) < 45 && now) return last.get(p.id) ?? 'turned 0°'; moves.set(p.id, now); }
    return look.data === undefined ? undefined : shown(p.type, look.data, look.light ?? 255);
    return undefined;
  };
  const timers: ReturnType<typeof setTimeout>[] = [];
  const over = new Promise<void>((done) => {
    const stop = () => done();
    signal.addEventListener('abort', stop, { once: true });
    timers.push(setTimeout(stop, 240_000)); // In case building never ends.
    sim.subscribe(() => {
      const { phase, started } = sim.status;
      if (started && !begun) {
        begun = Date.now();
        for (const s of steps) timers.push(setTimeout(() => { if (s.act) s.act(sim); else sim.put(s.part!, s.values!); }, s.at * 1000));
        timers.push(setTimeout(stop, seconds * 1000));
      }
      if (phase === 'ended') { stop(); return; }
      if (!begun) return;
      for (const b of sim.status.boards) {
        if (b.page && !b.page.waiting && b.page !== opened.get(b.id)) { opened.set(b.id, b.page); pages.push({ ...(others.length && { board: b.name }), path: b.page.path, status: b.page.status, type: b.page.type, body: (b.page.body ?? '').slice(0, 4000) }); }
        for (const [id, v] of Object.entries(b.values)) if (heard.get(`${b.id} ${id}`) !== v) { heard.set(`${b.id} ${id}`, v); const text = new TextDecoder().decode(fromHex(v)); if (events.length < 120) events.push(`${((Date.now() - begun) / 1000).toFixed(2)} s: the phone got ${v} (hex)${/^[\x20-\x7e]+$/.test(text) ? `, “${text}”,` : ''} from ${id}`); }
      }
      for (const p of circuit.parts) {
        const now = seen(p);
        if (now === undefined || now === last.get(p.id)) continue;
        last.set(p.id, now);
        if (events.length < 120) events.push(`${((Date.now() - begun) / 1000).toFixed(2)} s: ${names.get(p.id)} ${now}`); else missed++;
      }
    });
  });
  void sim.start(circuit, board, sketch, { others });
  await over;
  timers.forEach(clearTimeout);
  const { phase, serial, problems, notes, error, build, boards } = sim.status;
  const ran = begun ? (Date.now() - begun) / 1000 : 0;
  const parts = circuit.parts.flatMap((p) => { const { why, data } = sim.look(p.id), now = p.type === 'stepper' && data ? `turned ${turnedBy(data)}°` : last.get(p.id); return why || now ? [`${names.get(p.id)}: ${why ? `not working, because ${why}` : now}`] : []; });
  sim.stop();
  const output = serial.join('\n');
  return {
    screen: screen?.(),
    report: {
      result: phase === 'running' ? `Ran for ${ran.toFixed(1)} seconds without stopping.` : error ?? 'It ended.',
      ...(problems.length && { compiler: problems }),
      ...(!begun && !problems.length && { build: build.slice(-30) }),
      serial: output.length > 8000 ? `…${output.slice(-8000)}` : output,
      ...(boards.length > 1 && { other_boards: boards.slice(1).map((b) => ({ board: b.name, code: b.sketch.name, result: b.error ?? (phase === 'running' ? 'Still running.' : 'It ended.'), ...(b.problems.length && { compiler: b.problems }), serial: b.serial.join('\n').slice(-4000) })) }),
      ...(pages.length && { pages }), ...(boards.some((b) => b.radio) && { bluetooth: boards.flatMap((b) => (b.radio ? [{ ...(others.length && { board: b.name }), ...b.radio }] : [])) }),
      seen: events, ...(missed && { more: `${missed} more changes after that aren’t listed.` }),
      parts_at_the_end: parts, ...(notes.length && { notes }),
    },
  };
}
