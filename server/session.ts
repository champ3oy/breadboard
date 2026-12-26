import type { IncomingMessage } from 'node:http';
import { accounts, type User } from './accounts.ts';
import { openDb } from './db.ts';
import { oauth } from './oauth.ts';
import { projectStore } from './projects.ts';
import { sharing } from './sharing.ts';

let opened: { people: ReturnType<typeof accounts>; store: ReturnType<typeof projectStore>; agents: ReturnType<typeof oauth>; teams: ReturnType<typeof sharing> } | undefined;
/** The accounts and projects kept on this computer. Opened when first needed. */
export function data() {
  if (!opened) { const db = openDb(), store = projectStore(db); opened = { people: accounts(db), store, agents: oauth(db), teams: sharing(db, store) }; }
  return opened;
}
export const COOKIE = 'breadboard_session';
export const sessionToken = (req: IncomingMessage) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
export function signedIn(req: IncomingMessage): User | undefined {
  const token = sessionToken(req);
  return token ? data().people.bySession(token) : undefined;
}
