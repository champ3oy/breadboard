import { boardPage } from './boardPage.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { Plugin } from 'vite';
import { Refusal, RESET_MINUTES, SESSION_DAYS } from './accounts.ts';
import { readBody, readText } from './arduino.ts';
import { emailSettings, sendEmail } from './email.ts';
import { addressOf, ORIGIN, originOf } from './hosted.ts';
import { limiter } from './limit.ts';
import { answerMcp, listTools } from './mcp.ts';
import { OAuthError, resourceInfo, serverInfo } from './oauth.ts';
import { COOKIE, data, sessionToken, signedIn } from './session.ts';
import { INVITE_DAYS } from './sharing.ts';

type Body = Record<string, unknown>;

const LATER = 'Too many tries. Wait an hour, then try again.';
const resetsFor = limiter(3, 60, LATER), resetsFrom = limiter(20, 60, LATER), invitesFrom = limiter(20, 60, 'That’s a lot of invites. Copy a link instead, or wait an hour.');
const some = (online: number) => (ORIGIN ? online : 100_000); // On your own computer there's nobody to hold back.
const signUpsFrom = limiter(some(10), 60, LATER), signInsFrom = limiter(some(60), 60, LATER), appsFrom = limiter(some(60), 60, LATER);
/**
 * Whether the address a request says it was sent to is really this app's. Vite turns away names it doesn't know but lets
 * any IP address through, and a link to someone else's must never go out in an email.
 */
function reallyHere(req: IncomingMessage): boolean {
  try {
    const host = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, ''), plain = (a = '') => a.replace(/^::ffff:/, '');
    return !isIP(host) || host === plain(req.socket.localAddress);
  } catch { return false; }
}
export async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const path = req.url?.split('?')[0] ?? '', method = req.method ?? 'GET';
  const reply = (code: number, body: unknown) => { if (!res.headersSent) { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); } };
  try {
    const { people, store, agents, teams } = data(), origin = originOf(req);
    if (path === '/mcp') {
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1], user = token && agents.byToken(token);
      // This header is where an agent learns how to sign in.
      if (!user) { res.setHeader('www-authenticate', `Bearer ${token ? 'error="invalid_token", ' : ''}resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`); return reply(401, { error: 'Sign in to breadboard first.' }); }
      return await answerMcp(req, res, user, store, origin);
    }
    if (/^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path)) return reply(200, resourceInfo(origin));
    if (path === '/.well-known/oauth-authorization-server') return reply(200, serverInfo(origin));
    if (path.includes('/.well-known/')) return reply(404, { error: 'Not found' }); // Not the app's page, which looks like an answer.
    if (path.startsWith('/oauth/')) {
      if (method !== 'POST') return reply(405, { error: 'invalid_request' });
      try {
        if (path === '/oauth/register') appsFrom(addressOf(req));
        if (path === '/oauth/register') return reply(201, agents.register(Object(await readBody(req)) as Body));
        if (path === '/oauth/token') return reply(200, agents.token(Object.fromEntries(new URLSearchParams(await readText(req)))));
        return reply(404, { error: 'Not found' });
      } catch (e) { if (e instanceof OAuthError) return reply(400, { error: e.code, error_description: e.message }); throw e; }
    }
    if (!/^\/api\/(account|projects|events|mcp-tools|authorize|invites)(\/|$)/.test(path)) return next();

    if (path === '/api/events' && method === 'GET') { // The browser can't add our header to this one, and it says nothing but ids.
      const user = signedIn(req);
      if (!user) return reply(401, { error: 'Sign in first.' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': hello\n\n');
      const stop = store.listen(user.id, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`)), beat = setInterval(() => res.write(': still here\n\n'), 25_000);
      res.on('close', () => { stop(); clearInterval(beat); });
      return;
    }
    // Other websites open in the same browser can't send this header.
    if (req.headers['x-breadboard'] !== '1') return reply(403, { error: 'Not allowed' });
    const body = async () => { const b = await readBody(req); if (typeof b !== 'object' || b === null) throw new Refusal(400, 'That request isn’t valid.'); return b as Body; };
    const cookie = (token: string, days: number) => res.setHeader('set-cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86_400}${originOf(req).startsWith('https:') ? '; Secure' : ''}`);
    if (path === '/api/mcp-tools' && method === 'GET') return reply(200, { tools: await listTools() }); // For the docs, which anyone can read.
    const user = signedIn(req);
    if (path === '/api/account' && method === 'GET') return reply(200, { user: user ?? null });
    if (method === 'POST' && (path === '/api/account/signup' || path === '/api/account/signin')) {
      (path.endsWith('up') ? signUpsFrom : signInsFrom)(addressOf(req));
      const entered = await (path.endsWith('up') ? people.signUp(await body()) : people.signIn(await body()));
      cookie(people.startSession(entered.id), SESSION_DAYS);
      return reply(200, { user: entered });
    }
    if (path === '/api/account/signout' && method === 'POST') { const token = sessionToken(req); if (token) people.endSession(token); cookie('', 0); return reply(200, {}); }
    if (path === '/api/account/forgot' && method === 'GET') return reply(200, { email: !!emailSettings() });
    if (path === '/api/account/forgot' && method === 'POST') {
      const { email } = await body(), to = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 200) : '';
      if (!emailSettings()) throw new Refusal(503, 'Email isn’t set up here.');
      if (!ORIGIN && !reallyHere(req)) throw new Refusal(400, 'Open breadboard at its own address, then try again.');
      resetsFrom(addressOf(req));
      resetsFor(to); // Counted whether or not there's an account, and the answer doesn't wait for the email, so neither says.
      const reset = people.startReset(to);
      if (reset) void sendEmail(reset.user.email, 'Reset your breadboard password', `Hi ${reset.user.name},\n\nSet a new password here:\n${origin}/reset/${reset.token}\n\nThe link works once, for ${RESET_MINUTES === 60 ? 'an hour' : `${RESET_MINUTES} minutes`}. If you didn’t ask for this, ignore this email: your password stays the same.\n`)
        .catch((e: Error) => console.error('[breadboard] A password email couldn’t be sent:', e.message));
      return reply(200, {});
    }
    if (path === '/api/account/reset' && method === 'POST') { const b = await body(); await people.finishReset(b.token, b.password); cookie('', 0); return reply(200, {}); }
    if (!user) return reply(401, { error: 'Sign in first.' });

    if (path === '/api/invites/look' && method === 'POST') return reply(200, teams.look(user.id, (await body()).token));
    if (path === '/api/invites/join' && method === 'POST') return reply(200, teams.join(user.id, (await body()).token));
    if (path === '/api/authorize' && method === 'POST') { const b = await body(); return reply(200, 'allow' in b ? agents.decide(user.id, b, origin) : agents.describe(b.ask as Body ?? {}, origin)); }
    if (path === '/api/account/agents' && method === 'GET') return reply(200, { agents: agents.listAgents(user.id) });
    const agent = /^\/api\/account\/agents\/([\w-]+)$/.exec(path)?.[1];
    if (agent && method === 'DELETE') { agents.removeAgent(user.id, agent); return reply(200, {}); }

    const by = String(req.headers['x-client'] ?? '').slice(0, 40), id = /^\/api\/projects\/([\w-]{1,40})$/.exec(path)?.[1];
    if (path === '/api/projects' && method === 'GET') return reply(200, { projects: store.list(user.id) });
    const [, shared, part, one] = /^\/api\/projects\/([\w-]{1,40})\/(people|invites)(?:\/([\w-]{1,40}))?$/.exec(path) ?? [];
    if (shared && part === 'people') {
      if (!one && method === 'GET') return reply(200, { ...teams.people(user.id, shared), email: !!emailSettings() });
      if (one && method === 'PATCH') { teams.setRole(user.id, shared, one, (await body()).role); return reply(200, {}); }
      if (one && method === 'DELETE') { teams.remove(user.id, shared, one); return reply(200, {}); }
    }
    if (shared && part === 'invites') {
      if (one && method === 'DELETE') { teams.revoke(user.id, shared, one); return reply(200, {}); }
      if (!one && method === 'POST') {
        const b = await body(), sending = !!(typeof b.email === 'string' && b.email.trim());
        if (sending && !emailSettings()) throw new Refusal(503, 'Email isn’t set up here. Copy a link instead.');
        if (sending && !reallyHere(req)) throw new Refusal(400, 'Open breadboard at its own address, then try again.');
        if (sending) invitesFrom(user.id);
        const made = teams.invite(user.id, shared, b), link = `${origin}/join/${made.token}`;
        if (!made.email) return reply(200, { link });
        try { await sendEmail(made.email, `${user.name} invited you to ${made.project}`, `${user.name} invited you to “${made.project}” in breadboard, a workspace for building electronics.\n\nJoin here:\n${link}\n\nThe link works for ${INVITE_DAYS} days.\n`); }
        catch (e) { console.error('[breadboard] An invite couldn’t be sent:', (e as Error).message); teams.revoke(user.id, shared, made.id); throw new Refusal(502, 'The email couldn’t be sent. Copy a link instead.'); }
        return reply(200, { sent: made.email });
      }
    }
    if (id && method === 'GET') { const p = store.get(user.id, id); return p ? reply(200, p) : reply(404, { error: 'That project is gone.' }); }
    if (id && method === 'DELETE') { store.remove(user.id, id, by); return reply(200, {}); }
    if (id && method === 'PATCH') { const b = await body(); return reply(200, store.save(user.id, id, b.change as never, b.texts as never, by, { ...b, known: b.known === true })); }
    return reply(404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof Refusal) return reply(e.status, { error: e.message });
    if ((e as Error).message === 'too big') return reply(413, { error: 'That’s too big to save.' });
    console.error('[breadboard]', e);
    return reply(500, { error: 'Something went wrong. Try again.' });
  }
}

/** Accounts, projects, and the door for AIs, kept on this computer. */
export const cloud = (): Plugin => ({
  name: 'breadboard-cloud',
  configureServer: (server) => { server.middlewares.use(boardPage); server.middlewares.use((req, res, next) => void handle(req, res, next)); },
  configurePreviewServer: (server) => { server.middlewares.use(boardPage); server.middlewares.use((req, res, next) => void handle(req, res, next)); },
});
