import type { DatabaseSync } from 'node:sqlite';
import { applyChange, type Change, type StoredFile, type StoredProject } from '../src/model/changes.ts';
import type { Project, Role } from '../src/model/project.ts';
import { Refusal } from './accounts.ts';
import { together } from './db.ts';

export type Text = { id: string; text: string; /** The version it was made from. */ rev: number };
type Row = { user_id: string; id: string; name: string; folders: string; created_at: string; updated_at: string };
/** Who to tell when something changes, and who changed it. */
export type Listener = (event: { project: string; by: string }) => void;

const ID = /^[\w-]{1,40}$/, MAX_TEXT = 1 << 20;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 1000 && v.every((s) => typeof s === 'string');
const isPath = (p: unknown): p is string => typeof p === 'string' && p.length <= 200 && !/[\\\0-\x1f]/.test(p) && p.replace(/\/$/, '').split('/').every((s) => s.trim() && s !== '.' && s !== '..');
export function checkPath(path: string): string {
  if (!isPath(path) || path.endsWith('/')) throw new Refusal(400, `“${path}” can’t be a file’s path. Use names like main.circuit or code/main.ino.`);
  return path;
}

export type Access = { owner: string; role: Role | 'owner' };

export function projectStore(db: DatabaseSync) {
  const listeners = new Map<string, Set<Listener>>();
  const membersOf = (owner: string, project: string) => (db.prepare('SELECT user_id AS id FROM members WHERE owner_id = ? AND project_id = ?').all(owner, project) as { id: string }[]).map((m) => m.id);
  const tellThem = (people: string[], project: string, by: string) => people.forEach((p) => listeners.get(p)?.forEach((l) => l({ project, by })));
  const filesOf = (user: string, project: string) => (db.prepare('SELECT id, path, text, rev FROM files WHERE user_id = ? AND project_id = ? ORDER BY position').all(user, project) as StoredFile[]).map((f) => ({ ...f }));
  /** A project as this person has it. */
  function read(r: Row, role: Access['role']): StoredProject {
    const shared = role === 'owner' ? undefined : { by: (db.prepare('SELECT name FROM users WHERE id = ?').get(r.user_id) as { name: string }).name, role };
    return { id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at, folders: JSON.parse(r.folders) as string[], files: filesOf(r.user_id, r.id), ...(shared && { shared }) };
  }
  /**
   * Whose project someone means by an id, and what they may do with it. A project is kept under its owner, so
   * everything that touches one asks here first.
   */
  function access(user: string, id: string): Access | undefined {
    if (db.prepare('SELECT 1 FROM projects WHERE user_id = ? AND id = ?').get(user, id)) return { owner: user, role: 'owner' };
    const m = db.prepare('SELECT owner_id AS owner, role FROM members WHERE user_id = ? AND project_id = ?').get(user, id) as Access | undefined;
    return m && { owner: m.owner, role: m.role === 'edit' ? 'edit' : 'view' };
  }

  const store = {
    access,
    /** Tells everyone on a project that it changed, and anyone else named. */
    tell: (owner: string, id: string, by: string, ...others: string[]) => tellThem([owner, ...membersOf(owner, id), ...others], id, by),
    /** Their own projects and those shared with them, newest first. */
    list: (user: string) => (db.prepare(`SELECT p.*, 'owner' AS role FROM projects p WHERE p.user_id = ?1 UNION ALL
      SELECT p.*, m.role FROM members m JOIN projects p ON p.user_id = m.owner_id AND p.id = m.project_id WHERE m.user_id = ?1 ORDER BY updated_at DESC`).all(user) as (Row & { role: Access['role'] })[]).map((r) => read(r, r.role)),
    get(user: string, id: string): StoredProject | undefined {
      const a = access(user, id);
      return a && read(db.prepare('SELECT * FROM projects WHERE user_id = ? AND id = ?').get(a.owner, id) as Row, a.role);
    },
    remove(user: string, id: string, by: string) {
      const a = access(user, id);
      if (a && a.role !== 'owner') throw new Refusal(403, 'Only the project’s owner can delete it.');
      const people = [user, ...membersOf(user, id)];
      db.prepare('DELETE FROM projects WHERE user_id = ? AND id = ?').run(user, id);
      tellThem(people, id, by);
    },
    /**
     * Makes changes to a project, or a new one. A text made from an older version than the one kept here is left out:
     * the answer then has the newer text, and whoever sent it can sort that out. With `known`, the project has to be
     * there already: what someone was still sending when it was deleted, or they were taken off it, doesn't make a new one.
     */
    save(user: string, id: string, change: Change, texts: Text[], by: string, dates: { createdAt?: string; updatedAt?: string; known?: boolean } = {}): StoredProject {
      if (!ID.test(id) || !strings(change?.drop) || !strings(change.addFolders) || !strings(change.dropFolders) || !change.addFolders.every(isPath)
        || !Array.isArray(change.put) || !change.put.every((f) => ID.test(f?.id) && isPath(f.path) && !f.path.endsWith('/'))
        || (change.name !== undefined && (typeof change.name !== 'string' || !change.name.trim() || change.name.length > 200))
        || !Array.isArray(texts) || !texts.every((t) => ID.test(t?.id) && typeof t.text === 'string' && Number.isInteger(t.rev))) throw new Refusal(400, 'That change isn’t valid.');
      if (texts.some((t) => t.text.length > MAX_TEXT)) throw new Refusal(413, 'That file is too big to save. The most is 1 MB.');
      let owner = user;
      const saved = together(db, () => {
        const a = access(user, id);
        if (a?.role === 'view') throw new Refusal(403, 'You can view this project, but not change it.');
        if (!a && dates.known) throw new Refusal(404, 'That project is gone.');
        owner = a?.owner ?? user;
        const now = new Date().toISOString(), had = store.get(user, id);
        const date = (v: unknown) => (!had && typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
        const old: Project = had ? { ...had, files: had.files.map((f) => ({ id: f.id, path: f.path })) } : { id, name: 'Untitled project', createdAt: date(dates.createdAt) ?? now, updatedAt: now, files: [], folders: [] };
        const next = applyChange(old, change);
        if (next.files.length > 500) throw new Refusal(400, 'A project can hold 500 files.');
        db.prepare('INSERT INTO projects (user_id, id, name, folders, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name, folders = excluded.folders, updated_at = excluded.updated_at')
          .run(owner, id, next.name, JSON.stringify(next.folders), next.createdAt, date(dates.updatedAt) ?? now);
        const kept = new Map(had?.files.map((f) => [f.id, f])), sent = new Map(texts.map((t) => [t.id, t]));
        for (const f of kept.keys()) if (!next.files.some((n) => n.id === f)) db.prepare('DELETE FROM files WHERE user_id = ? AND id = ?').run(owner, f);
        next.files.forEach((f, i) => {
          const was = kept.get(f.id), t = sent.get(f.id);
          const taken = t && (!was || (t.rev === was.rev && t.text !== was.text));
          if (!was) db.prepare('INSERT INTO files (user_id, project_id, id, position, path, text, rev) VALUES (?, ?, ?, ?, ?, ?, 1)').run(owner, id, f.id, i, f.path, t?.text ?? '');
          else if (taken || was.path !== f.path || had!.files[i]?.id !== f.id) db.prepare('UPDATE files SET position = ?, path = ?, text = ?, rev = ? WHERE user_id = ? AND id = ?').run(i, f.path, taken ? t.text : was.text, was.rev + (taken ? 1 : 0), owner, f.id);
        });
        return store.get(user, id)!;
      });
      store.tell(owner, id, by);
      return saved;
    },
    listen(user: string, l: Listener) {
      const all = listeners.get(user) ?? new Set();
      listeners.set(user, all.add(l));
      return () => { all.delete(l); };
    },
  };
  return store;
}
export type ProjectStore = ReturnType<typeof projectStore>;
