import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle as arduino } from './arduino.ts';
import { backUp } from './backup.ts';
import { boardPage } from './boardPage.ts';
import { handle as cloud } from './cloud.ts';
import { robots, sitemap, withHead } from './head.ts';
import { ORIGIN, originOf } from './hosted.ts';
import { data } from './session.ts';
import { handle as simulator } from './simulator.ts';
import { ISOLATED } from './web.ts';

/** Runs breadboard online: the built pages, and everything behind them. `pnpm dev` is for a person's own computer. */
const PORT = Number(process.env.PORT ?? 8080), DIST = process.env.BREADBOARD_DIST ?? fileURLToPath(new URL('../dist', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
const headers = {
  ...ISOLATED, 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'self' blob: data:; frame-ancestors 'none'",
  ...(ORIGIN.startsWith('https') && { 'strict-transport-security': 'max-age=31536000' }),
};

async function page(req: IncomingMessage, res: ServerResponse) {
  const path = normalize(decodeURIComponent(req.url!.split('?')[0]!));
  if (path.startsWith('/api/')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"Not found"}'); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  const say = (type: string, body: string, code = 200) => { res.writeHead(code, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'cache-control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : body); };
  if (path === '/robots.txt') return say(TYPES['.txt']!, robots(originOf(req)));
  if (path === '/sitemap.xml') return say('application/xml', sitemap(originOf(req)));
  const file = join(DIST, path), found = path !== '/index.html' && file.startsWith(DIST) ? await stat(file).catch(() => undefined) : undefined;
  if (!found?.isFile()) {
    if (path.startsWith('/assets/')) { res.writeHead(404); res.end(); return; }
    return say(TYPES['.html']!, withHead(await readFile(join(DIST, 'index.html'), 'utf8'), path, originOf(req))); // The app itself knows its pages.
  }
  // What makes cases writes code as it starts (src/three/caseWorker.ts). It may, because it's by itself in a worker, and can load nothing from elsewhere.
  if (path.startsWith('/assets/caseWorker-')) res.setHeader('content-security-policy', "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'");
  if (path.startsWith('/og/')) res.setHeader('cross-origin-resource-policy', 'cross-origin'); // Made to be shown elsewhere.
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': found.size, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const steps = [boardPage, cloud, arduino, simulator];
const server = createServer((req, res) => {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (req.url === '/health') { try { data(); res.end('ok'); } catch { res.statusCode = 500; res.end('no'); } return; }
  const go = (n: number): void => {
    const step = steps[n];
    void Promise.resolve(step ? step(req, res, () => go(n + 1)) : page(req, res)).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); });
  };
  go(0);
});
const save = () => { try { data(); backUp(); } catch (e) { console.error('[breadboard] The daily copy failed:', (e as Error).message); } };
save();
setInterval(save, 3_600_000);
server.requestTimeout = 60_000;
server.listen(PORT, () => console.log(`[breadboard] ready on ${PORT}${ORIGIN ? `, as ${ORIGIN}` : ''}`));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
