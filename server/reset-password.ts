// pnpm reset-password you@example.com
import { createInterface } from 'node:readline/promises';
import { accounts } from './accounts.ts';
import { openDb } from './db.ts';

const [email] = process.argv.slice(2);
if (!email) { console.error('Usage: pnpm reset-password you@example.com'); process.exit(1); }
const ask = createInterface({ input: process.stdin, output: process.stdout });
const password = await ask.question('New password (it shows as you type): ');
ask.close();
try {
  await accounts(openDb()).setPassword(email, password);
  console.log('Done. Sign in with the new password. Your agents have to sign in again too.');
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
