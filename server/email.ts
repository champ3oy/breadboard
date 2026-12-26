import { chmodSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createTransport } from 'nodemailer';
import { dataFolder } from './db.ts';

type Settings = { host: string; port: number; user?: string; password?: string; from: string };

/** How to send email: email.json beside the database, or else the environment. Read each time, so a change needs no restart. */
export function emailSettings(): Settings | undefined {
  const env = process.env, path = join(dataFolder(), 'email.json');
  let raw: Record<string, unknown> = { host: env.BREADBOARD_SMTP_HOST, port: env.BREADBOARD_SMTP_PORT, user: env.BREADBOARD_SMTP_USER, password: env.BREADBOARD_SMTP_PASSWORD, from: env.BREADBOARD_SMTP_FROM };
  try {
    const text = readFileSync(path, 'utf8');
    if (statSync(path).mode & 0o077) chmodSync(path, 0o600); // It holds a password.
    raw = JSON.parse(text) as typeof raw;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { console.error('[breadboard] email.json can’t be read, so no email is sent.'); return undefined; }
  }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  const host = text(raw?.host), from = text(raw?.from), port = Number(raw?.port ?? 587);
  return host && from && Number.isInteger(port) ? { host, port, from, user: text(raw.user), password: text(raw.password) } : undefined;
}

export async function sendEmail(to: string, subject: string, text: string) {
  const s = emailSettings();
  if (!s) throw new Error('Email isn’t set up.');
  const here = ['localhost', '127.0.0.1', '::1'].includes(s.host);
  const mailer = createTransport({
    host: s.host, port: s.port, secure: s.port === 465, requireTLS: s.port !== 465 && !here, ignoreTLS: here && s.port !== 465,
    ...(s.user && { auth: { user: s.user, pass: s.password ?? '' } }), connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, disableFileAccess: true, disableUrlAccess: true,
  });
  try { await mailer.sendMail({ from: s.from, to: { name: '', address: to }, subject, text }); } finally { mailer.close(); }
}
