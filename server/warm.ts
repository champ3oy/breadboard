import { copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BOARDS } from '../src/model/boards.ts';
import { build } from './simulator.ts';

// node server/warm.ts <where to put the script that runs sketches>: gets the builder ready while its image is made.
const [out] = process.argv.slice(2);
for (const board of Object.keys(BOARDS)) {
  const said: string[] = [], r = await build({ id: 'warm', board, main: 'void setup() {}\nvoid loop() { delay(100); }\n', files: [], begin: [] }, new AbortController().signal, (l) => said.push(l));
  if (!r.program) { console.error(`${board} didn't build:\n${[...said, ...r.problems.map((p) => p.message)].join('\n')}`); process.exit(1); }
  await rm(dirname(r.program), { recursive: true, force: true });
  console.log(`${board} is ready`);
}
if (out) await copyFile(join(tmpdir(), 'breadboard-sim', 'runner', 'sketch.mjs'), out);
