import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { isPublic, Network, type NetOptions } from './network';

const decode = (line: string) => { const [, id, what, data = ''] = line.split(' '); return { id: Number(id), what, text: Buffer.from(data, 'base64').toString() }; };
async function ask(options: NetOptions, host: string, port: number, tls = false) {
  const heard: ReturnType<typeof decode>[] = [], notes: string[] = [];
  const n = new Network((l) => heard.push(decode(l)), (t) => notes.push(t), options);
  n.hear({ net: 1, op: 'open', host, port, tls });
  for (let i = 0; i < 100 && !heard.length; i++) await new Promise((r) => setTimeout(r, 20));
  return { n, heard, notes };
}

describe('a sketch’s internet', () => {
  it('knows this computer and the network around it from the internet', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'ff02::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1']) expect(isPublic(a), a).toBe(false);
    for (const a of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111']) expect(isPublic(a), a).toBe(true);
    for (const i of Object.values(networkInterfaces()).flat()) expect(isPublic(i!.address.split('%')[0]!), i!.address).toBe(false);
  });
  it('is off until it’s turned on', async () => {
    const { heard } = await ask({ internet: false }, 'example.com', 80);
    expect(heard[0]).toMatchObject({ what: 'fail' });
    expect(heard[0]!.text).toContain('isn’t allowed to use the internet');
  });
  it('can’t reach this computer by any of its names, even when it’s on', async () => {
    let reached = 0;
    const server = createServer((s) => { reached++; s.destroy(); });
    await new Promise<void>((r) => { server.listen(8080, '127.0.0.1', r); server.once('error', () => r()); }); // Something may be there already, which does as well.
    for (const host of ['localhost', '127.0.0.1', '127.1', '2130706433', '0x7f.1', '0.0.0.0']) expect((await ask({ internet: true }, host, 8080)).heard[0], host).toMatchObject({ what: 'fail' });
    server.close();
    expect(reached).toBe(0);
  });
  it('keeps to the ports websites use, and to names', async () => {
    expect((await ask({ internet: true }, 'example.com', 22)).heard[0]!.text).toContain('Port 22');
    for (const host of ['a b', '[::1]', 'x/../y', '']) expect((await ask({ internet: true }, host, 80)).heard[0], host).toMatchObject({ what: 'fail' });
  });
  it('plays a website from the replies it’s given', async () => {
    const { n, heard, notes } = await ask({ internet: true, replies: [{ url: 'https://a.test/x', body: 'hi', status: 201 }] }, 'a.test', 443, true);
    expect(heard[0]!.what).toBe('open');
    n.hear({ net: 1, op: 'write', data: Buffer.from('GET /x HTTP/1.1\r\n').toString('base64') });
    expect(heard).toHaveLength(1);
    n.hear({ net: 1, op: 'write', data: Buffer.from('Host: a.test\r\n\r\n').toString('base64') });
    expect(heard.map((h) => h.what)).toEqual(['open', 'data', 'data', 'end']);
    expect(heard[1]!.text).toContain('201');
    expect(heard[2]!.text).toBe('hi');
    expect(notes).toEqual([]);
  });
  it('stops after too many connections', async () => {
    const heard: string[] = [], n = new Network((l) => heard.push(decode(l).text), () => undefined, { internet: false });
    for (let i = 1; i <= 201; i++) n.hear({ net: i, op: 'open', host: 'example.com', port: 80 });
    expect(heard.at(-1)).toContain('200 connections');
  });
});

describe('online', () => {
  it('trusts only the address the web server in front adds, and keeps a week of copies', async () => {
    vi.stubEnv('BREADBOARD_ORIGIN', 'https://bread.test');
    vi.resetModules();
    const { addressOf, originOf } = await import('./hosted.ts'), { backUp } = await import('./backup.ts'), { openDb } = await import('./db.ts');
    const req = { headers: { host: 'evil.test', 'x-forwarded-for': '1.1.1.1, 9.9.9.9' }, socket: { remoteAddress: '10.0.0.2' } } as never;
    expect([addressOf(req), originOf(req)]).toEqual(['9.9.9.9', 'https://bread.test']);
    const dir = mkdtempSync(join(tmpdir(), 'breadboard-test-'));
    openDb(join(dir, 'breadboard.db')).close();
    for (let d = 1; d <= 9; d++) backUp(dir, `2026-01-0${d}`);
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(7);
    expect(readdirSync(join(dir, 'backups'))[0]).toBe('breadboard-2026-01-03.db');
    rmSync(dir, { recursive: true });
    vi.unstubAllEnvs();
  });
});
