import { type Extra, gnd, line, type Row } from './pins.ts';
import type { Block, Cap, PartDef, Pin } from './types.ts';

/**
 * Small boards. Layouts and sizes are from the makers' own pinout drawings (Seeed Studio, Waveshare and Nologo),
 * always seen from the side with the chip and with the USB socket at the top.
 */

const v5: Row = ['5V', { kind: 'power-io', volts: 5, range: [4.5, 5.5], budget: 500 }];
const v3: Row = ['3V3', { kind: 'power-out', volts: 3.3, budget: 500 }];
const g: Row = ['GND', gnd];
const io = (gpio: number, extra: Extra = {}): Extra => ({ kind: 'io', volts: 3.3, max: 3.6, caps: ['sda', 'scl'], gpio, ...extra });
const both: Cap[] = ['sda', 'scl', 'analog'];

/** What to know about some pins before using them, by chip. */
const CAUTION: Record<'c3' | 's3' | 'c6', Record<number, string>> = {
  c3: {
    2: 'Pin 2 must be high when the ESP32-C3 starts. If this part pulls it low, the board may not start.',
    8: 'Pin 8 must be high for uploads to work. If this part pulls it low, unplug it while you upload.',
    9: 'Pin 9 is the BOOT button, and must be high when the ESP32-C3 starts. Held low, the board waits for an upload instead of running.',
    18: 'Pin 18 is part of the USB connection. Using it stops uploads and the serial monitor.',
    19: 'Pin 19 is part of the USB connection. Using it stops uploads and the serial monitor.',
  },
  s3: {}, c6: {},
};
const ANALOG = { c3: (n: number) => n <= 4, s3: (n: number) => n >= 1 && n <= 20, c6: (n: number) => n <= 6 };
type EspChip = keyof typeof ANALOG;
const esp = (chip: EspChip, n: number, label = String(n)): Row => [label, io(n, { ...(ANALOG[chip](n) && { caps: both }), ...(CAUTION[chip][n] && { caution: CAUTION[chip][n] }) })];

const usb = (w: number): Block => ({ x: w / 2 - 4.3, y: -1.3, w: 8.6, h: 7.3, tall: 3.2, look: 'metal' });

// ---------------------------------------------------------------- Seeed Studio XIAO

function xiao(chip: EspChip, type: string, name: string, summary: string, wire: string, gpios: number[]): PartDef {
  const d = (i: number) => esp(chip, gpios[i]!, `D${i}`), w = 17.8;
  return {
    type, name, summary, category: 'Boards', board: true, draws: 340, keywords: 'seeed studio seeeduino tiny mini wifi bluetooth espressif microcontroller mcu',
    size: { w, h: 21, tall: 4.5 }, offset: { x: -0.504, y: -1.134 }, color: '#1d1e22',
    facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 5 V on the 5V pin'], ['I2C by default', wire], ['In code', 'D4 or its number both work']],
    blocks: [usb(w), { x: 4.9, y: 7.2, w: 8, h: 9.6, tall: 2, look: 'metal', label: chip.toUpperCase() }, { x: 4, y: 18, w: 2.6, h: 2, tall: 1.2, look: 'button' }, { x: 11.2, y: 18, w: 2.6, h: 2, tall: 1.2, look: 'button' }],
    pins: [...line(0, 0, 'down', 'left', [0, 1, 2, 3, 4, 5, 6].map(d)), ...line(6, 0, 'down', 'right', [v5, g, v3, d(10), d(9), d(8), d(7)])],
  };
}

// ---------------------------------------------------------------- Waveshare Zero

const ZERO = { size: { w: 18, h: 23.5, tall: 4.5 }, offset: { x: -0.543, y: -0.626 }, color: '#1f55a5' };
function zero(chip: EspChip, type: string, name: string, summary: string, wire: string, left: number[], right: Row[]): PartDef {
  return {
    ...ZERO, type, name, summary, category: 'Boards', board: true, draws: 340, keywords: 'waveshare tiny mini wifi bluetooth espressif microcontroller mcu',
    facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 5 V on the 5V pin'], ['I2C', wire]],
    blocks: [
      usb(18), { x: 4.2, y: 7.3, w: 2.4, h: 3.2, tall: 1.5, look: 'button' }, { x: 11.4, y: 7.3, w: 2.4, h: 3.2, tall: 1.5, look: 'button' }, { x: 8, y: 7.6, w: 2, h: 2, tall: 0.8, look: 'light' },
      { x: 6, y: 11.2, w: 6, h: 6, tall: 0.9, look: 'chip', label: chip.toUpperCase() }, { x: 5.8, y: 20.8, w: 6.4, h: 1.8, tall: 1.2, look: 'antenna' },
    ],
    pins: [...line(0, 0, 'down', 'left', [v5, g, v3, ...left.map((n) => esp(chip, n))]), ...line(6, 0, 'down', 'right', right)],
  };
}

const gp = (n: number, bare?: boolean): Row => [String(n), io(n, { caps: [...(n >= 26 ? ['analog' as const] : []), n % 2 ? 'scl' : 'sda'], ...(bare && { bare }) }), `GP${n}`];
const rp2040Zero: PartDef = {
  ...ZERO, type: 'waveshare-rp2040-zero', name: 'RP2040-Zero', category: 'Boards', board: true, draws: 90,
  summary: 'Waveshare, with the Pico’s chip', keywords: 'tiny mini pico raspberry pi microcontroller mcu',
  facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 5 V on the 5V pin'], ['I2C', 'Even pins SDA, odd pins SCL'], ['Bottom edge', '9–13 are pads, for soldered wires']],
  blocks: [usb(18), { x: 7, y: 7.6, w: 4, h: 4, tall: 0.9, look: 'chip', label: 'RP' }, { x: 4.4, y: 12.4, w: 2.6, h: 3.2, tall: 1.5, look: 'button' }, { x: 11, y: 12.4, w: 2.6, h: 3.2, tall: 1.5, look: 'button' }, { x: 8, y: 13, w: 2, h: 2, tall: 0.8, look: 'light' }],
  pins: [
    ...line(0, 0, 'down', 'left', [v5, g, v3, gp(29), gp(28), gp(27), gp(26), gp(15), gp(14)]),
    ...line(6, 0, 'down', 'right', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => gp(n))),
    ...line(1, 8, 'right', 'bottom', [13, 12, 11, 10, 9].map((n) => gp(n, true))),
  ],
};

// ---------------------------------------------------------------- Others

const superMini: PartDef = {
  type: 'esp32c3-supermini', name: 'ESP32-C3 SuperMini', category: 'Boards', board: true, draws: 340,
  summary: 'Tiny and cheap, many makers', keywords: 'super mini tiny nologo espressif microcontroller mcu',
  size: { w: 18, h: 22.5, tall: 4.5 }, offset: { x: -0.543, y: -0.6 }, color: '#1d1e22',
  facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 5 V on the 5V pin'], ['I2C by default', '8 (SDA), 9 (SCL)'], ['Check', 'Many makers sell it, and some differ']],
  blocks: [
    usb(18), { x: 4.2, y: 7.3, w: 3.8, h: 2.8, tall: 1.5, look: 'button' }, { x: 10, y: 7.3, w: 3.8, h: 2.8, tall: 1.5, look: 'button' },
    { x: 6.2, y: 11.6, w: 5.6, h: 5.6, tall: 0.9, look: 'chip', label: 'C3' }, { x: 5.8, y: 19.8, w: 6.4, h: 2, tall: 1.2, look: 'antenna' },
  ],
  pins: [
    ...line(0, 0, 'down', 'left', [5, 6, 7, 8, 9, 10, 20, 21].map((n) => esp('c3', n))),
    ...line(6, 0, 'down', 'right', [v5, g, v3, ...[4, 3, 2, 1, 0].map((n) => esp('c3', n))]),
  ],
};

const avr = (gpio: number, extra: Extra = {}): Extra => ({ kind: 'io', volts: 5, max: 5.5, gpio, ...extra });
const avrSerial = (gpio: number) => avr(gpio, { caution: 'Pins 0 and 1 are also the USB serial port. Using them here can block uploads.' });
const nanoSeen = new Map<string, number>();
const nano: PartDef = {
  type: 'arduino-nano', name: 'Arduino Nano', category: 'Boards', board: true, draws: 40,
  summary: 'The Uno’s chip on a breadboard-size board', keywords: 'atmega328 microcontroller mcu mini',
  size: { w: 18, h: 45, tall: 5 }, offset: { x: -0.543, y: -1.858 }, color: '#0f7f8c',
  facts: [['Logic', '5 V'], ['Powered by', 'USB, or 7–12 V on VIN'], ['I2C', 'A4 (SDA), A5 (SCL)'], ['Only measure', 'A6 and A7']],
  blocks: [{ x: 5, y: -1.5, w: 8, h: 8.5, tall: 3.9, look: 'metal' }, { x: 7, y: 13, w: 4, h: 3, tall: 1.5, look: 'button' }, { x: 5.5, y: 21, w: 7, h: 7, tall: 1.2, look: 'chip', label: '328P' }],
  pins: [
    ...line(0, 0, 'down', 'left', [
      ['D13', avr(13), '13'], ['3V3', { kind: 'power-out', volts: 3.3, budget: 50 }], ['REF', { kind: 'passive' }, 'AREF'],
      ...[0, 1, 2, 3, 4, 5].map((n): Row => [`A${n}`, avr(14 + n, { caps: n === 4 ? ['analog', 'sda'] : n === 5 ? ['analog', 'scl'] : ['analog'] })]),
      ...[6, 7].map((n): Row => [`A${n}`, { kind: 'in', max: 5.5, caps: ['analog'], gpio: 14 + n }]),
      ['5V', { kind: 'power-io', volts: 5, range: [4.75, 5.25], budget: 500 }], ['RST', { kind: 'in', max: 5.5 }], g, ['VIN', { kind: 'power-in', range: [7, 12] }],
    ], nanoSeen),
    ...line(6, 0, 'down', 'right', [
      ...[12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n): Row => [`D${n}`, avr(n), String(n)]),
      g, ['RST', { kind: 'in', max: 5.5 }], ['RX', avrSerial(0), '0'], ['TX', avrSerial(1), '1'],
    ], nanoSeen),
  ],
};

/**
 * Waveshare's round screen, from its own drawing, schematic and example code. Seen from the front, so the socket behind it
 * runs the other way round from the labels on the back. Distances are from the middle of the glass.
 */
const across = (mm: number) => (mm + 8.89) / 2.54, down = (mm: number) => (mm - 18.68) / 2.54;
const s3 = (n: number, label: string, extra: Extra = {}): Row => [label, io(n, { bare: true, ...(n <= 20 && { caps: both }), ...extra })];
const amoled175: PartDef = {
  type: 'waveshare-s3-amoled-175', round: true, name: 'Round AMOLED 1.75', category: 'Boards', board: true, draws: 500,
  summary: 'Waveshare ESP32-S3 with a touch screen', keywords: 'esp32-s3-touch-amoled-1.75 circle circular watch display lcd oled co5300 cst9217 qmi8658 pcf85063 imu accelerometer rtc clock espressif microcontroller mcu wifi bluetooth',
  size: { w: 48.96, h: 48.96, tall: 10.4 }, offset: { x: across(-24.48), y: down(-24.48) }, color: '#1f55a5',
  screen: { pixels: 466, mm: 43.76 },
  onboard: [{ kind: 'amoled', a: 12, b: 38, address: 4 }, { kind: 'touch', a: 15, b: 14, address: 0x5a }, { kind: 'qmi8658', a: 15, b: 14, address: 0x6b }, { kind: 'pcf85063', a: 15, b: 14, address: 0x51 }],
  facts: [
    ['Logic', '3.3 V'], ['Powered by', 'USB, a 3.7 V battery, or 5 V on VBUS'], ['Screen', '466 × 466, CO5300'], ['Screen pins', 'CS 12, SCK 38, D0–D3 4–7, RST 39'],
    ['I2C', '15 (SDA), 14 (SCL)'], ['Touch', 'CST9217, INT 11, RST 40'], ['Motion', 'QMI8658, 0x6B'], ['Clock', 'PCF85063, 0x51'], ['BOOT button', 'Pin 0'], ['Pins', 'A socket on the back'],
  ],
  pins: [
    ...line(0, 0, 'right', 'bottom', [
      ['VBUS', { ...v5[1], bare: true }], ['GND', { ...gnd, bare: true }], ['3V3', { ...v3[1], bare: true }], s3(43, 'TXD'), s3(44, 'RXD'), s3(16, '16'), s3(17, '17'), s3(18, '18'),
    ]),
    ...([[14, 'SCL', 1.91, 'scl'], [15, 'SDA', 4.16, 'sda']] as const).map(([n, label, mm, cap]): Pin => ({
      ...io(n, { bare: true, caps: [cap], caution: 'The board’s own touch, motion and clock chips share this pin, so use it only for I2C.' }), kind: 'io', id: label, label, x: across(mm), y: down(21), side: 'bottom',
    })),
  ],
};

export const MINIS: PartDef[] = [
  xiao('c3', 'xiao-esp32c3', 'XIAO ESP32-C3', 'Seeed Studio, tiny', 'D4 (SDA), D5 (SCL)', [2, 3, 4, 5, 6, 7, 21, 20, 8, 9, 10]),
  xiao('s3', 'xiao-esp32s3', 'XIAO ESP32-S3', 'Seeed Studio, tiny and faster', 'D4 (SDA), D5 (SCL)', [1, 2, 3, 4, 5, 6, 43, 44, 7, 8, 9]),
  xiao('c6', 'xiao-esp32c6', 'XIAO ESP32-C6', 'Seeed Studio, with Wi-Fi 6', 'D4 (SDA), D5 (SCL)', [0, 1, 2, 21, 22, 23, 16, 17, 19, 20, 18]),
  superMini,
  zero('c3', 'waveshare-c3-zero', 'ESP32-C3-Zero', 'Waveshare, tiny', '8 (SDA), 9 (SCL)', [0, 1, 2, 3, 4, 5], [esp('c3', 21, 'TX'), esp('c3', 20, 'RX'), ...[19, 18, 10, 9, 8, 7, 6].map((n) => esp('c3', n))]),
  zero('s3', 'waveshare-s3-zero', 'ESP32-S3-Zero', 'Waveshare, tiny and faster', 'Any two pins, named in the code', [1, 2, 3, 4, 5, 6], [esp('s3', 43, 'TX'), esp('s3', 44, 'RX'), ...[13, 12, 11, 10, 9, 8, 7].map((n) => esp('s3', n))]),
  zero('c6', 'waveshare-c6-zero', 'ESP32-C6-Zero', 'Waveshare, with Wi-Fi 6', '14 (SDA), 15 (SCL)', [0, 1, 2, 3, 4, 5], [esp('c6', 16, 'TX'), esp('c6', 17, 'RX'), ...[14, 15, 18, 19, 20, 21, 22].map((n) => esp('c6', n))]),
  rp2040Zero, amoled175, nano,
];
