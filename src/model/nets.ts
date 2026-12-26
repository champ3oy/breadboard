import { defOf } from './catalog.ts';
import { isBreadboard, seats } from './breadboard.ts';
import type { Circuit, Part, PartDef, Pin, PinRef } from './types.ts';

export type Node = { key: string; part: Part; def: PartDef; pin: Pin };
/** Breadboard holes join things but aren't listed: a net's nodes are the pins of real parts. */
export type Net = { id: string; nodes: Node[] };
export type Nets = { list: Net[]; of: (part: string, pin: string) => Net; node: (part: string, pin: string) => Node | undefined; wired: Set<string> };

export const keyOf = (ref: PinRef) => `${ref.part}:${ref.pin}`;

/** Groups pins that are the same piece of metal: through wires, breadboards, and joins inside a part. */
export function buildNets(circuit: Circuit): Nets {
  const parent = new Map<string, string>();
  const nodes = new Map<string, Node>();
  const find = (k: string): string => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(k, root);
    return root;
  };
  for (const part of circuit.parts) {
    const def = defOf(part.type);
    const joins = new Map<string, string>();
    for (const pin of def.pins) {
      const key = `${part.id}:${pin.id}`;
      nodes.set(key, { key, part, def, pin });
      parent.set(key, key);
      if (!pin.join) continue;
      const first = joins.get(pin.join);
      if (first) parent.set(find(key), find(first));
      else joins.set(pin.join, key);
    }
  }
  const wired = new Set<string>();
  for (const { from, to } of circuit.wires) {
    const [a, b] = [keyOf(from), keyOf(to)];
    if (!nodes.has(a) || !nodes.has(b)) continue;
    for (const k of [a, b]) if (!isBreadboard(nodes.get(k)!.part.type)) wired.add(k);
    parent.set(find(a), find(b));
  }
  const plugged = seats(circuit.parts).map((s) => ({ key: `${s.part.id}:${s.pin.id}`, hole: `${s.board.id}:${s.hole.id}` }));
  for (const s of plugged) parent.set(find(s.key), find(s.hole));
  const nets = new Map<string, Net>();
  for (const node of nodes.values()) {
    const root = find(node.key);
    const net = nets.get(root) ?? { id: root, nodes: [] };
    if (!isBreadboard(node.part.type)) net.nodes.push(node);
    nets.set(root, net);
  }
  // A pin in a breadboard is wired once its strip leads to another pin. Alone in a strip, it's only being held.
  const held = new Set(plugged.map((s) => s.key)), direct = new Set(wired);
  for (const key of held) {
    const used = nets.get(find(key))!.nodes.filter((n) => held.has(n.key) || direct.has(n.key));
    if (new Set(used.map((n) => `${n.part.id}:${n.pin.join ?? n.pin.id}`)).size > 1) wired.add(key);
  }
  return {
    list: [...nets.values()], wired,
    of: (part, pin) => nets.get(find(`${part}:${pin}`))!,
    node: (part, pin) => nodes.get(`${part}:${pin}`),
  };
}

/** A short name for a net, as printed on its pads: GND, 3V3, SDA, IO4. */
export function netName(net: Net): string {
  const pin = (test: (n: Node) => boolean) => net.nodes.find(test);
  if (pin((n) => n.pin.kind === 'ground')) return 'GND';
  const supply = pin((n) => n.pin.kind === 'power-out') ?? pin((n) => n.pin.kind === 'power-io');
  if (supply) return supply.pin.label === '+' ? `+${supply.pin.volts}V` : supply.pin.label;
  const role = pin((n) => n.pin.role === 'sda' || n.pin.role === 'scl');
  if (role) return role.pin.role!.toUpperCase();
  const board = pin((n) => !!n.def.board);
  if (board) return /^\d+$/.test(board.pin.label) ? `IO${board.pin.label}` : board.pin.label;
  const first = net.nodes[0];
  return first ? `${first.def.name.split(' ')[0]!.toUpperCase()}_${first.pin.label === '–' ? 'K' : first.pin.label === '+' ? 'A' : first.pin.label}` : '';
}
