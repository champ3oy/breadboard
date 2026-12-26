import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { arduino } from './server/arduino.ts';
import { cloud } from './server/cloud.ts';
import { simulator } from './server/simulator.ts';
import { ISOLATED } from './server/web.ts';

/** No other page may show this one inside itself, and trick someone into pressing Allow. */
const headers = { ...ISOLATED, 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" };

export default defineConfig({
  plugins: [react(), tailwindcss(), cloud(), arduino(), simulator()],
  worker: { format: 'es' }, // Sketches run in one, and it fetches the script that runs them.
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5180, strictPort: true, headers },
  preview: { headers },
});
