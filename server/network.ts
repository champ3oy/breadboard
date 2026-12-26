import { lookup } from 'node:dns/promises';
import { BlockList, connect, isIPv4, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect as secure } from 'node:tls';

/** What to answer when code asks for an address, in place of the internet. */
export type Reply = { url: string; status?: number; type?: string; body: string };
/** What a sketch says about one of its connections. The sketch itself can't reach the network. */
export type NetMessage = { net: number; op: 'open' | 'write' | 'close'; host?: string; port?: number; tls?: boolean; trusting?: boolean; data?: string };
export type NetOptions = { internet: boolean; replies?: Reply[] };

const PORTS = new Set([80, 443, 8080, 8443, 1883, 8883]);
const LIMITS = { open: 6, opens: 200, received: 16 << 20, sent: 2 << 20, idle: 20_000, request: 1 << 20 };

const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inside.addSubnet(net, bits, 'ipv4');
// These carry an older kind of address within them, or are only for examples.
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) inside.addSubnet(net, bits, 'ipv6');
const global = new BlockList();
global.addSubnet('2000::', 3, 'ipv6');

/** Whether an address is out on the internet, rather than on this computer or the network around it. */
export function isPublic(address: string): boolean {
  if (isIPv4(address)) { if (inside.check(address, 'ipv4')) return false; } else if (!global.check(address, 'ipv6') || inside.check(address, 'ipv6')) return false;
  // Things at home can have public addresses too: they're the ones this computer has a neighbour's address for.
  const near = new BlockList(), family = isIPv4(address) ? 'ipv4' : 'ipv6'; // One family at a time, since Node takes ::/64 to cover every IPv4 address.
  for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
    const bits = Number(i.cidr?.split('/')[1]);
    if (bits && i.family.toLowerCase() === family) near.addSubnet(i.address, family === 'ipv6' ? Math.min(bits, 64) : bits, family);
  }
  return !near.check(address, family);
}

const HOST = /^(?=.{1,253}$)[a-z\d_]([a-z\d_-]*[a-z\d_])?(\.[a-z\d_]([a-z\d_-]*[a-z\d_])?)*\.?$/i;
type Link = { socket?: Socket; closed: boolean; asked: Buffer; host: string; port: number; tls: boolean };

/** Makes the connections a running sketch asks for, if the person has allowed it. */
export class Network {
  private links = new Map<number, Link>();
  private opens = 0;
  private received = 0;
  private sent = 0;
  private over = false;
  private readonly say: (line: string) => void;
  private readonly note: (text: string) => void;
  private readonly options: NetOptions;
  constructor(say: (line: string) => void, note: (text: string) => void, options: NetOptions) { this.say = say; this.note = note; this.options = options; }

  hear(m: NetMessage) {
    if (this.over || !Number.isSafeInteger(m.net)) return;
    const link = this.links.get(m.net);
    if (m.op === 'open') { if (!link) void this.open(m); return; }
    if (!link || link.closed) return;
    if (m.op === 'close') { this.drop(m.net); return; }
    if (m.op !== 'write' || typeof m.data !== 'string') return;
    const data = Buffer.from(m.data, 'base64');
    if (this.options.replies) { this.answer(m.net, link, data); return; }
    if ((this.sent += data.length) > LIMITS.sent) { this.fail(m.net, 'The code has sent more than one run may send, so its connection was closed.'); return; }
    link.socket?.write(data);
  }
  close() { this.over = true; for (const l of this.links.values()) { l.closed = true; l.socket?.destroy(); } this.links.clear(); }

  private tell(id: number, what: string, data: string | Buffer = '') { if (!this.over) this.say(`net ${id} ${what} ${Buffer.from(data).toString('base64')}`); }
  private drop(id: number) { const l = this.links.get(id); if (l) { l.closed = true; l.socket?.destroy(); this.links.delete(id); } }
  private fail(id: number, why: string) { this.drop(id); this.tell(id, 'fail', why); }

  private async open(m: NetMessage) {
    const id = m.net, host = String(m.host ?? ''), port = Number(m.port), link: Link = { closed: false, asked: Buffer.alloc(0), host, port, tls: !!m.tls };
    if (!HOST.test(host)) { this.fail(id, 'That isn’t the name of a website.'); return; }
    if (this.links.size >= LIMITS.open) { this.fail(id, `Only ${LIMITS.open} connections can be open at once.`); return; }
    if (++this.opens > LIMITS.opens) { this.fail(id, `One run can make ${LIMITS.opens} connections, and that’s used up. Press Run to start again.`); return; }
    this.links.set(id, link);
    if (this.options.replies) { this.tell(id, 'open'); return; }
    if (!this.options.internet) { this.fail(id, `The code asked for ${host}, but it isn’t allowed to use the internet. Press “Let this code use the internet” to run it again with it on.`); return; }
    if (!PORTS.has(port)) { this.fail(id, `Port ${port} can’t be used from here. Websites and MQTT work, on ports ${[...PORTS].join(', ')}.`); return; }
    try {
      // The address is looked up once, checked, and then used as it is, so that it can't turn into another one in between.
      const found = await lookup(host, { all: true, verbatim: false });
      if (link.closed || this.over) return;
      if (!found.length || found.some((a) => !isPublic(a.address))) { this.fail(id, `${host} is on this computer or your own network. Code here can only reach the internet.`); return; }
      const raw = connect({ host: found[0]!.address, port, family: found[0]!.family });
      const socket = link.socket = link.tls ? secure({ socket: raw, servername: /^[\d.]+$/.test(host) ? undefined : host, rejectUnauthorized: !m.trusting }) : raw;
      raw.on('error', () => undefined);
      raw.setTimeout(LIMITS.idle, () => { raw.destroy(new Error('idle')); });
      socket.once(link.tls ? 'secureConnect' : 'connect', () => this.tell(id, 'open'));
      socket.on('data', (data: Buffer) => {
        if ((this.received += data.length) > LIMITS.received) { this.note('The code has fetched more than one run may fetch, so its connections were closed.'); this.fail(id, 'That’s more data than one run may fetch.'); return; }
        for (let i = 0; i < data.length; i += 8192) this.tell(id, 'data', data.subarray(i, i + 8192));
      });
      socket.on('error', (e: NodeJS.ErrnoException) => { if (!link.closed) this.fail(id, `${host} didn’t work: ${/CERT|SELF_SIGNED|ALTNAME/.test(e.code ?? '') ? 'its certificate isn’t trusted' : e.code === 'ECONNREFUSED' ? 'it refused the connection' : e.message === 'idle' ? 'it stopped answering' : 'the connection was lost'}.`); });
      socket.on('close', () => { if (!link.closed) { this.tell(id, 'end'); this.drop(id); } });
    } catch { if (!link.closed) this.fail(id, `${host} can’t be found. Check the name, and that this computer is online.`); }
  }

  /** Plays the website, for a run that has its answers with it. */
  private answer(id: number, link: Link, data: Buffer) {
    link.asked = Buffer.concat([link.asked, data]);
    if (link.asked.length > LIMITS.request) { this.fail(id, 'That request is too big.'); return; }
    const end = link.asked.indexOf('\r\n\r\n');
    if (end < 0) return;
    const head = link.asked.subarray(0, end).toString('latin1'), length = Number(/\r\ncontent-length: *(\d+)/i.exec(head)?.[1] ?? 0);
    if (link.asked.length < end + 4 + length) return;
    link.asked = link.asked.subarray(end + 4 + length);
    const path = head.split(' ')[1] ?? '/', usual = link.port === (link.tls ? 443 : 80), url = `${link.tls ? 'https' : 'http'}://${link.host}${usual ? '' : `:${link.port}`}${path}`;
    const same = (a: string) => a.replace(/^(https?:\/\/[^/?#]+)$/, '$1/');
    const reply = this.options.replies!.find((r) => same(r.url) === same(url)) ?? this.options.replies!.find((r) => r.url === '*');
    if (!reply) this.note(`The code asked for ${url}, and no reply was given for it, so it got a 404.`);
    const body = Buffer.from(reply?.body ?? 'Not found'), status = reply ? reply.status ?? 200 : 404;
    this.tell(id, 'data', `HTTP/1.1 ${status} ${status < 300 ? 'OK' : 'Error'}\r\nContent-Type: ${(reply?.type ?? 'application/json').replace(/[\r\n]/g, '')}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`);
    for (let i = 0; i < body.length; i += 8192) this.tell(id, 'data', body.subarray(i, i + 8192));
    this.tell(id, 'end');
    this.drop(id);
  }
}
