import type { IncomingMessage } from 'node:http';

/** The address people use, such as https://example.com, when this runs online. Unset on a person's own computer. */
export const ORIGIN = (process.env.BREADBOARD_ORIGIN ?? '').replace(/\/+$/, '');
if (ORIGIN && !/^https?:\/\/[^/]+$/.test(ORIGIN)) throw new Error('BREADBOARD_ORIGIN should look like https://example.com');
/** The service that compiles code, kept apart because it reads what strangers write (server/builder.ts). */
export const BUILDER = (process.env.BREADBOARD_BUILDER ?? '').replace(/\/+$/, '');

export const originOf = (req: IncomingMessage) => ORIGIN || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host ?? 'localhost:5180'}`;
/** Who is asking. Online, the web server in front adds the real address to the end of this header; what comes before it can be made up. */
export function addressOf(req: IncomingMessage): string {
  const passed = ORIGIN ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : '';
  return passed || req.socket.remoteAddress || '';
}

/** Asks the builder for something, and gives back its answers as they come: one JSON value to a line. */
export async function* askBuilder<T>(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<T> {
  const res = await fetch(`${BUILDER}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) throw new Error('The builder isn’t answering.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value: piece } = await reader.read();
    if (done) return;
    const lines = (rest + piece).split('\n');
    rest = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line) as T;
  }
}
