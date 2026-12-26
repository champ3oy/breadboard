import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Outside the app's own folder, because the dev server hands out what's in there. */
export const dataFolder = () => process.env.BREADBOARD_DATA ?? join(homedir(), '.breadboard');
const defaultPath = () => join(dataFolder(), 'breadboard.db');

export function openDb(path = defaultPath()): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, app_id TEXT NOT NULL REFERENCES apps ON DELETE CASCADE, name TEXT NOT NULL, created_at TEXT NOT NULL, used_at TEXT);
    CREATE TABLE IF NOT EXISTS agent_tokens (hash TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agents ON DELETE CASCADE, kind TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
    CREATE TABLE IF NOT EXISTS projects (user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, name TEXT NOT NULL, folders TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, id));
    CREATE TABLE IF NOT EXISTS files (user_id TEXT NOT NULL, project_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, path TEXT NOT NULL, text TEXT NOT NULL, rev INTEGER NOT NULL,
      PRIMARY KEY (user_id, id), FOREIGN KEY (user_id, project_id) REFERENCES projects (user_id, id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS files_by_project ON files (user_id, project_id);
    CREATE TABLE IF NOT EXISTS members (owner_id TEXT NOT NULL, project_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, role TEXT NOT NULL, joined_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, project_id, user_id), FOREIGN KEY (owner_id, project_id) REFERENCES projects (user_id, id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS members_by_user ON members (user_id, project_id);
    CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL, project_id TEXT NOT NULL, role TEXT NOT NULL, email TEXT, expires_at INTEGER NOT NULL,
      FOREIGN KEY (owner_id, project_id) REFERENCES projects (user_id, id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS password_resets (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires_at INTEGER NOT NULL);
  `);
  return db;
}

/** All of it happens, or none of it. */
export function together<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const out = run(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
