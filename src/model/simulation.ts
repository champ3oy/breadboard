import { defOf } from './catalog.ts';
import { partNames } from './checks.ts';
import { buildNets } from './nets.ts';
import { circuitSolver, type Controls, type Device, devicesOf, glow, type PinState, readingsOf, servoAngle, servoPin, settingOf, sharing, silent, sounding } from './simulate.ts';
import type { Circuit, Part } from './types.ts';

export type Problem = { severity: string; message: string; file: string; line: number; column: number };
export type Sketch = { id: string; name: string; main: string; files: { name: string; text: string }[] };

/** How a part looks while the code runs. */
export type Look = {
  glow?: number; screen?: string; angle?: number; turn?: number; pressed?: boolean; why?: string;
  /** The three lights of an RGB LED. */
  red?: number; green?: number; blue?: number;
  /** What a display, a strip of lights or a stepper was told to show, in hex, and how bright it is. */
  data?: string; light?: number;
  /** The volts across a motor, whether a relay is pulled in, and what a buzzer sounds. */
  volts?: number; on?: boolean; hz?: number;
  /** Settings that can be seen on the part itself. */
  key?: number; clicks?: number; x?: number; y?: number; right?: number; near?: number; out?: number;
};
/** What a phone nearby can see of a board's Bluetooth. `can` is a sum: 1 read, 2 write, 4 notify, 16 indicate, 32 write without an answer. */
export type Radio = { name: string; found: boolean; joined: boolean; services: { id: string; values: { id: string; can: number }[] }[] };
export type Page = { /** A new one each time. */ id: number; path: string; waiting: boolean; status?: number; type?: string; body?: string };
/** One board and the code on it. */
export type BoardRun = {
  id: string; name: string; sketch: { id: string; name: string };
  phase: 'building' | 'running' | 'ended';
  /** The code itself has begun: a new program can take most of a second to open. */
  started: boolean;
  /** What building printed, and then what the code did. */
  build: string[]; serial: string[];
  problems: Problem[]; error: string | null;
  /** Whether the code serves web pages, and the last one that was asked for. */
  serves: boolean; page: Page | null;
  radio: Radio | null; values: Record<string, string>;
};
/** The whole run. What's said of the first board is here too, since there's usually only one. */
export type Status = Pick<BoardRun, 'started' | 'build' | 'serial' | 'problems' | 'error'> & {
  phase: 'off' | 'building' | 'running' | 'ended';
  sketch: BoardRun['sketch'] | null; board: string;
  boards: BoardRun[]; notes: string[];
  /** Whether the code uses Wi-Fi, and whether this run may reach the internet with it. */
  wifi: boolean; internet: boolean;
};
const OFF: Status = { phase: 'off', started: false, sketch: null, board: '', build: [], serial: [], problems: [], notes: [], error: null, boards: [], wifi: false, internet: false };
const NONE: Look = {};
/** Settings that show on the part itself, and those a finger lets go of. */
const SHOWN = ['turn', 'key', 'clicks', 'x', 'y', 'right', 'near', 'out'] as const, HELD = ['pressed', 'touched', 'key', 'clicks'];
/** More than this, and the browser runs out of connections to hear them on. */
export const MOST_BOARDS = 4;

type Message = {
  line?: string; error?: string; started?: boolean; built?: { ok: boolean; problems: Problem[] }; run?: string; ended?: boolean;
  pins?: [pin: number, mode: number, duty: number, hz?: number][]; serial?: string; screen?: number; light?: number; bits?: string; at?: [x: number, y: number, w: number, h: number]; rgb?: string; note?: string; crash?: string;
  show?: number; data?: string;
  uart?: number; baud?: number; answers?: number; sda?: number; scl?: number; wire?: number; to?: number; want?: number; wired?: number;
  serves?: number; visited?: number; radio?: Radio; value?: string;
};
const MODES = ['in', 'out', 'up', 'down'] as const;
function bytes(base64: string) {
  const text = atob(base64), out = new Uint8Array(text.length);
  for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i); // A plain loop, because a colour picture is half a megabyte.
  return out;
}
const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
export const toHex = (text: string) => [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const number = (v: number) => (Object.is(v, -0) ? 0 : v).toFixed(4);

export type Job = { id: string; board: string; main: string; files: Sketch['files']; begin: string[]; hold?: boolean; internet?: boolean };
/** What a run needs from where it happens: the app in a browser, or the server when an AI asks for one. */
export type Host = {
  /** Builds and runs the code. Gives back what it says, one JSON message to a line, in pieces of any size. */
  run: (job: Job, signal: AbortSignal) => Promise<AsyncIterable<string>>;
  send: (run: string, lines: string[]) => Promise<unknown>;
  /** What to show for the screen's 128 × 64 pixels. */
  picture: (bits: Uint8Array, light: number) => string;
  /** The same for a square colour screen, with a number for each pixel: 5 bits of red, 6 of green and 5 of blue. */
  panel: (pixels: Uint16Array, size: number, light: number, square: boolean) => string;
};

export type Answer = { status: number; type: string; body: string };
const request = (method: string, path: string, body?: string, type = 'application/x-www-form-urlencoded') => {
  const sent = body === undefined ? '' : `Content-Type: ${type}\r\nContent-Length: ${new TextEncoder().encode(body).length}\r\n`;
  return base64(`${method} ${path} HTTP/1.1\r\nHost: 192.168.1.50\r\nUser-Agent: breadboard\r\nAccept: */*\r\n${sent}Connection: close\r\n\r\n${body ?? ''}`);
};
const pathOf = (path: string) => (path.startsWith('/') ? path : `/${path}`).replace(/[^\x21-\x7e]+/g, encodeURIComponent).slice(0, 4000);

/** A board with its code, in a program of its own. */
class Runner {
  devices: Device[] = [];
  pins = new Map<number, PinState>();
  told = new Map<string, string>();
  run: string | null = null;
  outbox: string[] = [];
  text = new TextDecoder();
  posting = false;
  visits = 0;
  /** What the page that's open asked for by itself, by visit. */
  asked = new Map<number, (answer: Answer | null) => void>();
  readonly part: Part;
  view: BoardRun;
  constructor(part: Part, view: BoardRun) { this.part = part; this.view = view; }
}

/** Runs a project's code against its circuit. One of these lives as long as the circuit is open. */
export class SimulationCore {
  private readonly host: Host;
  constructor(host: Host) { this.host = host; }
  status: Status = OFF;
  private looks = new Map<string, Look>();
  private watchers = new Set<() => void>();
  private controls: Controls = new Map();
  private abort: AbortController | null = null;
  private circuit: Circuit | null = null;
  private names = new Map<string, string>();
  private solve: ReturnType<typeof circuitSolver> | null = null;
  private runners: Runner[] = [];
  private servos: { part: Part; board?: Runner; pin?: number }[] = [];
  private buzzers: { part: Part; board?: Runner; pin?: number }[] = [];
  /** Which pins of which boards each pin is joined to. */
  private shared: ReturnType<typeof sharing> = () => [];
  private panels = new Map<string, Uint16Array>();
  private due = false;

  subscribe = (fn: () => void) => { this.watchers.add(fn); return () => { this.watchers.delete(fn); }; };
  private changed() { this.watchers.forEach((fn) => fn()); }
  private say(next: Partial<Status>) { this.status = { ...this.status, ...next }; this.changed(); }
  /** Something about one board changed. The run is where its boards are. */
  private tellOf(r: Runner, next: Partial<BoardRun>) {
    r.view = { ...r.view, ...next };
    const boards = this.runners.map((x) => x.view), { started, build, serial, problems, error } = boards[0]!;
    const phase = this.status.phase === 'ended' ? 'ended' : boards.some((b) => b.phase === 'building') ? 'building' : 'running';
    this.say({ boards, started, build, serial, problems, error, phase });
  }
  /** The parts that can make a sound. */
  buzzing: string[] = [];
  look = (part: string): Look => this.looks.get(part) ?? NONE;
  private show(part: string, next: Look) {
    const now = this.looks.get(part) ?? NONE;
    if (Object.entries(next).every(([k, v]) => now[k as keyof Look] === v)) return;
    this.looks.set(part, { ...now, ...next });
    this.changed();
  }
  note(text: string) { if (!this.status.notes.includes(text)) this.say({ notes: [...this.status.notes, text].slice(0, 30) }); }

  setting = (part: Part, key: string) => settingOf(this.controls, part, key);
  set(part: Part, key: string, value: number) { this.put(part, { [key]: value }); }
  /** Several settings that change together, such as where a finger is. */
  put(part: Part, values: Record<string, number>) {
    this.controls.set(part.id, { ...this.controls.get(part.id), ...values });
    this.changed();
    if (!this.solve) return;
    if (values.pressed !== undefined) this.show(part.id, { pressed: !!values.pressed });
    if (!defOf(part.type).screen) this.show(part.id, Object.fromEntries(SHOWN.flatMap((k) => (values[k] === undefined ? [] : [[k, values[k]]]))));
    // The touch layer reports every time it's told something, so it's told only about fingers.
    for (const r of this.runners) for (const d of r.devices) if (d.part.id === part.id && (d.kind === 'touch') === ('touched' in values)) for (const line of this.lines(d)) this.send(r, line);
    this.settle();
  }

  /** Runs one board's code. `others` are more boards in the circuit, each with its own. */
  async start(circuit: Circuit, board: Part, sketch: Sketch, { others = [], internet = false }: { others?: { board: Part; sketch: Sketch }[]; internet?: boolean } = {}) {
    this.stop();
    const abort = this.abort = new AbortController(), nets = buildNets(circuit), all = [{ board, sketch }, ...others].slice(0, MOST_BOARDS), boards = all.map((a) => a.board);
    this.going = false;
    this.answering.clear();
    this.circuit = circuit;
    this.names = partNames(circuit.parts);
    this.solve = circuitSolver(circuit, boards, nets);
    this.shared = sharing(nets, boards);
    this.runners = all.map(({ board: part, sketch: { id, name } }) => {
      const r = new Runner(part, { id: part.id, name: this.names.get(part.id)!, sketch: { id, name }, phase: 'building', started: false, build: [], serial: [], problems: [], error: null, serves: false, page: null, radio: null, values: {} });
      r.devices = devicesOf(circuit, nets, part);
      return r;
    });
    const driven = (types: string[], find: typeof servoPin) => circuit.parts.filter((p) => types.includes(p.type)).map((part) => {
      for (const r of this.runners) { const pin = find(nets, part, r.part); if (pin !== undefined) return { part, board: r, pin }; }
      return { part };
    });
    this.servos = driven(['servo'], servoPin);
    this.buzzers = driven(['buzzer'], sounding);
    this.buzzing = circuit.parts.filter((p) => p.type.startsWith('buzzer')).map((p) => p.id);
    for (const p of circuit.parts) this.letGo(p.id);
    this.status = { ...OFF, phase: 'building', sketch: { id: sketch.id, name: sketch.name }, board: this.names.get(board.id)!, boards: this.runners.map((r) => r.view), internet, wifi: all.some((a) => [a.sketch.main, ...a.sketch.files.map((f) => f.text)].some((t) => /^\s*#include\s*[<"](WiFi|HTTPClient|NetworkClient|WiFiClient)/m.test(t))) };
    if (others.length + 1 > MOST_BOARDS) this.note(`Only ${MOST_BOARDS} boards can run at once, so the rest of them only supply power.`);
    const mute = circuit.parts.filter((p) => silent(p.type)).map((p) => this.names.get(p.id)!);
    if (mute.length) this.note(`${mute.join(', ')} can’t be acted out here, so the code gets nothing from ${mute.length > 1 ? 'them' : 'it'}. The wiring checks still cover ${mute.length > 1 ? 'them' : 'it'}.`);
    this.changed();
    // The lines a board starts with: what's around it, and how the circuit rests on its pins.
    for (const r of this.runners) for (const d of r.devices) r.outbox.push(`dev ${d.id} ${d.kind} ${[d.a, d.b, d.address, ...(d.more ?? [])].join(' ')}`, ...this.lines(d));
    this.react();
    await Promise.all(this.runners.map((r, i) => this.follow(r, all[i]!.sketch, i, internet, abort)));
  }

  private async follow(r: Runner, sketch: Sketch, place: number, internet: boolean, abort: AbortController) {
    const begin = r.outbox;
    r.outbox = [];
    try {
      let rest = '';
      const job: Job = { id: place ? `${sketch.id.slice(0, 36)}-b${place}` : sketch.id, board: r.part.type, main: sketch.main, files: sketch.files, begin, ...(this.runners.length > 1 && { hold: true }), ...(internet && { internet }) };
      for await (const value of await this.host.run(job, abort.signal)) {
        if (abort.signal.aborted) break;
        const parts = (rest + value).split('\n');
        rest = parts.pop()!;
        for (const part of parts) if (!abort.signal.aborted) this.hear(r, JSON.parse(part) as Message);
      }
      if (!abort.signal.aborted && r.view.phase !== 'ended') this.end(r, r.view.error ?? 'The run stopped. Is the app still running?');
    } catch (e) {
      if (!abort.signal.aborted) this.end(r, (e as Error).message);
    }
  }

  /** Ends the run and puts the circuit back as it was. What was printed stays until it's closed. */
  stop() {
    if (this.abort) this.finish(null);
  }
  close() { this.stop(); this.status = OFF; this.changed(); }
  private runner(board?: string) { return this.runners.find((r) => r.part.id === board) ?? this.runners[0]; }
  type(text: string, board?: string) {
    const r = this.runner(board), hex = toHex(text);
    if (r) for (let i = 0; i < hex.length; i += 2000) this.send(r, `serial ${hex.slice(i, i + 2000)}`);
  }
  private hops = 0;
  /** Opens a page that a board serves, as a browser on the same Wi-Fi would. */
  visit(path: string, board?: string, form?: string, sent = false) {
    const r = this.runner(board);
    if (!r?.run) return;
    if (!sent) this.hops = 0;
    const to = pathOf(path), id = ++r.visits;
    this.tellOf(r, { page: { id, path: to, waiting: true } });
    this.send(r, `visit ${id} ${request(form === undefined ? 'GET' : 'POST', to, form)}`);
  }
  /** Something the open page asks the board for by itself. Nothing comes back if the board doesn't answer. */
  ask(path: string, board: string, { method = 'GET', body, type }: { method?: string; body?: string; type?: string } = {}): Promise<Answer | null> {
    const r = this.runner(board);
    if (!r?.run || r.asked.size >= 20) return Promise.resolve(null);
    const id = ++r.visits;
    return new Promise((done) => {
      const end = (a: Answer | null) => { clearTimeout(late); r.asked.delete(id); done(a); }, late = setTimeout(() => end(null), 10_000);
      r.asked.set(id, end);
      this.send(r, `visit ${id} ${request(method, pathOf(path), body, type)}`);
    });
  }
  /** Something done on the phone: join, leave, read, write, hear or unhear. */
  phone(what: 'join' | 'leave' | 'read' | 'write' | 'hear' | 'unhear', id?: string, hex?: string, board?: string) {
    const r = this.runner(board);
    if (r) this.send(r, ['radio', what, id, hex].filter((x) => x !== undefined).join(' '));
  }

  private finish(error: string | null) {
    this.abort?.abort();
    this.abort = this.solve = this.circuit = null;
    for (const r of this.runners) { r.run = null; r.outbox = []; for (const end of [...r.asked.values()]) end(null); r.view = { ...r.view, phase: 'ended' }; }
    for (const m of [this.looks, this.panels]) m.clear();
    for (const id of this.controls.keys()) this.letGo(id);
    this.say({ phase: 'ended', error, boards: this.runners.map((r) => r.view) });
  }
  /** One board stopped. The rest carry on without it, as they would on a table. */
  private end(r: Runner, error: string) {
    r.run = null;
    for (const stop of [...r.asked.values()]) stop(null);
    r.pins.clear();
    this.tellOf(r, { phase: 'ended', error });
    if (this.runners.every((x) => x.view.phase === 'ended')) this.finish(error);
    else { this.note(`${r.view.name} stopped: ${error}`); this.settle(); this.go(); }
  }
  /** Boards that share a circuit begin together, once the last of them is ready. */
  private going = false;
  private go() {
    if (this.going || this.runners.length < 2 || this.runners.some((x) => x.view.phase === 'building')) return;
    this.going = true;
    for (const x of this.runners) if (x.run) this.send(x, 'go');
  }

  private letGo(part: string) {
    const c = this.controls.get(part);
    if (c && HELD.some((k) => c[k])) this.controls.set(part, { ...c, ...Object.fromEntries(HELD.filter((k) => k in c).map((k) => [k, 0])) });
  }

  private hear(r: Runner, m: Message) {
    if (m.line !== undefined) this.tellOf(r, { build: [...r.view.build, m.line].slice(-2000) });
    if (m.error) this.tellOf(r, { error: m.error });
    if (m.built) { this.tellOf(r, { problems: m.built.problems }); if (!m.built.ok) { this.finish(this.runners.length > 1 ? `The code for ${r.view.name} didn’t compile` : 'It didn’t compile'); return; } }
    if (m.run) {
      r.run = m.run;
      this.tellOf(r, { phase: 'running' });
      this.go();
      void this.post(r);
    }
    if (m.started) this.tellOf(r, { started: true });
    if (m.serial) {
      const old = r.view.serial, more = r.text.decode(bytes(m.serial), { stream: true }).split(/\r?\n/);
      this.tellOf(r, { serial: [...old.slice(0, -1), (old.at(-1) ?? '') + more[0]!, ...more.slice(1)].slice(-2000) });
    }
    if (m.note) this.note(m.note);
    if (m.crash) { this.end(r, m.crash); return; }
    const showing = m.screen ?? m.show, d = showing === undefined ? undefined : r.devices.find((x) => x.id === showing);
    if (d && m.show !== undefined) this.show(d.part.id, { data: m.data!, light: m.light! });
    else if (d) this.show(d.part.id, { screen: m.at ? this.patch(r, d, m.at, bytes(m.rgb!), m.light!) : this.host.picture(bytes(m.bits!), m.light!) });
    if (m.uart !== undefined && m.data) for (const o of this.shared(r.part.id, m.uart)) { const to = this.runner(o.board)!; for (let i = 0; i < m.data.length; i += 4000) this.send(to, `uart ${o.pin} ${m.baud} ${m.data.slice(i, i + 4000)}`); }
    if (m.answers !== undefined) this.introduce(r, m.answers, m.sda!, m.scl!);
    if (m.wire !== undefined) this.carry(r, m);
    if (m.wired !== undefined) { const from = this.runners[Math.floor(m.wired / 1e8)]; if (from) this.send(from, `wired ${m.wired % 1e8} 1 ${m.data ?? ''}`); }
    if (m.serves !== undefined) this.tellOf(r, { serves: true });
    const asker = m.visited === undefined ? undefined : r.asked.get(m.visited);
    if (asker) { const { status = 0, type = 'text/plain', body = '' } = answerOf(bytes(m.data!)); asker(status ? { status, type, body } : null); }
    if (m.visited !== undefined && m.visited === r.view.page?.id) {
      const { to, ...page } = answerOf(bytes(m.data!));
      this.tellOf(r, { page: { ...r.view.page, ...page, waiting: false } });
      if (to?.startsWith('/') && page.status! >= 300 && page.status! < 400 && ++this.hops < 6) this.visit(to, r.part.id, undefined, true); // Sent on to another page.
    }
    if (m.radio) this.tellOf(r, { radio: m.radio, ...(!m.radio.joined && { values: {} }) });
    if (m.value !== undefined) this.tellOf(r, { values: { ...r.view.values, [m.value]: m.data ?? '' } });
    if (m.pins) {
      for (const [pin, mode, duty, hz] of m.pins) r.pins.set(pin, { mode: MODES[mode]!, duty, hz });
      this.settle();
    }
  }

  /** The other boards that answer at an address on some I2C wires, by board. */
  private answering = new Map<string, Runner>();
  private introduce(r: Runner, address: number, sda: number, scl: number) {
    for (const a of this.shared(r.part.id, sda)) for (const b of this.shared(r.part.id, scl)) {
      if (a.board !== b.board || a.board === r.part.id) continue;
      this.answering.set(`${a.board} ${a.pin} ${b.pin} ${address}`, r);
      this.send(this.runner(a.board)!, `peer ${a.pin} ${b.pin} ${address}`);
    }
  }
  private carry(r: Runner, m: Message) {
    const to = this.answering.get(`${r.part.id} ${m.sda} ${m.scl} ${m.to}`);
    if (to?.run) this.send(to, `wire ${this.runners.indexOf(r) * 1e8 + m.wire!} ${Math.min(m.want!, 255)} ${m.data!.slice(0, 2048)}`);
    else this.send(r, `wired ${m.wire} 0 `);
  }

  /** A colour screen only sends what changed. */
  private patch(r: Runner, d: Device, [x, y, w, h]: [number, number, number, number], data: Uint8Array, light: number) {
    const id = `${r.part.id} ${d.id}`, size = defOf(d.part.type).screen?.pixels ?? 240, all = this.panels.get(id) ?? new Uint16Array(size * size), fresh = new Uint16Array(data.buffer, 0, w * h);
    this.panels.set(id, all);
    for (let row = 0; row < h; row++) all.set(fresh.subarray(row * w, (row + 1) * w), (y + row) * size + x);
    return this.host.panel(all, size, light, !defOf(d.part.type).screen);
  }

  private lines(d: Device) { return readingsOf(d, this.controls).map(([k, v]) => `set ${d.id} ${k} ${number(v)}`); }

  /** Works out the circuit again, soon: changes that arrive together are dealt with together. */
  private settle() {
    if (this.due) return;
    this.due = true;
    setTimeout(() => { this.due = false; this.react(); });
  }
  private react() {
    if (!this.solve || !this.circuit) return;
    const s = this.solve(new Map(this.runners.map((r) => [r.part.id, r.pins])), this.controls), unpowered = 'it isn’t getting the power it needs';
    const running = new Set(this.runners.map((r) => r.part.id));
    for (const r of this.runners) {
      for (const [pin, { volts, ohms }] of s.pins.get(r.part.id) ?? []) this.tell(r, `pin ${pin}`, `${number(volts)} ${number(ohms < 0 || ohms > 9e6 ? -1 : ohms)}`);
      for (const d of r.devices) {
        const on = !d.why && (d.part.id === r.part.id || s.powered.get(d.part.id) !== false);
        this.tell(r, `set ${d.id} on`, on ? '1' : '0');
        if (d.kind === 'amoled' && this.look(d.part.id).screen === undefined) this.show(d.part.id, { screen: '' });
      }
      // The BOOT button joins pin 0 to ground, against a resistor that holds it high.
      if (defOf(r.part.type).screen) this.tell(r, 'pin 0', this.setting(r.part, 'pressed') ? '0.0000 10.0000' : '3.3000 10000.0000');
    }
    for (const part of this.circuit.parts) {
      // A module can be wired to several boards. One that it answers is enough.
      const reached = this.runners.flatMap((r) => r.devices.filter((d) => d.part.id === part.id)), lost = reached.length > 0 && reached.every((d) => d.why) ? reached[0]!.why : undefined;
      if (!running.has(part.id) && !defOf(part.type).board) this.show(part.id, { why: lost ?? (s.powered.get(part.id) === false ? unpowered : undefined) });
      const { mA = 0, peak = 0 } = s.leds.get(part.id) ?? {};
      if (part.type === 'led') this.show(part.id, { glow: glow(mA) });
      if (part.type === 'rgb-led') this.show(part.id, Object.fromEntries((['red', 'green', 'blue'] as const).map((c) => [c, glow(s.leds.get(`${part.id}:${c[0]!.toUpperCase()}`)?.mA ?? 0)])));
      if (Math.max(peak, ...['R', 'G', 'B'].map((c) => s.leds.get(`${part.id}:${c}`)?.peak ?? 0)) > 40) this.note(`${this.names.get(part.id)} is getting ${Math.round(Math.max(peak, ...['R', 'G', 'B'].map((c) => s.leds.get(`${part.id}:${c}`)?.peak ?? 0)))} mA. A real one would soon burn out, so give it a resistor.`);
      if (part.type === 'potentiometer') this.show(part.id, { turn: this.setting(part, 'turn') });
      if (part.type === 'joystick') this.show(part.id, { x: this.setting(part, 'x'), y: this.setting(part, 'y') });
      if (part.type === 'slide-switch') this.show(part.id, { right: this.setting(part, 'right') });
      if (part.type === 'microsd') this.show(part.id, { out: this.setting(part, 'out') });
      if (part.type === 'rc522') this.show(part.id, { near: this.setting(part, 'near') });
      if (part.type === 'encoder') this.show(part.id, { clicks: this.setting(part, 'clicks') });
      if ((part.type === 'oled' || part.type === 'st7789') && this.look(part.id).screen === undefined) this.show(part.id, { screen: '' });
      if (part.type === 'relay') this.show(part.id, { on: (s.pulled.get(part.id) ?? 0) > 0.5 });
      if (part.type === 'dc-motor') this.show(part.id, { volts: Math.round((s.across.get(part.id) ?? 0) * 10) / 10 });
      if (part.type === 'buzzer-active') this.show(part.id, { hz: Math.abs(s.across.get(part.id) ?? 0) > 2.4 ? 2300 : 0 });
    }
    for (const { part, board, pin } of this.servos) {
      const powered = s.powered.get(part.id), angle = powered && pin !== undefined ? servoAngle(board!.pins.get(pin)) : undefined;
      this.show(part.id, { angle: angle ?? this.look(part.id).angle ?? 90, why: pin === undefined ? 'SIG doesn’t reach a pin on the board' : powered ? undefined : unpowered });
    }
    for (const { part, board, pin } of this.buzzers) {
      const state = pin === undefined ? undefined : board!.pins.get(pin);
      this.show(part.id, { hz: state?.mode === 'out' && state.hz && state.duty > 0.001 && state.duty < 0.999 && Math.abs(s.across.get(part.id) ?? 0) > 0.03 ? Math.round(state.hz) : 0 });
    }
  }
  private tell(r: Runner, what: string, value: string) {
    if (r.told.get(what) === value) return;
    r.told.set(what, value);
    this.send(r, `${what} ${value}`);
  }
  private send(r: Runner, line: string) { r.outbox.push(line); void this.post(r); }
  /** One request at a time, so that things arrive in the order they happened. */
  private async post(r: Runner) {
    if (r.posting || !r.run) return;
    r.posting = true;
    try {
      while (r.run && r.outbox.length) await this.host.send(r.run, r.outbox.splice(0, 200));
    } catch { /* The run itself reports that the server has gone. */ } finally { r.posting = false; }
  }
}

/** Takes a web page out of what a board sent. */
function answerOf(data: Uint8Array): Pick<Page, 'status' | 'type' | 'body'> & { to?: string } {
  const text = new TextDecoder().decode(data), end = text.indexOf('\r\n\r\n');
  if (end < 0) return { status: 0, type: 'text/plain', body: text };
  const head = text.slice(0, end);
  return { status: Number(/^HTTP\/[\d.]+ (\d+)/.exec(head)?.[1] ?? 0), type: /\r\ncontent-type: *([^\r\n]*)/i.exec(head)?.[1] ?? 'text/html', body: text.slice(end + 4), to: /\r\nlocation: *([^\r\n]*)/i.exec(head)?.[1] };
}
