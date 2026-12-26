// node scripts/check-images.mjs <address> [boards]: what check-images.sh asks of the running images.
const [origin, ...only] = process.argv.slice(2), boards = only.length ? only : ['arduino-uno', 'esp32-devkit', 'esp32-c3-supermini', 'pico'];
let cookie = '';
const ask = async (path, body) => {
  const r = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { 'x-breadboard': '1', 'content-type': 'application/json', cookie }, ...(body && { body: JSON.stringify(body) }) });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  if (!r.ok) throw new Error(`${path} answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.text();
};
const lines = (text) => text.trim().split('\n').map((l) => JSON.parse(l));
const must = (ok, what, more) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(more).slice(0, 1500)}`); console.log(`ok  ${what}`); };
const main = 'void setup() { pinMode(2, OUTPUT); }\nvoid loop() { digitalWrite(2, HIGH); delay(100); }\n';

const page = await ask('/docs/connect');
must(page.includes('/og/connect.png') && page.includes('<title>Connect your agent'), 'pages have their own title and picture', page);
await ask('/og/connect.png');
await ask('/api/account/signup', { name: 'Check', email: 'check@example.com', password: `only for this check ${Math.random()}` });
console.log('ok  signing up');
const ran = lines(await ask('/api/simulator/run', { id: 'run', board: 'arduino-uno', main, files: [], begin: [] })), web = ran.find((m) => m.web)?.web;
must(web?.program?.length > 1000 && (await ask(web.script)).length > 1000, 'a sketch builds for the simulator', ran);
for (const board of boards) {
  const at = Date.now(), said = lines(await ask('/api/arduino/build', { id: board, board, main, files: [] })), result = said.at(-1).result;
  must(result?.ok && result.firmware?.length, `a sketch builds for a real ${board}, in ${Math.round((Date.now() - at) / 1000)} s`, said.slice(-6));
}
