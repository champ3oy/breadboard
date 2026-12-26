import { addWire } from './circuits.ts';
import type { Circuit, Part, PinRef } from './types.ts';

/** Circuits for the tests. */
type Recipe = { parts: (Omit<Part, 'rot'> & { rot?: Part['rot'] })[]; wires: [string, string][] };

function build({ parts, wires }: Recipe): Circuit {
  let circuit: Circuit = { wires: [], parts: parts.map((p) => ({ rot: 0 as const, ...p })) };
  const ref = (s: string): PinRef => { const [part, pin] = s.split(':'); return { part: part!, pin: pin! }; };
  for (const [a, b] of wires) circuit = addWire(circuit, ref(a), ref(b));
  return circuit;
}

export const EXAMPLES = {
  weather: () => build({
    parts: [
      { id: 'esp', type: 'esp32-devkit', x: 200, y: 120 },
      { id: 'bme', type: 'bme280', x: 580, y: 120 },
      { id: 'oled', type: 'oled', x: 600, y: 320 },
    ],
    wires: [
      ['esp:21', 'bme:SDA'], ['esp:22', 'bme:SCL'], ['esp:GND.2', 'bme:GND'], ['esp:3V3', 'bme:VCC'],
      ['bme:SDA', 'oled:SDA'], ['bme:SCL', 'oled:SCL'], ['bme:GND', 'oled:GND'], ['bme:VCC', 'oled:VCC'],
    ],
  }),
  blink: () => build({
    parts: [
      { id: 'uno', type: 'arduino-uno', x: 120, y: 240 },
      { id: 'r', type: 'resistor', x: 380, y: 120 },
      { id: 'led', type: 'led', x: 300, y: 80 },
    ],
    wires: [['uno:13', 'r:1'], ['r:2', 'led:A'], ['led:K', 'uno:GND']],
  }),
  distance: () => build({
    parts: [
      { id: 'esp', type: 'esp32-devkit', x: 200, y: 160 },
      { id: 'sonar', type: 'hc-sr04', x: 680, y: 220 },
    ],
    wires: [['esp:5V', 'sonar:VCC'], ['esp:GND.2', 'sonar:GND'], ['esp:18', 'sonar:TRIG'], ['esp:19', 'sonar:ECHO']],
  }),
};
