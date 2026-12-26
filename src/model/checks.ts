import { buildNets, type Net, type Node } from './nets.ts';
import { isBreadboard, seats } from './breadboard.ts';
import type { Circuit, Part, PartDef } from './types.ts';
import { BOARDS } from './boards.ts';
import { defOf, pinNumber } from './catalog.ts';
import { CONVERTERS, passes } from './modules.ts';

export type Severity = 'error' | 'warning' | 'note';
export type Issue = { id: string; severity: Severity; title: string; detail: string; parts: string[]; pins: string[]; /** Two parts on a PCB that could be marked as meant to be stacked. */ stack?: string };

/** A supply on a net: its everyday voltage, its highest, and where it comes from. */
type Supply = { volts: number; full: number; node: Node };

const ORDER: Record<Severity, number> = { error: 0, warning: 1, note: 2 };
const LED_DROP: Record<string, number> = { red: 2, yellow: 2, green: 2.1, blue: 3, white: 3 };
const LED_MAX_MA = 20;

const fmt = (v: number) => `${Math.round(v * 10) / 10} V`;
const isSignal = (n: Node) => n.pin.kind === 'io' || n.pin.kind === 'in' || n.pin.kind === 'out';
const optionOf = (part: Part, def: PartDef, id: string) => part.options?.[id] ?? def.options?.find((o) => o.id === id)?.initial ?? '';

/** What to call each part: its own name, or its type with a number when there are several. */
export function partNames(parts: Part[]): Map<string, string> {
  const totals = new Map<string, number>();
  for (const p of parts) if (!p.name) totals.set(p.type, (totals.get(p.type) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(parts.map((p) => {
    if (p.name) return [p.id, p.name];
    const n = (seen.get(p.type) ?? 0) + 1;
    seen.set(p.type, n);
    const { name } = defOf(p.type);
    return [p.id, totals.get(p.type)! > 1 ? `${name} ${n}` : name];
  }));
}

const adc2 = (n: Node) => { const pin = pinNumber(n.def.type, n.pin.id); return pin !== undefined && !!BOARDS[n.def.type]?.chip.adc2?.includes(pin); };

/**
 * Looks for wiring that would damage a part or keep the circuit from working. It reads the wiring only: it doesn't
 * know what the code does, and (except for LEDs) it doesn't follow a signal through a resistor.
 */
export function checkCircuit(circuit: Circuit): Issue[] {
  const nets = buildNets(circuit);
  const names = partNames(circuit.parts);
  const issues = new Map<string, Issue>();
  const add = (severity: Severity, id: string, title: string, detail: string, nodes: Node[], parts?: string[]) => {
    if (!issues.has(id)) issues.set(id, { id, severity, title, detail, parts: parts ?? [...new Set(nodes.map((n) => n.part.id))], pins: nodes.map((n) => n.key) });
  };
  const nameOf = (n: Node) => names.get(n.part.id)!;
  const say = (n: Node) => `${nameOf(n)} ${n.pin.label === '–' ? 'minus' : n.pin.label === '+' ? 'plus' : n.pin.label}`;
  const wiredParts = new Set([...nets.wired].map((k) => k.slice(0, k.indexOf(':'))));

  // Supplies. A board's own supply pin (power-io) counts only when nothing else feeds that net.
  const supplies = new Map<string, Supply[]>();
  for (const net of nets.list) {
    const from = (kinds: string[]) => net.nodes.filter((n) => kinds.includes(n.pin.kind));
    const outs = from(['power-out']);
    const external = outs.filter((n) => !n.def.board || !net.nodes.some((m) => m.pin.kind === 'power-io' && m.part.id === n.part.id));
    const list = external.length ? external : from(['power-out', 'power-io']);
    supplies.set(net.id, list.map((node) => ({ volts: node.pin.volts as number, full: node.def.fullVolts ?? (node.pin.volts as number), node })));
  }
  /** A supply that arrives through a switch, a relay's contacts or a diode. */
  const through = (start: Net): Supply | undefined => {
    const seen = new Set([start]), queue: [Net, number][] = [[start, 0]];
    for (let next; (next = queue.shift());) for (const n of next[0].nodes) for (const [from, to, drop] of passes(n.part)) {
      if (to !== (n.pin.join && n.part.type === 'button' ? n.pin.join.toUpperCase() : n.pin.id)) continue;
      const far = nets.of(n.part.id, from), lost = next[1] + drop, s = supplies.get(far.id)?.[0];
      if (seen.has(far) || far.nodes.some((m) => m.pin.kind === 'ground')) continue;
      if (s) return { ...s, volts: s.volts - lost, full: s.full - lost };
      seen.add(far);
      queue.push([far, lost]);
    }
    return undefined;
  };
  // What a converter gives depends on what it gets, which can come from another converter.
  for (let i = 0; i < 4; i++) {
    for (const part of circuit.parts) {
      const c = CONVERTERS[part.type];
      if (!c) continue;
      const from = supplies.get(nets.of(part.id, c.from).id)?.[0], out = supplies.get(nets.of(part.id, c.to).id)?.find((s) => s.node.part.id === part.id);
      if (from && out) { out.volts = c.gives(part, from.volts); out.full = c.gives(part, from.full); }
    }
    for (const net of nets.list) if (!supplies.get(net.id)!.length && !net.nodes.some((n) => n.pin.kind === 'ground') && net.nodes.some((n) => n.pin.kind === 'power-in' && nets.wired.has(n.key))) {
      const s = through(net);
      if (s) supplies.set(net.id, [s]);
    }
  }
  const supplyOf = (net: Net) => supplies.get(net.id)!;
  const isGround = (net: Net) => net.nodes.some((n) => n.pin.kind === 'ground');
  const groundOf = (part: Part) => {
    const pin = defOf(part.type).pins.find((p) => p.kind === 'ground');
    return pin ? nets.of(part.id, pin.id) : undefined;
  };
  /** The highest voltage a pin can put on its net. */
  const levelOf = (n: Node): number | undefined => {
    if (n.pin.volts !== 'supply') return isSignal(n) ? n.pin.volts : undefined;
    const vcc = n.def.pins.find((p) => (n.pin.rail ? p.id === n.pin.rail : p.kind === 'power-in' && nets.wired.has(`${n.part.id}:${p.id}`))) ?? n.def.pins.find((p) => p.kind === 'power-in')!;
    return supplyOf(nets.of(n.part.id, vcc.id))[0]?.full;
  };

  const loads = new Map<string, { supply: Supply; mA: number; nodes: Node[] }>();
  const grounded = new Set<string>();
  /** Two parts that work together have to agree on what 0 V is. */
  const shareGround = (a: Node, b: Node, why: string) => {
    const pair = [a.part.id, b.part.id].sort().join('+');
    const [ga, gb] = [groundOf(a.part), groundOf(b.part)];
    if (a.part.id === b.part.id || grounded.has(pair) || !ga || !gb || ga === gb) return;
    if (![a, b].every((n) => groundWired(n.part))) return; // Already reported as having no ground.
    grounded.add(pair);
    add('error', `ground:${pair}`, `${nameOf(a)} and ${nameOf(b)} don’t share a ground`,
      `${why}, so their GND pins have to be joined. Run a wire from one GND to the other.`, [a, b]);
  };
  const groundWired = (part: Part) => (groundOf(part)?.nodes ?? []).some((n) => n.part.id === part.id && nets.wired.has(n.key));

  for (const net of nets.list) {
    const live = net.nodes.filter((n) => nets.wired.has(n.key));
    const supply = supplyOf(net);
    const top = supply.reduce<Supply | undefined>((a, b) => (!a || b.full > a.full ? b : a), undefined);
    const grounds = net.nodes.filter((n) => n.pin.kind === 'ground');

    if (top && grounds.length) {
      const g = live.find((n) => n.pin.kind === 'ground') ?? grounds[0]!;
      add('error', `short:${net.id}`, `Short circuit: ${say(top.node)} goes straight to ground`,
        `${fmt(top.volts)} is wired directly to ${say(g)}. That can overheat wires and damage the supply. Remove one of the wires joining them.`, [top.node, g]);
      continue;
    }
    const other = supply.find((s) => s.node.part.id !== top?.node.part.id || s.volts !== top?.volts);
    if (top && other) {
      const same = Math.abs(top.volts - other.volts) < 0.05;
      add(same ? 'warning' : 'error', `supplies:${net.id}`, `Two supplies are joined: ${say(top.node)} and ${say(other.node)}`,
        same ? `Both give ${fmt(top.volts)}, but they’ll never match exactly and one can push current into the other. Use just one.`
          : `One gives ${fmt(top.volts)} and the other ${fmt(other.volts)}, so the stronger one pushes current into the weaker. Use just one.`, [top.node, other.node]);
    }

    // Is each part that needs power getting the right voltage?
    for (const n of net.nodes) {
      const fed = n.pin.kind === 'power-io' && top && top.node.part.id !== n.part.id;
      if ((n.pin.kind !== 'power-in' && !fed) || !nets.wired.has(n.key)) continue;
      if (!top) {
        add('error', `unfed:${n.key}`, `${say(n)} isn’t connected to a supply`, 'It’s wired up, but nothing on that wire gives power. Connect it to a supply pin or a battery.', [n]);
        continue;
      }
      const [min, max] = n.pin.range!;
      const wants = min === max ? fmt(min) : `${min}–${max} V`;
      if (top.full > max + 0.05) {
        add('error', `over:${n.key}`, `${fmt(top.full)} is too much for ${nameOf(n)}`,
          `${n.pin.label} takes ${wants}, but ${say(top.node)} gives ${top.full === top.volts ? fmt(top.volts) : `up to ${fmt(top.full)} when full`}. It will probably be damaged. Use a lower supply.`, [n, top.node]);
      } else if (top.volts < min - 0.05) {
        add('error', `under:${n.key}`, `${nameOf(n)} needs more than ${fmt(top.volts)}`,
          `${n.pin.label} takes ${wants}, and ${say(top.node)} gives only ${fmt(top.volts)}, so it won’t work reliably. Use a higher supply.`, [n, top.node]);
      }
      shareGround(n, top.node, `${nameOf(n)} is powered from ${nameOf(top.node)}`);
      if (fed) add('note', `usb:${n.key}`, `Unplug the ${say(top.node)} supply before using USB`, `${say(n)} is also fed by the USB cable. Having both connected can push current from one into the other.`, [n]);
      if (n.part.id !== top.node.part.id && n.def.draws) {
        const load = loads.get(top.node.key) ?? { supply: top, mA: 0, nodes: [] };
        if (load.nodes.some((m) => m.part.id === n.part.id)) continue; // Fed at both ends, but it's one part.
        load.mA += n.def.draws;
        load.nodes.push(n);
        loads.set(top.node.key, load);
      }
    }

    // Signals that would put more voltage on a pin than it survives.
    for (const n of net.nodes) {
      if (n.pin.max === undefined || !nets.wired.has(n.key)) continue;
      const rail = top && top.full > n.pin.max + 0.05 ? top : undefined;
      if (rail) {
        add('error', `rail:${n.key}`, `${say(n)} can’t take ${fmt(rail.full)}`, `It’s a signal pin that survives up to ${fmt(n.pin.max)}, and it’s wired straight to ${say(rail.node)}. This will damage it.`, [n, rail.node]);
        continue;
      }
      const hot = net.nodes.filter((d) => d.part.id !== n.part.id && (levelOf(d) ?? 0) > n.pin.max! + 0.05).sort((a, b) => levelOf(b)! - levelOf(a)!)[0];
      if (!hot) continue;
      const id = `level:${hot.part.id}:${n.part.id}`;
      const found = issues.get(id);
      if (found) { found.pins.push(n.key, hot.key); continue; }
      const always = hot.pin.kind === 'out';
      add(always ? 'error' : 'warning', id, `${nameOf(hot)} sends ${fmt(levelOf(hot)!)} into ${nameOf(n)}`,
        `${say(n)} survives up to ${fmt(n.pin.max)}, and ${say(hot)} ${always ? 'puts out' : 'can put out'} ${fmt(levelOf(hot)!)}. ${always
          ? 'Bring it down with two resistors: 1 kΩ from the output to the pin, and 2 kΩ from the pin to GND.'
          : hot.def.board ? 'Use a logic level shifter between them, or a 3.3 V board.' : `Power ${nameOf(hot)} from 3.3 V instead, or use a logic level shifter.`}`, [n, hot]);
    }

    const board = live.filter((n) => n.def.board && isSignal(n));
    const modules = live.filter((n) => !n.def.board);

    const outs = live.filter((n) => n.pin.kind === 'out');
    if (outs.length > 1) add('error', `outs:${net.id}`, `${say(outs[0]!)} and ${say(outs[1]!)} are both outputs`, 'Joined together they fight over the same wire. Give each one its own pin.', outs);

    // I2C: SDA to SDA, SCL to SCL, on pins that can do it.
    const sda = modules.find((n) => n.pin.role === 'sda'), scl = modules.find((n) => n.pin.role === 'scl');
    if (sda && scl) add('error', `swap:${net.id}`, `${say(sda)} is wired to ${say(scl)}`, 'SDA and SCL are different signals. Join SDA to SDA and SCL to SCL.', [sda, scl]);
    for (const m of [sda, scl]) {
      const role = m?.pin.role;
      if (!m || !role || (sda && scl) || (board.length && board.some((b) => b.pin.caps?.includes(role)))) continue;
      const b = board[0];
      if (b) {
        const good = b.def.pins.filter((p) => p.caps?.includes(role)).map((p) => p.label);
        add('error', `i2cpin:${b.key}:${role}`, `${say(b)} can’t be ${role.toUpperCase()}`, `${say(m)} needs a pin that can do ${role.toUpperCase()}. On ${nameOf(b)} that’s ${good.slice(0, 4).join(', ')}${good.length > 4 ? ' and others' : ''}.`, [b, m]);
      }
    }

    // Analog outputs need a pin that can measure.
    const analog = modules.find((n) => n.pin.role === 'analog');
    if (analog) for (const b of board) {
      if (!b.pin.caps?.includes('analog')) {
        const good = b.def.pins.filter((p) => p.caps?.includes('analog')).map((p) => p.label);
        add('error', `analog:${b.key}`, `${say(b)} can’t read an analog value`, `${say(analog)} gives a varying voltage. Use an analog pin: ${good.slice(0, 5).join(', ')}${good.length > 5 ? ' and others' : ''}.`, [b, analog]);
      } else if (adc2(b)) {
        add('note', `adc2:${b.key}`, `${say(b)} stops reading when Wi-Fi is on`, `This pin can’t read analog values while Wi-Fi is on. If you’ll use Wi-Fi, move ${say(analog)} to ${b.def.pins.filter((p) => p.caps?.includes('analog') && !adc2({ ...b, pin: p })).slice(0, 4).map((p) => p.label).join(', ')} or another that can.`, [b, analog]);
      }
    }

    // Things that listen need a pin that can speak.
    const listener = modules.find((n) => n.pin.kind === 'in' || n.pin.bidirectional || n.pin.kind === 'io');
    if (listener) for (const b of board.filter((n) => n.pin.kind === 'in' && n.pin.caps)) {
      add('error', `inputonly:${b.key}`, `${say(b)} can only listen`, `${say(listener)} has to be driven, and this pin has no output. Use a pin such as ${b.def.pins.filter((p) => p.kind === 'io' && !p.caution).slice(0, 3).map((p) => p.label).join(', ')}.`, [b, listener]);
    }

    // Working together over a signal wire.
    const signals = live.filter(isSignal);
    for (const b of signals) for (const m of signals) if (b !== m) shareGround(b, m, `${nameOf(b)} and ${nameOf(m)} exchange a signal`);

    for (const n of live) {
      if (n.pin.kind === 'reserved') add('error', `reserved:${n.key}`, `${say(n)} is used inside the board`, 'It connects to the ESP32’s own memory. Anything wired here can stop it from starting. Move the wire to another pin.', [n]);
      if (n.pin.kind === 'nc') add('warning', `nc:${n.key}`, `${say(n)} isn’t connected to anything inside`, 'This pin does nothing, so the wire has no effect. Move it to another pin.', [n]);
      if (n.pin.caution && net.nodes.some((m) => m.part.id !== n.part.id)) add('note', `caution:${n.key}`, `Take care with ${say(n)}`, n.pin.caution, [n]);
    }
    const talks = modules.find((n) => n.pin.bidirectional);
    if (talks && board.length) {
      const vcc = talks.def.pins.find((p) => p.kind === 'power-in')!;
      const rail = nets.of(talks.part.id, vcc.id);
      const pulled = circuit.parts.some((p) => p.type === 'resistor' && [['1', '2'], ['2', '1']].some(([a, b]) => nets.of(p.id, a!) === net && nets.of(p.id, b!) === rail));
      if (!pulled) add('warning', `pullup:${talks.key}`, `${say(talks)} needs a pull-up resistor`, `Without one, readings can fail. Put a 10 kΩ resistor between ${talks.pin.label} and ${vcc.label}. If your sensor came on a small board with 3 pins, it already has one.`, [talks]);
    }
  }

  // What a converter gives out, it takes in first.
  for (let i = 0; i < 3; i++) for (const [key, load] of [...loads]) {
    const { part, pin } = load.supply.node, c = CONVERTERS[part.type], from = c?.to === pin.id ? supplyOf(nets.of(part.id, c.from))[0] : undefined;
    if (!from || from.node.key === key) continue;
    const up = loads.get(from.node.key) ?? { supply: from, mA: 0, nodes: [] }, input = nets.node(part.id, c!.from)!;
    if (up.nodes.includes(input)) continue;
    up.mA += Math.round(load.mA * (part.type === 'mt3608' ? load.supply.volts / from.volts / 0.85 : 1));
    up.nodes.push(input);
    loads.set(from.node.key, up);
  }
  for (const { supply, mA, nodes } of loads.values()) {
    const budget = supply.node.pin.budget ?? Infinity;
    if (mA > budget) add('warning', `budget:${supply.node.key}`, `${say(supply.node)} may not give enough current`,
      `It gives about ${budget} mA, and what’s connected can draw ${mA} mA at its busiest. The voltage may dip and restart things. Use a stronger supply for ${nameOf(nodes.sort((a, b) => (b.def.draws ?? 0) - (a.def.draws ?? 0))[0]!)}, and join the grounds.`, [supply.node, ...nodes]);
  }

  // Two legs in one strip of a breadboard are joined, whatever the part does between them.
  const strips = new Map<string, Node>();
  for (const s of seats(circuit.parts)) {
    const node = nets.node(s.part.id, s.pin.id)!, strip = `${s.part.id}:${s.board.id}:${s.hole.join}`, first = strips.get(strip);
    if (!first) { strips.set(strip, node); continue; }
    if ((first.pin.join ?? first.pin.id) === (s.pin.join ?? s.pin.id)) continue;
    add('error', `strip:${s.part.id}`, `${names.get(s.part.id)} has two legs in the same strip`, 'The breadboard joins them, so the part is bypassed or shorted. Turn it, or move it across the groove, so each leg gets its own strip.', [first, node]);
  }

  // Part by part: missing wires, and the rules for particular parts.
  const loose: Part[] = [];
  const buses = new Map<string, { address: number; node: Node }[]>();
  for (const part of circuit.parts) {
    const def = defOf(part.type), name = names.get(part.id)!;
    if (isBreadboard(part.type)) continue;
    if (!wiredParts.has(part.id)) { loose.push(part); continue; }
    const node = (pin: string) => nets.node(part.id, pin)!;
    const has = (pin: string) => nets.wired.has(`${part.id}:${pin}`);
    const vcc = def.pins.find((p) => p.kind === 'power-in');
    const ground = def.pins.find((p) => p.kind === 'ground');
    if (!def.board || def.chip) for (const v of part.type === 'level-shifter' ? def.pins.filter((p) => p.kind === 'power-in') : vcc ? [vcc] : []) {
      if (has(v.id) || (v.join && def.pins.some((p) => p.join === v.join && has(p.id)))) continue;
      add('error', `nopower:${part.id}${v === vcc ? '' : `:${v.id}`}`, `${name} has no ${v === vcc && part.type !== 'level-shifter' ? 'power' : `supply on ${v.label}`}`, `Connect ${v.label} to a supply that gives ${v.range![0]}–${v.range![1]} V.`, [node(v.id)]);
    }
    // A board or battery only needs its ground once it works with another part that has one.
    const partner = def.pins.some((p) => has(p.id) && nets.of(part.id, p.id).nodes.some((n) => n.part.id !== part.id && nets.wired.has(n.key) && groundOf(n.part)));
    if (ground && !groundWired(part) && (partner || (vcc && (!def.board || def.chip)))) {
      add('error', `noground:${part.id}`, `${name} has no ground`, `Connect ${ground.label === '–' ? 'its minus side' : ground.label} to the ground of the part it works with. Current needs a way back.`, [node(ground.id)]);
    }
    const missing = (def.needs ?? []).filter((id) => !has(id));
    if (missing.length) add('warning', `missing:${part.id}`, `${name}: ${missing.join(' and ')} ${missing.length > 1 ? 'aren’t' : 'isn’t'} connected`, `It needs ${missing.length > 1 ? 'these' : 'this'} to ${def.chip ? 'work. Its details say what each one wants' : 'talk to your board'}.`, missing.map(node));

    if (def.i2c && has('SDA')) {
      const alt = def.i2c.altPin && supplyOf(nets.of(part.id, def.i2c.altPin)).length > 0;
      const bus = nets.of(part.id, 'SDA').id;
      buses.set(bus, [...(buses.get(bus) ?? []), { address: alt ? def.i2c.altAddress! : def.i2c.address, node: node('SDA') }]);
    }
    if (def.type === 'led') checkLed(part, def, name, node('A'), node('K'));
    if (def.type === 'rgb-led') for (const [leg, word] of [['R', 'red'], ['G', 'green'], ['B', 'blue']] as const) {
      const driver = has(leg) && nets.of(part.id, leg).nodes.find((n) => n.part.id !== part.id && nets.wired.has(n.key) && (isSignal(n) || n.pin.kind.startsWith('power')));
      if (driver && isGround(nets.of(part.id, 'K'))) add('error', `ledr:${part.id}`, `${name} needs a resistor for each colour`, `Its ${word} leg is wired straight to ${say(driver)}, so nothing limits the current. Put a 220 Ω resistor in line with each colour.`, [node(leg), driver]);
    }
    if (def.type === 'dc-motor') {
      const pin = ['1', '2'].flatMap((leg) => nets.of(part.id, leg).nodes).find((n) => n.def.board && n.pin.kind === 'io');
      const switched = ['1', '2'].flatMap((leg) => nets.of(part.id, leg).nodes).find((n) => ((n.part.type === 'npn' || n.part.type === 'mmbt3904') && n.pin.id === 'C') || (n.part.type === 'ao3400a' && n.pin.id === 'D') || (n.part.type === 'mosfet' && n.pin.id === 'OUT–') || (n.part.type === 'relay' && n.pin.kind === 'passive'));
      const ends = new Set(['1', '2'].map((leg) => nets.of(part.id, leg)));
      const guarded = circuit.parts.some((p) => (p.type === 'diode' || p.type === 'ss14') && ends.has(nets.of(p.id, 'A')) && ends.has(nets.of(p.id, 'K')));
      if (pin) add('error', `motorpin:${part.id}`, `${name} is too much for ${say(pin)}`, 'A motor takes several times what a pin can give, and kicks back when it stops. Put a motor driver, or a transistor with a diode, between them.', [pin, node('1'), node('2')]);
      else if (switched && switched.part.type !== 'relay' && !guarded) add('warning', `flyback:${part.id}`, `${name} needs a diode across it`, `When it’s switched off it kicks back, which can break ${nameOf(switched)}. Put a diode across the motor with its stripe toward plus.`, [node('1'), node('2')]);
    }
    if ((def.type === 'npn' || def.type === 'mmbt3904') && has('B')) {
      const pin = nets.of(part.id, 'B').nodes.find((n) => n.part.id !== part.id && nets.wired.has(n.key) && (isSignal(n) || n.pin.kind.startsWith('power')));
      if (pin && isGround(nets.of(part.id, 'E'))) add('error', `base:${part.id}`, `${name} needs a resistor at its base`, `${say(pin)} is wired straight to B, so nothing limits the current. Put a 1 kΩ resistor between them.`, [node('B'), pin]);
    }
    if (def.type.startsWith('ws2812')) {
      const volts = [...['5V', '5V.2'].filter((id) => def.pins.some((p) => p.id === id)).flatMap((id) => supplyOf(nets.of(part.id, id)))][0]?.volts, from = nets.of(part.id, 'DIN').nodes.find((n) => n.def.board && isSignal(n));
      if (volts && from && typeof from.pin.volts === 'number' && from.pin.volts < volts * 0.7 - 0.05) add('note', `data:${part.id}`, `${name} would like a stronger signal`, `At ${fmt(volts)} it expects ${fmt(volts * 0.7)} on DIN, and ${nameOf(from)} gives ${fmt(from.pin.volts)}. Short wires usually work. If colours flicker, add a level shifter.`, [node('DIN'), from]);
    }
    if (def.type === 'button') {
      const [a, b] = [nets.of(part.id, 'A'), nets.of(part.id, 'B')];
      const s = supplyOf(a)[0] ?? supplyOf(b)[0];
      if (a !== b && s && ((supplyOf(a).length && isGround(b)) || (supplyOf(b).length && isGround(a)))) {
        add('error', `press:${part.id}`, `Pressing ${name} makes a short circuit`, `It joins ${say(s.node)} straight to ground. Wire it from a signal pin to GND instead.`, [node('A'), node('B')]);
      }
    }
    if (def.type === 'potentiometer') {
      const top = [supplyOf(nets.of(part.id, '1'))[0], supplyOf(nets.of(part.id, '3'))[0]].filter((s) => !!s).sort((a, b) => b.full - a.full)[0];
      const reader = nets.of(part.id, 'OUT').nodes.find((n) => n.pin.max !== undefined && top && top.full > n.pin.max + 0.05);
      if (top && reader) add('error', `pot:${part.id}`, `${name} can send ${fmt(top.full)} into ${nameOf(reader)}`, `${say(reader)} survives up to ${fmt(reader.pin.max!)}. Connect the potentiometer to 3.3 V instead of ${say(top.node)}.`, [reader, node('OUT')]);
    }
  }
  for (const devices of buses.values()) {
    const seen = new Map<number, Node>();
    for (const { address, node } of devices) {
      const first = seen.get(address);
      if (!first) { seen.set(address, node); continue; }
      const alt = [first, node].map((n) => n.def.i2c!).find((i) => i.altPin);
      add('error', `address:${first.part.id}:${node.part.id}`, `${nameOf(first)} and ${nameOf(node)} have the same address`,
        `Both answer to 0x${address.toString(16).toUpperCase()}, so your board can’t tell them apart. ${alt ? `Connect ${alt.altPin} on one of them to its supply to change its address.` : 'Put one of them on a second pair of I2C pins.'}`, [first, node]);
    }
  }
  if (loose.length && circuit.parts.filter((p) => !isBreadboard(p.type)).length > 1) {
    add('note', 'loose', loose.length === 1 ? `${names.get(loose[0]!.id)} isn’t wired yet` : `${loose.length} parts aren’t wired yet`,
      loose.length === 1 ? 'Drag from one of its pins to connect it.' : `${loose.map((p) => names.get(p.id)).join(', ')}.`, [], loose.map((p) => p.id));
  }

  /** Follows an LED's legs through resistors and buttons to whatever drives them. */
  function checkLed(part: Part, def: PartDef, name: string, anode: Node, cathode: Node) {
    type Reach = { high?: { volts: number; ohms: number }; drive?: { volts: number; ohms: number }; low?: { ohms: number } };
    const reach = (from: Net): Reach => {
      const best = new Map([[from, 0]]);
      const queue = [from], found: Reach = {};
      while (queue.length) {
        const net = queue.shift()!, ohms = best.get(net)!;
        const s = supplyOf(net)[0];
        const d = net.nodes.find((n) => nets.wired.has(n.key) && isSignal(n) && n.pin.kind !== 'in');
        if (s) found.high ??= { volts: s.volts, ohms };
        else if (isGround(net)) found.low ??= { ohms };
        else if (d) found.drive ??= { volts: levelOf(d) ?? 3.3, ohms };
        else for (const n of net.nodes) {
          const across = n.def.type === 'resistor' ? (n.pin.id === '1' ? '2' : '1') : n.def.type === 'button' ? (n.pin.join === 'a' ? 'B' : 'A') : undefined;
          if (!across) continue;
          const next = nets.of(n.part.id, across);
          if (best.has(next)) continue;
          best.set(next, ohms + (n.def.type === 'resistor' ? Number(optionOf(n.part, n.def, 'ohms')) : 0));
          queue.push(next);
        }
      }
      return found;
    };
    const loneLeg = [anode, cathode].find((n) => !nets.wired.has(n.key));
    if (loneLeg) {
      add('warning', `ledleg:${part.id}`, `${name}: only one leg is connected`, `Connect the ${loneLeg.pin.id === 'A' ? 'plus' : 'minus'} leg too. Current has to pass through it.`, [loneLeg]);
      return;
    }
    const a = reach(nets.of(part.id, 'A')), k = reach(nets.of(part.id, 'K'));
    const high = a.high ?? a.drive, low = k.low ?? k.drive;
    if (high && low) {
      const ohms = high.ohms + low.ohms;
      const drop = LED_DROP[optionOf(part, def, 'color')] ?? 2;
      if (!ohms) add('error', `ledr:${part.id}`, `${name} needs a resistor`, 'Nothing limits its current, so it can burn out and take the pin with it. Put a 220 Ω resistor in line with either leg.', [anode, cathode]);
      else if (((high.volts - drop) / ohms) * 1000 > LED_MAX_MA) {
        add('warning', `ledma:${part.id}`, `${name} gets too much current`, `About ${Math.round(((high.volts - drop) / ohms) * 1000)} mA with ${ohms} Ω, and it takes ${LED_MAX_MA} mA. Use a larger resistor.`, [anode, cathode]);
      }
    } else if ((k.high || k.drive) && (a.low || a.drive)) {
      add('error', `ledrev:${part.id}`, `${name} is the wrong way round`, 'It only lights with its plus leg toward the supply. Swap its two wires.', [anode, cathode]);
    }
  }

  return [...issues.values()].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}
