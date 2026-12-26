import type { Piece } from './usb';

/** The arduino-cli on this computer, reached through the server that serves the app (server/arduino.ts). */
export type Status = { installed: boolean; boards: Record<string, { ready: boolean; install: string }>; ports: { address: string; name: string }[]; remote?: boolean };
export type { Piece } from './usb';
export type Problem = { severity: string; message: string; file: string; line: number; column: number };
export type Result = { ok: boolean; step: 'compile' | 'upload'; problems: Problem[]; sizes: { name: string; size: number; max: number }[]; firmware?: Piece[] };

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`/api/arduino/${path}`, { ...init, headers: { 'x-breadboard': '1', 'content-type': 'application/json' } });
  if (!res.headers.get('content-type')?.includes('json')) throw new Error('Breadboard isn’t answering. Try again in a minute.');
  if (!res.ok) throw new Error(((await res.json()) as { error: string }).error);
  return res;
}
export const arduinoStatus = async () => (await (await call('status')).json()) as Status;

/** Builds a sketch, passing on what the compiler prints while it works. */
export async function buildSketch(job: { id: string; board: string; main: string; files: { name: string; text: string }[]; port?: string }, signal: AbortSignal, onLines: (lines: string[]) => void): Promise<Result> {
  const res = await call('build', { method: 'POST', body: JSON.stringify(job), signal });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '', result: Result | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const parts = (rest + value).split('\n');
    rest = parts.pop()!;
    const lines: string[] = [];
    for (const part of parts) {
      const message = JSON.parse(part) as { line?: string; result?: Result; error?: string };
      if (message.line !== undefined) lines.push(message.line);
      if (message.error) throw new Error(message.error);
      result ??= message.result;
    }
    if (lines.length) onLines(lines);
  }
  if (!result) throw new Error('The build stopped before it finished. Is the app still running?');
  return result;
}
