import { MINIS } from './minis.ts';
import { MODULES } from './modules.ts';
import { CHIPS, FLAT } from './chips.ts';
import { defineOwn, isOwn } from './own.ts';
import { type Extra, gnd, line, nc, type Row } from './pins.ts';
import type { Cap, PartDef, Pin } from './types.ts';

// ---------------------------------------------------------------- ESP32

const choices = (list: [string, string][]) => list.map(([value, label]) => ({ value, label }));
const espIo = (extra: Extra = {}): Extra => ({ kind: 'io', volts: 3.3, max: 3.6, caps: ['sda', 'scl'], ...extra });
const espAdc2 = (caution?: string): Extra => espIo({ caps: ['sda', 'scl', 'analog'], caution });
const espIn: Extra = { kind: 'in', max: 3.6, caps: ['analog'] };
const flash: Extra = { kind: 'reserved', max: 3.6 };
const espSeen = new Map<string, number>();

const esp32: PartDef = {
  type: 'esp32-devkit', name: 'ESP32 DevKitC', category: 'Boards', board: true, draws: 240,
  summary: 'Wi-Fi and Bluetooth microcontroller board', keywords: 'wroom espressif microcontroller mcu',
  size: { w: 27.9, h: 54.4, tall: 13 }, offset: { x: -0.49, y: -2.7 },
  facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 5 V on the 5V pin'], ['I2C by default', '21 (SDA), 22 (SCL)']],
  pins: [
    ...line(0, 0, 'down', 'left', [
      ['3V3', { kind: 'power-out', volts: 3.3, budget: 500 }],
      ['EN', { kind: 'in', max: 3.6 }],
      ['VP', espIn, '36'], ['VN', espIn, '39'], ['34', espIn], ['35', espIn],
      ['32', espIo({ caps: ['sda', 'scl', 'analog'] })], ['33', espIo({ caps: ['sda', 'scl', 'analog'] })],
      ['25', espAdc2()], ['26', espAdc2()], ['27', espAdc2()], ['14', espAdc2()],
      ['12', espAdc2('Pin 12 must be low when the ESP32 starts. If this part pulls it high, the board won’t boot.')],
      ['GND', gnd], ['13', espAdc2()],
      ['D2', flash], ['D3', flash], ['CMD', flash],
      ['5V', { kind: 'power-io', volts: 5, range: [4.5, 5.5], budget: 500 }],
    ], espSeen),
    ...line(10, 0, 'down', 'right', [
      ['GND', gnd], ['23', espIo()], ['22', espIo()],
      ['TX', espIo({ caution: 'TX is also the USB serial port. Using it here can block uploads and logs.' })],
      ['RX', espIo({ caution: 'RX is also the USB serial port. Using it here can block uploads and logs.' })],
      ['21', espIo()], ['GND', gnd], ['19', espIo()], ['18', espIo()], ['5', espIo()], ['17', espIo()], ['16', espIo()],
      ['4', espAdc2()],
      ['0', espAdc2('Pin 0 must be high when the ESP32 starts. Held low, the board waits for an upload instead of running.')],
      ['2', espAdc2('Pin 2 must be low or unconnected when you upload code.')],
      ['15', espAdc2()],
      ['D1', flash], ['D0', flash], ['CLK', flash],
    ], espSeen),
  ],
};

// ---------------------------------------------------------------- Raspberry Pi Pico

const picoIo = (n: number): Row => {
  const caps: Cap[] = n >= 26 ? ['analog'] : [];
  if (n !== 22 && n !== 28) caps.push(n % 2 ? 'scl' : 'sda');
  return [`GP${n}`, { kind: 'io', volts: 3.3, max: 3.6, caps }];
};
const picoSeen = new Map<string, number>();

const pico: PartDef = {
  type: 'pico', name: 'Raspberry Pi Pico', category: 'Boards', board: true, draws: 90,
  summary: 'Small RP2040 microcontroller board', keywords: 'rp2040 rpi microcontroller mcu',
  size: { w: 21, h: 51, tall: 4 }, offset: { x: -0.63, y: -0.54 },
  facts: [['Logic', '3.3 V'], ['Powered by', 'USB, or 1.8–5.5 V on VSYS'], ['I2C', 'Even pins SDA, odd pins SCL']],
  pins: [
    ...line(0, 0, 'down', 'left', [
      picoIo(0), picoIo(1), ['GND', gnd], picoIo(2), picoIo(3), picoIo(4), picoIo(5), ['GND', gnd],
      picoIo(6), picoIo(7), picoIo(8), picoIo(9), ['GND', gnd], picoIo(10), picoIo(11), picoIo(12), picoIo(13),
      ['GND', gnd], picoIo(14), picoIo(15),
    ], picoSeen),
    ...line(7, 0, 'down', 'right', [
      ['VBUS', { kind: 'power-out', volts: 5, budget: 500 }],
      ['VSYS', { kind: 'power-io', volts: 4.7, range: [1.8, 5.5], budget: 500 }],
      ['GND', gnd], ['3V3_EN', { kind: 'in', max: 5.5 }],
      ['3V3', { kind: 'power-out', volts: 3.3, budget: 300 }],
      ['VREF', { kind: 'passive' }],
      picoIo(28), ['AGND', gnd], picoIo(27), picoIo(26), ['RUN', { kind: 'in', max: 3.6 }], picoIo(22),
      ['GND', gnd], picoIo(21), picoIo(20), picoIo(19), picoIo(18), ['GND', gnd], picoIo(17), picoIo(16),
    ], picoSeen),
  ],
};

const picoW: PartDef = { ...pico, type: 'pico-w', name: 'Pico W', draws: 300, summary: 'Raspberry Pi, with Wi-Fi', keywords: `${pico.keywords} wifi wireless` };

// ---------------------------------------------------------------- Arduino Uno

const unoIo = (extra: Extra = {}): Extra => ({ kind: 'io', volts: 5, max: 5.5, ...extra });
const unoSerial = unoIo({ caution: 'Pins 0 and 1 are also the USB serial port. Using them here can block uploads.' });
const unoSeen = new Map<string, number>();

const uno: PartDef = {
  type: 'arduino-uno', name: 'Arduino Uno R3', category: 'Boards', board: true, draws: 50,
  summary: 'The classic 5 V starter board', keywords: 'atmega328 microcontroller mcu',
  size: { w: 68.6, h: 53.4, tall: 15 }, offset: { x: 0, y: -1 },
  facts: [['Logic', '5 V'], ['Powered by', 'USB, or 7–12 V on VIN'], ['I2C', 'A4 (SDA), A5 (SCL)']],
  pins: [
    ...line(7.4, 0, 'right', 'top', [
      ['SCL', unoIo({ caps: ['scl'], join: 'scl' })], ['SDA', unoIo({ caps: ['sda'], join: 'sda' })],
      ['AREF', { kind: 'passive' }], ['GND', gnd],
      ['13', unoIo()], ['12', unoIo()], ['11', unoIo()], ['10', unoIo()], ['9', unoIo()], ['8', unoIo()],
    ], unoSeen),
    ...line(18, 0, 'right', 'top', [
      ['7', unoIo()], ['6', unoIo()], ['5', unoIo()], ['4', unoIo()], ['3', unoIo()], ['2', unoIo()], ['1', unoSerial], ['0', unoSerial],
    ], unoSeen),
    ...line(11, 19, 'right', 'bottom', [
      ['–', nc, 'NC'], ['IOREF', { kind: 'power-out', volts: 5, budget: 500, join: '5v' }], ['RST', { kind: 'in', max: 5.5 }],
      ['3V3', { kind: 'power-out', volts: 3.3, budget: 50 }],
      ['5V', { kind: 'power-io', volts: 5, range: [4.75, 5.25], budget: 500, join: '5v' }],
      ['GND', gnd], ['GND', gnd],
      ['VIN', { kind: 'power-in', range: [7, 12] }],
    ], unoSeen),
    ...line(20, 19, 'right', 'bottom', [
      ['A0', unoIo({ caps: ['analog'] })], ['A1', unoIo({ caps: ['analog'] })], ['A2', unoIo({ caps: ['analog'] })], ['A3', unoIo({ caps: ['analog'] })],
      ['A4', unoIo({ caps: ['analog', 'sda'], join: 'sda' })], ['A5', unoIo({ caps: ['analog', 'scl'], join: 'scl' })],
    ], unoSeen),
  ],
};

// ---------------------------------------------------------------- Breadboards

/**
 * Two rows of five-hole strips either side of a groove, and a pair of supply rails along each edge. Hole a1 is the
 * origin. Holes with the same \`join\` share a metal strip inside.
 */
function breadboard(type: string, name: string, summary: string, columns: number, railStart: number, size: PartDef['size']): PartDef {
  const pins: Pin[] = [];
  for (let c = 0; c < columns; c++) [...'abcdefghij'].forEach((row, r) => {
    const upper = r < 5;
    pins.push({ id: `${row}${c + 1}`, label: `${row}${c + 1}`, x: c, y: upper ? r : r + 2, side: upper ? 'top' : 'bottom', kind: 'passive', join: `${c + 1}${upper ? 'a–e' : 'f–j'}` });
  });
  const rails = [['+', 't', -4, 'top'], ['–', 't', -3, 'bottom'], ['+', 'b', 14, 'top'], ['–', 'b', 15, 'bottom']] as const;
  for (const [label, edge, y, side] of rails) for (let i = 0; i < Math.floor(columns / 6) * 5; i++) {
    pins.push({ id: `${label}${edge}${i + 1}`, label, x: railStart + i + Math.floor(i / 5), y, side, kind: 'passive', join: `${label}${edge}` });
  }
  return {
    type, name, summary, category: 'Breadboards', keywords: 'protoboard solderless prototype holes', size, pins,
    offset: { x: (columns - 1 - size.w / 2.54) / 2, y: 5.5 - size.h / 2.54 / 2 },
    facts: [['Strips', 'Five holes, a–e and f–j'], ['Rails', 'Joined along the whole edge'], ['Check', 'On some, the rails are split halfway']],
  };
}
const half = breadboard('breadboard-half', 'Breadboard', 'Half size, 400 holes', 30, 0, { w: 82.5, h: 54.5, tall: 8.5 });
const full = breadboard('breadboard-full', 'Large breadboard', 'Full size, 830 holes', 63, 2, { w: 165.1, h: 54.5, tall: 8.5 });

// ---------------------------------------------------------------- Sensors

const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;

const bme280: PartDef = {
  type: 'bme280', name: 'BME280', category: 'Sensors', draws: 1,
  summary: 'Temperature, humidity and pressure', keywords: 'weather climate gy-bme280 i2c barometer',
  size: { w: 15.4, h: 10.5, tall: 3 }, offset: { x: -0.53, y: -3.4 },
  needs: ['SCL', 'SDA'], i2c: { address: 0x76, altPin: 'SDO', altAddress: 0x77 },
  facts: [['Supply', '1.8–3.6 V'], ['Talks', 'I2C'], ['Address', `${hex(0x76)}, or ${hex(0x77)} with SDO to VCC`]],
  pins: line(0, 0, 'right', 'bottom', [
    ['VCC', { kind: 'power-in', range: [1.8, 3.6] }], ['GND', gnd],
    ['SCL', { kind: 'io', role: 'scl', volts: 'supply', max: 3.6 }], ['SDA', { kind: 'io', role: 'sda', volts: 'supply', max: 3.6 }],
    ['CSB', { kind: 'passive' }], ['SDO', { kind: 'passive' }],
  ]),
};

const mpu6050: PartDef = {
  type: 'mpu6050', name: 'MPU-6050', category: 'Sensors', draws: 4,
  summary: 'Motion: 3-axis accelerometer and gyro', keywords: 'imu gy-521 tilt movement i2c',
  size: { w: 21, h: 16, tall: 3 }, offset: { x: -0.63, y: -5.6 },
  needs: ['SCL', 'SDA'], i2c: { address: 0x68, altPin: 'AD0', altAddress: 0x69 },
  facts: [['Supply', '3.3–5 V'], ['Talks', 'I2C at 3.3 V'], ['Address', `${hex(0x68)}, or ${hex(0x69)} with AD0 high`]],
  pins: line(0, 0, 'right', 'bottom', [
    ['VCC', { kind: 'power-in', range: [3.3, 5.5] }], ['GND', gnd],
    ['SCL', { kind: 'io', role: 'scl', volts: 3.3, max: 3.6 }], ['SDA', { kind: 'io', role: 'sda', volts: 3.3, max: 3.6 }],
    ['XDA', { kind: 'passive' }], ['XCL', { kind: 'passive' }], ['AD0', { kind: 'passive' }], ['INT', { kind: 'out', volts: 3.3 }],
  ]),
};

const dht22: PartDef = {
  type: 'dht22', name: 'DHT22', category: 'Sensors', draws: 3,
  summary: 'Temperature and humidity, one data wire', keywords: 'am2302 weather climate',
  size: { w: 15.1, h: 25.1, tall: 8 }, offset: { x: -1.47, y: -10.6 }, needs: ['DATA'],
  facts: [['Supply', '3.3–5.5 V'], ['Talks', 'One wire, needs a 10 kΩ pull-up'], ['Reads', 'Every 2 seconds']],
  pins: line(0, 0, 'right', 'bottom', [
    ['VCC', { kind: 'power-in', range: [3.3, 5.5] }], ['DATA', { kind: 'out', volts: 'supply', bidirectional: true }], ['NC', nc], ['GND', gnd],
  ]),
};

const hcsr04: PartDef = {
  type: 'hc-sr04', name: 'HC-SR04', category: 'Sensors', draws: 15,
  summary: 'Ultrasonic distance, 2–400 cm', keywords: 'range sonar proximity',
  size: { w: 45, h: 20, tall: 15 }, offset: { x: -7.36, y: -7 }, needs: ['TRIG', 'ECHO'],
  facts: [['Supply', '5 V'], ['Signals', 'ECHO answers at 5 V']],
  pins: line(0, 0, 'right', 'bottom', [
    ['VCC', { kind: 'power-in', range: [4.5, 5.5] }], ['TRIG', { kind: 'in', max: 5.5 }], ['ECHO', { kind: 'out', volts: 'supply' }], ['GND', gnd],
  ]),
  options: [{ id: 'package', label: 'On a PCB', initial: 'through', choices: [{ value: 'through', label: 'On the board' }, { value: 'wires', label: 'On wires, somewhere else' }] }],
};

const pir: PartDef = {
  type: 'pir', name: 'PIR motion sensor', category: 'Sensors', draws: 1,
  summary: 'Notices people moving', keywords: 'hc-sr501 infrared presence',
  size: { w: 32, h: 24, tall: 25 }, offset: { x: -5.3, y: -8.6 }, needs: ['OUT'],
  facts: [['Supply', '4.5–20 V'], ['Signals', '3.3 V when it sees movement']],
  pins: line(0, 0, 'right', 'bottom', [
    ['VCC', { kind: 'power-in', range: [4.5, 20] }], ['OUT', { kind: 'out', volts: 3.3 }], ['GND', gnd],
  ]),
};

const soil: PartDef = {
  type: 'soil', name: 'Soil moisture sensor', category: 'Sensors', draws: 5,
  summary: 'Capacitive probe with an analog output', keywords: 'plant water garden',
  size: { w: 23, h: 98, tall: 4 }, offset: { x: -3.53, y: -0.8 }, needs: ['AOUT'],
  facts: [['Supply', '3.3–5.5 V'], ['Signals', 'Analog, up to 3 V']],
  pins: line(0, 0, 'right', 'top', [
    ['GND', gnd], ['VCC', { kind: 'power-in', range: [3.3, 5.5] }], ['AOUT', { kind: 'out', volts: 3, role: 'analog' }],
  ]),
};

// ---------------------------------------------------------------- Outputs

const oled: PartDef = {
  type: 'oled', name: 'OLED screen', category: 'Outputs', draws: 20,
  summary: '0.96-inch, 128 × 64 pixels', keywords: 'ssd1306 display i2c',
  size: { w: 27.3, h: 27.8, tall: 4 }, offset: { x: -3.87, y: -0.6 },
  needs: ['SCL', 'SDA'], i2c: { address: 0x3c },
  facts: [['Supply', '3.3–5 V'], ['Talks', 'I2C'], ['Address', hex(0x3c)]],
  pins: line(0, 0, 'right', 'top', [
    ['GND', gnd], ['VCC', { kind: 'power-in', range: [3, 5.5] }],
    ['SCL', { kind: 'io', role: 'scl', volts: 'supply', max: 5.5 }], ['SDA', { kind: 'io', role: 'sda', volts: 'supply', max: 5.5 }],
  ]),
};

const led: PartDef = {
  type: 'led', name: 'LED', category: 'Outputs',
  summary: '5 mm light, always with a resistor', keywords: 'light diode',
  size: { w: 5.8, h: 8.6, tall: 8.6 }, offset: { x: -0.64, y: -4 },
  options: [{ id: 'color', label: 'Colour', initial: 'red', choices: ['red', 'yellow', 'green', 'blue', 'white'].map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })) }, { id: 'package', label: 'On a PCB', initial: 'through', choices: choices([['through', 'With legs'], ['flat', 'Flat, 0805']]) }], footprints: { flat: FLAT.led },
  facts: [['Current', '20 mA at most'], ['Longer leg', 'Plus (+)']],
  pins: line(0, 0, 'right', 'bottom', [['–', { kind: 'passive' }, 'K'], ['+', { kind: 'passive' }, 'A']]),
};

const servo: PartDef = {
  type: 'servo', name: 'Micro servo', category: 'Outputs', draws: 650,
  summary: 'Turns to an angle, 0–180°', keywords: 'sg90 motor',
  size: { w: 23, h: 12.2, tall: 29 }, offset: { x: 1, y: -1.4 }, needs: ['SIG'],
  facts: [['Supply', '4.8–6 V'], ['Current', 'Up to 650 mA when it’s stuck'], ['Signals', '3.3 V or 5 V']],
  pins: line(0, 0, 'down', 'left', [
    ['GND', gnd], ['VCC', { kind: 'power-in', range: [4.5, 6] }], ['SIG', { kind: 'in', max: 6 }],
  ]),
};

// ---------------------------------------------------------------- Basics


const resistor: PartDef = {
  type: 'resistor', name: 'Resistor', category: 'Basics',
  summary: 'Limits current, or pulls a wire high or low', keywords: 'ohm pull-up',
  size: { w: 6.3, h: 2.4, tall: 2.4 }, offset: { x: 0.76, y: -0.47 },
  options: [{ id: 'ohms', label: 'Value', initial: '220', choices: choices([['100', '100 Ω'], ['220', '220 Ω'], ['330', '330 Ω'], ['470', '470 Ω'], ['1000', '1 kΩ'], ['2000', '2 kΩ'], ['4700', '4.7 kΩ'], ['10000', '10 kΩ'], ['100000', '100 kΩ']]) }, { id: 'package', label: 'On a PCB', initial: 'through', choices: choices([['through', 'With legs'], ['flat', 'Flat, 0805']]) }], footprints: { flat: FLAT.resistor },
  pins: [
    { id: '1', label: '1', x: 0, y: 0, side: 'left', kind: 'passive' },
    { id: '2', label: '2', x: 4, y: 0, side: 'right', kind: 'passive' },
  ],
};

const capacitor: PartDef = {
  type: 'capacitor', name: 'Capacitor', category: 'Basics',
  summary: 'Smooths out a supply', keywords: 'ceramic electrolytic decoupling',
  size: { w: 5, h: 5.5, tall: 7 }, offset: { x: -0.48, y: -2.6 },
  options: [{ id: 'farads', label: 'Value', initial: '100n', choices: choices([['100n', '100 nF'], ['1u', '1 µF'], ['10u', '10 µF']]) }, { id: 'package', label: 'On a PCB', initial: 'through', choices: choices([['through', 'With legs'], ['flat', 'Flat, 0805']]) }], footprints: { flat: FLAT.capacitor },
  pins: line(0, 0, 'right', 'bottom', [['1', { kind: 'passive' }], ['2', { kind: 'passive' }]]),
};

const button: PartDef = {
  type: 'button', name: 'Push button', category: 'Basics',
  summary: 'Joins its two sides while pressed', keywords: 'switch tactile',
  size: { w: 6, h: 6, tall: 5 }, offset: { x: 0.098, y: -0.295 },
  options: [{ id: 'package', label: 'On a PCB', initial: 'through', choices: choices([['through', 'With legs'], ['flat', 'Flat, TL3342']]) }], footprints: { flat: FLAT.button },
  facts: [['Wire it', 'From a pin to GND'], ['In code', 'Turn on the pin’s pull-up']],
  pins: [
    { id: 'A', label: 'A', x: 0, y: 0, side: 'left', kind: 'passive', join: 'a' },
    { id: 'A.2', label: 'A', x: 2.559, y: 0, side: 'right', kind: 'passive', join: 'a' },
    { id: 'B', label: 'B', x: 0, y: 1.772, side: 'left', kind: 'passive', join: 'b' },
    { id: 'B.2', label: 'B', x: 2.559, y: 1.772, side: 'right', kind: 'passive', join: 'b' },
  ],
};

const pot: PartDef = {
  type: 'potentiometer', name: 'Potentiometer', category: 'Basics',
  summary: '10 kΩ knob for setting a level', keywords: 'dial knob variable resistor',
  size: { w: 9.5, h: 11, tall: 15 }, offset: { x: -0.87, y: -4.7 },
  facts: [['Outer pins', 'Supply and GND, either way round'], ['Middle pin', 'To an analog pin']],
  pins: line(0, 0, 'right', 'bottom', [['1', { kind: 'passive' }], ['OUT', { kind: 'passive', role: 'analog' }], ['3', { kind: 'passive' }]]),
};

// ---------------------------------------------------------------- Power

const source = (type: string, name: string, summary: string, volts: number, budget: number, size: PartDef['size'], extra: Partial<PartDef> = {}): PartDef => ({
  type, name, summary, category: 'Power', size, offset: { x: 1, y: -(size.h / 2.54 / 2) + 0.5 },
  facts: [['Gives', `${volts} V`], ['Current', `About ${budget} mA`]],
  pins: line(0, 0, 'down', 'left', [['+', { kind: 'power-out', volts, budget }], ['–', gnd, 'GND']]),
  ...extra,
});

const lipo = source('lipo', 'LiPo battery', '3.7 V rechargeable, 500 mAh', 3.7, 500, { w: 35, h: 29, tall: 5 }, {
  fullVolts: 4.2, keywords: 'lithium cell', facts: [['Gives', '3.7 V, and 4.2 V when full'], ['Current', 'About 500 mA']],
});
const aa = source('aa', '3 × AA batteries', '4.5 V holder', 4.5, 1000, { w: 48, h: 58, tall: 15 }, { fullVolts: 4.8, keywords: 'cell pack' });
const nineVolt = source('9v', '9 V battery', 'Small and quick to run down', 9, 300, { w: 48.5, h: 26.5, tall: 17 }, { fullVolts: 9.6, keywords: 'pp3 block' });
const psu = source('psu-5v', '5 V supply', 'Wall adapter, 2 A', 5, 2000, { w: 30, h: 18, tall: 12 }, { keywords: 'usb adapter charger' });

export const CATALOG: PartDef[] = [esp32, ...MINIS.filter((d) => d.type !== 'arduino-nano'), pico, picoW, uno, ...MINIS.filter((d) => d.type === 'arduino-nano'), half, full, bme280, dht22, mpu6050, hcsr04, pir, soil, oled, led, servo, resistor, button, pot, capacitor, lipo, aa, nineVolt, psu, ...MODULES, ...CHIPS];
export const CATEGORIES = ['Boards', 'Breadboards', 'Sensors', 'Outputs', 'Basics', 'Power', 'Chips'] as const;

const byType = new Map(CATALOG.map((d) => [d.type, d]));
export function findDef(type: string): PartDef | undefined {
  const known = byType.get(type);
  if (known || !isOwn(type)) return known;
  try { const def = defineOwn(type); byType.set(type, def); return def; } catch { return undefined; }
}
export function defOf(type: string): PartDef {
  const def = findDef(type);
  if (!def) throw new Error(`No part called "${type}"`);
  return def;
}

/** A board pin's number, as code gives it. */
export function pinNumber(board: string, id: string): number | undefined {
  const given = findDef(board)?.pins.find((p) => p.id === id)?.gpio;
  if (given !== undefined) return given;
  const base = id.replace(/\.\d+$/, '');
  if (base === 'TX') return 1;
  if (base === 'RX') return 3;
  if (board === 'arduino-uno') {
    if (base === 'SDA') return 18;
    if (base === 'SCL') return 19;
    if (/^A[0-5]$/.test(base)) return 14 + Number(base[1]);
  }
  const m = /^(?:GP)?(\d+)$/.exec(base);
  return m ? Number(m[1]) : undefined;
}
