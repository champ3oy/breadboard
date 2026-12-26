/**
 * Every board that runs code: how arduino-cli knows it, and what the simulator needs to know about its chip.
 * Their pins and sizes are in the catalog.
 */
export type Family = 'esp32' | 'pico' | 'uno';
type Chip = {
  family: Family;
  name: string;
  mhz: number;
  /** One more than the highest pin number. */
  pins: number;
  cores: number;
  /** C conditions on a pin number p: it can measure, it can only listen, or it's taken by the chip's own memory. */
  adc: string;
  inputOnly?: string;
  flash?: string;
  /** Pins, by number, that can't measure while Wi-Fi is on. */
  adc2?: number[];
};
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const CHIPS = {
  esp32: { family: 'esp32', name: 'ESP32-D0WD-V3', mhz: 240, pins: 40, cores: 2, adc: '((p) >= 32 && (p) <= 39) || (p) == 0 || (p) == 2 || (p) == 4 || ((p) >= 12 && (p) <= 15) || ((p) >= 25 && (p) <= 27)', inputOnly: '(p) >= 34', flash: '(p) >= 6 && (p) <= 11', adc2: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27] },
  // The C3's fifth pin can measure on paper, but its second converter doesn't work reliably, so it's left out.
  c3: { family: 'esp32', name: 'ESP32-C3', mhz: 160, pins: 22, cores: 1, adc: '(p) <= 4', flash: '(p) >= 12 && (p) <= 17' },
  s3: { family: 'esp32', name: 'ESP32-S3', mhz: 240, pins: 49, cores: 2, adc: '(p) >= 1 && (p) <= 20', flash: '(p) >= 26 && (p) <= 32', adc2: range(11, 20) },
  c6: { family: 'esp32', name: 'ESP32-C6', mhz: 160, pins: 31, cores: 1, adc: '(p) <= 6', flash: '(p) >= 24 && (p) <= 30' },
  rp2040: { family: 'pico', name: 'RP2040', mhz: 133, pins: 30, cores: 2, adc: '(p) >= 26 && (p) <= 29' },
  atmega: { family: 'uno', name: 'ATmega328P', mhz: 16, pins: 22, cores: 1, adc: '(p) >= 14 && (p) <= 21' },
} satisfies Record<string, Chip>;

const CORES = {
  esp32: { core: 'esp32:esp32', url: 'https://espressif.github.io/arduino-esp32/package_esp32_index.json' },
  pico: { core: 'rp2040:rp2040', url: 'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json' },
  uno: { core: 'arduino:avr', url: undefined },
};

export type BoardInfo = {
  chip: Chip;
  /** The full name arduino-cli builds for. */
  fqbn: string;
  core: string;
  url?: string;
  /** Pin names that code can use, such as SDA and D4, as this board's Arduino support defines them. */
  names: Record<string, number>;
  /** LED_BUILTIN. A number past the last pin is a light the code reaches some other way. */
  led?: number;
  /** ARDUINO_…, which code can check for. */
  define: string;
};
const board = (chip: keyof typeof CHIPS, id: string, define: string, names: Record<string, number>, led?: number): BoardInfo => {
  const c: Chip = CHIPS[chip], { core, url } = CORES[c.family];
  return { chip: c, fqbn: `${core}:${id}`, core, url, names, led, define: `ARDUINO_${define}` };
};
/** Names that count up, such as A0 to A5, for these pins. */
const count = (letter: string, pins: number[], from = 0) => Object.fromEntries(pins.map((p, i) => [`${letter}${from + i}`, p]));
const spi = (SS: number, MOSI: number, MISO: number, SCK: number) => ({ SS, MOSI, MISO, SCK });

// The ESP32 names are from the board files of Arduino's ESP32 support, version 4.0.0.
export const BOARDS: Record<string, BoardInfo> = {
  'esp32-devkit': board('esp32', 'esp32', 'ESP32_DEV', { TX: 1, RX: 3, SDA: 21, SCL: 22, ...spi(5, 23, 19, 18), A0: 36, ...count('A', [39, 32, 33, 34, 35], 3), ...count('A', [4, 0, 2, 15, 13, 12, 14, 27, 25, 26], 10) }),
  'xiao-esp32c3': board('c3', 'XIAO_ESP32C3', 'XIAO_ESP32C3', { TX: 21, RX: 20, SDA: 6, SCL: 7, ...spi(20, 10, 9, 8), ...count('A', [2, 3, 4]), ...count('D', [2, 3, 4, 5, 6, 7, 21, 20, 8, 9, 10]) }),
  'xiao-esp32s3': board('s3', 'XIAO_ESP32S3', 'XIAO_ESP32S3', { TX: 43, RX: 44, SDA: 5, SCL: 6, ...spi(44, 9, 8, 7), ...count('A', [1, 2, 3, 4, 5, 6]), ...count('A', [7, 8, 9], 8), ...count('D', [1, 2, 3, 4, 5, 6, 43, 44, 7, 8, 9]) }, 21),
  // Its serial over USB is off unless asked for, which would leave the serial monitor empty.
  'xiao-esp32c6': board('c6', 'XIAO_ESP32C6:CDCOnBoot=cdc', 'XIAO_ESP32C6', { TX: 16, RX: 17, SDA: 22, SCL: 23, ...spi(21, 18, 20, 19), ...count('A', [0, 1, 2]), ...count('D', [0, 1, 2, 21, 22, 23, 16, 17, 19, 20, 18]) }, 15),
  'esp32c3-supermini': board('c3', 'nologo_esp32c3_super_mini', 'NOLOGO_ESP32C3_SUPER_MINI', { TX: 21, RX: 20, SDA: 8, SCL: 9, ...spi(7, 6, 5, 4), ...count('A', range(0, 5)) }, 8),
  'waveshare-c3-zero': board('c3', 'waveshare_esp32_c3_zero', 'WAVESHARE_ESP32_C3_ZERO', { TX: 21, RX: 20, SDA: 8, SCL: 9, ...spi(7, 6, 5, 4), ...count('A', range(0, 5)), ...count('D', [...range(0, 10), 20, 21]) }, 22 + 10),
  'waveshare-s3-zero': board('s3', 'waveshare_esp32_s3_zero', 'WAVESHARE_ESP32_S3_ZERO', { TX: 43, RX: 44, SDA: -1, SCL: -1, ...count('A', range(1, 7)), ...count('D', [7, 6, 5, 4, 3, 2, 1, 44, 43]) }, 49 + 21),
  'waveshare-c6-zero': board('c6', 'waveshare_esp32_c6_zero', 'WAVESHARE_ESP32_C6_ZERO', { TX: 16, RX: 17, SDA: 14, SCL: 15, ...spi(18, 19, 20, 21), ...count('A', range(0, 6)), ...count('D', [0, 1, 2, 3, 4, 5, 22, 21, 20, 19, 18, 15, 14]) }, 31 + 8),
  // Arduino has no entry for this one. These are the settings Waveshare gives, plus the extra memory a full picture needs.
  'waveshare-s3-amoled-175': board('s3', 'esp32s3:PSRAM=opi,FlashSize=16M,PartitionScheme=app3M_fat9M_16MB,CDCOnBoot=cdc', 'ESP32S3_DEV', { TX: 43, RX: 44, SDA: 8, SCL: 9, ...spi(10, 11, 13, 12), ...count('A', range(1, 20)) }, 49 + 48),
  pico: board('rp2040', 'rpipico', 'RASPBERRY_PI_PICO', { SDA: 4, SCL: 5, ...spi(17, 19, 16, 18), ...count('A', [26, 27, 28, 29]) }, 25),
  'pico-w': board('rp2040', 'rpipicow', 'RASPBERRY_PI_PICO_W', { SDA: 4, SCL: 5, ...spi(17, 19, 16, 18), ...count('A', [26, 27, 28, 29]) }, 64),
  'waveshare-rp2040-zero': board('rp2040', 'waveshare_rp2040_zero', 'WAVESHARE_RP2040_ZERO', { SDA: 4, SCL: 5, ...spi(5, 3, 4, 2), ...count('A', [26, 27, 28, 29]) }),
  // Bare modules, built for as the plain board of their chip.
  'esp32-c3-wroom-02': board('c3', 'esp32c3:CDCOnBoot=cdc', 'ESP32C3_DEV', { TX: 21, RX: 20, SDA: 8, SCL: 9, ...spi(7, 6, 5, 4), ...count('A', range(0, 5)) }),
  'esp32-s3-wroom-1': board('s3', 'esp32s3:CDCOnBoot=cdc', 'ESP32S3_DEV', { TX: 43, RX: 44, SDA: 8, SCL: 9, ...spi(10, 11, 13, 12), ...count('A', range(1, 20)) }),
  'esp32-wroom-32e': board('esp32', 'esp32', 'ESP32_DEV', { TX: 1, RX: 3, SDA: 21, SCL: 22, ...spi(5, 23, 19, 18), A0: 36, ...count('A', [39, 32, 33, 34, 35], 3), ...count('A', [4, 0, 2, 15, 13, 12, 14, 27, 25, 26], 10) }),
  'arduino-uno': board('atmega', 'uno', 'AVR_UNO', { SDA: 18, SCL: 19, ...spi(10, 11, 12, 13), ...count('A', range(14, 19)) }, 13),
  'arduino-nano': board('atmega', 'nano', 'AVR_NANO', { SDA: 18, SCL: 19, ...spi(10, 11, 12, 13), ...count('A', range(14, 21)) }, 13),
};
export const BOARD_TYPES = Object.keys(BOARDS) as [string, ...string[]];
export const familyOf = (type: string): Family | undefined => BOARDS[type]?.chip.family;

const ARCH: Record<Family, string[]> = { esp32: ['BB_ESP32', 'ESP32', 'ARDUINO_ARCH_ESP32'], pico: ['BB_PICO', 'ARDUINO_ARCH_RP2040'], uno: ['BB_UNO', 'ARDUINO_ARCH_AVR'] };
/** What the simulator's Arduino.h and runtime.cpp are told about a board, as definitions for the compiler. */
export function simDefines(type: string): string[] {
  const { chip: c, names, led, define } = BOARDS[type]!;
  return [
    ...ARCH[c.family], define, `F_CPU=${c.mhz}000000L`, `BB_CHIP="${c.name}"`, `BB_CORES=${c.cores}`, `BB_PINS=${c.pins}`, `BB_SDA=${names.SDA}`, `BB_SCL=${names.SCL}`,
    `BB_ADC(p)=(${c.adc})`, `BB_INPUT_ONLY(p)=(${c.inputOnly ?? 'false'})`, `BB_FLASH(p)=(${c.flash ?? 'false'})`,
    `BB_NAMES=static const uint8_t ${Object.entries(names).map(([name, pin]) => `${name} = (uint8_t)${pin}`).join(', ')};`,
    ...(led === undefined ? [] : [`LED_BUILTIN=${led}`]), ...(names.SCK === undefined ? ['BB_NO_SPI'] : []),
  ];
}
