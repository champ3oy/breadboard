import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/** A mistake the person can fix, with a message worth showing. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export type User = { id: string; name: string; email: string };

export const SESSION_DAYS = 30;
export const RESET_MINUTES = 60;
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFKC'), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 }, (e, key) => (e ? fail(e) : done(key))));
async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}
async function matches(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((h) => Buffer.from(h, 'hex'));
  return timingSafeEqual(await derive(password, salt!), key!);
}
/** Checked when there's no such account, so that the time it takes doesn't give that away. */
const NOBODY = `${'00'.repeat(16)}:${'00'.repeat(32)}`;

const text = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : '');
const tidy = (v: unknown, max: number) => text(v, max).replace(/\s+/g, ' ').trim();
function checkPassword(v: unknown): string {
  const password = text(v, 200);
  if (password.length < 10) throw new Refusal(400, 'Use at least 10 characters for the password.');
  return password;
}

export function accounts(db: DatabaseSync) {
  const tries = new Map<string, number[]>();
  /** At most 10 wrong passwords for an address in 15 minutes. */
  const recent = (email: string) => (tries.get(email) ?? []).filter((t) => Date.now() - t < 15 * 60_000);
  const byEmail = (email: string) => db.prepare('SELECT * FROM users WHERE email = ?').get(email) as (User & { password: string }) | undefined;
  const publicly = ({ id, name, email }: User): User => ({ id, name, email });
  /** Also signs the account out everywhere, agents too: whoever knew the old password may have let one in. */
  function replacePassword(user: User, hash: string) {
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, user.id);
    for (const table of ['sessions', 'agents', 'password_resets']) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(user.id);
    tries.delete(user.email);
  }

  return {
    async signUp(body: Record<string, unknown>): Promise<User> {
      const name = tidy(body.name, 100), email = tidy(body.email, 200).toLowerCase(), password = checkPassword(body.password);
      if (!name) throw new Refusal(400, 'Tell us your name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refusal(400, 'That email address doesn’t look right.');
      const taken = new Refusal(409, 'There’s already an account with that email. Sign in instead.');
      if (byEmail(email)) throw taken;
      const user = { id: randomUUID(), name, email }, hash = await hashPassword(password);
      if (byEmail(email)) throw taken;
      db.prepare('INSERT INTO users (id, name, email, password, created_at) VALUES (?, ?, ?, ?, ?)').run(user.id, name, email, hash, new Date().toISOString());
      return user;
    },
    async signIn(body: Record<string, unknown>): Promise<User> {
      const email = tidy(body.email, 200).toLowerCase(), failed = recent(email);
      if (failed.length >= 10) throw new Refusal(429, 'Too many tries. Wait 15 minutes, then try again.');
      tries.set(email, [...failed, Date.now()]); // Counted before checking, so that many at once all count.
      if (tries.size > 10_000) tries.clear();
      const user = byEmail(email), right = await matches(text(body.password, 200), user?.password ?? NOBODY);
      if (!user || !right) throw new Refusal(401, 'That email and password don’t match an account.');
      tries.delete(email);
      return publicly(user);
    },
    async setPassword(email: string, password: string) {
      const user = byEmail(email.trim().toLowerCase());
      if (!user) throw new Refusal(404, 'There’s no account with that email.');
      replacePassword(user, await hashPassword(checkPassword(password)));
    },
    /** What lets someone set a new password once, or nothing if there's no such account. */
    startReset(email: string): { user: User; token: string } | undefined {
      const user = byEmail(email), token = randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(Date.now());
      if (!user) return undefined;
      db.prepare('INSERT INTO password_resets (hash, user_id, expires_at) VALUES (?, ?, ?)').run(digest(token), user.id, Date.now() + RESET_MINUTES * 60_000);
      return { user: publicly(user), token };
    },
    async finishReset(token: unknown, password: unknown) {
      const find = () => (typeof token === 'string' ? db.prepare('SELECT u.id, u.name, u.email FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.hash = ? AND r.expires_at > ?').get(digest(token), Date.now()) as User | undefined : undefined);
      const bad = new Refusal(400, 'This link has expired or was already used. Ask for a new one.');
      if (!find()) throw bad;
      const hash = await hashPassword(checkPassword(password)), user = find(); // Looked up again: it may have been used in the meantime.
      if (!user) throw bad;
      replacePassword(user, hash);
    },
    startSession(user: string): string {
      const token = randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
      db.prepare('INSERT INTO sessions (hash, user_id, expires_at) VALUES (?, ?, ?)').run(digest(token), user, Date.now() + SESSION_DAYS * 86_400_000);
      return token;
    },
    endSession(token: string) { db.prepare('DELETE FROM sessions WHERE hash = ?').run(digest(token)); },
    bySession(token: string): User | undefined {
      const u = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?').get(digest(token), Date.now()) as User | undefined;
      return u && publicly(u);
    },
  };
}
export type Accounts = ReturnType<typeof accounts>;
