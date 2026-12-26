import { type Extra, gnd } from './pins.ts';
import type { Cap, Footprint, PadShape, PartDef, Pin, Side } from './types.ts';

/*
 * Bare chips and connectors, to solder straight on a PCB. Pads and pin names are from KiCad's official libraries.
 * In the circuit each is a block with its pins down both sides, which says nothing about its real size.
 */

type Leg = [label: string, extra: Extra, ...pads: PadShape[]];
const p = (x: number, y: number, w: number, h: number): PadShape => ({ x, y, w, h });
/** A row of the same pad. */
const row = (n: number, x: number, y: number, dx: number, dy: number, w: number, h: number) => Array.from({ length: n }, (_, i) => p(x + i * dx, y + i * dy, w, h));

const box = (w: number, h: number) => ({ x: -w / 2, y: -h / 2, w, h });
type Chip = Omit<PartDef, 'category' | 'size' | 'offset' | 'pins' | 'footprint' | 'chip'> & { mark: string; cols?: number; body: Footprint['body']; tall: number; left: Leg[]; right: Leg[] } & Pick<Footprint, 'pegs' | 'keep'>;

function chip({ mark, cols = 6, body, tall, left, right, pegs, keep, ...def }: Chip): PartDef {
  const pads: Footprint['pads'] = {}, pins: Pin[] = [], seen = new Map<string, number>();
  const rows = Math.max(left.length, right.length);
  for (const [side, legs] of [['left', left], ['right', right]] as [Side, Leg[]][]) legs.forEach(([label, extra, ...spots], i) => spots.forEach((pad, k) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    const id = n === 1 ? label : `${label}.${n}`, many = spots.length > 1;
    pads[id] = pad;
    // A leg with several pads is one pin in the circuit. The PCB still has to reach each pad, so the others hide behind it.
    pins.push({ kind: 'io', ...extra, id, label, side, x: side === 'left' ? 0 : cols, y: i, ...(many || extra.join ? { join: extra.join ?? label, apart: true } : {}), ...(k > 0 && { hidden: true }) });
  }));
  const size = { w: (cols + 1) * 2.54, h: rows * 2.54 };
  return {
    ...def, category: 'Chips', chip: true, color: '#26282e', size, offset: { x: -0.5, y: -0.5 }, pins,
    blocks: [{ x: size.w / 2 - 6, y: size.h / 2 - Math.min(6, size.h / 2 - 1), w: 12, h: Math.min(12, size.h - 2), tall: 1, look: 'chip', label: mark }],
    footprint: { body, tall, pads, ...(pegs && { pegs }), ...(keep && { keep }) },
  };
}

const power = (min: number, max: number): Extra => ({ kind: 'power-in', range: [min, max] });
const metal: Extra = { kind: 'passive' }, nc: Extra = { kind: 'nc' };
const listens = (max = 5.5): Extra => ({ kind: 'in', max }), speaks: Extra = { kind: 'out', volts: 'supply' };
const both: Cap[] = ['sda', 'scl'];
const START = 'It has to be high or left alone when the chip starts, or your code won’t run.';
const io = (gpio: number, analog = false, caution?: string): Extra => ({ kind: 'io', volts: 3.3, max: 3.6, gpio, caps: analog ? [...both, 'analog'] : both, ...(caution && { caution }) });

// ---------------------------------------------------------------- Espressif modules

const c3 = row(9, -8.75, -6, 0, 1.5, 1.5, 0.9), c3r = row(9, 8.75, 6, 0, -1.5, 1.5, 0.9);
const esp32c3: PartDef = chip({
  type: 'esp32-c3-wroom-02', name: 'ESP32-C3 module', mark: 'C3', board: true, look: 'can', draws: 350, cols: 6,
  summary: 'ESP32-C3-WROOM-02, to solder on your PCB', keywords: 'wifi bluetooth espressif microcontroller chip smd', needs: ['EN'],
  facts: [['Supply', '3.3 V, 500 mA'], ['EN', '10 kΩ to 3V3, 1 µF to GND'], ['USB', 'IO18 is D–, IO19 is D+'], ['BOOT', 'A button from IO9 to GND']],
  body: { x: -9, y: -13.1, w: 18, h: 20 }, tall: 3.2, keep: { x: -9, y: -13.1, w: 18, h: 6 },
  left: [['3V3', power(3, 3.6), c3[0]!], ['EN', listens(3.6), c3[1]!], ['IO4', io(4, true), c3[2]!], ['IO5', io(5), c3[3]!], ['IO6', io(6), c3[4]!], ['IO7', io(7), c3[5]!],
    ['IO8', io(8, false, 'Pin 8 must be high for uploads to work.'), c3[6]!], ['IO9', io(9, false, 'Held low at the start, it waits for an upload. That’s what a BOOT button is for.'), c3[7]!], ['GND', gnd, c3[8]!, p(0.96, 0.2, 2.9, 2.9)]],
  right: [['IO0', io(0, true), c3r[8]!], ['IO1', io(1, true), c3r[7]!], ['IO2', io(2, true, START), c3r[6]!], ['IO3', io(3, true), c3r[5]!], ['IO19', io(19, false, 'It’s D+ of the chip’s own USB, which uploads and the serial monitor use.'), c3r[4]!],
    ['IO18', io(18, false, 'It’s D– of the chip’s own USB, which uploads and the serial monitor use.'), c3r[3]!], ['IO21', io(21), c3r[2]!], ['IO20', io(20), c3r[1]!], ['IO10', io(10), c3r[0]!]],
});
const s3l = row(14, -8.75, -5.26, 0, 1.27, 1.5, 0.9), s3b = row(12, -6.985, 12.5, 1.27, 0, 0.9, 1.5), s3r = row(14, 8.75, 11.25, 0, -1.27, 1.5, 0.9);
const s = (n: number) => io(n, n >= 1 && n <= 20, n === 0 ? 'Held low at the start, it waits for an upload. That’s what a BOOT button is for.' : n === 45 || n === 46 ? 'It sets how the chip starts. Leave it unconnected unless you know what it does.' : n === 3 ? 'It’s read when the chip starts. Best left for last.' : undefined);
const psram = (n: number) => io(n, false, 'On modules with 8 MB of extra memory or more, this pin is taken.');
const esp32s3: PartDef = chip({
  type: 'esp32-s3-wroom-1', name: 'ESP32-S3 module', mark: 'S3', board: true, look: 'can', draws: 500, cols: 6,
  summary: 'ESP32-S3-WROOM-1, to solder on your PCB', keywords: 'wifi bluetooth espressif microcontroller chip smd', needs: ['EN'],
  facts: [['Supply', '3.3 V, 500 mA'], ['EN', '10 kΩ to 3V3, 1 µF to GND'], ['USB', 'IO19 is D–, IO20 is D+'], ['BOOT', 'A button from IO0 to GND']],
  body: box(18, 25.5), tall: 3.1, keep: { x: -9, y: -12.75, w: 18, h: 6 },
  left: [['GND', gnd, s3l[0]!, s3r[13]!, p(-1.5, 2.46, 3.9, 3.9)], ['3V3', power(3, 3.6), s3l[1]!], ['EN', listens(3.6), s3l[2]!], ...[4, 5, 6, 7, 15, 16, 17, 18, 8, 19, 20].map((n, i): Leg => [`IO${n}`, s(n), s3l[3 + i]!]),
    ...[3, 46, 9, 10].map((n, i): Leg => [`IO${n}`, s(n), s3b[i]!])],
  right: [['IO1', s(1), s3r[12]!], ['IO2', s(2), s3r[11]!], ['IO43', s(43), s3r[10]!], ['IO44', s(44), s3r[9]!], ...[42, 41, 40, 39, 38].map((n, i): Leg => [`IO${n}`, s(n), s3r[8 - i]!]), ...[37, 36, 35].map((n, i): Leg => [`IO${n}`, psram(n), s3r[3 - i]!]), ['IO0', s(0), s3r[0]!],
    ...[45, 48, 47, 21, 14, 13, 12, 11].map((n, i): Leg => [`IO${n}`, s(n), s3b[11 - i]!])],
});
const wl = row(14, -8.75, -5.26, 0, 1.27, 1.5, 0.9), wb = row(10, -5.715, 12.5, 1.27, 0, 0.9, 1.5), wr = row(14, 8.75, 11.25, 0, -1.27, 1.5, 0.9);
const only = (n: number): Extra => ({ kind: 'in', max: 3.6, gpio: n, caps: ['analog'] });
const e = (n: number) => io(n, [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33].includes(n), n === 12 ? 'It must be low when the chip starts, or the chip won’t run.' : n === 0 ? 'Held low at the start, it waits for an upload. That’s what a BOOT button is for.' : n === 2 ? 'It must be low or unconnected while you upload.' : undefined);
const esp32e: PartDef = chip({
  type: 'esp32-wroom-32e', name: 'ESP32 module', mark: 'ESP32', board: true, look: 'can', draws: 500, cols: 6,
  summary: 'ESP32-WROOM-32E, to solder on your PCB', keywords: 'wifi bluetooth espressif microcontroller chip smd', needs: ['EN'],
  facts: [['Supply', '3.3 V, 500 mA'], ['EN', '10 kΩ to 3V3, 1 µF to GND'], ['Uploads', 'Through a USB chip such as the CH340C'], ['BOOT', 'A button from IO0 to GND']],
  body: box(18, 25.5), tall: 3.1, keep: { x: -9, y: -12.75, w: 18, h: 6 },
  left: [['GND', gnd, wl[0]!, wb[0]!, wr[13]!, p(-1.5, 2.46, 3.7, 3.7)], ['3V3', power(3, 3.6), wl[1]!], ['EN', listens(3.6), wl[2]!], ['IO36', only(36), wl[3]!], ['IO39', only(39), wl[4]!], ['IO34', only(34), wl[5]!], ['IO35', only(35), wl[6]!],
    ...[32, 33, 25, 26, 27, 14, 12].map((n, i): Leg => [`IO${n}`, e(n), wl[7 + i]!]), ['IO13', e(13), wb[1]!]],
  right: [['IO23', e(23), wr[12]!], ['IO22', e(22), wr[11]!], ['IO1', e(1), wr[10]!], ['IO3', e(3), wr[9]!], ['IO21', e(21), wr[8]!], ...[19, 18, 5, 17, 16, 4, 0].map((n, i): Leg => [`IO${n}`, e(n), wr[6 - i]!]), ['IO2', e(2), wb[9]!], ['IO15', e(15), wb[8]!]],
});

// ---------------------------------------------------------------- Power and USB

const usbC: PartDef = chip({
  type: 'usb-c-socket', name: 'USB-C socket', mark: 'USB-C', look: 'metal', fullVolts: 5.25,
  summary: 'Power and data, 16 pins', keywords: 'connector type-c hro 31-m-12 jack port', needs: ['CC1', 'CC2'],
  facts: [['Gives', '5 V, 500 mA'], ['CC1, CC2', '5.1 kΩ to GND each'], ['Model', 'HRO TYPE-C-31-M-12']],
  body: { x: -4.47, y: -3.65, w: 8.94, h: 7.3 }, tall: 3.2, pegs: [{ x: -2.89, y: -2.6, r: 0.325 }, { x: 2.89, y: -2.6, r: 0.325 }],
  left: [['VBUS', { kind: 'power-out', volts: 5, budget: 500 }, p(-2.45, -4.045, 0.6, 1.45), p(2.45, -4.045, 0.6, 1.45)], ['CC1', metal, p(-1.25, -4.045, 0.3, 1.45)], ['CC2', metal, p(1.75, -4.045, 0.3, 1.45)], ['SBU1', nc, p(1.25, -4.045, 0.3, 1.45)]],
  right: [['D+', metal, p(-0.25, -4.045, 0.3, 1.45), p(0.75, -4.045, 0.3, 1.45)], ['D–', metal, p(0.25, -4.045, 0.3, 1.45), p(-0.75, -4.045, 0.3, 1.45)],
    ['GND', gnd, p(-3.25, -4.045, 0.6, 1.45), p(3.25, -4.045, 0.6, 1.45), ...[-4.32, 4.32].flatMap((x) => [{ ...p(x, -3.13, 1, 2.1), hole: 0.6, slot: 1.7 }, { ...p(x, 1.05, 1, 1.6), hole: 0.6, slot: 1.2 }])], ['SBU2', nc, p(-1.75, -4.045, 0.3, 1.45)]],
});
const ams1117: PartDef = chip({
  type: 'ams1117-chip', name: 'AMS1117-3.3 regulator chip', mark: '1117', cols: 5, summary: 'Turns 5 V into 3.3 V, up to 800 mA', keywords: 'ldo voltage regulator sot-223',
  facts: [['Input', '4.8–12 V'], ['Gives', '3.3 V, 800 mA'], ['Needs', '10 µF at each side']], body: box(3.7, 6.7), tall: 1.7,
  left: [['VIN', power(4.6, 12), p(-3.15, 2.3, 2, 1.5)], ['GND', gnd, p(-3.15, -2.3, 2, 1.5)]], right: [['VOUT', { kind: 'power-out', volts: 3.3, budget: 800 }, p(-3.15, 0, 2, 1.5), p(3.15, 0, 2, 3.8)]],
});
const ap2112: PartDef = chip({
  type: 'ap2112k', name: 'AP2112K-3.3 regulator', mark: '2112', cols: 5, summary: 'Turns battery power into 3.3 V, up to 600 mA', keywords: 'ldo voltage regulator sot-23-5', needs: ['EN'],
  facts: [['Input', '3.6–6 V'], ['Gives', '3.3 V, 600 mA'], ['Needs', '1 µF at each side'], ['EN', 'To VIN, to stay on']], body: box(1.6, 2.9), tall: 1.2,
  left: [['VIN', power(3.6, 6), p(-1.1375, -0.95, 1.325, 0.6)], ['GND', gnd, p(-1.1375, 0, 1.325, 0.6)], ['EN', listens(6), p(-1.1375, 0.95, 1.325, 0.6)]],
  right: [['VOUT', { kind: 'power-out', volts: 3.3, budget: 600 }, p(1.1375, -0.95, 1.325, 0.6)], ['NC', nc, p(1.1375, 0.95, 1.325, 0.6)]],
});
const so8 = row(4, -2.475, -1.905, 0, 1.27, 1.95, 0.6), so8r = row(4, 2.475, 1.905, 0, -1.27, 1.95, 0.6);
const tp4056: PartDef = chip({
  type: 'tp4056-chip', name: 'TP4056 charger chip', mark: '4056', cols: 5, summary: 'Charges one LiPo cell', keywords: 'lithium battery charging esop-8', needs: ['PROG', 'BAT', 'CE', 'TEMP'],
  facts: [['Input', '4.5–8 V'], ['PROG', '2 kΩ to GND charges at 580 mA'], ['CE', 'To VCC'], ['TEMP', 'To GND, if you don’t measure it'], ['Protection', 'None: use a cell that has its own']], body: box(3.9, 4.9), tall: 1.6,
  left: [['VCC', power(4.5, 8), so8[3]!], ['CE', listens(10), so8r[3]!], ['TEMP', metal, so8[0]!], ['PROG', metal, so8[1]!]],
  right: [['BAT', metal, so8r[0]!], ['CHRG', metal, so8r[2]!], ['STDBY', metal, so8r[1]!], ['GND', gnd, so8[2]!, p(0, 0, 2.41, 3.3)]],
});
const so16 = row(8, -2.475, -4.445, 0, 1.27, 1.95, 0.6), so16r = row(8, 2.475, 4.445, 0, -1.27, 1.95, 0.6);
const ch340: PartDef = chip({
  type: 'ch340c', name: 'CH340C USB chip', mark: 'CH340C', draws: 20, summary: 'USB to serial, for chips with no USB', keywords: 'uart serial converter soic-16', needs: ['D+', 'D–'],
  facts: [['Supply', '3.3 V or 5 V'], ['At 3.3 V', 'Join V3 to VCC'], ['At 5 V', '100 nF from V3 to GND']], body: box(3.9, 9.9), tall: 1.6,
  left: [['VCC', power(3.1, 5.3), so16r[7]!], ['V3', metal, so16[3]!], ['D+', metal, so16[4]!], ['D–', metal, so16[5]!], ['NC', nc, so16[6]!, so16[7]!], ['R232', metal, so16r[6]!], ['GND', gnd, so16[0]!]],
  right: [['TXD', speaks, so16[1]!], ['RXD', listens(), so16[2]!], ['DTR', speaks, so16r[4]!], ['RTS', speaks, so16r[5]!], ['CTS', listens(), so16r[0]!], ['DSR', listens(), so16r[1]!], ['RI', listens(), so16r[2]!], ['DCD', listens(), so16r[3]!]],
});
const jst: PartDef = chip({
  type: 'jst-battery', name: 'Battery connector', mark: 'JST', cols: 4, fullVolts: 4.2, summary: 'JST-PH socket for a LiPo cell', keywords: 'lipo socket plug ph 2.0',
  facts: [['Gives', '3.7 V, and 4.2 V when full'], ['Check first', 'Some cells have plus and minus swapped']], body: { x: -1.95, y: -1.35, w: 5.9, h: 7.6 }, tall: 4.8,
  left: [['+', { kind: 'power-out', volts: 3.7, budget: 500 }, { ...p(0, 0, 1.2, 1.75), hole: 0.75 }]], right: [['–', gnd, { ...p(2, 0, 1.2, 1.75), hole: 0.75 }]],
});

// ---------------------------------------------------------------- Sensors, light and switches

const bme: PartDef = chip({
  type: 'bme280-chip', name: 'BME280 chip', mark: 'BME280', look: 'metal', draws: 1, summary: 'Temperature, humidity and pressure', keywords: 'bosch weather lga-8 bare', i2c: { address: 0x76, altPin: 'SDO', altAddress: 0x77 }, needs: ['SDA', 'SCL', 'CSB', 'SDO'],
  facts: [['Supply', '1.8–3.6 V'], ['CSB', 'To 3V3, for I2C'], ['SDO', 'To GND: address 0x76'], ['Soldering', 'Needs paste and hot air']], body: box(2.5, 2.5), tall: 0.95,
  left: [['VDD', power(1.71, 3.6), p(-0.975, 1.025, 0.35, 0.5)], ['VDDIO', power(1.71, 3.6), p(0.325, 1.025, 0.35, 0.5)], ['GND', gnd, p(-0.975, -1.025, 0.35, 0.5), p(-0.325, 1.025, 0.35, 0.5)]],
  right: [['SDA', { kind: 'io', role: 'sda', volts: 'supply', max: 3.9 }, p(0.325, -1.025, 0.35, 0.5)], ['SCL', { kind: 'io', role: 'scl', volts: 'supply', max: 3.9 }, p(0.975, -1.025, 0.35, 0.5)], ['CSB', listens(3.9), p(-0.325, -1.025, 0.35, 0.5)], ['SDO', listens(3.9), p(0.975, 1.025, 0.35, 0.5)]],
});
const ws2812: PartDef = chip({
  type: 'ws2812b-chip', name: 'WS2812B light', mark: 'RGB', cols: 5, color: '#f4f4f5', draws: 60, summary: 'One full-colour light, chain as many as you like', keywords: 'neopixel addressable rgb led 5050', needs: ['DIN'],
  facts: [['Supply', '3.7–5.3 V, 60 mA'], ['Needs', '100 nF beside each one']], body: box(5, 5), tall: 1.6,
  left: [['VDD', power(3.7, 5.3), p(-2.45, -1.65, 1.5, 0.9)], ['DIN', listens(5.8), p(2.45, -1.65, 1.5, 0.9)]], right: [['DOUT', speaks, p(-2.45, 1.65, 1.5, 0.9)], ['GND', gnd, p(2.45, 1.65, 1.5, 0.9)]],
});
const sot = [p(-0.9375, -0.95, 1.475, 0.6), p(-0.9375, 0.95, 1.475, 0.6), p(0.9375, 0, 1.475, 0.6)] as const;
const mosfet: PartDef = chip({
  type: 'ao3400a', name: 'AO3400A transistor', mark: '3400', cols: 4, summary: 'Switches up to 30 V and 5 A from a pin', keywords: 'mosfet n-channel sot-23 switch', needs: ['G'],
  facts: [['G', 'From a pin, and 10 kΩ to GND'], ['S', 'To GND'], ['D', 'To the load’s minus side']], body: box(1.3, 2.9), tall: 1.1, left: [['G', metal, sot[0]], ['S', metal, sot[1]]], right: [['D', metal, sot[2]]],
});
const npn: PartDef = chip({
  type: 'mmbt3904', name: 'MMBT3904 transistor', mark: '3904', cols: 4, summary: 'Switches up to 200 mA from a pin', keywords: 'npn bipolar sot-23 2n3904', needs: ['B'],
  facts: [['B', 'From a pin, through 1 kΩ'], ['E', 'To GND'], ['C', 'To the load’s minus side']], body: box(1.3, 2.9), tall: 1.1, left: [['B', metal, sot[0]], ['E', metal, sot[1]]], right: [['C', metal, sot[2]]],
});
const diode: PartDef = chip({
  type: 'ss14', name: 'SS14 diode', mark: 'SS14', cols: 4, summary: 'Lets current through one way, up to 1 A', keywords: 'schottky sma protection flyback',
  facts: [['Loses', 'About 0.5 V'], ['Band', 'Marks K, the minus side']], body: box(4.6, 3), tall: 2.3, left: [['A', metal, p(2, 0, 2.5, 1.8)]], right: [['K', metal, p(-2, 0, 2.5, 1.8)]],
});

export const CHIPS: PartDef[] = [esp32c3, esp32s3, esp32e, usbC, ams1117, ap2112, tp4056, ch340, jst, bme, ws2812, mosfet, npn, diode];

/** The small flat versions of everyday parts, for the package choice in their details. */
const two = (x: number, w: number, h: number, body: Footprint['body'], tall: number, a = '1', b = '2'): Footprint => ({ body, tall, pads: { [a]: p(-x, 0, w, h), [b]: p(x, 0, w, h) } });
export const FLAT = {
  resistor: two(0.9125, 1.025, 1.4, box(2, 1.25), 0.5),
  capacitor: two(0.95, 1, 1.45, box(2, 1.25), 1.25),
  led: two(0.9375, 0.975, 1.4, box(2, 1.2), 0.8, 'K', 'A'),
  button: { body: box(5.2, 5.2), tall: 1.5, pads: { A: p(-3.15, -1.9, 1.7, 1), 'A.2': p(3.15, -1.9, 1.7, 1), B: p(-3.15, 1.9, 1.7, 1), 'B.2': p(3.15, 1.9, 1.7, 1) } } satisfies Footprint,
};
