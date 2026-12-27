import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import type { StoredProject } from '../src/model/changes';
import { EXAMPLES } from '../src/model/examples';
import { accounts, type User } from './accounts.ts';
import { openDb } from './db.ts';
import { createHash } from 'node:crypto';
import { buildServer, untext } from './mcp.ts';
import { oauth } from './oauth.ts';
import { projectStore } from './projects.ts';

const PASSWORD = 'correct horse battery';
async function setUp() {
  const db = openDb(':memory:'), people = accounts(db), store = projectStore(db);
  return { people, store, agents: oauth(db), ada: await people.signUp({ name: 'Ada', email: 'Ada@Example.com ', password: PASSWORD }), bob: await people.signUp({ name: 'Bob', email: 'bob@example.com', password: PASSWORD }) };
}
const none = { put: [], drop: [], addFolders: [], dropFolders: [] };

describe('accounts', () => {
  it('signs up, in and out', async () => {
    const { people, ada } = await setUp();
    expect(ada.email).toBe('ada@example.com');
    await expect(people.signUp({ name: 'X', email: 'ada@example.com', password: PASSWORD })).rejects.toThrow('already');
    await expect(people.signUp({ name: 'X', email: 'x@example.com', password: 'short' })).rejects.toThrow('10 characters');
    await expect(people.signIn({ email: 'ada@example.com', password: 'wrong' })).rejects.toThrow('don’t match');
    await expect(people.signIn({ email: 'nobody@example.com', password: PASSWORD })).rejects.toThrow('don’t match');
    const token = people.startSession((await people.signIn({ email: 'ADA@example.com', password: PASSWORD })).id);
    expect(people.bySession(token)).toEqual(ada);
    people.endSession(token);
    expect(people.bySession(token)).toBeUndefined();
  });
  it('stops guessing, even many at once', async () => {
    const { people } = await setUp();
    const tries = await Promise.allSettled(Array.from({ length: 14 }, () => people.signIn({ email: 'ada@example.com', password: 'guess' })));
    expect(tries.filter((t) => t.status === 'rejected' && t.reason.status === 429)).toHaveLength(4);
    await expect(people.signIn({ email: 'ada@example.com', password: PASSWORD })).rejects.toThrow('Too many');
  });
  it('resets a password and ends every session', async () => {
    const { people, ada } = await setUp(), token = people.startSession(ada.id);
    await people.setPassword('ada@example.com', 'another long one');
    expect(people.bySession(token)).toBeUndefined();
    expect(await people.signIn({ email: 'ada@example.com', password: 'another long one' })).toEqual(ada);
  });
});

describe('agents signing in', () => {
  const HERE = 'http://localhost:5180', verifier = 'v'.repeat(50), challenge = createHash('sha256').update(verifier).digest('base64url');
  const connect = async () => {
    const all = await setUp(), app = all.agents.register({ client_name: 'Claude Code (breadboard)', redirect_uris: ['http://localhost:1111/callback'] });
    const ask = { client_id: app.client_id, redirect_uri: 'http://localhost:2222/callback', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 's1', resource: `${HERE}/mcp` };
    const allow = () => new URL(all.agents.decide(all.ada.id, { ask, allow: true }, HERE).redirect);
    const swap = (code: string, more = {}) => all.agents.token({ grant_type: 'authorization_code', client_id: app.client_id, code, code_verifier: verifier, redirect_uri: ask.redirect_uri, ...more });
    const renew = (refresh_token: string, client_id: string = app.client_id) => all.agents.token({ grant_type: 'refresh_token', client_id, refresh_token });
    return { ...all, app, ask, allow, swap, renew };
  };
  it('lets an agent in once allowed, until its owner disconnects it', async () => {
    const { agents, ada, bob, allow, swap, ask } = await connect(), back = allow();
    expect(agents.describe(ask, HERE)).toEqual({ name: 'Claude Code', local: true, returnsTo: 'localhost:2222' });
    expect([back.host, back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual(['localhost:2222', 's1', HERE]);
    const t = swap(back.searchParams.get('code')!);
    expect(agents.byToken(t.access_token)).toEqual(ada);
    expect(agents.byToken(t.refresh_token)).toBeUndefined();
    const [agent] = agents.listAgents(ada.id);
    expect(JSON.stringify(agent)).not.toContain(t.access_token);
    agents.removeAgent(bob.id, agent!.id);
    expect(agents.byToken(t.access_token)).toEqual(ada);
    agents.removeAgent(ada.id, agent!.id);
    expect(agents.byToken(t.access_token)).toBeUndefined();
  });
  it('gives nothing for a refusal, a used code or the wrong proof', async () => {
    const { agents, ada, ask, allow, swap } = await connect(), no = new URL(agents.decide(ada.id, { ask, allow: false }, HERE).redirect);
    expect([no.searchParams.get('error'), no.searchParams.get('code')]).toEqual(['access_denied', null]);
    const code = () => allow().searchParams.get('code')!, used = code();
    swap(used);
    expect(() => swap(used)).toThrow('isn’t valid');
    for (const more of [{ code_verifier: 'x' }, { client_id: 'other' }, { redirect_uri: 'http://localhost:3333/callback' }]) expect(() => swap(code(), more)).toThrow('isn’t valid');
  });
  it('refuses addresses that aren’t the app’s, or could run code', async () => {
    const { agents, ask } = await connect();
    for (const redirect_uri of ['https://evil.example/callback', 'http://localhost:1111/other', 'http://localhost.evil.example/callback', 'http://a@localhost:1/callback']) expect(() => agents.describe({ ...ask, redirect_uri }, HERE)).toThrow('didn’t sign up with');
    for (const bad of ['javascript://x/%0aalert(1)', 'data:text/html,x', 'http://example.com/cb', 'https://a.example/#x', 'nonsense']) expect(() => agents.register({ redirect_uris: [bad] })).toThrow('redirect_uris');
    expect(agents.register({ redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'] }).client_id).toBeTruthy();
    expect(() => agents.describe({ ...ask, code_challenge_method: 'plain' }, HERE)).toThrow('doesn’t allow');
    expect(() => agents.describe({ ...ask, resource: 'https://other.example/mcp' }, HERE)).toThrow('other than breadboard');
  });
  it('renews access, and shuts out a stolen copy', async () => {
    vi.useFakeTimers();
    try {
      const { agents, ada, allow, swap, renew, people } = await connect(), first = swap(allow().searchParams.get('code')!);
      vi.advanceTimersByTime(61 * 60_000);
      expect(agents.byToken(first.access_token)).toBeUndefined();
      expect(() => renew(first.refresh_token, 'other')).toThrow('Sign in again');
      const second = renew(first.refresh_token);
      expect(agents.byToken(renew(first.refresh_token).access_token)).toEqual(ada); // Two windows at once.
      vi.advanceTimersByTime(2 * 60_000);
      expect(agents.byToken(second.access_token)).toEqual(ada);
      expect(() => renew(first.refresh_token)).toThrow('Sign in again');
      expect(agents.byToken(second.access_token)).toBeUndefined();
      expect(agents.listAgents(ada.id)).toEqual([]);
      const again = swap(allow().searchParams.get('code')!);
      vi.useRealTimers();
      await people.setPassword('ada@example.com', 'another long one');
      expect(agents.byToken(again.access_token)).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});

describe('projects', () => {
  it('keeps people’s projects apart, even with the same ids', async () => {
    const { store, ada, bob } = await setUp();
    store.save(ada.id, 'p', { ...none, name: 'A', put: [{ id: 'f', path: 'a.ino' }] }, [{ id: 'f', text: 'ada', rev: 0 }], 'x');
    expect(store.get(bob.id, 'p')).toBeUndefined();
    store.save(bob.id, 'p', { ...none, name: 'B', put: [{ id: 'f', path: 'b.ino' }] }, [{ id: 'f', text: 'bob', rev: 0 }], 'x');
    store.remove(bob.id, 'p', 'x');
    expect(store.get(ada.id, 'p')!.files[0]!.text).toBe('ada');
  });
  it('refuses a text made from an old version, and bad paths', async () => {
    const { store, ada } = await setUp();
    store.save(ada.id, 'p', { ...none, name: 'A', put: [{ id: 'f', path: 'a.ino' }] }, [{ id: 'f', text: 'one', rev: 0 }], 'x');
    expect(store.save(ada.id, 'p', none, [{ id: 'f', text: 'two', rev: 1 }], 'x').files[0]).toMatchObject({ text: 'two', rev: 2 });
    expect(store.save(ada.id, 'p', none, [{ id: 'f', text: 'late', rev: 1 }], 'x').files[0]).toMatchObject({ text: 'two', rev: 2 });
    for (const path of ['../x', 'a//b', '', 'dir/']) expect(() => store.save(ada.id, 'p', { ...none, put: [{ id: 'g', path }] }, [], 'x')).toThrow();
  });
  it('gives a second file with the same name another one', async () => {
    const { store, ada } = await setUp();
    store.save(ada.id, 'p', { ...none, name: 'A', put: [{ id: 'f', path: 'a.ino' }] }, [], 'x');
    expect(store.save(ada.id, 'p', { ...none, put: [{ id: 'g', path: 'a.ino' }] }, [], 'y').files.map((f) => f.path)).toEqual(['a.ino', 'a-2.ino']);
  });
});

async function connect(user: User, store: ReturnType<typeof projectStore>) {
  const client = new Client({ name: 'test', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([buildServer(user, store, 'http://x').connect(a), client.connect(b)]);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { type: string; text: string }[] };
    if (r.isError) throw new Error(r.content[0]!.text);
    try { return JSON.parse(r.content[0]!.text); } catch { return r.content[0]!.text; }
  };
}

describe('tools for AIs', () => {
  it('builds a circuit, its code and its board', async () => {
    const { store, ada, bob } = await setUp(), call = await connect(ada, store);
    const { id: project } = await call('create_project', { name: 'Blink' });
    await call('create_file', { project, path: 'main.circuit' });
    const c = await call('edit_circuit', { project, path: 'main.circuit', changes: [
      { op: 'add_part', type: 'esp32-devkit', id: 'esp' }, { op: 'add_part', type: 'resistor', id: 'r1', options: { ohms: '330' } }, { op: 'add_part', type: 'led', id: 'led', name: 'Status' },
      { op: 'connect', from: 'esp.GPIO23', to: 'r1.1' }, { op: 'connect', from: 'r1.2', to: 'Status.A' }, { op: 'connect', from: 'led.K', to: 'esp.GND' },
    ] });
    expect(c.problems).toEqual([]);
    expect(c.overlapping).toBeUndefined();
    expect(c.wires).toContain('esp.23 – r1.1 (green)');
    expect((await call('create_file', { project, path: 'main.ino' })).content).toContain('STATUS_PIN = 23');
    await call('edit_code', { project, path: 'main.ino', edits: [{ old_text: 'delay(500);\n  digitalWrite(STATUS_PIN, LOW)', new_text: 'delay($&1);\n  digitalWrite(STATUS_PIN, LOW)' }] });
    expect(await call('read_code', { project, path: 'main.ino' })).toContain('delay($&1)');
    await call('create_file', { project, path: 'main.pcb' });
    const b = await call('edit_pcb', { project, path: 'main.pcb', changes: [{ op: 'move_part', part: 'led', x: 50, y: 10 }, { op: 'fit_to_parts' }, { op: 'route' }] });
    expect(b.connections.missing).toEqual([]);
    expect(b.problems).toEqual([]);
    expect((await call('get_project', { project })).files).toHaveLength(3);
    await call('create_file', { project, path: 'main.case' });
    const box = await call('read_case', { project, path: 'main.case' }), light = box.openings.find((o: { for: string }) => o.for === 'Light');
    expect(light.open).toBe(true);
    expect((await call('edit_case', { project, path: 'main.case', walls: 3, close: [light.id] })).openings.find((o: { id: string }) => o.id === light.id).open).toBe(false);
    await expect(call('edit_case', { project, path: 'main.case', open: ['nope'] })).rejects.toThrow('no opening');
    const rolling = await call('edit_case', { project, path: 'main.case', walls: 3, room_below: 30, wheels: [{ id: 'front', forward: 10 }, { id: 'back', forward: -10, side: 'left' }] });
    expect(rolling.with_wheels_mm.width).toBeGreaterThan(rolling.outside_mm.width);
    expect((await call('edit_case', { project, path: 'main.case', wheels: [{ id: 'front', size: 50 }], remove_wheels: ['back'] })).design.wheels).toMatchObject([{ id: 'front', forward: 10, size: 50 }]);
    await expect(call('edit_case', { project, path: 'main.case', remove_wheels: ['back'] })).rejects.toThrow('no wheels');
    await call('edit_case', { project, path: 'main.case', remove_wheels: ['front'] });
    await call('create_file', { project, path: 'arm.model' });
    const arm = await call('edit_model', { project, path: 'arm.model', pieces: [{ id: 'link', name: 'Link', at: [0, 0, 40], shapes: [{ kind: 'box', size: [60, 12, 4], round: 6 }, { kind: 'screw_hole', h: 9, at: [24, 0, 6], mirror: 'x' }] }], things: [{ id: 'nut', stock: 'nut', at: [0, 60, 0] }] });
    expect(arm.pieces[0]).toMatchObject({ size_mm: [60, 12, 4], to_print: 1, shapes: 2 });
    await call('edit_model', { project, path: 'arm.model', pieces: [{ id: 'link', add_shapes: [{ kind: 'cylinder', d: 6, h: 10 }] }], remove: ['nut'] });
    const read = await call('read_model', { project, path: 'arm.model' });
    expect(read.pieces[0]).toMatchObject({ name: 'Link', at: [0, 0, 40], shapes: [{ kind: 'box' }, { kind: 'screw_hole', do: 'cut' }, { kind: 'cylinder' }] });
    expect(read.you_can_add['tt-motor']).toContain('gear motor');
    await expect(call('edit_model', { project, path: 'arm.model', things: [{ id: 'x', part: 'nope' }] })).rejects.toThrow('no part');
    await expect(call('edit_model', { project, path: 'arm.model', pieces: [{ id: 'link', add_shapes: [{ kind: 'box' }] }] })).rejects.toThrow('three numbers');
    const bent = await call('edit_model', { project, path: 'arm.model', joints: [{ id: 'elbow', at: [-24, 0, 40], axis: [0, 0, 1], min: -45, max: 45, moves: ['link'] }], pose: { elbow: 30 } });
    expect(bent).toMatchObject({ joints: [{ id: 'elbow', moves: ['link'] }], shown_at: { elbow: 30 } });
    await expect(call('read_model', { project, path: 'arm.model', pose: { elbow: 80 } })).rejects.toThrow('-45° to 45°');
    await expect(call('edit_model', { project, path: 'arm.model', joints: [{ id: 'elbow', moves: ['link:2'] }] })).rejects.toThrow('no such piece');
    await expect(call('edit_model', { project, path: 'arm.model', start: 'walker' })).rejects.toThrow('pieces already');
    await call('create_file', { project, path: 'legs.model' });
    expect((await call('edit_model', { project, path: 'legs.model', start: 'walker' })).joints).toHaveLength(8);
    await call('delete_file', { project, path: 'legs.model' });
    await call('delete_file', { project, path: 'arm.model' });
    const late = { params: { arguments: { wheels: '[{"id":"a"}]', content: '[1]' } } };
    untext(late);
    expect(late.params.arguments).toEqual({ wheels: [{ id: 'a' }], content: '[1]' });
    const styled = await call('edit_case', { project, path: 'main.case', corner_radius: 8, edges: { style: 'round', size: 1.5 }, shapes: [{ id: 'title', do: 'cut', on: 'front', kind: 'text', text: 'HELLO', height: 4 }] });
    expect(styled.design).toMatchObject({ corners: 8, shapes: [{ id: 'title', text: 'HELLO' }] });
    expect((await call('edit_case', { project, path: 'main.case', shapes: [{ id: 'title', x: 3 }] })).design.shapes[0]).toMatchObject({ text: 'HELLO', x: 3 });
    await expect(call('edit_case', { project, path: 'main.case', outline: { shape: 'custom', points: [[-5, -5], [5, -5], [0, 5]] } })).rejects.toThrow('doesn’t fit');
    expect((await call('read_case', { project, path: 'main.case', view: 'front' })).design.outline).toBeUndefined();
    expect((await call('edit_case', { project, path: 'main.case', start_over: true })).design).toBe('A plain box');
    await expect((await connect(bob, store))('get_project', { project })).rejects.toThrow('no project');
  });
  it('makes all changes or none, and says what was wrong', async () => {
    const { store, ada } = await setUp(), call = await connect(ada, store);
    const { id: project } = await call('create_project', { name: 'X' });
    await call('create_file', { project, path: 'main.circuit' });
    const edit = (changes: unknown[]) => call('edit_circuit', { project, path: 'main.circuit', changes });
    await expect(edit([{ op: 'add_part', type: 'oled', id: 'o' }, { op: 'connect', from: 'o.SDX', to: 'o.SCL' }])).rejects.toThrow(/Change 2 of 2.*GND, VCC, SCL, SDA/s);
    expect((await call('read_circuit', { project, path: 'main.circuit' })).parts).toEqual([]);
    await edit([{ op: 'add_part', type: 'breadboard-half', id: 'bb' }, { op: 'add_part', type: 'led', id: 'led' }, { op: 'plug_in', part: 'led', pin: 'A', hole: 'bb.e5' }, { op: 'add_part', type: 'aa', id: 'bat' }, { op: 'connect', from: 'bat.GND', to: 'bb.-t1' }]);
    const c = await edit([{ op: 'connect', from: 'bat.+', to: 'bb.a5' }]);
    expect(c.connected.some((n: string[]) => n.includes('bat.+') && n.includes('led.A'))).toBe(true);
    await expect(call('read_code', { project, path: 'main.circuit' })).rejects.toThrow('read_circuit');
    await expect(call('run_circuit', { project, circuit: 'main.circuit', code: 'main.ino' })).rejects.toThrow('no file');
  });
  // This one really builds and runs code, which only works on a Mac with Xcode's tools.
  it.runIf(process.platform === 'darwin')('runs two boards at once, with canned answers from the internet', { timeout: 60_000 }, async () => {
    const { store, ada } = await setUp(), call = await connect(ada, store), { id: project } = await call('create_project', { name: 'Two' });
    await call('create_file', { project, path: 'main.circuit' });
    await call('edit_circuit', { project, path: 'main.circuit', changes: [{ op: 'add_part', type: 'esp32-devkit', id: 'a' }, { op: 'add_part', type: 'esp32-devkit', id: 'b' }, { op: 'connect', from: 'a.4', to: 'b.5' }, { op: 'connect', from: 'a.GND', to: 'b.GND' }] });
    await call('create_file', { project, path: 'a.ino', content: '#include <WiFi.h>\n#include <HTTPClient.h>\nint least(int a, int b) { return min(a, b); }\nint most(int a, int b) { return max(a, b); }\nvoid setup() { Serial.begin(115200); Serial.println(least(-70, 10) * 1000 + most(-10, 60)); pinMode(4, OUTPUT); WiFi.begin("x", "y"); while (WiFi.status() != WL_CONNECTED) delay(20); HTTPClient h; h.begin("https://api.test/n"); if (h.GET() == 200) Serial.println(h.getString()); h.end(); digitalWrite(4, HIGH); }\nvoid loop() { delay(10); }' });
    await call('create_file', { project, path: 'b.ino', content: 'void setup() { Serial.begin(115200); pinMode(5, INPUT_PULLDOWN); }\nvoid loop() { static bool was; if (digitalRead(5) && !was) { was = true; Serial.println("felt it"); } delay(5); }' });
    const run = { project, circuit: 'main.circuit', code: 'a.ino', board: 'a', seconds: 2, replies: [{ url: 'https://api.test/n', body: 'forty-two' }] };
    const r = await call('run_circuit', { ...run, others: [{ board: 'b', code: 'b.ino' }] });
    expect(r.serial).toContain('forty-two');
    expect(r.other_boards[0].serial).toContain('felt it');
    expect(JSON.stringify(r)).toContain('-69940'); // min and max give values, not references to ones that are gone.
    await expect(call('run_circuit', { ...run, others: [{ board: 'a', code: 'b.ino' }] })).rejects.toThrow('one sketch');
  });
});

describe('the app’s copy', () => {
  it('saves, merges what an AI did, and moves projects out of the browser', async () => {
    const { store, ada } = await setUp(), circuit = JSON.stringify(EXAMPLES.blink());
    const old: Record<string, string> = Object.create({ getItem(this: Record<string, string>, k: string) { return Object.hasOwn(this, k) ? this[k] : null; }, removeItem(this: Record<string, string>, k: string) { delete this[k]; } });
    Object.assign(old, { 'breadboard.project.a': JSON.stringify({ id: 'a', name: 'Old', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', folders: [], files: [{ id: 'c', path: 'main.circuit' }, { id: 'b', path: 'main.pcb' }] }), 'breadboard.file.c': circuit, 'breadboard.file.b': '{"circuit":"c"}', 'breadboard.circuit.z': circuit, 'breadboard.circuit.bad': '{' });
    vi.stubGlobal('localStorage', old);
    let hear: ((m: { data: string }) => void) | undefined, down = false;
    vi.stubGlobal('EventSource', class { set onmessage(fn: typeof hear) { hear = fn; } close() { /* Nothing open. */ } });
    store.listen(ada.id, (e) => hear?.({ data: JSON.stringify(e) }));
    vi.stubGlobal('fetch', async (path: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      if (down) throw new Error('offline');
      const id = path.split('/')[3], b = init.body && JSON.parse(init.body), by = init.headers['x-client']!;
      const answer = path === '/api/account' ? { user: ada } : !id ? { projects: store.list(ada.id) } : init.method === 'PATCH' ? store.save(ada.id, id, b.change, b.texts, by, b) : store.get(ada.id, id);
      return Response.json(answer ?? { error: 'gone' }, { status: answer ? 200 : 404 });
    });
    const s = await import('../src/model/store');
    await s.start();
    await s.moveBrowserProjects();
    expect(Object.keys(old)).toEqual(['breadboard.circuit.bad']);
    const saved = store.list(ada.id).find((p) => p.name === 'Old')!, file = (p: StoredProject, path: string) => p.files.find((f) => f.path === path)!;
    expect(saved.updatedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(JSON.parse(file(saved, 'main.pcb').text).circuit).toBe(file(saved, 'main.circuit').id);

    const p = s.createProject('New');
    s.saveProject({ ...p, files: [{ id: 'f1', path: 'main.ino' }] });
    s.writeFile('f1', 'mine');
    expect(await s.save()).toBe(true);
    // An AI adds a file and rewrites the code, while a folder is being added here.
    const seen: string[] = [];
    s.watchFile('f1', (t) => seen.push(t));
    s.saveProject({ ...s.loadProject(p.id)!, folders: ['parts/'] });
    store.save(ada.id, p.id, { ...none, put: [{ id: 'f2', path: 'b.ino' }] }, [{ id: 'f1', text: 'theirs', rev: 1 }], 'mcp');
    await vi.waitFor(() => expect(seen).toEqual(['theirs']));
    await s.save();
    expect(store.get(ada.id, p.id)).toMatchObject({ folders: ['parts/'], files: [{ id: 'f1', text: 'theirs' }, { id: 'f2' }] });
    expect(s.loadProject(p.id)!.files).toHaveLength(2);
    // Nothing is lost while the server is away.
    down = true;
    s.writeFile('f1', 'offline');
    expect(await s.save()).toBe(false);
    expect(s.saveTrouble()).toContain('Not saved yet');
    down = false;
    expect(await s.save()).toBe(true);
    expect(store.get(ada.id, p.id)!.files[0]!.text).toBe('offline');
    vi.unstubAllGlobals();
  });
});

it('documents every tool', async () => {
  const { listTools } = await import('./mcp'), { TOOL_GROUPS } = await import('../src/routes/docs/pages');
  expect(TOOL_GROUPS.flatMap((g) => g.tools).sort()).toEqual((await listTools() as { name: string }[]).map((t) => t.name).sort());
});
