import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { type AddressInfo, createServer as createSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloud } from './cloud.ts';
import { buildServer } from './mcp.ts';
import { data } from './session.ts';

/** The real routes over HTTP, with a database of their own and a mail server that only listens here. */
const folder = mkdtempSync(join(tmpdir(), 'breadboard-teams-')), mail: string[] = [], none = { put: [], drop: [], addFolders: [], dropFolders: [] };
let server: Server, port = 0;
const smtp = createSocket((s) => {
  let reading = false, letter = '';
  s.write('220 test\r\n');
  s.setEncoding('utf8').on('data', (chunk: string) => {
    if (reading) { letter += chunk; if (letter.endsWith('\r\n.\r\n')) { reading = false; mail.push(letter.replace(/=\r\n/g, '').replace(/=3D/g, '=')); letter = ''; s.write('250 ok\r\n'); } return; }
    for (const line of chunk.split('\r\n').filter(Boolean)) {
      if (/^DATA/i.test(line)) { reading = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) s.end('221 bye\r\n'); else s.write('250 ok\r\n');
    }
  }).on('error', () => undefined);
});

type Answer = { status: number; body: any; cookie?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (cookie: string, method: string, path: string, body?: unknown, host?: string) => new Promise<Answer>((done, fail) => {
  const req = request({ port, host: '127.0.0.1', method, path: `/api/${path}`, headers: { 'x-breadboard': '1', cookie, ...(host && { host }) } }, (res) => {
    let text = '';
    res.on('data', (c) => { text += c; }).on('end', () => done({ status: res.statusCode!, body: JSON.parse(text), cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }));
  });
  req.on('error', fail).end(body === undefined ? undefined : JSON.stringify(body));
});
let count = 0;
async function person(name: string) {
  const email = `${name.toLowerCase()}${++count}@example.com`, { cookie, body } = await call('', 'POST', 'account/signup', { name, email, password: 'correct horse' });
  return { email, id: body.user.id as string, cookie: cookie!, api: (method: string, path: string, b?: unknown) => call(cookie!, method, path, b) };
}
type Person = Awaited<ReturnType<typeof person>>;
async function project(owner: Person) {
  const id = `p${++count}`;
  await owner.api('PATCH', `projects/${id}`, { change: { ...none, name: 'Lamp', put: [{ id: `f${count}`, path: 'main.ino' }] }, texts: [{ id: `f${count}`, text: 'one', rev: 0 }] });
  return { id, file: `f${count}` };
}
const tokenOf = (link: string) => link.split('/').at(-1)!;
async function share(owner: Person, id: string, who: Person, role: 'edit' | 'view') {
  const { body } = await owner.api('POST', `projects/${id}/invites`, { role });
  return who.api('POST', 'invites/join', { token: tokenOf(body.link) });
}
const write = (who: Person, id: string, file: string, text: string, rev: number, known = true) => who.api('PATCH', `projects/${id}`, { change: none, texts: [{ id: file, text, rev }], known });

beforeAll(async () => {
  process.env.BREADBOARD_DATA = folder;
  let handler: ((...a: unknown[]) => void) | undefined;
  (cloud().configureServer as unknown as (s: object) => void)({ middlewares: { use: (h: typeof handler) => { handler = h; } } });
  server = createServer((req, res) => handler!(req, res, () => { res.statusCode = 404; res.end('{}'); }));
  await Promise.all([new Promise<void>((r) => server.listen(0, '127.0.0.1', r)), new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r))]);
  port = (server.address() as AddressInfo).port;
});
afterAll(() => { server.closeAllConnections(); server.close(); smtp.close(); delete process.env.BREADBOARD_DATA; rmSync(folder, { recursive: true, force: true }); });
const emailOn = () => writeFileSync(join(folder, 'email.json'), JSON.stringify({ host: '127.0.0.1', port: (smtp.address() as AddressInfo).port, from: 'breadboard <bb@example.com>' }), { mode: 0o644 });
const emailOff = () => rmSync(join(folder, 'email.json'), { force: true });

describe('sharing a project', () => {
  it('lets someone in by link, to edit', async () => {
    const [ada, bob, eve] = await Promise.all([person('Ada'), person('Bob'), person('Eve')]), p = await project(ada);
    const { body: { link } } = await ada.api('POST', `projects/${p.id}/invites`, { role: 'edit' }), token = tokenOf(link);
    expect(link).toBe(`http://127.0.0.1:${port}/join/${token}`);
    expect((await call('', 'POST', 'invites/look', { token })).status).toBe(401);
    expect((await bob.api('POST', 'invites/look', { token })).body).toEqual({ project: 'Lamp', by: 'Ada', role: 'edit' });
    expect((await bob.api('GET', `projects/${p.id}`)).status).toBe(404);
    expect((await bob.api('POST', 'invites/join', { token })).body).toEqual({ id: p.id });
    expect((await bob.api('GET', 'projects')).body.projects).toMatchObject([{ id: p.id, shared: { by: 'Ada', role: 'edit' } }]);
    expect((await write(bob, p.id, p.file, 'two', 1)).body.files[0]).toMatchObject({ text: 'two', rev: 2 });
    expect((await ada.api('GET', `projects/${p.id}`)).body).not.toHaveProperty('shared');
    expect((await ada.api('GET', `projects/${p.id}`)).body.files[0].text).toBe('two');
    // Still nobody else's.
    for (const [method, path, body] of [['GET', ''], ['GET', '/people'], ['DELETE', `/people/${bob.id}`]] as [string, string, unknown?][]) expect((await eve.api(method, `projects/${p.id}${path}`, body)).status).toBe(404);
    expect((await write(eve, p.id, p.file, 'x', 2)).status).toBe(404);
    // Neither the link nor what it hashes to can be read back.
    expect(JSON.stringify((await ada.api('GET', `projects/${p.id}/people`)).body)).not.toContain(token);
  });
  it('keeps what only the owner may do to the owner', async () => {
    const [ada, bob, cat] = await Promise.all([person('Ada'), person('Bob'), person('Cat')]), p = await project(ada);
    await share(ada, p.id, bob, 'edit'); await share(ada, p.id, cat, 'view');
    for (const [method, path, body] of [['DELETE', ''], ['POST', '/invites', { role: 'edit' }], ['DELETE', '/invites/x'], ['PATCH', `/people/${cat.id}`, { role: 'edit' }], ['PATCH', `/people/${bob.id}`, { role: 'edit' }], ['DELETE', `/people/${cat.id}`], ['DELETE', `/people/${ada.id}`]] as const) expect([path, (await bob.api(method, `projects/${p.id}${path}`, body)).status]).toEqual([path, 403]);
    const seen = (await bob.api('GET', `projects/${p.id}/people`)).body;
    expect(seen.members.map((m: { name: string }) => m.name)).toEqual(['Bob', 'Cat']);
    expect(JSON.stringify(seen)).not.toContain('@example.com');
    expect((await ada.api('GET', `projects/${p.id}/people`)).body.members[0].email).toBe(bob.email);
  });
  it('refuses every change from someone who can only view, tools included', async () => {
    const [ada, bob] = await Promise.all([person('Ada'), person('Bob')]), p = await project(ada);
    await ada.api('PATCH', `projects/${p.id}`, { change: { ...none, put: [{ id: 'circ1', path: 'main.circuit' }, { id: 'pcb1', path: 'main.pcb' }] }, texts: [{ id: 'circ1', text: '{"parts":[],"wires":[]}', rev: 0 }, { id: 'pcb1', text: '{}', rev: 0 }] });
    await share(ada, p.id, bob, 'view');
    const before = (await ada.api('GET', `projects/${p.id}`)).body;
    for (const change of [{ ...none, name: 'Mine' }, { ...none, drop: [p.file] }, { ...none, put: [{ id: p.file, path: 'b.ino' }] }, { ...none, put: [{ id: 'new1', path: 'c.ino' }] }, { ...none, addFolders: ['x/'] }]) expect((await bob.api('PATCH', `projects/${p.id}`, { change, texts: [] })).status).toBe(403);
    expect((await write(bob, p.id, p.file, 'x', 1)).status).toBe(403);
    expect((await bob.api('DELETE', `projects/${p.id}`)).status).toBe(403);

    const client = new Client({ name: 'test', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([buildServer({ id: bob.id, name: 'Bob', email: bob.email }, data().store, 'http://x').connect(a), client.connect(b)]);
    const tool = async (name: string, args: object) => await client.callTool({ name, arguments: { project: p.id, ...args } }) as { isError?: boolean; content: { text: string }[] };
    expect((await tool('list_projects', {})).content[0]!.text).toContain('"you_can":"view only"');
    expect((await tool('read_code', { path: 'main.ino' })).content[0]!.text).toBe('one');
    for (const [name, args] of [['rename_project', { name: 'x' }], ['create_file', { path: 'x.ino' }], ['move_file', { path: 'main.ino', to: 'y.ino' }], ['delete_file', { path: 'main.ino' }], ['write_code', { path: 'main.ino', content: 'x' }], ['edit_code', { path: 'main.ino', edits: [{ old_text: 'one', new_text: 'x' }] }], ['edit_circuit', { path: 'main.circuit', changes: [{ op: 'add_part', type: 'led' }] }]] as const) {
      const r = await tool(name, args);
      expect([name, r.isError, r.content[0]!.text]).toEqual([name, true, expect.stringContaining('not change it')]);
    }
    expect((await ada.api('GET', `projects/${p.id}`)).body).toEqual(before);
  });
  it('tells everyone about changes, and someone taken off that it’s over', async () => {
    const [ada, bob] = await Promise.all([person('Ada'), person('Bob')]), p = await project(ada), heard: string[] = [];
    const stops = [data().store.listen(ada.id, (e) => heard.push(`ada ${e.project}`)), data().store.listen(bob.id, (e) => heard.push(`bob ${e.project}`))];
    const news = () => heard.splice(0).sort();
    await share(ada, p.id, bob, 'edit');
    expect(news()).toEqual([`ada ${p.id}`, `bob ${p.id}`]);
    await write(bob, p.id, p.file, 'two', 1);
    expect(news()).toEqual([`ada ${p.id}`, `bob ${p.id}`]);
    await ada.api('PATCH', `projects/${p.id}/people/${bob.id}`, { role: 'view' });
    expect((await write(bob, p.id, p.file, 'three', 2)).status).toBe(403);
    const spare = (await ada.api('POST', `projects/${p.id}/invites`, { role: 'edit' })).body.link;
    news();
    await ada.api('DELETE', `projects/${p.id}/people/${bob.id}`);
    expect(news()).toEqual([`ada ${p.id}`, `bob ${p.id}`]);
    expect((await bob.api('GET', 'projects')).body.projects).toEqual([]);
    // What was still being sent doesn't turn into a project of their own, and a link they kept is no way back.
    expect((await write(bob, p.id, p.file, 'late', 2)).status).toBe(404);
    expect((await bob.api('GET', 'projects')).body.projects).toEqual([]);
    expect((await bob.api('POST', 'invites/join', { token: tokenOf(spare) })).status).toBe(404);
    await share(ada, p.id, bob, 'edit');
    expect((await bob.api('DELETE', `projects/${p.id}/people/${bob.id}`)).status).toBe(200); // Leaving.
    expect((await bob.api('GET', `projects/${p.id}`)).status).toBe(404);
    await share(ada, p.id, bob, 'edit');
    news();
    await ada.api('DELETE', `projects/${p.id}`);
    expect(news()).toEqual([`ada ${p.id}`, `bob ${p.id}`]);
    expect((await bob.api('GET', 'projects')).body.projects).toEqual([]);
    stops.forEach((stop) => stop());
  });
  it('ends links after a week or when turned off, and never lets one change a role', async () => {
    const [ada, bob] = await Promise.all([person('Ada'), person('Bob')]), p = await project(ada), make = async (role: string) => tokenOf((await ada.api('POST', `projects/${p.id}/invites`, { role })).body.link);
    const old = await make('view'), off = await make('edit'), good = await make('edit');
    const { invites } = (await ada.api('GET', `projects/${p.id}/people`)).body;
    await ada.api('DELETE', `projects/${p.id}/invites/${invites[1].id}`);
    expect((await bob.api('POST', 'invites/join', { token: off })).status).toBe(404);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86_400_000);
    try { expect((await bob.api('POST', 'invites/join', { token: old })).status).toBe(404); } finally { vi.restoreAllMocks(); }
    await bob.api('POST', 'invites/join', { token: old });
    expect((await bob.api('POST', 'invites/join', { token: good })).body).toEqual({ id: p.id });
    expect((await bob.api('GET', `projects/${p.id}`)).body.shared.role).toBe('view');
    expect((await ada.api('POST', 'invites/look', { token: good })).body.already).toBe(p.id);
    for (const role of ['owner', '', undefined]) expect((await ada.api('POST', `projects/${p.id}/invites`, { role })).status).toBe(400);
    // Someone who made a project with the same id beforehand keeps their own.
    const cat = await person('Cat');
    await cat.api('PATCH', `projects/${p.id}`, { change: { ...none, name: 'Cat’s' }, texts: [] });
    expect((await cat.api('POST', 'invites/join', { token: good })).status).toBe(409);
    expect((await cat.api('GET', `projects/${p.id}`)).body.name).toBe('Cat’s');
  });
  it('emails a link that works once', async () => {
    const [ada, bob, cat] = await Promise.all([person('Ada'), person('Bob'), person('Cat')]), p = await project(ada), ask = (email: string) => ada.api('POST', `projects/${p.id}/invites`, { role: 'edit', email });
    emailOff();
    expect((await ask(bob.email)).status).toBe(503);
    emailOn();
    expect((await ask('bob@example.com, eve@example.com')).status).toBe(400);
    mail.length = 0;
    expect((await ask(bob.email)).body).toEqual({ sent: bob.email });
    expect(statSync(join(folder, 'email.json')).mode & 0o777).toBe(0o600);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toContain(`To: ${bob.email}`);
    const token = /\/join\/([\w-]+)/.exec(mail[0]!)![1]!;
    expect((await bob.api('POST', 'invites/join', { token })).status).toBe(200);
    expect((await cat.api('POST', 'invites/join', { token })).status).toBe(404);
  });
});

describe('a forgotten password', () => {
  const forgot = (email: string, host?: string) => call('', 'POST', 'account/forgot', { email }, host);
  it('is reset once by an emailed link, which signs everything out', async () => {
    emailOn();
    const ada = await person('Ada');
    mail.length = 0;
    const [known, unknown] = [await forgot(` ${ada.email.toUpperCase()} `), await forgot('nobody@example.com')];
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    await vi.waitFor(() => expect(mail).toHaveLength(1));
    const token = new RegExp(`http://127\\.0\\.0\\.1:${port}/reset/([\\w-]+)`).exec(mail[0]!)![1]!, reset = (password: string) => call('', 'POST', 'account/reset', { token, password });
    expect((await reset('short')).body.error).toContain('10 characters'); // And the link still works.
    const both = await Promise.all([reset('a new password'), reset('a new password')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await reset('another password')).status).toBe(400);
    expect((await ada.api('GET', 'projects')).status).toBe(401);
    expect((await call('', 'POST', 'account/signin', { email: ada.email, password: 'correct horse' })).status).toBe(401);
    expect((await call('', 'POST', 'account/signin', { email: ada.email, password: 'a new password' })).status).toBe(200);
  });
  it('gives a link an hour, and never keeps it readable', async () => {
    const ada = await person('Ada'), { people } = data(), { token } = people.startReset(ada.email)!;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61 * 60_000);
    try { await expect(people.finishReset(token, 'a new password')).rejects.toThrow('expired'); } finally { vi.restoreAllMocks(); }
    await people.finishReset(token, 'a new password');
  });
  it('can’t be asked for over and over, or for a link to somewhere else', async () => {
    emailOn();
    const email = (await person('Ada')).email;
    mail.length = 0;
    expect((await forgot(email, '6.6.6.6')).status).toBe(400);
    for (const who of [email, 'nobody2@example.com']) expect([(await forgot(who)).status, (await forgot(who)).status, (await forgot(who)).status, (await forgot(who)).status]).toEqual([200, 200, 200, 429]);
    await vi.waitFor(() => expect(mail).toHaveLength(3));
    emailOff();
    expect((await call('', 'GET', 'account/forgot')).body).toEqual({ email: false });
    expect((await forgot(email)).status).toBe(503);
  });
});
