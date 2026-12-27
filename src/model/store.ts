import { applyChange, type Change, diff, isEmpty, type StoredProject } from './changes.ts';
import { newId, parseCircuit } from './circuits.ts';
import { blankProject, freePath, kindOf, type Project, viewOnly } from './project.ts';

/**
 * The signed-in person's projects. They're all kept in memory, so reading and writing is immediate; what changes is
 * sent to the server a moment later, and what others change there (another tab, or an AI) arrives here by itself.
 */
const projects = new Map<string, Project>();
/** Each project as the server last had it: what's different is what still has to be sent. */
const base = new Map<string, Project>();
const texts = new Map<string, { text: string; rev: number }>();
const unsent = new Set<string>(), removed = new Set<string>(), dates = new Map<string, Pick<Project, 'createdAt' | 'updatedAt'>>();

export type User = { id: string; name: string; email: string };
export type Session = { state: 'loading' } | { state: 'out' } | { state: 'broken' } | { state: 'in'; user: User };
let session: Session = { state: 'loading' }, trouble: string | null = null;

const watchers = new Set<() => void>(), fileWatchers = new Map<string, Set<(text: string) => void>>();
const changed = () => watchers.forEach((w) => w());
/** Told about every change to the session, the projects or how saving is going. */
export const watch = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
/** Told when a file's text is changed by someone else. */
export function watchFile(id: string, fn: (text: string) => void) {
  const all = fileWatchers.get(id) ?? new Set();
  fileWatchers.set(id, all.add(fn));
  return () => { all.delete(fn); };
}
export const getSession = () => session;
/** What keeps the newest changes from being saved, if anything does. */
export const saveTrouble = () => trouble;

// ---------------------------------------------------------------- Talking to the server

const ME = newId();
class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }
export async function api<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> {
  const res = await fetch(`/api/${path}`, { method, keepalive, headers: { 'x-breadboard': '1', 'x-client': ME, ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  if (!res.headers.get('content-type')?.includes('json')) throw new Error('breadboard’s server isn’t answering. Is it still running?');
  const answer = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, answer.error ?? 'Something went wrong. Try again.');
  return answer;
}

const strip = ({ files, ...p }: StoredProject): Project => ({ ...p, files: files.map(({ id, path }) => ({ id, path })) });
const same = (a: Project, b: Project) => isEmpty(diff(a, b));

/** Takes in a project from the server, keeping what was changed here since `was`. */
function takeIn(full: StoredProject, was = base.get(full.id), sent = new Map<string, string>()) {
  const mine = projects.get(full.id), meta = strip(full);
  if (removed.has(full.id)) return;
  const look = viewOnly(meta); // Then there's nothing of ours to keep: it wouldn't be taken.
  if (look) for (const f of full.files) unsent.delete(f.id);
  const next = look ? meta : mine && was && !same(was, mine) ? applyChange(meta, diff(was, mine)) : mine && !was ? applyChange(meta, diff(undefined, mine)) : meta;
  base.set(full.id, meta);
  projects.set(full.id, next);
  const news: [string, string][] = [];
  for (const f of full.files) {
    const here = texts.get(f.id);
    if (!here) texts.set(f.id, { text: f.text, rev: f.rev });
    else if (here.text === f.text) { here.rev = f.rev; unsent.delete(f.id); }
    else if (sent.get(f.id) === f.text) here.rev = f.rev; // Saved, and changed here again since.
    else if (!(unsent.has(f.id) && here.rev === f.rev)) { texts.set(f.id, { text: f.text, rev: f.rev }); unsent.delete(f.id); news.push([f.id, f.text]); }
  }
  for (const [id, text] of news) fileWatchers.get(id)?.forEach((fn) => fn(text));
}
function forget(id: string) {
  for (const f of projects.get(id)?.files ?? []) { texts.delete(f.id); unsent.delete(f.id); }
  projects.delete(id);
  base.delete(id);
}
function clear() { for (const m of [projects, base, texts, unsent, removed, dates]) m.clear(); trouble = null; }

/** Everything that talks to the server about projects waits its turn. */
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(run: () => Promise<T>): Promise<T> => { const mine = line.then(run); line = mine.catch(() => undefined); return mine; };

type Parcel = { id: string; sent: Project; change: Change; texts: { id: string; text: string; rev: number }[] };
function parcels(): Parcel[] {
  return [...projects.values()].filter((p) => !viewOnly(p)).flatMap((p) => {
    const change = diff(base.get(p.id), p), changedTexts = p.files.filter((f) => unsent.has(f.id)).map((f) => ({ id: f.id, ...texts.get(f.id)! }));
    return isEmpty(change) && !changedTexts.length && base.has(p.id) ? [] : [{ id: p.id, sent: p, change, texts: changedTexts }];
  });
}
export const allSaved = () => !removed.size && !parcels().length;

let timer: ReturnType<typeof setTimeout> | undefined;
const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void save(), ms); };
/** Sends what has changed. Whether everything is now saved. */
export const save = () => inTurn(async () => {
  clearTimeout(timer);
  if (session.state !== 'in') return false;
  try {
    for (const id of [...removed]) { await api('DELETE', `projects/${id}`); removed.delete(id); }
    for (const p of parcels()) {
      p.texts.forEach((t) => unsent.delete(t.id));
      try {
        const full = await api<StoredProject>('PATCH', `projects/${p.id}`, { change: p.change, texts: p.texts, known: base.has(p.id), ...dates.get(p.id) });
        dates.delete(p.id);
        takeIn(full, p.sent, new Map(p.texts.map((t) => [t.id, t.text])));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404 && base.has(p.id)) { forget(p.id); continue; } // Deleted, or no longer shared.
        p.texts.forEach((t) => { if (texts.has(t.id)) unsent.add(t.id); });
        if (e instanceof ApiError && e.status === 403) void refresh(p.id); // What they may do has changed.
        throw e;
      }
    }
    trouble = null;
    if (!allSaved()) later(200);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) signedOut();
    else if (e instanceof ApiError && e.status < 500) trouble = `Not saved: ${e.message}`; // Trying the same again won't help.
    else { trouble = 'Not saved yet. Trying again…'; later(3000); }
    return false;
  } finally { changed(); }
});

const loadAll = () => inTurn(async () => {
  const { projects: all } = await api<{ projects: StoredProject[] }>('GET', 'projects');
  const ids = new Set(all.map((p) => p.id));
  for (const id of [...base.keys()]) if (!ids.has(id)) forget(id);
  for (const p of all) takeIn(p);
  changed();
});
const refresh = (id: string) => inTurn(async () => {
  try { takeIn(await api<StoredProject>('GET', `projects/${id}`)); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; if (base.has(id)) forget(id); }
  if (allSaved()) trouble = null;
  changed();
}).catch(() => undefined);

let events: EventSource | undefined;
function listen() {
  events?.close();
  events = new EventSource('/api/events');
  let dropped = false;
  events.onerror = () => { dropped = true; };
  events.onopen = () => { if (dropped) { dropped = false; void loadAll().then(save, () => undefined); } }; // Whatever happened in between.
  events.onmessage = (m) => { const { project, by } = JSON.parse(m.data as string) as { project: string; by: string }; if (by !== ME) void refresh(project); };
}

let last: string | undefined;
async function enter(user: User) {
  if (last !== user.id) clear(); // The same person signing back in keeps what wasn't saved yet.
  last = user.id;
  await loadAll();
  session = { state: 'in', user };
  listen();
  changed();
  later(0);
}
function signedOut() { events?.close(); session = { state: 'out' }; changed(); }

export async function start() {
  try {
    const { user } = await api<{ user: User | null }>('GET', 'account');
    if (user) await enter(user); else signedOut();
  } catch { session = { state: 'broken' }; changed(); }
}
export const signIn = async (body: { email: string; password: string }) => enter((await api<{ user: User }>('POST', 'account/signin', body)).user);
export const signUp = async (body: { name: string; email: string; password: string }) => enter((await api<{ user: User }>('POST', 'account/signup', body)).user);
export async function signOut() {
  if (!(await save()) && !allSaved()) throw new Error('Some changes aren’t saved yet, so you’re still signed in. Try again in a moment.');
  await api('POST', 'account/signout', {});
  last = undefined;
  clear();
  signedOut();
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if (session.state === 'in' && !allSaved()) { void save(); e.preventDefault(); } });
}

// ---------------------------------------------------------------- Projects

export const loadProject = (id: string) => projects.get(id);
export const listProjects = (): Project[] => [...projects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export function saveProject(project: Project) { if (viewOnly(projects.get(project.id) ?? project)) return; projects.set(project.id, project); changed(); later(200); }
export const readFile = (id: string) => texts.get(id)?.text ?? '';
export function writeFile(id: string, text: string) {
  const here = texts.get(id);
  if (here?.text === text || (here && [...projects.values()].some((p) => viewOnly(p) && p.files.some((f) => f.id === id)))) return;
  texts.set(id, { text, rev: here?.rev ?? 0 });
  unsent.add(id);
  later(200);
}
export function deleteFile(id: string) { texts.delete(id); unsent.delete(id); }
export function deleteProject(project: Project) {
  if (base.has(project.id)) removed.add(project.id);
  forget(project.id);
  changed();
  later(0);
}

/** Accepts an invite. The project's id. */
export async function joinProject(token: string) {
  const { id } = await api<{ id: string }>('POST', 'invites/join', { token });
  await refresh(id);
  return id;
}
export async function leaveProject(id: string) {
  if (session.state !== 'in') return;
  await save();
  await api('DELETE', `projects/${id}/people/${session.user.id}`);
  await refresh(id);
}

type Contents = { name: string; folders: string[]; files: { id: string; path: string; text: string }[] };
const contentsOf = (p: Project): Contents => ({ name: p.name, folders: p.folders, files: p.files.map((f) => ({ ...f, text: readFile(f.id) })) });

/** Makes a project from these contents, all with new ids. What files say about each other is pointed at the copies. */
function create({ name, folders, files }: Contents, when?: Pick<Project, 'createdAt' | 'updatedAt'>): Project {
  const ids = new Map(files.map((f) => [f.id, newId()]));
  const project: Project = { ...blankProject(name), ...when, folders, files: files.map((f) => ({ id: ids.get(f.id)!, path: f.path })) };
  for (const f of files) {
    let { text } = f;
    if (kindOf(f.path) === 'pcb') {
      try { const pcb = JSON.parse(text); text = JSON.stringify({ ...pcb, circuit: ids.get(pcb.circuit) ?? null }); } catch { /* Kept as it is: the PCB editor says what's wrong. */ }
    }
    if (kindOf(f.path) === 'case') {
      try { const c = JSON.parse(text); text = JSON.stringify({ ...c, pcb: ids.get(c.pcb) ?? null }); } catch { /* As above. */ }
    }
    if (kindOf(f.path) === 'model') {
      try { const m = JSON.parse(text); text = JSON.stringify({ ...m, pcb: ids.get(m.pcb) ?? null, circuit: ids.get(m.circuit) ?? null }); } catch { /* As above. */ }
    }
    if (kindOf(f.path) === 'circuit') { // A board remembers which code it runs.
      try {
        const circuit = JSON.parse(text) as { parts: { options?: Record<string, string> }[] };
        text = JSON.stringify({ ...circuit, parts: circuit.parts.map((p) => (p.options?.code ? { ...p, options: { ...p.options, code: ids.get(p.options.code) ?? '' } } : p)) });
      } catch { /* Kept as it is, as above. */ }
    }
    writeFile(ids.get(f.id)!, text);
  }
  if (when) dates.set(project.id, when);
  saveProject(project);
  return project;
}

export const createProject = (name: string) => create({ name, folders: [], files: [] });
export const duplicateProject = (p: Project) => create({ ...contentsOf(p), name: `${p.name} copy` });

/** Reads a downloaded project, or a single circuit from before there were projects. */
function readContents(text: string): Contents {
  const bad = new Error('That file isn’t a breadboard project.');
  let raw: { name?: unknown; title?: unknown; folders?: unknown; files?: unknown; parts?: unknown };
  try { raw = JSON.parse(text); } catch { throw bad; }
  if (typeof raw !== 'object' || raw === null) throw bad;
  if (Array.isArray(raw.parts)) {
    const circuit = parseCircuit(text);
    return { name: typeof raw.title === 'string' && raw.title ? raw.title : 'Untitled project', folders: [], files: [{ id: 'c', path: 'main.circuit', text: JSON.stringify(circuit) }] };
  }
  if (typeof raw.name !== 'string' || !Array.isArray(raw.files)) throw bad;
  const isText = (v: unknown): v is string => typeof v === 'string';
  const files = raw.files.map((f: Contents['files'][number]) => {
    if (!isText(f?.id) || !isText(f.path) || !isText(f.text) || f.path.split('/').some((s) => !s)) throw bad;
    return { id: f.id, path: f.path, text: f.text };
  });
  if (new Set(files.map((f) => f.path)).size !== files.length || new Set(files.map((f) => f.id)).size !== files.length) throw bad;
  return { name: raw.name, files, folders: Array.isArray(raw.folders) ? raw.folders.filter((d): d is string => isText(d) && d.endsWith('/')) : [] };
}
export const importProject = (text: string) => create(readContents(text));

export function download(name: string, data: BlobPart, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const slug = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'project';
export const downloadProject = (p: Project) => download(`${slug(p.name)}.breadboard.json`, JSON.stringify(contentsOf(p), null, 2), 'application/json');

// ---------------------------------------------------------------- From before there were accounts

/** Projects used to be kept in the browser: an entry for each, and one for each file. Before that, single circuits. */
const PROJECT = 'breadboard.project.', FILE = 'breadboard.file.', CIRCUIT = 'breadboard.circuit.';
type Old = { keys: string[]; contents: Contents; when?: Pick<Project, 'createdAt' | 'updatedAt'> };
export function browserProjects(): Old[] {
  return Object.keys(localStorage).flatMap((key): Old[] => {
    try {
      const text = localStorage.getItem(key)!;
      if (!key.startsWith(PROJECT) && !key.startsWith(CIRCUIT)) return [];
      const p = JSON.parse(text) as Project, when = p.createdAt && p.updatedAt ? { createdAt: p.createdAt, updatedAt: p.updatedAt } : undefined;
      if (key.startsWith(CIRCUIT)) return [{ keys: [key], contents: readContents(text), when }];
      const files = p.files.map((f) => ({ ...f, text: localStorage.getItem(FILE + f.id) ?? '' }));
      return [{ keys: [key, ...p.files.map((f) => FILE + f.id)], contents: readContents(JSON.stringify({ name: p.name, folders: p.folders, files })), when }];
    } catch { return []; /* Unreadable: left where it is. */ }
  });
}
/** Moves them into the account. An entry leaves the browser only once the server has it. */
export async function moveBrowserProjects() {
  const made = browserProjects().map((old) => ({ old, project: create(old.contents, old.when) }));
  await save();
  changed();
  for (const { old, project } of made) if (base.has(project.id) && !project.files.some((f) => unsent.has(f.id))) old.keys.forEach((k) => localStorage.removeItem(k));
  if (browserProjects().length) {
    for (const { project } of made) if (!base.has(project.id)) forget(project.id); // Still in the browser, so not here twice.
    throw new Error(trouble ?? 'Some projects couldn’t be moved. They’re still in this browser.');
  }
}
export { freePath };
