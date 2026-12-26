import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataFolder } from './db.ts';

const KEEP = 7;
/** Keeps a copy of the accounts and projects for each of the last seven days, beside the original. */
export function backUp(folder = dataFolder(), day = new Date().toISOString().slice(0, 10)) {
  const dir = join(folder, 'backups'), copy = join(dir, `breadboard-${day}.db`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(copy)) {
    const db = new DatabaseSync(join(folder, 'breadboard.db'));
    try { db.exec('PRAGMA busy_timeout = 5000'); db.prepare('VACUUM INTO ?').run(copy); } finally { db.close(); }
    chmodSync(copy, 0o600);
  }
  const old = readdirSync(dir).filter((n) => /^breadboard-[\d-]{10}\.db$/.test(n)).sort().slice(0, -KEEP);
  for (const n of old) rmSync(join(dir, n));
}
