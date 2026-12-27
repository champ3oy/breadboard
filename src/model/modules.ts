import { type Extra, gnd, line, type Row } from './pins.ts';
import type { Block, Part, PartDef, Pin } from './types.ts';

/*
 * Ready-made modules and loose parts to go around a board. Where the pin order comes from:
 * - Makers and datasheets: level shifter (SparkFun), ST7789 screen (Waveshare), DS18B20, 2N2222.
 * - Reference pages: relay, TP4056, joystick, microSD, 28BYJ-48.
 * - From memory, so compare with the module in hand: everything else.
 */

const supply = (min: number, max: number, extra: Extra = {}): Extra => ({ kind: 'power-in', range: [min, max], ...extra });
const listens = (max = 5.5): Extra => ({ kind: 'in', max });
const speaks = (extra: Extra = {}): Extra => ({ kind: 'out', volts: 'supply', ...extra });
const metal: Extra = { kind: 'passive' };
const sda: Extra = { kind: 'io', role: 'sda', volts: 'supply', max: 5.5 }, scl: Extra = { kind: 'io', role: 'scl', volts: 'supply', max: 5.5 };
const chip = (x: number, y: number, w: number, h: number, label?: string, tall = 1.5): Block => ({ x, y, w, h, tall, look: 'chip', ...(label && { label }) });
const steel = (x: number, y: number, w: number, h: number, tall = 2, label?: string): Block => ({ x, y, w, h, tall, look: 'metal', ...(label && { label }) });
const light = (x: number, y: number, w: number, h: number, tall = 1): Block => ({ x, y, w, h, tall, look: 'light' });
/** Where the first pin is, in mm from the body's top-left corner. */
const pinAt = (x: number, y: number) => ({ x: -x / 2.54, y: -y / 2.54 });
const row = (x: number, y: number, step: 'down' | 'right', side: Pin['side'], rows: Row[], seen?: Map<string, number>) => line(x, y, step, side, rows, seen);
const spread = (pins: Pin[], by: number) => pins.map((p, i) => (p.side === 'left' || p.side === 'right' ? { ...p, y: pins[0]!.y + i * by } : { ...p, x: pins[0]!.x + i * by }));
const choices = (...values: [value: string, label: string][]) => values.map(([value, label]) => ({ value, label }));

const relay: PartDef = {
  type: 'relay', name: 'Relay module', category: 'Outputs', draws: 75, color: '#1c4f9c',
  summary: 'Switches something bigger on and off', keywords: 'switch mains songle srd-05vdc ky-019 1-channel',
  size: { w: 43, h: 17.5, tall: 17 }, offset: pinAt(2, 6.2), needs: ['IN'],
  options: [{ id: 'trigger', label: 'Turns on when IN is', initial: 'high', choices: choices(['high', 'High'], ['low', 'Low']) }],
  facts: [['Supply', '5 V'], ['Contacts', '10 A at 30 V DC'], ['Mains', 'Only with training: it can kill']],
  blocks: [{ x: 16, y: 1.2, w: 19, h: 15, tall: 15.5, look: 'metal', label: 'RELAY', color: '#1b62c4' }, { ...chip(37, 1, 5.5, 15.5, undefined, 10), color: '#2460b4' }, light(9, 2, 1.6, 1.6)],
  pins: [...row(0, 0, 'down', 'left', [['VCC', supply(4.5, 5.5)], ['GND', gnd], ['IN', listens()]]), ...spread(row(14.9, -1.45, 'down', 'right', [['NO', metal], ['COM', metal], ['NC', metal]]), 2)],
};
const l298n: PartDef = {
  type: 'l298n', name: 'L298N motor driver', category: 'Outputs', color: '#a5262b', draws: 36,
  summary: 'Drives two motors, 2 A each', keywords: 'h-bridge dual dc stepper',
  size: { w: 43, h: 43, tall: 27 }, offset: pinAt(7, 40.5), needs: [],
  facts: [['Motor supply', '7–12 V with its 5 V jumper on'], ['Loses', 'About 2 V'], ['ENA, ENB', 'On, unless you wire them']],
  blocks: [chip(11.5, 1, 20, 12, undefined, 25), chip(13, 14, 17, 5, 'L298N', 4), ...[[4, 34.5, 16.5, 7.5], [0.3, 14, 7, 10.4], [35.7, 14, 7, 10.4]].map(([x, y, w, h]) => ({ ...chip(x!, y!, w!, h!, undefined, 9), color: '#2460b4' })), ...[8, 35].map((x) => ({ ...steel(x - 3.2, 25.4, 6.4, 6.4, 8), round: true }))],
  pins: [
    ...spread(row(0, 0, 'right', 'bottom', [['12V', supply(6.5, 35)], ['GND', gnd], ['5V', { kind: 'power-out', volts: 5, budget: 500 }]]), 2),
    ...row(7, 0, 'right', 'bottom', [['ENA', listens()], ['IN1', listens()], ['IN2', listens()], ['IN3', listens()], ['IN4', listens()], ['ENB', listens()]]),
    ...spread(row(-1.8, -9, 'down', 'left', [['OUT1', speaks()], ['OUT2', speaks()]]), 2), ...spread(row(13.2, -9, 'down', 'right', [['OUT4', speaks()], ['OUT3', speaks()]]), 2),
  ],
};
const drv8833: PartDef = {
  type: 'drv8833', name: 'DRV8833 motor driver', category: 'Outputs', color: '#5b3a8e', draws: 5,
  summary: 'Drives two small motors, 1.2 A each', keywords: 'h-bridge dual dc mini',
  size: { w: 18.5, h: 16, tall: 3 }, offset: pinAt(2.9, 14.2), needs: [],
  facts: [['Motor supply', '2.7–10.8 V'], ['EEP', 'Awake, unless you wire it low']],
  blocks: [chip(6.5, 5, 5, 6.4, '8833')],
  pins: [
    ...row(0, 0, 'right', 'bottom', [['IN1', listens()], ['IN2', listens()], ['GND', gnd], ['VCC', supply(2.7, 10.8)], ['IN4', listens()], ['IN3', listens()]]),
    ...row(0, -5, 'right', 'top', [['EEP', listens()], ['OUT1', speaks()], ['OUT2', speaks()], ['OUT3', speaks()], ['OUT4', speaks()], ['ULT', metal]]),
  ],
};
const motor: PartDef = {
  type: 'dc-motor', name: 'DC motor', category: 'Outputs', color: '#b9bcc2',
  summary: 'Small 3–6 V motor, needs a driver', keywords: '130 hobby gear toy fan',
  size: { w: 38, h: 20, tall: 15 }, offset: pinAt(-3, 8.7),
  facts: [['Runs on', '3–6 V'], ['Current', '150 mA, and 800 mA when stuck']],
  blocks: [{ x: 0, y: 0, w: 27, h: 20, tall: 15, look: 'metal' }],
  pins: row(0, 0, 'down', 'left', [['+', metal, '1'], ['–', metal, '2']]),
};
const stepper: PartDef = {
  type: 'stepper', name: 'Stepper motor and driver', category: 'Outputs', draws: 240, color: '#2b7a4b',
  summary: 'Turns in exact steps: 28BYJ-48 with a ULN2003 board', keywords: '28byj-48 uln2003 5v',
  size: { w: 66, h: 32, tall: 19 }, offset: pinAt(3, 9), needs: ['IN1', 'IN2', 'IN3', 'IN4'],
  facts: [['Supply', '5 V, not from a board’s pin'], ['One turn', '2048 steps, or 4096 half steps'], ['Code order', 'Stepper(2048, IN1, IN3, IN2, IN4)']],
  blocks: [chip(13, 8, 8, 19, 'ULN2003', 4), light(8, 8, 2, 14), { x: 36, y: 2, w: 28, h: 28, tall: 19, look: 'metal' }],
  pins: row(0, 0, 'down', 'left', [['IN1', listens()], ['IN2', listens()], ['IN3', listens()], ['IN4', listens()], ['GND', gnd], ['VCC', supply(4.5, 6)]]),
};
const stick: PartDef = {
  type: 'ws2812-strip', name: 'RGB LED strip (8)', category: 'Outputs', draws: 480, color: '#1c1d21',
  summary: '8 lights, each with its own colour', keywords: 'ws2812 ws2812b neopixel sk6812 addressable stick fastled',
  size: { w: 51.1, h: 10.2, tall: 3 }, offset: pinAt(-2, 5.1 - 3.81), needs: ['DIN'],
  facts: [['Supply', '5 V'], ['Current', '480 mA with everything white'], ['Chain', 'DOUT goes to the next DIN']],
  blocks: Array.from({ length: 8 }, (_, i) => light(1.3 + i * 6.2, 2.6, 5, 5, 1.6)),
  pins: [...row(0, 0, 'down', 'left', [['GND', gnd], ['DIN', listens()], ['5V', supply(3.7, 5.5, { join: 'vcc' })], ['GND', gnd]]), ...row(21.7, 0, 'down', 'right', [['GND', gnd, 'GND.3'], ['DOUT', speaks()], ['5V', supply(3.7, 5.5, { join: 'vcc' }), '5V.2'], ['GND', gnd, 'GND.4']])],
};
const ring: PartDef = {
  type: 'ws2812-ring', name: 'RGB LED ring (16)', category: 'Outputs', draws: 960, color: '#1c1d21', round: true,
  summary: '16 lights in a circle', keywords: 'ws2812 ws2812b neopixel sk6812 addressable fastled',
  size: { w: 44.5, h: 44.5, tall: 3 }, offset: pinAt(22.25 - 3.81, 48), needs: ['DIN'],
  facts: [['Supply', '5 V'], ['Current', '960 mA with everything white'], ['Chain', 'DOUT goes to the next DIN']],
  blocks: Array.from({ length: 16 }, (_, i) => { const a = i / 16 * 2 * Math.PI - Math.PI / 2; return light(19.75 + Math.cos(a) * 18.8, 19.75 + Math.sin(a) * 18.8, 5, 5, 1.6); }),
  pins: row(0, 0, 'right', 'bottom', [['GND', gnd], ['5V', supply(3.7, 5.5)], ['DIN', listens()], ['DOUT', speaks()]]),
};
const rgb: PartDef = {
  type: 'rgb-led', name: 'RGB LED', category: 'Outputs', color: '#eef0f3',
  summary: 'Red, green and blue in one, each with a resistor', keywords: 'light common cathode colour',
  size: { w: 8.6, h: 8.6, tall: 8.6 }, offset: pinAt(0.5, 11),
  facts: [['Current', '20 mA for each colour'], ['Longest leg', 'Minus (–), shared']],
  blocks: [{ ...light(0.8, 0.8, 7, 7, 7), round: true }],
  pins: row(0, 0, 'right', 'bottom', [['R', metal], ['–', metal, 'K'], ['G', metal], ['B', metal]]),
};
const buzzer = (type: string, name: string, summary: string, keywords: string, facts: PartDef['facts']): PartDef => ({
  type, name, category: 'Outputs', summary, keywords, color: '#1d1e22', round: true, size: { w: 12, h: 12, tall: 9.5 }, offset: pinAt(2.2, 6), facts,
  blocks: [{ ...chip(0.1, 0.1, 11.8, 11.8, undefined, 8), round: true }], pins: spread(row(0, 0, 'right', 'bottom', [['+', metal, '1'], ['–', metal, '2']]), 3),
});
const passive = buzzer('buzzer', 'Buzzer (passive)', 'Plays the notes your code gives it', 'piezo speaker sound tone beep ky-006', [['Needs', 'tone() on its pin'], ['Works on', '3–5 V']]);
const active = buzzer('buzzer-active', 'Buzzer (active)', 'Beeps by itself while it has power', 'piezo sound beep ky-012', [['Works on', '3–5 V'], ['Current', 'About 25 mA']]);
const keypad: PartDef = {
  type: 'keypad', name: 'Keypad 4 × 4', category: 'Basics', color: '#26272c',
  summary: '16 keys on 8 pins', keywords: 'matrix membrane buttons numbers',
  size: { w: 69, h: 77, tall: 1 }, offset: pinAt(25.6, 82), needs: ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3'],
  facts: [['Library', 'Keypad'], ['Keys', '123A, 456B, 789C, *0#D']],
  blocks: [...'123A456B789C*0#D'].map((label, i): Block => ({ x: 4 + (i % 4) * 16, y: 6 + Math.floor(i / 4) * 17, w: 13, h: 13, tall: 1.5, look: 'metal', label })),
  pins: row(0, 0, 'right', 'bottom', [['R1', metal], ['R2', metal], ['R3', metal], ['R4', metal], ['C1', metal], ['C2', metal], ['C3', metal], ['C4', metal]]),
};
const encoder: PartDef = {
  type: 'encoder', name: 'Rotary encoder', category: 'Basics', color: '#1c1d21', draws: 1,
  summary: 'A knob that turns forever, and presses', keywords: 'ky-040 dial knob',
  size: { w: 26, h: 19, tall: 30 }, offset: pinAt(1.5, 4.4), needs: ['CLK', 'DT'],
  facts: [['Supply', '3.3–5 V'], ['One turn', '20 clicks']],
  blocks: [steel(9, 3, 13, 13, 7), { ...chip(10.1, 4.1, 10.8, 10.8, undefined, 20), round: true }],
  pins: row(0, 0, 'down', 'left', [['CLK', speaks()], ['DT', speaks()], ['SW', speaks()], ['+', supply(3, 5.5), 'VCC'], ['GND', gnd]]),
};
const lcd: PartDef = {
  type: 'lcd1602', name: 'LCD 16 × 2', category: 'Outputs', draws: 30, color: '#23804f',
  summary: 'Two lines of 16 characters', keywords: 'lcd1602 hd44780 pcf8574 i2c display text liquidcrystal',
  size: { w: 80, h: 36, tall: 13 }, offset: pinAt(-2.5, 9), needs: ['SDA', 'SCL'], i2c: { address: 0x27 },
  facts: [['Supply', '5 V'], ['Talks', 'I2C'], ['Address', '0x27, though some are 0x3F'], ['Library', 'LiquidCrystal I2C']],
  blocks: [{ x: 4.5, y: 5.5, w: 71, h: 25, tall: 7, look: 'chip' }],
  pins: row(0, 0, 'down', 'left', [['GND', gnd], ['VCC', supply(4.5, 5.5)], ['SDA', sda], ['SCL', scl]]),
};
const tm1637: PartDef = {
  type: 'tm1637', name: '4-digit display', category: 'Outputs', draws: 80, color: '#1c4f9c',
  summary: 'Four big digits with a colon, like a clock', keywords: 'tm1637 7-segment clock numbers',
  size: { w: 42, h: 24, tall: 11 }, offset: pinAt(-2, 8.2), needs: ['CLK', 'DIO'],
  facts: [['Supply', '3.3–5 V'], ['Library', 'TM1637']],
  blocks: [{ x: 6, y: 5, w: 30, h: 14, tall: 8, look: 'chip' }],
  pins: row(0, 0, 'down', 'left', [['CLK', listens()], ['DIO', { kind: 'io', volts: 'supply', max: 5.5 }], ['VCC', supply(3.2, 5.5)], ['GND', gnd]]),
};
const matrix: PartDef = {
  type: 'max7219', name: 'LED matrix 8 × 8', category: 'Outputs', draws: 330, color: '#1c4f9c',
  summary: '64 red dots, and more in a chain', keywords: 'max7219 dot matrix spi led ledcontrol md_max72xx',
  size: { w: 50, h: 32, tall: 14 }, offset: pinAt(-2, 11), needs: ['DIN', 'CS', 'CLK'],
  facts: [['Supply', '5 V'], ['Talks', 'SPI'], ['Chain', 'DOUT goes to the next DIN']],
  blocks: [{ x: 9, y: 0, w: 32, h: 32, tall: 12, look: 'chip' }],
  pins: [...row(0, 0, 'down', 'left', [['VCC', supply(4, 5.5, { join: 'vcc' })], ['GND', gnd], ['DIN', listens()], ['CS', { ...listens(), join: 'cs' }], ['CLK', { ...listens(), join: 'clk' }]]),
    ...row(21.3, 0, 'down', 'right', [['VCC', supply(4, 5.5, { join: 'vcc' }), 'VCC.2'], ['GND', gnd, 'GND.2'], ['DOUT', speaks()], ['CS', { ...listens(), join: 'cs' }, 'CS.2'], ['CLK', { ...listens(), join: 'clk' }, 'CLK.2']])],
};
const st7789: PartDef = {
  type: 'st7789', name: 'Colour screen 1.3″', category: 'Outputs', draws: 40, color: '#1c4f9c',
  summary: '240 × 240 pixels in full colour', keywords: 'st7789 tft lcd spi display waveshare ips',
  size: { w: 45, h: 31, tall: 5 }, offset: pinAt(-2, 6.6), needs: ['DIN', 'CLK', 'CS', 'DC'],
  facts: [['Supply', '3.3–5 V'], ['Talks', 'SPI'], ['Library', 'Adafruit ST7789'], ['Upside down?', 'tft.setRotation(2)']],
  blocks: [{ x: 9, y: 3.2, w: 24.6, h: 24.6, tall: 2, look: 'chip' }],
  pins: row(0, 0, 'down', 'left', [['VCC', supply(3, 5.5)], ['GND', gnd], ['DIN', listens()], ['CLK', listens()], ['CS', listens()], ['DC', listens()], ['RST', listens()], ['BL', listens()]]),
};
const microsd: PartDef = {
  type: 'microsd', name: 'microSD card', category: 'Basics', draws: 100, color: '#1c4f9c',
  summary: 'Saves files on a memory card', keywords: 'sd card storage logger spi files',
  size: { w: 42, h: 24, tall: 4 }, offset: pinAt(-2, 5.6), needs: ['MISO', 'MOSI', 'SCK', 'CS'],
  facts: [['Supply', '5 V: it makes its own 3.3 V'], ['Talks', 'SPI']],
  blocks: [steel(25, 4.5, 15, 15, 2, 'SD'), chip(14, 9, 4, 6)],
  pins: row(0, 0, 'down', 'left', [['GND', gnd], ['VCC', supply(4.5, 5.5)], ['MISO', { kind: 'out', volts: 3.3 }], ['MOSI', listens()], ['SCK', listens()], ['CS', listens()]]),
};
const rc522: PartDef = {
  type: 'rc522', name: 'RFID reader', category: 'Sensors', draws: 26, color: '#1c4f9c',
  summary: 'Reads the number of a card held near it', keywords: 'rc522 mfrc522 nfc spi card tag 13.56',
  size: { w: 60, h: 39.5, tall: 4 }, offset: pinAt(-2, 10.9), needs: ['SDA', 'SCK', 'MOSI', 'MISO', 'RST'],
  facts: [['Supply', '3.3 V only'], ['Talks', 'SPI, with SDA as its CS'], ['Library', 'MFRC522']],
  blocks: [chip(9, 15, 6, 6), { x: 22, y: 3, w: 35, h: 33, tall: 0.2, look: 'light', label: 'RFID' }],
  pins: row(0, 0, 'down', 'left', [['SDA', listens(3.6)], ['SCK', listens(3.6)], ['MOSI', listens(3.6)], ['MISO', speaks()], ['IRQ', speaks()], ['GND', gnd], ['RST', listens(3.6)], ['3.3V', supply(2.5, 3.6)]]),
};
const ds18b20: PartDef = {
  type: 'ds18b20', name: 'DS18B20', category: 'Sensors', draws: 2, color: '#1d1e22',
  summary: 'Exact temperature, many on one wire', keywords: 'temperature 1-wire onewire dallas thermometer',
  size: { w: 5.2, h: 5.2, tall: 14 }, offset: pinAt(0.06, 7.5), needs: ['DQ'],
  facts: [['Supply', '3–5.5 V'], ['Talks', '1-Wire'], ['Library', 'DallasTemperature']],
  blocks: [chip(0.4, 0.4, 4.4, 4.4, undefined, 14)],
  pins: row(0, 0, 'right', 'bottom', [['GND', gnd], ['DQ', { kind: 'io', volts: 'supply', max: 5.5, bidirectional: true }], ['VDD', supply(3, 5.5)]]),
};
const ldr: PartDef = {
  type: 'ldr', name: 'Light sensor (LDR)', category: 'Sensors', color: '#e0c08a',
  summary: 'Its resistance drops as it gets brighter', keywords: 'photoresistor gl5528 brightness lux',
  size: { w: 5.1, h: 4.3, tall: 2.5 }, offset: pinAt(1.28, 6.5),
  facts: [['Bright room', 'About 1–2 kΩ'], ['Dark', 'Above 200 kΩ'], ['Use with', 'A 10 kΩ resistor to GND']],
  blocks: [{ x: 1, y: 1.2, w: 3.1, h: 0.5, tall: 2.6, look: 'antenna' }, { x: 1, y: 2.5, w: 3.1, h: 0.5, tall: 2.6, look: 'antenna' }],
  pins: row(0, 0, 'right', 'bottom', [['1', metal], ['2', metal]]),
};
const ds3231: PartDef = {
  type: 'ds3231', name: 'DS3231 clock', category: 'Sensors', draws: 1, color: '#1c4f9c',
  summary: 'Keeps the time, even without power', keywords: 'rtc real time date i2c zs-042',
  size: { w: 38, h: 22, tall: 14 }, offset: pinAt(-2, 4.6), needs: ['SCL', 'SDA'], i2c: { address: 0x68 },
  facts: [['Supply', '3.3–5 V'], ['Talks', 'I2C'], ['Address', '0x68, the same as an MPU-6050'], ['Library', 'RTClib']],
  blocks: [chip(9.6, 6, 8.8, 8, 'DS3231', 2.5), { ...steel(19.7, 1.2, 19.6, 19.6, 4.6), round: true }],
  pins: row(0, 0, 'down', 'left', [['32K', speaks()], ['SQW', speaks()], ['SCL', scl], ['SDA', sda], ['VCC', supply(2.5, 5.5)], ['GND', gnd]]),
};
const joystick: PartDef = {
  type: 'joystick', name: 'Joystick', category: 'Basics', draws: 1, color: '#1c1d21',
  summary: 'Two directions and a press', keywords: 'thumb stick ky-023 analog game ps2',
  size: { w: 40, h: 26, tall: 32 }, offset: pinAt(-2, 7.9), needs: ['VRx', 'VRy'],
  facts: [['Supply', 'The same as your board’s logic: 3.3 or 5 V'], ['In the middle', 'About half of the supply']],
  blocks: [chip(9, 2.5, 21, 21, undefined, 10), { ...chip(12, 5.5, 15, 15, undefined, 20), round: true }],
  pins: row(0, 0, 'down', 'left', [['GND', gnd], ['+5V', supply(3, 5.5), 'VCC'], ['VRx', speaks({ role: 'analog' })], ['VRy', speaks({ role: 'analog' })], ['SW', metal]]),
};
const slide: PartDef = {
  type: 'slide-switch', name: 'Slide switch', category: 'Basics', color: '#b9bcc2',
  summary: 'Joins its middle pin to one side', keywords: 'spdt on off power ss12d00',
  size: { w: 8.6, h: 4.4, tall: 9 }, offset: pinAt(1.76, 2.2), facts: [['Current', '300 mA at most']],
  blocks: [chip(2.3, 1.2, 4, 2, undefined, 4)],
  pins: row(0, 0, 'right', 'bottom', [['1', metal], ['COM', metal], ['2', metal]]),
};
const transistor: PartDef = {
  type: 'npn', name: 'Transistor 2N2222', category: 'Basics', color: '#1d1e22',
  summary: 'Lets a pin switch up to 600 mA', keywords: 'npn 2n2222 pn2222 bjt switch',
  size: { w: 5.2, h: 4.2, tall: 5 }, offset: pinAt(0.06, 6.5),
  facts: [['Legs', 'E, B, C with the flat side toward you'], ['Base', 'Through 1 kΩ from the pin'], ['Check yours', 'P2N2222 has them the other way round']],
  blocks: [chip(0.4, 0.4, 4.4, 3.4, '2222', 5)],
  pins: row(0, 0, 'right', 'bottom', [['E', metal], ['B', metal], ['C', metal]]),
};
const mosfet: PartDef = {
  type: 'mosfet', name: 'MOSFET module', category: 'Basics', color: '#1c1d21',
  summary: 'Switches and dims motors, strips and lamps', keywords: 'd4184 aod4184 irf520 pwm switch dimmer',
  size: { w: 34, h: 17, tall: 12 }, offset: pinAt(-2, 7.2), needs: ['PWM'],
  facts: [['Switches', '5–36 V, up to 10 A'], ['Signal', '3.3–5 V']],
  blocks: [chip(7, 2.6, 6, 3.2, undefined, 2), chip(7, 10, 6, 3.2, undefined, 2), { ...chip(23, 0.6, 10.4, 15.8, undefined, 10), color: '#3b8a50' }],
  pins: [...row(0, 0, 'down', 'left', [['PWM', listens(20)], ['GND', { ...gnd }]]),
    ...spread(row(15, -2, 'down', 'right', [['VIN+', supply(5, 36, { join: 'plus' })], ['VIN–', { ...gnd }], ['OUT+', { ...metal, join: 'plus' }], ['OUT–', metal]]), 1.6)],
};
const diode: PartDef = {
  type: 'diode', name: 'Diode', category: 'Basics', color: '#26272c',
  summary: 'Lets current through one way', keywords: '1n4007 1n4001 1n5819 schottky flyback rectifier',
  size: { w: 5.2, h: 2.7, tall: 2.7 }, offset: pinAt(-2.48, 1.35),
  options: [{ id: 'kind', label: 'Kind', initial: '1n4007', choices: choices(['1n4007', '1N4007'], ['1n5819', '1N5819 (Schottky)']) }],
  facts: [['Current', '1 A'], ['Stripe', 'The minus side (K)'], ['Across a motor', 'Stripe toward plus']],
  blocks: [chip(0, 0, 5.2, 2.7, undefined, 1.4)],
  pins: spread(row(0, 0, 'right', 'bottom', [['A', { ...metal }], ['K', { ...metal }]]), 4).map((p, i) => ({ ...p, side: i ? 'right' as const : 'left' as const })),
};
const tp4056: PartDef = {
  type: 'tp4056', name: 'TP4056 charger', category: 'Power', color: '#1c4f9c',
  summary: 'Charges a LiPo from USB, and protects it', keywords: 'li-ion lithium battery charging usb dw01',
  size: { w: 28, h: 17.2, tall: 4 }, offset: pinAt(26.6, 2.4), needs: [],
  facts: [['Input', '5 V, or its USB port'], ['Charges at', '1 A, for cells above 1000 mAh'], ['Gives', 'The battery’s 3–4.2 V']],
  blocks: [steel(-1, 4.6, 7.5, 8, 3), chip(12, 5, 5, 6)],
  pins: [...row(0, 0, 'down', 'right', [['B+', supply(3, 4.25)], ['B–', gnd], ['OUT+', { kind: 'power-out', volts: 3.7, budget: 1000 }], ['OUT–', gnd]]).map((p) => ({ ...p, y: { 'B+': 1.6, 'B–': 3.3, 'OUT+': 0, 'OUT–': 4.9 }[p.id]! })),
    ...spread(row(-9.9, 0, 'down', 'left', [['IN+', supply(4.5, 5.5)], ['IN–', gnd]]), 4.9)],
};
const mt3608: PartDef = {
  type: 'mt3608', name: 'MT3608 boost converter', category: 'Power', color: '#1c4f9c',
  summary: 'Raises a voltage, such as a LiPo’s to 5 V', keywords: 'step-up dc-dc',
  size: { w: 36, h: 17, tall: 14 }, offset: pinAt(1.6, 1.8), needs: [],
  options: [{ id: 'volts', label: 'Set to', initial: '5', choices: choices(['5', '5 V'], ['9', '9 V'], ['12', '12 V']) }],
  facts: [['Input', '2–24 V'], ['Current', 'About 1 A at 5 V'], ['Before you connect', 'Set its screw with a meter']],
  blocks: [{ x: 7, y: 5, w: 7, h: 7, tall: 4, look: 'chip', label: '220' }, steel(17, 1, 10, 5, 10), chip(18, 9, 3, 3)],
  pins: [...spread(row(0, 0, 'down', 'left', [['VIN+', supply(2, 24)], ['VIN–', gnd]]), 5), ...spread(row(13, 0, 'down', 'right', [['VOUT+', { kind: 'power-out', volts: 5, budget: 1000 }], ['VOUT–', gnd]]), 5)],
};
const ams1117: PartDef = {
  type: 'ams1117', name: '3.3 V regulator', category: 'Power', color: '#1c4f9c',
  summary: 'Turns 5–12 V into 3.3 V', keywords: 'ams1117 ldo step-down power',
  size: { w: 25, h: 11, tall: 6 }, offset: pinAt(-2, 3), needs: [],
  facts: [['Input', '4.6–12 V'], ['Current', '800 mA, less with a high input']],
  blocks: [chip(9, 2, 6.5, 6.7, 'AMS1117', 1.8)],
  pins: row(0, 0, 'down', 'left', [['VIN', supply(4.6, 12)], ['GND', gnd], ['3V3', { kind: 'power-out', volts: 3.3, budget: 800 }]]),
};
const lv: Extra = { kind: 'io', volts: 'supply', rail: 'LV', max: 3.6 }, hv: Extra = { kind: 'io', volts: 'supply', rail: 'HV', max: 5.5 };
const shifter: PartDef = {
  type: 'level-shifter', name: 'Level shifter', category: 'Basics', color: '#b3262b',
  summary: 'Lets 3.3 V and 5 V signals talk, 4 at a time', keywords: 'logic level converter bss138 bi-directional',
  size: { w: 15.2, h: 12.7, tall: 3 }, offset: pinAt(1.25, 11.43), needs: [],
  facts: [['LV', 'The lower supply, 3.3 V'], ['HV', 'The higher supply, 5 V'], ['Channels', 'LV1 is joined to HV1, and so on']],
  blocks: [chip(2.5, 5, 2, 2.4), chip(5.4, 5, 2, 2.4), chip(8.3, 5, 2, 2.4), chip(11.2, 5, 2, 2.4)],
  pins: [...row(0, 0, 'right', 'bottom', [['LV1', lv], ['LV2', lv], ['LV', supply(1.8, 3.6)], ['GND', gnd], ['LV3', lv], ['LV4', lv]]),
    ...row(0, -4, 'right', 'top', [['HV1', hv], ['HV2', hv], ['HV', supply(3, 5.5)], ['GND', gnd, 'GND.2'], ['HV3', hv], ['HV4', hv]])],
};

export const MODULES: PartDef[] = [
  rc522, ds18b20, ldr, ds3231,
  relay, l298n, drv8833, motor, stepper, stick, ring, rgb, passive, active, lcd, tm1637, matrix, st7789,
  keypad, encoder, joystick, slide, microsd, transistor, mosfet, diode, shifter,
  tp4056, mt3608, ams1117,
];

/** Parts that make one supply out of another: which pin takes it, which gives it, and how much for what goes in. */
export const CONVERTERS: Record<string, { from: string; to: string; gives: (part: Part, volts: number) => number }> = {
  tp4056: { from: 'B+', to: 'OUT+', gives: (_, v) => v },
  mt3608: { from: 'VIN+', to: 'VOUT+', gives: (p, v) => Math.max(v - 0.3, Number(p.options?.volts ?? 5)) },
  ams1117: { from: 'VIN', to: '3V3', gives: (_, v) => Math.min(3.3, v - 1.1) },
  l298n: { from: '12V', to: '5V', gives: (_, v) => Math.min(5, v - 1.5) },
};
/** Pins of a part that current can pass between, so that a supply reaches further than its own wire. */
export function passes(part: Part): [from: string, to: string, drop: number][] {
  switch (part.type) {
    case 'slide-switch': return [['1', 'COM', 0], ['COM', '1', 0], ['2', 'COM', 0], ['COM', '2', 0]];
    case 'relay': return [['COM', 'NO', 0], ['COM', 'NC', 0], ['NO', 'COM', 0], ['NC', 'COM', 0]];
    case 'diode': return [['A', 'K', part.options?.kind === '1n5819' ? 0.3 : 0.7]];
    case 'ss14': return [['A', 'K', 0.4]];
    case 'button': return [['A', 'B', 0], ['B', 'A', 0]];
    default: return [];
  }
}
