import { partNames } from './checks.ts';
import { buildNets, type Node } from './nets.ts';
import type { Circuit, Part } from './types.ts';
import { familyOf } from './boards.ts';
import { defOf, pinNumber } from './catalog.ts';

export type Use = 'sda' | 'scl' | 'analog' | 'output' | 'input' | 'button' | 'servo' | 'data';
/** A board pin that's wired to something, as code needs to know it. */
export type WiredPin = { board: Part; label: string; number: string; constant: string; to: string; use: Use; part: Part };

/** What each signal pin of the circuit's boards is wired to, looking through resistors. */
export function wiredPins(circuit: Circuit): WiredPin[] {
  const nets = buildNets(circuit), names = partNames(circuit.parts);
  const pins: WiredPin[] = [], taken = new Map<string, number>();
  for (const board of circuit.parts.filter((p) => defOf(p.type).board)) {
    for (const pin of defOf(board.type).pins) {
      if (!nets.wired.has(`${board.id}:${pin.id}`) || (pin.kind !== 'io' && !(pin.kind === 'in' && pin.caps))) continue;
      const net = nets.of(board.id, pin.id);
      const useful = (n: Node) => n.part.id !== board.id && nets.wired.has(n.key) && n.def.type !== 'resistor' && n.def.type !== 'capacitor' && !n.def.board;
      const across = net.nodes.filter((n) => n.def.type === 'resistor').flatMap((n) => {
        const far = nets.of(n.part.id, n.pin.id === '1' ? '2' : '1');
        // A pull-up leads to the supply, which isn't what the pin is for.
        return far.nodes.some((m) => m.pin.kind === 'ground' || m.pin.kind.startsWith('power')) ? [] : far.nodes;
      });
      const target = [...net.nodes, ...across].find(useful);
      if (!target) continue;
      const use: Use = target.def.type === 'servo' ? 'servo' : target.def.type === 'button' ? 'button' : target.def.type === 'led' ? 'output'
        : target.pin.role ?? (target.pin.bidirectional ? 'data' : target.pin.kind === 'in' ? 'output' : 'input');
      const simple = target.def.type === 'led' || target.def.type === 'button';
      const base = `${names.get(target.part.id)}${simple ? '' : ` ${target.pin.label}`}`.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^(\d)/, '_$1') + (simple ? '_PIN' : '');
      const n = (taken.get(base) ?? 0) + 1;
      taken.set(base, n);
      pins.push({ board, part: target.part, label: pin.label, number: /^A\d$/.test(pin.id) ? pin.id : String(pinNumber(board.type, pin.id) ?? pin.id), constant: n > 1 ? `${base}_${n}` : base, to: `${names.get(target.part.id)}${simple ? '' : ` ${target.pin.label}`}`, use });
    }
  }
  return pins;
}

/** The pins as constants, for the top of a sketch. */
export const pinConstants = (pins: WiredPin[]) => pins.filter((p) => p.use !== 'sda' && p.use !== 'scl').map((p) => `const int ${p.constant} = ${p.number};`).join('\n');

/** A sketch to start from. With a circuit it already knows the pins; without one it's the usual empty sketch. */
export function starterSketch(circuit?: Circuit): string {
  const all = circuit ? wiredPins(circuit) : [];
  const pins = all.filter((p) => p.board.id === all[0]?.board.id);
  const boards = circuit?.parts.filter((p) => defOf(p.type).board) ?? [], main = pins[0]?.board ?? boards[0];
  if (main && defOf(main.type).screen) return roundScreenSketch(pinConstants(pins));
  const family = pins[0] && familyOf(pins[0].board.type);
  const constants = pinConstants(pins);
  const sda = pins.find((p) => p.use === 'sda'), scl = pins.find((p) => p.use === 'scl');
  const i2c = sda && scl;
  const setup = ['Serial.begin(115200);'];
  if (i2c) {
    if (family === 'esp32') setup.push(`Wire.begin(${sda.number}, ${scl.number});  // SDA, SCL`);
    else if (family === 'pico') {
      const bus = Math.floor(Number(sda.number) / 2) % 2 ? 'Wire1' : 'Wire';
      setup.push(`${bus}.setSDA(${sda.number});`, `${bus}.setSCL(${scl.number});`, `${bus}.begin();`);
    } else setup.push('Wire.begin();');
  }
  for (const p of pins) {
    if (p.use === 'output') setup.push(`pinMode(${p.constant}, OUTPUT);`);
    else if (p.use === 'input') setup.push(`pinMode(${p.constant}, INPUT);`);
    else if (p.use === 'button') setup.push(`pinMode(${p.constant}, INPUT_PULLUP);  // LOW while pressed`);
  }
  const led = pins.find((p) => p.part.type === 'led');
  const loop = led ? [`digitalWrite(${led.constant}, HIGH);`, 'delay(500);', `digitalWrite(${led.constant}, LOW);`, 'delay(500);'] : ['// Runs over and over.'];
  const block = (name: string, lines: string[]) => `void ${name}() {\n${lines.map((l) => `  ${l}`).join('\n')}\n}\n`;
  return [i2c ? '#include <Wire.h>\n' : '', constants ? `// Pins, from the circuit\n${constants}\n` : '', block('setup', setup), block('loop', loop)].filter(Boolean).join('\n');
}

/** For the board with a round touch screen: a picture that follows your finger. */
const roundScreenSketch = (constants: string) => `// Needs one library: GFX Library for Arduino
#include <Arduino_GFX_Library.h>
#include <Wire.h>
${constants ? `\n// Pins, from the circuit\n${constants}\n` : ''}
// The screen is part of the board, so these pins never change.
Arduino_DataBus *bus = new Arduino_ESP32QSPI(12, 38, 4, 5, 6, 7);
Arduino_CO5300 *panel = new Arduino_CO5300(bus, 39, 0, 466, 466, 6, 0, 0, 0);
// Draw on this copy, then flush() to show it all at once.
Arduino_Canvas *screen = new Arduino_Canvas(466, 466, panel);

int x = 233, y = 233;

// True while a finger is on the screen. Puts where it is in x and y.
bool touched() {
  Wire.beginTransmission(0x5A);
  Wire.write(0xD0);
  Wire.write(0x00);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(0x5A, 7) != 7) return false;
  uint8_t d[7];
  for (int i = 0; i < 7; i++) d[i] = Wire.read();
  Wire.beginTransmission(0x5A);  // Tell the touch chip we've read it.
  Wire.write(0xD0);
  Wire.write(0x00);
  Wire.write(0xAB);
  Wire.endTransmission();
  if (d[6] != 0xAB || (d[0] & 0x0F) != 6 || (d[5] & 0x7F) == 0) return false;
  // The touch layer is mounted the other way up from the screen.
  x = 465 - (d[1] << 4 | d[3] >> 4);
  y = 465 - (d[2] << 4 | (d[3] & 0x0F));
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin(15, 14);  // SDA, SCL
  pinMode(40, OUTPUT);  // Restart the touch chip.
  digitalWrite(40, LOW);
  delay(10);
  digitalWrite(40, HIGH);
  delay(50);
  if (!screen->begin()) Serial.println("The screen didn't start.");
  panel->setBrightness(200);
}

void loop() {
  bool down = touched();
  screen->fillScreen(RGB565_BLACK);
  screen->drawCircle(233, 233, 225, RGB565_DARKGREY);
  screen->fillCircle(x, y, down ? 46 : 30, down ? RGB565_ORANGE : RGB565_DODGERBLUE);
  screen->setTextColor(RGB565_WHITE);
  screen->setTextSize(4);
  screen->setCursor(137, 80);
  screen->print("Touch me");
  screen->flush();
  delay(10);
}
`;
