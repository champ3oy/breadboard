import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal, type User } from './accounts.ts';
import { together } from './db.ts';

/** How agents sign in: OAuth 2.1 as MCP asks for it. Apps introduce themselves, hold no secret, and prove with PKCE that the one asking is the one that was allowed. */
export type Agent = { id: string; name: string; createdAt: string; usedAt: string | null };
type App = { id: string; name: string; redirects: string[] };
type Ask = Record<string, unknown>;
type Code = { user: string; app: App; name: string; redirect: string; challenge: string; until: number };

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const ACCESS_SECONDS = 3600;
/** An agent that hasn't come back for this long has to be allowed again. */
const REFRESH = 90 * DAY;
/** Several windows of one app share what it holds, and may renew it at the same moment. */
const GRACE = 60_000;

/** What an app gets back when it asks wrongly, in the words the standard has for it. */
export class OAuthError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url');
const text = (v: unknown, max = 2000) => (typeof v === 'string' && v.length <= max ? v : '');
// No control or direction-changing characters: the name is shown to someone deciding whether to trust it.
const tidy = (v: unknown) => text(v, 200).replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);

const isLocal = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
const UNSAFE = /^(javascript|data|vbscript|file|blob|about|view-source|filesystem|ws|wss|ftp):$/;
/** Somewhere a browser may be sent with a code: this computer, a secure site, or an app's own scheme. */
function safeRedirect(value: string): boolean {
  let u: URL;
  try { u = new URL(value); } catch { return false; }
  if (u.hash || u.username || u.password || UNSAFE.test(u.protocol)) return false;
  return u.protocol === 'http:' ? isLocal(u) : /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}
/** The same address, except that an app on this computer may listen on another port each time. */
function sameRedirect(known: string, asked: string): boolean {
  if (known === asked) return true;
  if (!safeRedirect(asked)) return false;
  const [a, b] = [new URL(known), new URL(asked)];
  return isLocal(a) && isLocal(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

export function oauth(db: DatabaseSync) {
  const codes = new Map<string, Code>();
  const appOf = (id: string): App | undefined => { const r = db.prepare('SELECT * FROM apps WHERE id = ?').get(id) as { id: string; name: string; redirects: string } | undefined; return r && { id: r.id, name: r.name, redirects: JSON.parse(r.redirects) as string[] }; };

  /** Checks what an app asks for before anyone is shown it, and again before they're taken back to it. */
  function check(ask: Ask, origin: string) {
    const app = appOf(text(ask.client_id)), redirect = text(ask.redirect_uri), resource = text(ask.resource), challenge = text(ask.code_challenge);
    if (!app) throw new Refusal(400, 'breadboard doesn’t know this app any more. Remove breadboard from it, add it again, and sign in once more.');
    if (!app.redirects.some((r) => sameRedirect(r, redirect))) throw new Refusal(400, 'This app asked to go back to an address it didn’t sign up with, so it was stopped.');
    if (text(ask.response_type) !== 'code' || ask.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(challenge)) throw new Refusal(400, 'This app signs in in a way breadboard doesn’t allow. Look for an update to it.');
    if (resource && ![origin, `${origin}/`, `${origin}/mcp`, `${origin}/mcp/`].includes(resource)) throw new Refusal(400, 'This app is trying to reach something other than breadboard.');
    return { app, redirect, challenge };
  }
  function issue(agent: string) {
    const access = secret('bba_'), refresh = secret('bbr_'), now = Date.now(), add = db.prepare('INSERT INTO agent_tokens (hash, agent_id, kind, expires_at) VALUES (?, ?, ?, ?)');
    db.prepare('DELETE FROM agent_tokens WHERE expires_at < ?').run(now);
    add.run(digest(access), agent, 'access', now + ACCESS_SECONDS * 1000);
    add.run(digest(refresh), agent, 'refresh', now + REFRESH);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh };
  }

  return {
    /** An app introduces itself. That alone lets it do nothing. */
    register(body: Ask) {
      const redirects = Array.isArray(body.redirect_uris) ? body.redirect_uris.map((r) => text(r)) : [];
      if (!redirects.length || redirects.length > 20 || !redirects.every(safeRedirect)) throw new OAuthError('invalid_redirect_uri', 'Send redirect_uris that are https, on this computer, or an app’s own scheme.');
      const now = Date.now(), id = randomUUID(), name = tidy(body.client_name).replace(/ \(breadboard\)$/i, '') || 'An agent';
      db.prepare('DELETE FROM apps WHERE created_at < ? AND id NOT IN (SELECT app_id FROM agents)').run(now - DAY);
      if ((db.prepare('SELECT count(*) AS n FROM apps').get() as { n: number }).n >= 1000) throw new OAuthError('temporarily_unavailable', 'Too many apps have asked today.');
      db.prepare('INSERT INTO apps (id, name, redirects, created_at) VALUES (?, ?, ?, ?)').run(id, name, JSON.stringify(redirects), now);
      return { client_id: id, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: redirects, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
    },
    /** What to show the person who has to decide. */
    describe(ask: Ask, origin: string) {
      const { app, redirect } = check(ask, origin), u = new URL(redirect);
      return { name: app.name, local: isLocal(u), returnsTo: u.protocol === 'https:' || u.protocol === 'http:' ? u.host : u.protocol.slice(0, -1) };
    },
    /** Their answer, and where their browser goes with it. */
    decide(user: string, body: Ask, origin: string): { redirect: string } {
      const ask = (typeof body.ask === 'object' && body.ask ? body.ask : {}) as Ask, { app, redirect, challenge } = check(ask, origin), to = new URL(redirect), state = text(ask.state, 4000);
      if (body.allow === true) {
        const code = secret(''), now = Date.now();
        for (const [k, c] of codes) if (c.until < now) codes.delete(k);
        codes.set(digest(code), { user, app, name: tidy(body.name) || app.name, redirect, challenge, until: now + 5 * 60_000 });
        to.searchParams.set('code', code);
      } else to.searchParams.set('error', 'access_denied');
      if (state) to.searchParams.set('state', state);
      to.searchParams.set('iss', origin);
      return { redirect: to.href };
    },
    /** Swaps a code, or what renews access, for access. */
    token(form: Ask) {
      const app = text(form.client_id);
      if (form.grant_type === 'authorization_code') {
        const key = digest(text(form.code)), c = codes.get(key);
        codes.delete(key); // Works once, right or wrong.
        const proof = createHash('sha256').update(text(form.code_verifier)).digest('base64url');
        if (!c || c.until < Date.now() || c.app.id !== app || c.redirect !== text(form.redirect_uri) || proof !== c.challenge) throw new OAuthError('invalid_grant', 'That code isn’t valid. Sign in again.');
        return together(db, () => {
          const id = randomUUID();
          db.prepare('DELETE FROM agents WHERE user_id = ? AND app_id = ?').run(c.user, app); // The same app signing in again takes its old place.
          db.prepare('INSERT INTO agents (id, user_id, app_id, name, created_at) VALUES (?, ?, ?, ?, ?)').run(id, c.user, app, c.name, new Date().toISOString());
          return issue(id);
        });
      }
      if (form.grant_type === 'refresh_token') {
        const hash = digest(text(form.refresh_token)), now = Date.now(), bad = new OAuthError('invalid_grant', 'Sign in again.');
        const t = db.prepare(`SELECT t.agent_id AS agent, t.used_at AS used FROM agent_tokens t JOIN agents a ON a.id = t.agent_id WHERE t.hash = ? AND t.kind = 'refresh' AND t.expires_at > ? AND a.app_id = ?`).get(hash, now, app) as { agent: string; used: number | null } | undefined;
        if (!t) throw bad;
        // Used long ago and back again: someone has a copy. Nobody can tell who, so neither gets in.
        if (t.used !== null && now - t.used > GRACE) { db.prepare('DELETE FROM agents WHERE id = ?').run(t.agent); throw bad; }
        return together(db, () => { if (t.used === null) db.prepare('UPDATE agent_tokens SET used_at = ? WHERE hash = ?').run(now, hash); return issue(t.agent); });
      }
      throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
    },
    byToken(token: string): User | undefined {
      const r = db.prepare(`SELECT u.id, u.name, u.email, a.id AS agent FROM agent_tokens t JOIN agents a ON a.id = t.agent_id JOIN users u ON u.id = a.user_id WHERE t.hash = ? AND t.kind = 'access' AND t.expires_at > ?`).get(digest(token), Date.now()) as (User & { agent: string }) | undefined;
      if (!r) return undefined;
      db.prepare('UPDATE agents SET used_at = ? WHERE id = ?').run(new Date().toISOString(), r.agent);
      return { id: r.id, name: r.name, email: r.email };
    },
    listAgents: (user: string) => db.prepare('SELECT id, name, created_at AS createdAt, used_at AS usedAt FROM agents WHERE user_id = ? ORDER BY coalesce(used_at, created_at) DESC').all(user) as Agent[],
    removeAgent(user: string, id: string) { db.prepare('DELETE FROM agents WHERE user_id = ? AND id = ?').run(user, id); },
  };
}

/** Where an app finds everything, starting from the address of the MCP server alone. */
export const resourceInfo = (origin: string) => ({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'breadboard' });
export const serverInfo = (origin: string) => ({
  issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/oauth/token`, registration_endpoint: `${origin}/oauth/register`, service_documentation: `${origin}/docs/connect`,
  response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true,
});
