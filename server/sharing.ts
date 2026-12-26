import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Role } from '../src/model/project.ts';
import { digest, Refusal, type User } from './accounts.ts';
import type { ProjectStore } from './projects.ts';

export const INVITE_DAYS = 7;
export type Member = { id: string; name: string; email?: string; role: Role };
export type Invite = { id: string; role: Role; email: string | null; expiresAt: number };
export type People = { owner: { id: string; name: string; email?: string }; members: Member[]; invites: Invite[] };

const isRole = (v: unknown): v is Role => v === 'edit' || v === 'view';
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

/** Who is on a project, and the links that let others in. Only its owner decides. */
export function sharing(db: DatabaseSync, store: ProjectStore) {
  const gone = () => new Refusal(404, 'That project is gone.');
  function own(user: string, project: string) {
    const a = store.access(user, project);
    if (!a) throw gone();
    if (a.role !== 'owner') throw new Refusal(403, 'Only the project’s owner can do that.');
  }
  const role = (v: unknown): Role => { if (!isRole(v)) throw new Refusal(400, 'Choose whether they can edit or view.'); return v; };
  type Found = { id: string; owner: string; project: string; role: Role; email: string | null; name: string; by: string };
  function find(token: unknown): Found {
    const f = typeof token === 'string' && db.prepare(`SELECT i.id, i.owner_id AS owner, i.project_id AS project, i.role, i.email, p.name, u.name AS by FROM invites i
      JOIN projects p ON p.user_id = i.owner_id AND p.id = i.project_id JOIN users u ON u.id = i.owner_id WHERE i.hash = ? AND i.expires_at > ?`).get(digest(token), Date.now()) as Found | undefined;
    if (!f) throw new Refusal(404, 'This invite has expired or was turned off. Ask for a new one.');
    return f;
  }

  return {
    people(user: string, project: string): People {
      const a = store.access(user, project);
      if (!a) throw gone();
      const mine = a.role === 'owner', owner = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(a.owner) as User;
      const members = db.prepare('SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.owner_id = ? AND m.project_id = ? ORDER BY m.joined_at, m.rowid').all(a.owner, project) as (Member & { email: string })[];
      return {
        // Email addresses are the owner's to see.
        owner: { id: owner.id, name: owner.name, ...(mine && { email: owner.email }) },
        members: members.map(({ email, ...m }) => ({ ...m, ...(mine && { email }) })),
        invites: mine ? (db.prepare('SELECT id, role, email, expires_at AS expiresAt FROM invites WHERE owner_id = ? AND project_id = ? AND expires_at > ? ORDER BY expires_at').all(user, project, Date.now()) as Invite[]).map((i) => ({ ...i })) : [],
      };
    },
    /** A new link's secret, which is kept nowhere: only what it hashes to is. */
    invite(user: string, project: string, body: Record<string, unknown>): { token: string; id: string; email: string | null; project: string } {
      own(user, project);
      const as = role(body.role), email = typeof body.email === 'string' && body.email.trim() ? body.email.trim().toLowerCase() : null;
      if (email && (email.length > 200 || !EMAIL.test(email))) throw new Refusal(400, 'That email address doesn’t look right.');
      db.prepare('DELETE FROM invites WHERE expires_at < ?').run(Date.now());
      const { n } = db.prepare('SELECT count(*) AS n FROM invites WHERE owner_id = ? AND project_id = ?').get(user, project) as { n: number };
      if (n >= 50) throw new Refusal(400, 'This project has 50 open invites. Turn some off first.');
      const token = randomBytes(32).toString('base64url'), id = randomUUID();
      db.prepare('INSERT INTO invites (hash, id, owner_id, project_id, role, email, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(digest(token), id, user, project, as, email, Date.now() + INVITE_DAYS * 86_400_000);
      return { token, id, email, project: store.get(user, project)!.name };
    },
    revoke(user: string, project: string, id: string) {
      own(user, project);
      db.prepare('DELETE FROM invites WHERE owner_id = ? AND project_id = ? AND id = ?').run(user, project, id);
    },
    /** What to show someone who opened a link. */
    look(user: string, token: unknown) {
      const f = find(token);
      return { project: f.name, by: f.by, role: f.role, ...(store.access(user, f.project)?.owner === f.owner && { already: f.project }) };
    },
    join(user: string, token: unknown): { id: string } {
      const f = find(token), a = store.access(user, f.project);
      if (a?.owner === f.owner) return { id: f.project }; // Already on it. A link never changes what the owner has set.
      // Everything here is found by its id, so two with the same one can't be told apart. Ids are random: this is no accident.
      if (a || db.prepare('SELECT 1 FROM files a JOIN files b ON b.id = a.id WHERE a.user_id = ? AND a.project_id = ? AND b.user_id = ?').get(f.owner, f.project, user)) throw new Refusal(409, 'This project clashes with one you already have, so it can’t be added.');
      db.prepare('INSERT INTO members (owner_id, project_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)').run(f.owner, f.project, user, f.role, new Date().toISOString());
      if (f.email) db.prepare('DELETE FROM invites WHERE id = ?').run(f.id); // It was meant for one person.
      store.tell(f.owner, f.project, '');
      return { id: f.project };
    },
    setRole(user: string, project: string, member: string, to: unknown) {
      own(user, project);
      db.prepare('UPDATE members SET role = ? WHERE owner_id = ? AND project_id = ? AND user_id = ?').run(role(to), user, project, member);
      store.tell(user, project, '');
    },
    /** The owner takes someone off, or a member leaves. */
    remove(user: string, project: string, member: string) {
      const a = store.access(user, project);
      if (!a) throw gone();
      if (member !== user) own(user, project);
      db.prepare('DELETE FROM members WHERE owner_id = ? AND project_id = ? AND user_id = ?').run(a.owner, project, member);
      // Someone taken off may still have a link that would let them back in.
      if (member !== user) db.prepare('DELETE FROM invites WHERE owner_id = ? AND project_id = ?').run(a.owner, project);
      store.tell(a.owner, project, '', member);
    },
  };
}
export type Sharing = ReturnType<typeof sharing>;
